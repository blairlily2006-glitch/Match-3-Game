import type { Options } from './healingAnime'
import runtime from '../../models/packed/runtime.bin?url'
import scalar from '../../models/packed/scalar.bin?url'
import facepaint from '../../models/packed/facepaint.bin?url'
import u2netp from '../../models/packed/u2netp.bin?url'
import yunet from '../../models/packed/yunet.bin?url'
import { maskSize, paintSize, faceSize, simdProbe } from './redrawSizes'
import { locateFace, illustrate, type Portrait } from './illustrate'
import { features, hidden, inputs, predict } from './brushFeatures'
import brushWeights from './brushWeights.json'

const resources = { runtime, facepaint, u2netp, yunet }
export type Resource = keyof typeof resources
type Model = Exclude<Resource, 'runtime'>
export type RedrawRequest = { model: Model; pixels: Uint8ClampedArray; width: number } |
  { resource: Resource; bytes?: ArrayBuffer }
export type RedrawEvent = { ready: Model; loaded: boolean } | { output: Float32Array[] } | { error: Model }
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

export async function readPhoto(file: Blob, longest = size) {
  const url = URL.createObjectURL(file)
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error('照片无法解码，请转成 JPG 或 PNG 后再试。'))
      const timer = setTimeout(fail, 15000)
      image.onload = () => { clearTimeout(timer); resolve() }
      image.onerror = () => { clearTimeout(timer); fail() }
      image.src = url
    })
    if (image.naturalWidth * image.naturalHeight > 64000000) throw new Error('照片超过 6400 万像素，请缩小后重试。')
    const scale = longest / Math.max(image.naturalWidth, image.naturalHeight)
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

// Do not let a grid of camera originals pin twelve full-resolution decodes.
let previews = Promise.resolve()
export function thumbnail(file: Blob, signal: AbortSignal) {
  const next = previews.then(async () => {
    if (signal.aborted) return
    const { canvas } = await readPhoto(file, 192)
    try {
      return canvas.toDataURL('image/png')
    } finally {
      canvas.width = 0
    }
  })
  previews = next.then(() => {}, () => {})
  return next
}

function lightBrush(frame: ImageData) {
  const { width, data } = frame
  const rgb = new Float32Array(width * width * 3)
  for (let i = 0; i < width * width; i++) {
    const alpha = data[i * 4 + 3]! / 255
    for (let c = 0; c < 3; c++) rgb[3 * i + c] = 1 - alpha * (255 - data[4 * i + c]!) / 127.5
  }
  const sample = features(rgb, width)
  const w = new Float32Array(brushWeights)
  const x = new Float32Array(inputs), h = new Float32Array(hidden), y = new Float32Array(3)
  const output = new Float32Array(rgb.length)
  for (let i = 0; i < width * width; i++) {
    sample(i, x)
    predict(w, x, h, y)
    output.set(y, 3 * i)
  }
  return output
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
  const image = target.getImageData(0, 0, width, width)
  target.canvas.width = 0
  return image
}

// FacePortrait expects a close-up. Give small faces the full inference
// resolution, then feather the result back without cropping the card itself.
function paintInput(card: CanvasRenderingContext2D, face?: Portrait) {
  if (!face || face.width < 54 || face.width > 285) return { frame: resize(card, paintSize) }
  const side = face.width * 1.55
  const x = (face.left.x + face.right.x) / 2 - side * .5
  const y = (face.left.y + face.right.y) / 2 - side * .46
  const closeup = canvas(paintSize)
  closeup.drawImage(card.canvas, x, y, side, side, 0, 0, paintSize, paintSize)
  const frame = closeup.getImageData(0, 0, paintSize, paintSize)
  closeup.canvas.width = 0
  return { frame, crop: { x, y, side } }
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
  constructor(private readonly onStatus?: (status: string) => void) {}

  private worker?: Worker
  private downloads?: AbortController
  private ready = new Map<Model, boolean>()
  private notify?: (message?: RedrawEvent) => void
  private batch?: AbortSignal
  private deadline = 0
  private previous?: { id: string; source: ImageData; painting: ImageData; face?: Portrait; mode: string; scene: boolean; reusable: boolean }

  private start() {
    if (!window.Worker || !window.WebAssembly) return
    if (!this.worker) {
      const worker = this.worker = window.redrawPreload ??
        new Worker(new URL('./redraw.worker.ts', import.meta.url), { type: 'module' })
      delete window.redrawPreload
      worker.onerror = worker.onmessageerror = () => this.close()
      worker.onmessage = ({ data }: MessageEvent<RedrawEvent>) => {
        if ('ready' in data) {
          this.ready.set(data.ready, data.loaded)
          if (this.ready.size === Object.keys(names).length) {
            this.onStatus?.(this.ready.get('facepaint') ? '动画模型已就绪' : '轻量重绘可用')
          }
        }
        this.notify?.(data)
      }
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
      // This is a background transfer limit, independent of the preview deadline.
      // A slow cellular link may need over a minute for the two largest files.
      const timer = setTimeout(stop, resource === 'facepaint' || resource === 'u2netp' ? 90000 : 30000)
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
    this.notify?.()
    this.ready.clear()
    this.onStatus?.('')
    this.downloads?.abort()
    this.downloads = undefined
    this.worker?.terminate()
    this.worker = undefined
    this.previous = undefined
  }

  // All photos in a batch share one download budget. A slow download can
  // finish in the background, without sending stale inference results.
  private async infer(model: Model, frame: ImageData, report: (status: string) => void, signal: AbortSignal) {
    const worker = this.worker
    if (!worker || signal.aborted) return
    return new Promise<Float32Array[] | undefined>(resolve => {
      let timer: ReturnType<typeof setTimeout>
      const done = (output?: Float32Array[]) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        this.notify = undefined
        resolve(output)
      }
      const abort = () => this.close()
      const run = () => {
        if (!this.ready.get(model)) return done()
        clearTimeout(timer)
        report(`AI ${names[model]}推理`)
        timer = setTimeout(abort, 12000)
        this.notify = message => {
          if (!message || 'error' in message) done()
          else if ('output' in message) done(message.output)
        }
        try {
          worker.postMessage({ model, pixels: frame.data, width: frame.width } satisfies RedrawRequest)
        } catch { this.close() }
      }
      signal.addEventListener('abort', abort, { once: true })
      if (this.ready.has(model)) return run()
      if (Date.now() >= this.deadline) return done()
      report(`加载 AI ${names[model]}模型`)
      timer = setTimeout(() => done(), this.deadline - Date.now())
      this.notify = message => {
        if (!message) done()
        else if ('ready' in message && message.ready === model) run()
      }
    })
  }

  private async prepare(file: Blob, report: (status: string) => void, signal: AbortSignal, scene: boolean) {
    if (signal !== this.batch) {
      this.batch = signal
      this.deadline = Date.now() + 10500
      if ([...this.ready.values()].includes(false)) this.close()
      this.warmup()
    }
    const source = await readPhoto(file)
    if (signal.aborted) throw signal.reason
    const { width, height } = source.canvas
    const { data } = source.getImageData(0, 0, width, height)
    let transparent = 0
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) transparent++
    let full = transparent < width * height * .005
    if (!scene && full) {
      const frame = maskInput(data, width, height)
      const scores = (await this.infer('u2netp', frame, report, signal))?.[0]
      let low = 1, high = 0
      for (const score of scores ?? []) {
        low = Math.min(low, score)
        high = Math.max(high, score)
      }
      if (scores && high - low >= .05) {
        let count = 0
        for (let i = 0; i < scores.length; i++) {
          const alpha = (scores[i]! - low) / (high - low)
          frame.data[i * 4 + 3] = (alpha - .38) * 860
          if (alpha > .6) count++
        }
        if (count > scores.length * .025 && count < scores.length * .95) {
          trimMask(frame)
          const mask = canvas(maskSize)
          mask.putImageData(frame, 0, 0)
          source.globalCompositeOperation = 'destination-in'
          source.drawImage(mask.canvas, 0, 0, width, height)
          mask.canvas.width = 0
          full = false
        }
      }
    }
    if (signal.aborted) throw signal.reason
    const card = fit(source)
    source.canvas.width = 0
    const original = card.getImageData(0, 0, size, size)
    const heads = await this.infer('yunet', resize(card, faceSize), report, signal)
    const face = heads && locateFace(heads)
    const { frame, crop } = paintInput(card, face)
    const model = (await this.infer('facepaint', frame, report, signal))?.[0]
    if (signal.aborted) throw signal.reason
    if (!model) report('内置轻量重绘')
    const rgb = model ?? lightBrush(frame)
    for (let i = 0; i < paintSize * paintSize; i++) {
      for (let c = 0; c < 3; c++) frame.data[4 * i + c] = (rgb[3 * i + c]! + 1) * 127.5
      frame.data[4 * i + 3] = 255
    }
    const painting = canvas(paintSize)
    painting.putImageData(frame, 0, 0)
    if (crop) {
      const half = paintSize / 2
      const fade = painting.createRadialGradient(half, half, half * .62, half, half, half)
      fade.addColorStop(0, '#fff')
      fade.addColorStop(1, 'rgba(255,255,255,0)')
      painting.globalCompositeOperation = 'destination-in'
      painting.fillStyle = fade
      painting.fillRect(0, 0, paintSize, paintSize)
      card.drawImage(painting.canvas, crop.x, crop.y, crop.side, crop.side)
    } else card.drawImage(painting.canvas, 0, 0, size, size)
    const result = card.getImageData(0, 0, size, size)
    painting.canvas.width = card.canvas.width = 0
    const mode = `${model ? '动画模型' : '轻量重绘'} · ${full ? '全景' : '透明主体'}`
    return { source: original, painting: result, face, mode, scene, reusable: !!model && !!heads && (scene || !full) }
  }

  async run(id: string, file: Blob, options: Options, report: (status: string) => void, signal: AbortSignal, scene = false) {
    if (signal.aborted) throw signal.reason
    try {
      const cached = this.previous
      this.previous = undefined
      const prepared = cached?.id === id && cached.scene === scene ? cached :
        { id, ...await this.prepare(file, report, signal, scene) }
      if (prepared.reusable) this.previous = prepared
      const { source, painting, face, mode } = prepared
      report('绘制插画')
      await new Promise(resolve => setTimeout(resolve, 0))
      if (signal.aborted) throw signal.reason
      const card = canvas(size)
      card.putImageData(illustrate(source, painting, options, face), 0, 0)
      const artwork = await new Promise<Blob>((resolve, reject) => {
        card.canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('图片导出失败，请重试。')), 'image/png')
      })
      card.canvas.width = 0
      return { artwork, mode }
    } catch (error) {
      if (signal.aborted) this.close()
      throw error
    }
  }
}
