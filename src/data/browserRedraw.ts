import type { Options } from './healingAnime'
import runtime from '../../models/packed/runtime.bin?url'
import scalar from '../../models/packed/scalar.bin?url'
import facepaint from '../../models/packed/facepaint.bin?url'
import u2netp from '../../models/packed/u2netp.bin?url'
import yunet from '../../models/packed/yunet.bin?url'
import { maskSize, paintSize, faceSize, simdProbe } from './redrawSizes'
import { locateFace, illustrate, type Portrait } from './illustrate'

const resources = { runtime, facepaint, u2netp, yunet }
export type Resource = keyof typeof resources
type Model = Exclude<Resource, 'runtime'>
export type RedrawRequest = { model: Model; pixels: Uint8ClampedArray; width: number } |
  { resource: Resource; bytes?: ArrayBuffer }
export type RedrawEvent = { status: string } | { output: Float32Array[] } | { error: Model }
export class BrowserUnavailable extends Error {}
const names = { u2netp: '抠图', facepaint: '动画', yunet: '人像' }
const size = 512

declare global {
  interface Window {
    redrawPreload?: Worker
    redrawDownloads?: Partial<Record<Resource, { controller: AbortController; response: Promise<Response | undefined> }>>
  }
}

function canvas(width: number, height = width) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  const ctx = element.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('画布内存不足，请关闭其他页面后重试。')
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

export async function readPhoto(file: Blob) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    image.src = url
    await image.decode().catch(() => { throw new Error('无法读取这张照片，请选择 JPG、PNG 或 WebP。') })
    if (image.naturalWidth * image.naturalHeight > 64000000) throw new Error('照片超过 6400 万像素，请缩小后重试。')
    const scale = size / Math.max(image.naturalWidth, image.naturalHeight)
    const w = Math.max(1, Math.round(image.naturalWidth * scale))
    const h = Math.max(1, Math.round(image.naturalHeight * scale))
    const source = canvas(w, h)
    source.drawImage(image, 0, 0, w, h)
    return source
  } finally {
    image.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

function fit(source: CanvasRenderingContext2D) {
  const { width, height } = source.canvas
  const { data } = source.getImageData(0, 0, width, height)
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3]! < 16) continue
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(y, top)
    bottom = Math.max(y, bottom)
  }
  if (right < 0) throw new Error('没有找到可见的主体，请更换照片。')
  const w = right - left + 1, h = bottom - top + 1
  const scale = 464 / Math.max(w, h)
  const card = canvas(size)
  card.drawImage(source.canvas, left, top, w, h, (size - w * scale) / 2, (size - h * scale) / 2, w * scale, h * scale)
  return card
}

function resize(source: CanvasRenderingContext2D, width: number) {
  const target = canvas(width)
  target.drawImage(source.canvas, 0, 0, width, width)
  return target.getImageData(0, 0, width, width)
}

// Canvas downscaling in some WebViews aliases fine fabric into background.
// Average the source footprint of each model pixel before segmentation.
function maskInput(data: Uint8ClampedArray, width: number, height: number) {
  const frame = new ImageData(maskSize, maskSize)
  for (let y = 0; y < maskSize; y++) for (let x = 0; x < maskSize; x++) {
    const x0 = Math.floor(x * width / maskSize), y0 = Math.floor(y * height / maskSize)
    const x1 = Math.max(x0 + 1, Math.floor((x + 1) * width / maskSize))
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * height / maskSize))
    const i = (y * maskSize + x) * 4
    for (let c = 0; c < 3; c++) {
      let sum = 0
      for (let row = y0; row < y1; row++) for (let col = x0; col < x1; col++) sum += data[(row * width + col) * 4 + c]!
      frame.data[i + c] = sum / ((x1 - x0) * (y1 - y0))
    }
    frame.data[i + 3] = 255
  }
  return frame
}

// Ignore isolated specks before fitting the cutout. Do not touch supplied PNG alpha.
function trimMask(frame: ImageData) {
  const { width, height, data } = frame
  const seen = new Uint8Array(width * height)
  const queue = new Int32Array(seen.length)
  let largest = 0
  const islands: Int32Array[] = []
  for (let i = 0; i < seen.length; i++) {
    if (seen[i] || !data[4 * i + 3]) continue
    let count = 0
    const visit = (n: number) => {
      if (seen[n] || !data[4 * n + 3]) return
      seen[n] = 1
      queue[count++] = n
    }
    visit(i)
    for (let j = 0; j < count; j++) {
      const n = queue[j]!
      if (n % width) visit(n - 1)
      if (n % width < width - 1) visit(n + 1)
      visit(n - width)
      visit(n + width)
    }
    largest = Math.max(largest, count)
    islands.push(queue.slice(0, count))
  }
  for (const island of islands) {
    if (island.length < largest * .025) for (const i of island) data[4 * i + 3] = 0
  }
}

// One worker per creation page. The page awaits each image before sending the next.
export class BrowserRedraw {
  private worker?: Worker
  private downloads?: AbortController
  private previous?: { id: string; source: ImageData; painting: ImageData; face?: Portrait }

  private start() {
    if (!window.Worker || !window.WebAssembly) throw new BrowserUnavailable('请用支持 WebAssembly 的浏览器打开重绘页面。')
    if (!this.worker) {
      const worker = this.worker = window.redrawPreload ??
        new Worker(new URL('./redraw.worker.ts', import.meta.url), { type: 'module' })
      delete window.redrawPreload
      worker.onerror = () => this.close()
      this.downloads = new AbortController()
      for (const key of Object.keys(resources) as Resource[]) void this.download(worker, key, this.downloads.signal)
      delete window.redrawDownloads
    }
    return this.worker
  }

  private async download(worker: Worker, resource: Resource, signal: AbortSignal) {
    const url = resource === 'runtime' && !WebAssembly.validate(new Uint8Array(simdProbe)) ? scalar : resources[resource]
    for (let attempt = 0; attempt < 2 && !signal.aborted; attempt++) {
      const pending = attempt === 0 ? window.redrawDownloads?.[resource] : undefined
      const controller = pending?.controller ?? new AbortController()
      const stop = () => controller.abort()
      signal.addEventListener('abort', stop)
      const timer = setTimeout(stop, 60000)
      try {
        const response = await (pending?.response ?? fetch(url, {
          signal: controller.signal, cache: attempt ? 'reload' : import.meta.env.PROD ? 'force-cache' : 'default',
        }))
        if (!response?.ok) throw new Error(`AI resource: ${response?.status}`)
        const bytes = await response.arrayBuffer()
        if (new DataView(bytes).getUint16(0) !== 0x1f8b) throw new Error('Invalid model download')
        if (worker === this.worker) worker.postMessage({ resource, bytes } satisfies RedrawRequest, [bytes])
        return
      } catch {
        if (!attempt && !signal.aborted) await new Promise(resolve => setTimeout(resolve, 400))
      } finally {
        clearTimeout(timer)
        signal.removeEventListener('abort', stop)
      }
    }
    if (worker === this.worker) worker.postMessage({ resource } satisfies RedrawRequest)
  }

  warmup() {
    try { this.start() } catch { this.close() }
  }

  close() {
    this.downloads?.abort()
    this.downloads = undefined
    this.worker?.terminate()
    this.worker = undefined
    this.previous = undefined
  }

  private async prepare(file: Blob, report: (status: string) => void, signal: AbortSignal) {
    const source = await readPhoto(file)
    if (signal.aborted) throw signal.reason
    const worker = this.start()
    const infer = async (model: Model, frame: ImageData) => {
      if (signal.aborted) throw signal.reason
      report(`加载 AI ${names[model]}模型`)
      let stop: () => void
      let timer: ReturnType<typeof setTimeout>
      try {
        return await new Promise<Float32Array[]>((resolve, reject) => {
          stop = () => reject(signal.reason)
          signal.addEventListener('abort', stop, { once: true })
          const fail = () => reject(new BrowserUnavailable(`AI ${names[model]}模型无法运行，请检查网络后重试。`))
          timer = setTimeout(fail, 135000)
          worker.onerror = worker.onmessageerror = fail
          worker.onmessage = ({ data }: MessageEvent<RedrawEvent>) => {
            if ('status' in data) {
              clearTimeout(timer)
              timer = setTimeout(fail, 45000)
              report(data.status)
            } else if ('output' in data) resolve(data.output)
            else fail()
          }
          worker.postMessage({ model, pixels: frame.data, width: frame.width } satisfies RedrawRequest)
        })
      } finally {
        clearTimeout(timer!)
        signal.removeEventListener('abort', stop!)
        worker.onmessage = worker.onmessageerror = null
        worker.onerror = () => this.close()
      }
    }
    const { width, height } = source.canvas
    const { data } = source.getImageData(0, 0, width, height)
    let transparent = 0
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) transparent++
    if (transparent < width * height * .005) {
      const frame = maskInput(data, width, height)
      const scores = (await infer('u2netp', frame))[0]!
      let low = 1, high = 0
      for (const score of scores) {
        low = Math.min(low, score)
        high = Math.max(high, score)
      }
      if (high - low < .05) throw new Error('未识别到主体，请换一张主体清晰的照片。')
      for (let i = 0; i < scores.length; i++) frame.data[i * 4 + 3] = ((scores[i]! - low) / (high - low) - .25) * 510
      trimMask(frame)
      const mask = canvas(maskSize)
      mask.putImageData(frame, 0, 0)
      source.globalCompositeOperation = 'destination-in'
      source.drawImage(mask.canvas, 0, 0, width, height)
    }
    const card = fit(source)
    const original = card.getImageData(0, 0, size, size)
    const face = locateFace(await infer('yunet', resize(card, faceSize)))
    const frame = resize(card, paintSize)
    const rgb = (await infer('facepaint', frame))[0]!
    for (let i = 0; i < paintSize * paintSize; i++) {
      for (let c = 0; c < 3; c++) frame.data[4 * i + c] = (rgb[3 * i + c]! + 1) * 127.5
      frame.data[4 * i + 3] = 255
    }
    const painting = canvas(paintSize)
    painting.putImageData(frame, 0, 0)
    card.drawImage(painting.canvas, 0, 0, size, size)
    return { source: original, painting: card.getImageData(0, 0, size, size), face }
  }

  async run(id: string, file: Blob, options: Options, report: (status: string) => void, signal: AbortSignal) {
    if (signal.aborted) throw signal.reason
    try {
      if (this.previous?.id !== id) {
        this.previous = undefined
        this.previous = { id, ...await this.prepare(file, report, signal) }
      }
      const { source, painting, face } = this.previous
      report('绘制插画')
      const card = canvas(size)
      illustrate(card, source, painting, options, face)
      return await new Promise<Blob>((resolve, reject) => {
        card.canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片导出失败，请重试。')), 'image/png')
      })
    } catch (error) {
      if (signal.aborted || error instanceof BrowserUnavailable) this.close()
      throw error
    }
  }
}
