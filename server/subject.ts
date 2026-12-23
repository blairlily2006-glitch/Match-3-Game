import sharp from 'sharp'
import { InferenceSession, Tensor } from 'onnxruntime-node'

export const side = 512
const sessions = new Map<string, InferenceSession>()
let expiry: NodeJS.Timeout | undefined
async function session(path: string) {
  clearTimeout(expiry)
  if (!sessions.has(path)) {
    sessions.set(path, await InferenceSession.create(path, {
      executionProviders: ['cpu'], intraOpNumThreads: 5, enableCpuMemArena: false,
    }))
  }
  expiry = setTimeout(() => {
    for (const model of sessions.values()) void model.release()
    sessions.clear()
  }, 120000).unref()
  return sessions.get(path)!
}

function normalized(rgb: Buffer, size: number, mean: number[], std: number[]) {
  const plane = size * size
  const data = new Float32Array(plane * 3)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < plane; i++) data[c * plane + i] = (rgb[3 * i + c]! / 255 - mean[c]!) / std[c]!
  }
  return new Tensor('float32', data, [1, 3, size, size])
}

// Single-token CLIP vocabulary entries for "a photo of a ___". No runtime tokenizer or remote labels.
const labels = {
  man: 786, woman: 2308, child: 2913, person: 2533, cat: 2368, dog: 1929, bird: 3329,
  rabbit: 10274, bear: 4298, horse: 4558, fish: 2759, food: 1559, fruit: 5190, hamburger: 33928,
  headphones: 14906, earphones: 44905, car: 1615, toy: 5988, flower: 4055, plant: 3912,
  shoe: 7342, cup: 1937, object: 14115, animal: 4668, bicycle: 11652, bag: 3365,
  building: 2307, camera: 3934, glasses: 6116, cake: 2972,
}
export async function identify(rgb: Buffer, path: string) {
  const model = await session(path)
  const pixels = await sharp(rgb, { raw: { width: side, height: side, channels: 3 } })
    .resize(224, 224).raw().toBuffer()
  const tokens = Object.values(labels).flatMap(id => [49406, 320, 1125, 539, 320, id, 49407])
  const shape = [Object.keys(labels).length, 7]
  const result = await model.run({
    input_ids: new Tensor('int64', BigInt64Array.from(tokens, BigInt), shape),
    attention_mask: new Tensor('int64', new BigInt64Array(tokens.length).fill(1n), shape),
    pixel_values: normalized(pixels, 224, [.48145466, .4578275, .40821073], [.26862954, .26130258, .27577711]),
  }, ['logits_per_image'])
  const scores = result.logits_per_image!.data as Float32Array
  const best = Math.max(...scores)
  const probability = 1 / scores.reduce((sum, score) => sum + Math.exp(score - best), 0)
  const label = Object.keys(labels)[scores.indexOf(best)]!
  return probability > .32 || ['man', 'woman', 'person', 'child'].includes(label) ? label : 'object'
}

export class PhotoError extends Error {}
const noSubject = '没有找到清晰、独立的主体，请换一张主体更突出的照片。'

// Only describe neutral colors when the cutout provides clear evidence. Never recolor the pixels.
export function describeTone(rgb: Buffer, silhouette: Buffer, subject: string) {
  if (['man', 'woman', 'person', 'child'].includes(subject)) return ''
  let total = 0, neutral = 0, light = 0, dark = 0
  for (let i = 0; i < silhouette.length; i++) {
    if (silhouette[i]! < 200) continue
    const r = rgb[i * 3]!, g = rgb[i * 3 + 1]!, b = rgb[i * 3 + 2]!
    const high = Math.max(r, g, b), low = Math.min(r, g, b)
    total++
    if (high < 90) dark++
    if (high - low >= 50) continue
    neutral++
    if (low > 155) light++
  }
  if (!total || neutral < total * .7) return ''
  const color = dark > total * .17 && light > total * .2 ? 'black and white'
    : dark > total * .6 ? 'black' : light > total * .7 ? 'white' : ''
  if (color && ['cat', 'dog', 'rabbit', 'bear'].includes(subject)) return `(${color} fur:1.4),`
  return color
}

export async function readPhoto(input: Buffer) {
  if (!input.length) throw new PhotoError('照片为空。')
  const photo = sharp(input, { limitInputPixels: 64000000 })
  const meta = await photo.metadata().catch(() => null)
  if (!meta || !['png', 'jpeg', 'webp'].includes(meta.format)) throw new PhotoError('图片无法读取，请换用 JPG、PNG 或 WebP。')
  return photo.autoOrient().resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().png().toBuffer({ resolveWithObject: true })
    .catch(() => { throw new PhotoError('图片解码失败，请检查文件是否完整。') })
}

async function maskFor(image: Buffer, width: number, height: number, path: string) {
  const model = await session(path)
  const resized = await sharp(image).flatten({ background: '#ffffff' }).toColourspace('srgb')
    .resize(1024, 1024, { fit: 'fill' }).raw().toBuffer()
  const result = await model.run({
    input_image: normalized(resized, 1024, [.5, .5, .5], [1, 1, 1]),
  }, ['output_image'])
  const values = result.output_image!.data as Float32Array
  let min = 1, max = 0
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  if (!(max > .5 && max - min > .35)) throw new PhotoError(noSubject)
  const mask = Buffer.alloc(values.length)
  for (let i = 0; i < mask.length; i++) {
    const alpha = (values[i]! - min) / (max - min)
    mask[i] = Math.round(255 * Math.min(1, Math.max(0, (alpha - .1) / .8)))
  }
  return sharp(mask, { raw: { width: 1024, height: 1024, channels: 1 } })
    .resize(width, height, { fit: 'fill' }).greyscale().raw().toBuffer()
}

export async function isolate(photo: Awaited<ReturnType<typeof readPhoto>>, path: string, signal: AbortSignal) {
  signal.throwIfAborted()
  const { data, info: { width, height } } = photo
  const alpha = await sharp(data).extractChannel('alpha').raw().toBuffer()
  // Preserve clean user cutouts. A few transparent corners do not make a photograph a cutout.
  const clear = alpha.reduce((sum, v) => sum + Number(v < 8), 0)
  if (clear < alpha.length * .15) {
    const mask = await maskFor(data, width, height, path)
    for (let i = 0; i < alpha.length; i++) alpha[i] = Math.min(mask[i]!, alpha[i]!)
  }
  signal.throwIfAborted()
  let left = width, top = height, right = 0, bottom = 0, area = 0
  for (let i = 0; i < alpha.length; i++) {
    if (alpha[i]! < 100) continue
    const x = i % width, y = Math.floor(i / width)
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    area++
  }
  if (area < Math.max(16, alpha.length * .002) || area > alpha.length * .985) throw new PhotoError(noSubject)
  const cut = await withAlpha(data, alpha, width, height)
  const framed = await sharp(cut).extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .resize(side - 48, side - 48, { fit: 'contain', background: '#00000000' })
    .extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#00000000' }).png().toBuffer()
  const rgb = await sharp(framed).flatten({ background: '#ffffff' }).raw().toBuffer()
  const silhouette = await sharp(framed).extractChannel('alpha').raw().toBuffer()
  return { rgb, silhouette }
}

// Replace rather than append alpha: Sharp applies removeAlpha after joinChannel in one pipeline.
async function withAlpha(image: Buffer, mask: Buffer, width: number, height: number) {
  const pixels = await sharp(image).toColourspace('srgb').ensureAlpha().raw().toBuffer()
  if (pixels.length !== width * height * 4 || mask.length !== width * height) throw new PhotoError(noSubject)
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 0) pixels.fill(0, i * 4, i * 4 + 3)
    pixels[4 * i + 3] = mask[i]!
  }
  return sharp(pixels, { raw: { width, height, channels: 4 } }).png().toBuffer()
}

export async function transparentArtwork(image: Buffer, silhouette: Buffer, path: string) {
  const mask = await maskFor(image, side, side, path)
  // A softened envelope permits new linework but excludes scenery outside the original silhouette.
  const raw = { width: side, height: side, channels: 1 as const }
  const envelope = await sharp(silhouette, { raw }).blur(5).greyscale().raw().toBuffer()
  let retained = 0, original = 0
  for (let i = 0; i < mask.length; i++) {
    const edge = envelope[i]!
    mask[i] = Math.min(mask[i]!, Math.max(0, (edge - 4) * 18))
    if (silhouette[i]! > 128) {
      original++
      if (mask[i]! > 128) retained++
    }
    // IS-Net can mistake flat pale skin/fur for the white backdrop. Protect only the
    // eroded interior of the source, never original gaps such as headphone arches.
    mask[i] = Math.max(mask[i]!, Math.min(silhouette[i]!, (edge - 240) * 17))
  }
  if (!original || retained < original * .48) throw new SubjectMismatch('主体变化过大，请降低重绘强度或提高轮廓保留后重试。')
  return withAlpha(image, mask, side, side)
}

export class SubjectMismatch extends PhotoError {}
