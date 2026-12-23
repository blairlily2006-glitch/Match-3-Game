import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import runtime from '../../models/packed/runtime.bin?url'
import facepaint from '../../models/packed/facepaint.bin?url'
import u2netp from '../../models/packed/u2netp.bin?url'
import { maskSize, paintSize } from './redrawSizes'
import type { RedrawEvent, RedrawRequest } from './browserRedraw'
import type { Options } from './healingAnime'

env.wasm.numThreads = 1
const size = 512
const send = (event: RedrawEvent) => postMessage(event)
class PhotoError extends Error {}

async function unpack(url: string) {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000), cache: import.meta.env.PROD ? 'force-cache' : 'default',
  })
  if (!response.ok || !response.body) throw new Error(`AI resource: ${response.status}`)
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
}

let ready: Promise<void> | undefined
const models = new Map<string, Promise<InferenceSession>>()
function load(url: string) {
  const existing = models.get(url)
  if (existing) return existing
  ready ??= unpack(runtime).then(bytes => { env.wasm.wasmBinary = bytes })
    .catch(error => { ready = undefined; throw error })
  const session = Promise.all([unpack(url), ready]).then(async ([bytes]) => {
    const model = await InferenceSession.create(bytes, { executionProviders: ['wasm'] })
    env.wasm.wasmBinary = undefined
    return model
  })
  models.set(url, session)
  session.catch(() => models.delete(url))
  return session
}

// Start the common downloads while the visitor is choosing a photo.
void load(facepaint)

async function infer(model: 'u2netp' | 'facepaint', frame: ImageData) {
  const segment = model === 'u2netp'
  send({ status: segment ? '加载 AI 抠图模型' : '加载 AI 重绘模型' })
  const session = await load(segment ? u2netp : facepaint)
  send({ status: segment ? 'AI 分离主体' : 'AI 动画重绘' })
  const { data, width, height } = frame
  const count = width * height
  const rgb = new Float32Array(count * 3)
  const mean = segment ? [.485, .456, .406] : [.5, .5, .5]
  const std = segment ? [.229, .224, .225] : [.5, .5, .5]
  let peak = segment ? 1 : 255
  if (segment) {
    for (let i = 0; i < data.length; i += 4) peak = Math.max(peak, data[i]!, data[i + 1]!, data[i + 2]!)
  }
  // Both models use planar RGB. Composite transparent pixels onto white for the generator only.
  for (let c = 0; c < 3; c++) for (let i = 0; i < count; i++) {
    const alpha = data[i * 4 + 3]! / 255
    const value = data[i * 4 + c]! * alpha + 255 * (1 - alpha)
    rgb[count * c + i] = (value / peak - mean[c]!) / std[c]!
  }
  const input = new Tensor('float32', rgb, [1, 3, height, width])
  const output = session.outputNames[0]!
  const results = await session.run({ [session.inputNames[0]!]: input }, [output])
  return results[output]!.data as Float32Array
}

function surface(width: number, height: number) {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

async function removeBackground(source: OffscreenCanvasRenderingContext2D) {
  const mask = surface(maskSize, maskSize)
  mask.drawImage(source.canvas, 0, 0, maskSize, maskSize)
  const frame = mask.getImageData(0, 0, maskSize, maskSize)
  const scores = await infer('u2netp', frame)
  let low = 1, high = 0
  for (const score of scores) {
    low = Math.min(low, score)
    high = Math.max(high, score)
  }
  if (high - low < .05) throw new PhotoError('未识别到主体，请换一张主体清晰的照片。')
  for (let i = 0; i < scores.length; i++) {
    const confidence = (scores[i]! - low) / (high - low)
    frame.data[i * 4 + 3] = (confidence - .25) * 510
  }
  mask.putImageData(frame, 0, 0)
  source.globalCompositeOperation = 'destination-in'
  source.drawImage(mask.canvas, 0, 0, source.canvas.width, source.canvas.height)
}

async function prepare(file: Blob) {
  if (file.type === 'image/jpeg') void load(u2netp)
  const image = await createImageBitmap(file).catch(() => { throw new PhotoError('图片无法读取，请更换照片。') })
  const scale = size / Math.max(image.width, image.height)
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const source = surface(width, height)
  try {
    if (image.width * image.height > 64000000) throw new PhotoError('照片超过 6400 万像素，请缩小后重试。')
    source.drawImage(image, 0, 0, width, height)
  } finally {
    image.close()
  }
  let { data } = source.getImageData(0, 0, width, height)
  let transparent = 0
  for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) transparent++
  if (transparent < width * height * .005) {
    await removeBackground(source)
    data = source.getImageData(0, 0, width, height).data
  }
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (data[(y * width + x) * 4 + 3]! < 16) continue
    left = Math.min(x, left)
    right = Math.max(x, right)
    top = Math.min(y, top)
    bottom = Math.max(y, bottom)
  }
  if (right < 0) throw new PhotoError('没有找到可见的主体，请更换照片。')
  const w = right - left + 1, h = bottom - top + 1
  const fit = 464 / Math.max(w, h)
  const card = surface(size, size)
  card.drawImage(source.canvas, left, top, w, h, (size - w * fit) / 2, (size - h * fit) / 2, w * fit, h * fit)
  return card
}

async function paint(card: OffscreenCanvasRenderingContext2D) {
  const input = surface(paintSize, paintSize)
  input.drawImage(card.canvas, 0, 0, paintSize, paintSize)
  const frame = input.getImageData(0, 0, paintSize, paintSize)
  const rgb = await infer('facepaint', frame)
  const pixels = paintSize * paintSize
  for (let i = 0; i < pixels; i++) {
    for (let c = 0; c < 3; c++) frame.data[4 * i + c] = (rgb[c * pixels + i]! + 1) * 127.5
    frame.data[4 * i + 3] = 255
  }
  input.putImageData(frame, 0, 0)
  card.drawImage(input.canvas, 0, 0, size, size)
  return card.getImageData(0, 0, size, size).data
}

function finish(frame: ImageData, painting: Uint8ClampedArray, options: Options) {
  const crayon = options.finish === '蜡笔绘本'
  const { data } = frame
  const count = size * size
  for (let i = 0; i < count; i++) {
    if (!data[i * 4 + 3]) continue
    const grain = crayon ? (Math.random() + Math.random() - 1) * 24 : 0
    for (let c = 0; c < 3; c++) {
      const p = i * 4 + c
      const color = painting[p]!
      const edge = (Math.abs(painting[p - 4]! - painting[p + 4]!) +
        Math.abs(painting[p - size * 4]! - painting[p + size * 4]!)) / 127.5
      const shade = crayon ? color * .89 + 28 - c * 4 + grain : color * .35 + Math.round(color / 24) * 15.6
      const original = data[p]!
      data[p] = original + (shade - original) * options.strength / 100 - Math.min(1, edge) * options.structure * .35
    }
  }
}

self.onmessage = async ({ data: { file, options } }: MessageEvent<RedrawRequest>) => {
  try {
    const card = await prepare(file)
    const frame = card.getImageData(0, 0, size, size)
    const painting = await paint(card)
    finish(frame, painting, options)
    card.putImageData(frame, 0, 0)
    send({ png: await card.canvas.convertToBlob({ type: 'image/png' }) })
  } catch (error) {
    if (error instanceof PhotoError) send({ error: error.message, fatal: false })
    else {
      console.error('Browser redraw failed', error)
      send({ error: 'AI 加载或运行失败，请检查网络、更新浏览器或释放内存后重试。', fatal: true })
    }
  }
}
