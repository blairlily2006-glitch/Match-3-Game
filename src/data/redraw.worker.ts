import { compileModel, initialize } from './redrawInference'
import { maskSize, paintSize } from './redrawSizes'
import type { RedrawEvent, RedrawRequest, Resource } from './browserRedraw'
import type { Options } from './healingAnime'

const size = 512
const send = (event: RedrawEvent) => postMessage(event)
class PhotoError extends Error {}

// The page downloads in parallel with worker startup. Each stage can start
// as soon as its own weights arrive, regardless of the order of delivery.
const receive = new Map<Resource, (bytes?: ArrayBuffer) => void>()
function unpack(resource: Resource) {
  return new Promise<ArrayBuffer | undefined>(resolve => receive.set(resource, resolve)).then(bytes => {
    if (!bytes) throw new Error(`Failed to load ${resource}`)
    return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
  })
}

const ready = unpack('runtime').then(initialize)
function load(resource: Resource) {
  return Promise.all([unpack(resource), ready]).then(([bytes]) => compileModel(bytes))
    .catch(error => { console.error(error); return undefined })
}
const models = { u2netp: load('u2netp'), facepaint: load('facepaint') }

async function infer(model: 'u2netp' | 'facepaint', frame: ImageData) {
  const segment = model === 'u2netp'
  send({ status: segment ? '加载 AI 抠图模型' : '加载 AI 重绘模型' })
  const session = await models[model]
  if (!session) throw new Error(`Cannot initialize ${model}`)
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
  // Both models use interleaved RGB. Composite transparent pixels onto white.
  for (let c = 0; c < 3; c++) for (let i = 0; i < count; i++) {
    const alpha = data[i * 4 + 3]! / 255
    const value = data[i * 4 + c]! * alpha + 255 * (1 - alpha)
    rgb[i * 3 + c] = (value / peak - mean[c]!) / std[c]!
  }
  return session(rgb, width)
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
    for (let c = 0; c < 3; c++) frame.data[4 * i + c] = (rgb[3 * i + c]! + 1) * 127.5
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

// Keep at most one card: finish controls do not change either neural network.
let previous: { id: string; source: ImageData; painting: Uint8ClampedArray } | undefined
self.onmessage = async ({ data }: MessageEvent<RedrawRequest>) => {
  if ('resource' in data) {
    receive.get(data.resource)?.(data.bytes)
    receive.delete(data.resource)
    return
  }
  const { id, file, options } = data
  try {
    if (previous?.id !== id) {
      previous = undefined
      const input = await prepare(file)
      const source = input.getImageData(0, 0, size, size)
      previous = { id, source, painting: await paint(input) }
    }
    const card = surface(size, size)
    const frame = new ImageData(previous.source.data.slice(), size, size)
    finish(frame, previous.painting, options)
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
