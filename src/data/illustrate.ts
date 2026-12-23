import type { Options } from './healingAnime'
import { faceSize } from './redrawSizes'

type Point = { x: number; y: number }
export type Portrait = { left: Point; right: Point; nose: Point; mouth: Point; width: number; height: number }

export function locateFace(heads: Float32Array[]) {
  let best = .76
  let face: Portrait | undefined
  const centers: Point[] = []
  const sigmoid = (value: number) => 1 / (1 + Math.exp(-value))
  for (const [level, stride] of [8, 16, 32].entries()) {
    const scale = 512 / faceSize * stride
    const grid = faceSize / stride
    const cls = heads[level]!, obj = heads[level + 3]!, box = heads[level + 6]!, kp = heads[level + 9]!
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(sigmoid(cls[i]!) * sigmoid(obj[i]!))
      if (score < .76) continue
      const point = (n: number) => ({
        x: (i % grid + kp[i * 10 + 2 * n]!) * scale,
        y: (Math.floor(i / grid) + kp[i * 10 + 2 * n + 1]!) * scale,
      })
      centers.push(point(2))
      if (score < best) continue
      const a = point(3), b = point(4)
      const width = Math.exp(box[i * 4 + 2]!) * scale, height = Math.exp(box[i * 4 + 3]!) * scale
      face = { left: point(0), right: point(1), nose: point(2), mouth: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, width, height }
      best = score
    }
  }
  // Keep the full composition when detections belong to distinct people.
  if (face && centers.every(p => Math.hypot(p.x - face!.nose.x, p.y - face!.nose.y) < face!.width * .6)) return face
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const size = 512

// Inverse warp in eye-distance units. Outside the head this is the identity
// map; hair, glasses, clothing and even the eyes come from this photo.
function portrait(layer: ImageData, face: Portrait, strength: number) {
  const { left, right, width, nose, mouth } = face
  const dx = right.x - left.x, dy = right.y - left.y
  const d2 = dx * dx + dy * dy, d = Math.sqrt(d2)
  if (d < 18 || dx < d * .72 || d < width * .29 || d > width * .63) return
  const cx = (left.x + right.x) / 2, cy = (left.y + right.y) / 2
  const nx = ((nose.x - cx) * dx + (nose.y - cy) * dy) / d2
  const ny = ((nose.y - cy) * dx - (nose.x - cx) * dy) / d2
  const my = ((mouth.y - cy) * dx - (mouth.x - cx) * dy) / d2
  if (Math.abs(nx) > .38 || ny < .12 || my < ny || my > 1.3) return
  const out = layer.data, input = out.slice()
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let u = ((x - cx) * dx + (y - cy) * dy) / d2
    let v = ((y - cy) * dx - (x - cx) * dy) / d2
    const head = clamp(1 - u * u / 6 - v * v / 5)
    if (!head) continue
    u *= 1 - .32 * head * head * strength
    v *= 1 + .4 * clamp(v * 2) * head * strength
    const eyeX = u - (u < 0 ? -.5 : .5)
    const eye = clamp(1 - eyeX * eyeX * 4.5 - v * v * 8)
    const cheek = clamp(1 - (Math.abs(u) - .62) ** 2 * 5 - (v - ny) ** 2 * 13)
    const small = clamp(1 - (u - nx) ** 2 * 7 - (v - ny) ** 2 * 10) ** 2
    const lowerFace = clamp(1 - (u - nx) ** 2 * 1.2 - (v - my) ** 2 * 6)
    u += ((.24 * small + .28 * lowerFace) * (u - nx) - .32 * eye * eyeX) * strength
    v += (.28 * small * (v - ny) - .56 * eye * v) * strength
    const px = cx + u * dx - v * dy, py = cy + u * dy + v * dx
    const ix = Math.floor(px), iy = Math.floor(py)
    if (ix < 0 || ix >= size - 1 || iy < 0 || iy >= size - 1) continue
    const j = (iy * size + ix) * 4, i = (y * size + x) * 4
    for (let c = 0; c < 4; c++) {
      const k = j + c, row = k + size * 4
      out[i + c] = mix(mix(input[k]!, input[k + 4]!, px - ix),
        mix(input[row]!, input[row + 4]!, px - ix), py - iy)
    }
    // Flatten cast shadows most around the nose, keeping the photographed
    // hairline, brows, frames and lips darker than the surrounding skin.
    const oval = clamp((1 - u * u * .86 - (v - .15) ** 2 * .83) * 3)
    const shadow = clamp(1 - (u - nx) ** 2 * 4 - (v - ny) ** 2 * 10)
    const skin = strength * oval * clamp((out[i]! - 59 + 138 * shadow) / 112) * (1 - eye)
    const blush = strength * cheek * clamp((out[i]! - 80) / 140)
    out[i] = mix(out[i]!, 255, skin * (.68 + shadow * .55)) + blush * 35
    out[i + 1] = mix(out[i + 1]!, 229, skin * (.53 + shadow * .55)) - blush * 36
    out[i + 2] = mix(out[i + 2]!, 201, skin * (.52 + shadow * .55))
  }
}

// Joint smoothing keeps narrow dark features intact while grouping similar
// pixels into broad planes. Use the model for tone and the source for pigment.
function colors(source: ImageData, painting: ImageData, options: Options, face?: Portrait) {
  const result = new ImageData(size, size)
  const p = source.data, brush = painting.data, out = result.data
  const strength = options.strength / 100, flat = options.finish === '复古平涂'
  const luma = new Float32Array(size * size)
  for (let j = 0; j < luma.length; j++) {
    const i = j * 4
    const base = (p[i]! + 2 * p[i + 1]! + p[i + 2]!) * .25
    const painted = (brush[i]! + 2 * brush[i + 1]! + brush[i + 2]!) * .25
    let blend = .64
    if (face) {
      // Use the original contrast around the pupils, including through glasses.
      const x = j % size, y = Math.floor(j / size)
      const eyeDistance = Math.min((x - face.left.x) ** 2 + (y - face.left.y) ** 2,
        (x - face.right.x) ** 2 + (y - face.right.y) ** 2)
      const mouthDistance = (x - face.mouth.x) ** 2 + (y - face.mouth.y) ** 2 * 3
      blend = .1 + .89 * clamp(Math.min(eyeDistance, mouthDistance) / (face.width * .22) ** 2)
    }
    luma[j] = mix(base, painted, strength * blend)
  }
  const taps = [-1, 1, -size, size, -2, 2, -2 * size, 2 * size, -1026, -1022, 1022, 1026]
  for (let j = 4 * size; j < luma.length - 4 * size; j++) {
    const i = j * 4
    if (!p[i + 3]) continue
    let r = p[i]!, g = p[i + 1]!, b = p[i + 2]!, l = luma[j]!, total = 1
    for (const offset of taps) {
      const k = j + offset, n = k * 4
      const weight = clamp(1 - Math.abs(luma[k]! - luma[j]!) / 46) * p[n + 3]! / 255
      r += weight * p[n]!
      g += weight * p[n + 1]!
      b += weight * p[n + 2]!
      l += weight * luma[k]!
      total += weight
    }
    r /= total
    g /= total
    b /= total
    l /= total
    const base = (r + 2 * g + b) / 4
    const chroma = Math.max(r, g, b) - Math.min(r, g, b)
    const skin = face ? clamp((r - b) / 35) * clamp((r - g) / 16) * clamp((base - 50) / 55) : 0
    const saturation = 1 + strength * (.79 - .6 * skin - .71 * clamp(chroma / 150))
    const shadow = clamp(1 - l / 170)
    const tint = clamp(1 - chroma / 80)
    const light = clamp((l - 110) / 100)
    const value = l + strength * (14 + 40 * Math.sin(l * Math.PI / 255) + skin * 14 - 26 * light ** 2)
    const level = mix(value, Math.round(value / 34) * 34, flat ? .94 : .58)
    const warm = clamp((r - b) / 70) * (1 - skin)
    const gold = clamp((g - b - (r - g) * .56) / 42)
    const coral = warm * (1 - gold) * strength
    out[i] = level + (r - base) * saturation + strength * (13 * light - 12 * tint) + coral * 28
    out[i + 1] = level + (g - base) * saturation + strength * (tint * 6 - 9 + gold * 18) - coral * 28
    out[i + 2] = level + (b - base) * saturation + strength * (46 * shadow + 19 * tint - 12 * light + skin * 9) + coral * 37
    out[i + 3] = p[i + 3]!
  }
  return result
}

export function illustrate(source: ImageData, painting: ImageData, options: Options, face?: Portrait) {
  const layer = colors(source, painting, options, face)
  if (face) portrait(layer, face, options.strength / 100)
  const data = layer.data, pixels = data.slice(), tone = new Float32Array(size * size)
  for (let j = 0; j < tone.length; j++) {
    const i = j * 4
    tone[j] = mix(255, (pixels[i]! + 2 * pixels[i + 1]! + pixels[i + 2]!) * .25, pixels[i + 3]! / 255)
  }
  const crayon = options.finish === '蜡笔绘本'
  let seed = 176
  const noise = () => ((seed = Math.imul(1664525, seed) + 1013904223 | 0) >>> 0) / 4294967296
  const ink = [48, 36, 64]
  const line = Math.round(options.structure / 34) * 4
  for (let y = 6; y < size - 6; y++) for (let x = 6; x < size - 6; x++) {
    const i = (y * size + x) * 4
    const jitter = crayon ? Math.round((noise() - .5) * .64 + Math.sin(x * .26 + y * .12) * .43) : 0
    const k = y * size + x + jitter, j = k * 4
    const a = pixels[j + 3]!
    const outside = Math.max(a, pixels[j + 3 - line]!, pixels[j + 3 + line]!, pixels[j + 3 - line * size]!, pixels[j + 3 + line * size]!)
    if (!outside) continue
    const near = (tone[k - 2]! + tone[k + 2]! + tone[k - 1024]! + tone[k + 1024]!) / 4
    const far = (tone[k - 5]! + tone[k + 5]! + tone[k - 2560]! + tone[k + 2560]!) / 4
    const edge = clamp((near * .72 + far * .28 - tone[k]! - 3) / 23) * clamp(options.structure / 91)
    const hatch = Math.sin((x + y * 1.21) * 1.61 + Math.sin(y * .11) + Math.sin(x * .16))
    const stroke = crayon ? (noise() + noise() - 1) * 17 + hatch * (10 + 7 * Math.cos(x * .07 - y * .15)) : 0
    const paper = crayon ? Math.pow(noise(), 9) * .15 : 0
    for (let c = 0; c < 3; c++) {
      const color = mix(ink[c]!, pixels[j + c]!, a / outside * (1 - edge))
      data[i + c] = mix(color, 255, paper) + stroke
    }
    data[i + 3] = outside
  }
  return layer
}
