import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { RedrawEvent, RedrawRequest } from './browserRedraw'
import type { Options } from './healingAnime'

env.wasm.numThreads = 1
env.wasm.wasmPaths = { wasm }
const size = 512
const maskSize = 320
const models = new Map<string, InferenceSession>()
const send = (event: RedrawEvent) => postMessage(event)
class PhotoError extends Error {}

async function infer(model: 'u2netp' | 'facepaint', frame: ImageData) {
  const segment = model === 'u2netp'
  let session = models.get(model)
  if (!session) {
    send({ status: segment ? '加载 AI 抠图模型' : '加载 AI 重绘模型' })
    const response = await fetch(`${import.meta.env.BASE_URL}models/${model}.onnx`, { signal: AbortSignal.timeout(120000) })
    if (!response.ok) throw new Error(`Model download: ${response.status}`)
    session = await InferenceSession.create(await response.arrayBuffer(), { executionProviders: ['wasm'] })
    models.set(model, session)
  }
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
  const image = await createImageBitmap(file).catch(() => { throw new PhotoError('图片无法读取，请更换照片。') })
  const scale = 768 / Math.max(image.width, image.height)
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

function finish(frame: ImageData, painting: Float32Array, options: Options) {
  const crayon = options.finish === '蜡笔绘本'
  const { data } = frame
  const count = size * size
  for (let i = 0; i < count; i++) {
    if (!data[i * 4 + 3]) continue
    const grain = crayon ? (Math.random() + Math.random() - 1) * 24 : 0
    for (let c = 0; c < 3; c++) {
      const p = c * count + i
      const color = (painting[p]! + 1) * 127.5
      const edge = Math.abs(painting[p - 1]! - painting[p + 1]!) + Math.abs(painting[p - size]! - painting[p + size]!)
      const shade = crayon ? color * .89 + 28 - c * 4 + grain : color * .35 + Math.round(color / 24) * 15.6
      const original = data[i * 4 + c]!
      data[i * 4 + c] = original + (shade - original) * options.strength / 100 - Math.min(1, edge) * options.structure * .35
    }
  }
}

self.onmessage = async ({ data: { file, options } }: MessageEvent<RedrawRequest>) => {
  try {
    const card = await prepare(file)
    const frame = card.getImageData(0, 0, size, size)
    const painting = await infer('facepaint', frame)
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
