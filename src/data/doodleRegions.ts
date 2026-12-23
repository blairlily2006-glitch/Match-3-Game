import { smooth } from './sticker'

type Frame = Pick<ImageData, 'data' | 'width' | 'height'>
export type Color = [number, number, number]

// Compare hue more strictly than brightness so a shadow can stay in the same patch.
export function distance(a: Color, b: Color) {
  const r = a[0] - b[0], g = a[1] - b[1], blue = a[2] - b[2]
  return r * r + g * g + blue * blue - .19 * (r + g + blue) ** 2
}

function pixel(data: Uint8ClampedArray, i: number): Color {
  return [data[i * 4]!, data[i * 4 + 1]!, data[i * 4 + 2]!]
}

function neighbors(i: number, width: number, count: number, visit: (n: number) => void) {
  if (i % width) visit(i - 1)
  if (i % width < width - 1) visit(i + 1)
  if (i >= width) visit(i - width)
  if (i + width < count) visit(i + width)
}

export function separateSubject(frame: Frame) {
  const { data, width, height } = frame
  const count = width * height
  const mask = new Uint8Array(count)
  let visible = 0
  for (let i = 0; i < count; i++) {
    if (data[4 * i + 3]! > 60) {
      mask[i] = 1
      visible++
    }
  }
  if (!visible) throw new Error('图片完全透明，请更换照片。')
  const raw = data.slice()
  smooth(frame)
  if (visible < count * .995 || Math.min(width, height) < 5) return mask

  // Find a consensus among border colors, not a mean of sky, clothes and furniture.
  const border: number[] = []
  for (let x = 0; x < width; x++) border.push(x, count - width + x)
  for (let y = 1; y < height - 1; y++) border.push(y * width, (y + 1) * width - 1)
  const samples = border.map(i => pixel(data, i))
  let base = samples[0]!, best = 0
  for (let k = 0; k < samples.length; k += 9) {
    const candidate = samples[k]!
    let support = 0
    for (const color of samples) support += Math.max(0, 1 - distance(color, candidate) / 42 ** 2)
    if (support > best) {
      best = support
      base = candidate
    }
  }
  if (best < border.length * .24) return mask

  // Flood only from outside. Stop at abrupt transitions even within the allowed hue.
  const queue = new Int32Array(count)
  let tail = 0
  const bg = new Uint8Array(count)
  function add(i: number) {
    bg[i] = 1
    queue[tail++] = i
  }
  const chroma = Math.max(...base) - Math.min(...base)
  const strength = Math.max(...base)
  function backdrop(next: Color) {
    const dr = next[0] - base[0], dg = next[1] - base[1], db = next[2] - base[2]
    const shift = Math.max(dr, dg, db) - Math.min(dr, dg, db)
    if (shift < 25 && distance(next, base) < 46 ** 2) return true
    // A brightly colored backdrop can fade towards white or darken in shadow.
    if (chroma < 38) return false
    const peak = Math.max(...next)
    const saturation = (peak - Math.min(...next)) / chroma
    if (peak < strength * .3 || saturation < .48) return false
    const predicted = base.map(c => peak - saturation * (strength - c)) as Color
    return distance(next, predicted) < 32 ** 2 && Math.abs(peak - strength * saturation) < 135
  }
  // Similar-colored fabric or fur can be much more textured than a studio wall.
  // Measure that difference before the smoothing pass erases it.
  function texture(i: number) {
    let total = 0
    for (const step of [1, width]) {
      const start = step === 1 ? i - i % width : i % width
      const end = start + (step === 1 ? width : count)
      for (let j = Math.max(start, i - step * 3) + step; j < end && j <= i + step * 3; j += step) {
        total += Math.abs(raw[j * 4 + 1]! - raw[(j - step) * 4 + 1]!)
      }
    }
    return total
  }
  const smoothWall = strength < 205 && chroma < 55 && border.filter(i => texture(i) < 32).length > border.length * .52
  const textured = new Uint8Array(count)
  if (smoothWall) {
    for (let i = 0; i < count; i++) {
      if (texture(i) < 42) continue
      textured[i] = 1
      neighbors(i, width, count, n => { textured[n] = 1 })
    }
  }
  for (const i of border) {
    if (distance(pixel(data, i), base) < 24 ** 2 && !textured[i]) add(i)
  }
  let current = 0
  function propagate(i: number) {
    if (bg[i]) return
    const next = pixel(data, i)
    if (!backdrop(next) || textured[i]) return
    const step = i - current
    const back = current - 2 * step
    const reference = back >= 0 && back < count && bg[back] && (Math.abs(step) > 1 || Math.abs(back % width - i % width) === 3)
      ? back : current
    if (distance(next, pixel(data, current)) > 13 ** 2 || distance(next, pixel(data, reference)) > 24 ** 2) return
    add(i)
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!
    current = i
    neighbors(i, width, count, propagate)
  }
  if (tail > count * .987 || tail < count * .08) return mask

  // Keep separate objects, discarding only flecks disconnected from all of them.
  const clean = new Uint8Array(count)
  let retained = 0
  function collect(i: number) { if (!bg[i]) add(i) }
  for (let i = 0; i < count; i++) {
    if (bg[i]) continue
    tail = 0
    add(i)
    for (let j = 0; j < tail; j++) neighbors(queue[j]!, width, count, collect)
    if (tail < count * .00065) continue
    for (let j = 0; j < tail; j++) clean[queue[j]!] = 1
    retained += tail
  }
  return retained > count * .012 ? clean : mask
}

interface Bin { color: Color; weight: number; label: number; error: number }

// Weighted clustering over occupied RGB bins. Seed far-apart accents before large
// regions claim extra shades; stop early on flat pictures.
function palette(bins: Bin[], limit: number) {
  const colors: Color[] = [[0, 0, 0]]
  let seed = bins.reduce((a, b) => a.weight > b.weight ? a : b)
  while (colors.length <= limit) {
    const next = seed.color
    colors.push(next)
    let max = 0
    for (const bin of bins) {
      bin.error = Math.min(bin.error, distance(bin.color, next))
      const score = bin.error * Math.sqrt(bin.weight)
      if (bin.error > 38 ** 2 && score > max) {
        max = score
        seed = bin
      }
    }
    if (!max) break
  }
  for (let pass = 0; pass < 6; pass++) {
    const weights = new Float64Array(colors.length)
    const sums = colors.map((): Color => [0, 0, 0])
    for (const bin of bins) {
      let min = Infinity
      for (let j = 1; j < colors.length; j++) {
        const d = distance(bin.color, colors[j]!)
        if (d < min) {
          min = d
          bin.label = j
        }
      }
      const j = bin.label
      weights[j]! += bin.weight
      for (let k = 0; k < 3; k++) sums[j]![k]! += bin.color[k]! * bin.weight
    }
    for (let j = 1; j < colors.length; j++) {
      if (weights[j]) colors[j] = sums[j]!.map(v => v / weights[j]!) as Color
    }
  }
  return colors
}

function mergeFlecks(labels: Uint8Array, width: number, colors: Color[], areaScale: number) {
  const seen = new Uint8Array(labels.length)
  const queue = new Int32Array(labels.length)
  const contacts = new Uint32Array(colors.length)
  let id = 0, tail = 0
  function visit(i: number) {
    const other = labels[i]!
    if (other !== id) contacts[other]!++
    else if (!seen[i]) {
      queue[tail++] = i
      seen[i] = 1
    }
  }
  for (let i = 0; i < labels.length; i++) {
    if (seen[i] || !labels[i]) continue
    id = labels[i]!
    tail = 0
    contacts.fill(0)
    visit(i)
    for (let j = 0; j < tail; j++) neighbors(queue[j]!, width, labels.length, visit)
    let winner = 0, best = 0
    for (let j = 1; j < colors.length; j++) {
      const score = contacts[j]! / (80 + Math.sqrt(distance(colors[id]!, colors[j]!)))
      if (score > best) {
        winner = j
        best = score
      }
    }
    if (!winner) continue
    const contrast = Math.sqrt(distance(colors[winner]!, colors[id]!))
    const minArea = (contrast > 105 ? 16 : contrast > 65 ? 52 : 165) * areaScale
    if (tail < minArea) {
      for (let j = 0; j < tail; j++) labels[queue[j]!] = winner
    }
  }
}

// Recover narrow, locally contrasting marks (e.g. eyelids) lost when adjacent
// shades were merged. Require support on opposite sides, not just a single edge.
function accents(data: Uint8ClampedArray, labels: Uint8Array, width: number, scale: number, colors: Color[]) {
  const light = labels.map((_, i) => (data[4 * i]! + 2 * data[4 * i + 1]! + data[4 * i + 2]!) / 4)
  const radius = Math.round(3 + 4 * scale)
  const tones = colors.map(([r, g, b]) => (r + g * 2 + b) / 4)
  const marks = new Int8Array(labels.length)
  const steps = [radius, radius * width, (width - 1) * (radius - 1), (width + 1) * (radius - 1)]
  for (let i = width * radius; i < labels.length - width * radius; i++) {
    if (!labels[i] || i % width < radius || i % width >= width - radius) continue
    const value = light[i]!
    const lost = tones[labels[i]!]! - value
    if (lost < 21 && lost > -40) continue
    for (const step of steps) {
      if (!labels[i - step] || !labels[i + step]) continue
      const a = light[i - step]!, b = light[i + step]!
      if (lost > 0 && value < 100 && Math.min(a, b) - value > 32) marks[i] = 1
      if (lost < 0 && value > 125 && value - Math.max(a, b) > 55) marks[i] = -1
    }
  }
  const dark = colors.push([34, 28, 38]) - 1
  const pale = colors.push([255, 250, 242]) - 1
  const queue = new Int32Array(labels.length)
  let mark = 0, tail = 0
  function collect(i: number) {
    if (marks[i] !== mark) return
    marks[i] = 0
    queue[tail++] = i
  }
  for (let i = 0; i < marks.length; i++) {
    if (!marks[i]) continue
    mark = marks[i]!
    tail = 0
    collect(i)
    for (let j = 0; j < tail; j++) neighbors(queue[j]!, width, labels.length, collect)
    if (tail < 3 + 6 * scale || tail > 240 * scale + 30) continue
    for (let j = 0; j < tail; j++) labels[queue[j]!] = mark > 0 ? dark : pale
  }
}

export function colorRegions({ data, width }: Frame, mask: Uint8Array, limit: number) {
  const bins = new Map<number, Bin>()
  const keys = new Uint16Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue
    const [r, g, b] = pixel(data, i)
    const key = (r >> 3) * 1024 + (g >> 3) * 32 + (b >> 3)
    keys[i] = key
    const bin = bins.get(key)
    if (!bin) bins.set(key, { color: [r, g, b], weight: 1, label: 0, error: Infinity })
    else {
      bin.weight++
      bin.color[0] += r
      bin.color[1] += g
      bin.color[2] += b
    }
  }
  for (const bin of bins.values()) bin.color = bin.color.map(c => c / bin.weight) as Color
  const colors = palette([...bins.values()], limit)
  const labels = mask.map((v, i) => v ? bins.get(keys[i]!)!.label : 0)
  const area = mask.reduce((n, v) => n + v, 0)
  const scale = Math.max(.1, Math.min(1, area / 90000))
  mergeFlecks(labels, width, colors, scale)
  const mainColors = colors.length
  accents(data, labels, width, scale, colors)
  return { labels, colors, mainColors }
}
