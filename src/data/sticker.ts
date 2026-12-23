type Frame = Pick<ImageData, 'width' | 'height' | 'data'>

function difference(data: Uint8ClampedArray, a: number, b: number) {
  return Math.max(
    Math.abs(data[a]! - data[b]!),
    Math.abs(data[a + 1]! - data[b + 1]!),
    Math.abs(data[a + 2]! - data[b + 2]!),
  )
}

// A separable, range-weighted blur softens texture without mixing across strong edges.
export function smooth({ data, width, height }: Frame) {
  const weights = Float32Array.from({ length: 256 }, (_, d) => Math.exp(-d * d / 1500))
  const copy = new Uint8ClampedArray(data.length)
  for (const step of [1, width]) {
    copy.set(data)
    const length = step === 1 ? width : height
    for (let i = 0; i < width * height; i++) {
      const p = i * 4
      if (!copy[p + 3]) continue
      const position = step === 1 ? i % width : Math.floor(i / width)
      let red = 0, green = 0, blue = 0, sum = 0
      for (let d = Math.max(-4, -position); d <= Math.min(4, length - position - 1); d++) {
        const q = p + d * step * 4
        const weight = weights[difference(copy, p, q)]! * (5 - Math.abs(d)) * copy[q + 3]!
        red += copy[q]! * weight
        green += copy[q + 1]! * weight
        blue += copy[q + 2]! * weight
        sum += weight
      }
      data[p] = red / sum
      data[p + 1] = green / sum
      data[p + 2] = blue / sum
    }
  }
}

function median(values: number[]) {
  values.sort((a, b) => a - b)
  return values[Math.floor(values.length / 2)]!
}

function backgroundMask({ data, width, height }: Frame) {
  if (width < 3 || height < 3) return
  const border: number[] = [], horizontal: number[] = [], vertical: number[] = []
  function brightness(i: number) {
    const p = i * 4
    return (data[p]! + 2 * data[p + 1]! + data[p + 2]!) / 4
  }
  for (let x = 0; x < width; x++) {
    const bottom = (height - 1) * width + x
    border.push(x, bottom)
    vertical.push(brightness(bottom) - brightness(x))
  }
  for (let y = 1; y < height - 1; y++) {
    const left = y * width, right = left + width - 1
    border.push(left, right)
    horizontal.push(brightness(right) - brightness(left))
  }

  // Estimate a lighting gradient from opposite borders, only for background detection.
  const dx = median(horizontal) / (width - 1)
  const dy = median(vertical) / (height - 1)
  const lighting = (i: number) => (i % width) * dx + Math.floor(i / width) * dy
  const channelMedian = (channel: number) => median(border.map(i => data[i * 4 + channel]! - lighting(i)))
  const red = channelMedian(0), green = channelMedian(1), blue = channelMedian(2)

  function colorDistance(i: number) {
    const p = i * 4
    const light = lighting(i)
    return Math.max(
      Math.abs(data[p]! - light - red),
      Math.abs(data[p + 1]! - light - green),
      Math.abs(data[p + 2]! - light - blue),
    )
  }
  const distances = border.map(colorDistance).sort((a, b) => a - b)
  const spread = distances[Math.floor(distances.length * .65)]!
  if (spread > 38) return
  const tolerance = Math.max(16, spread * 1.25 + 9)
  const size = width * height
  const mask = new Uint8Array(size)
  const queue = new Int32Array(size)
  let tail = 0

  // Label 1 is reachable background, 2 is a foreground component. A color match
  // enclosed by the subject cannot be reached in the first pass.
  function visit(i: number, label: number) {
    if (mask[i] || (label === 1 && colorDistance(i) > tolerance)) return
    mask[i] = label
    queue[tail++] = i
  }
  function flood(label: number) {
    for (let head = 0; head < tail; head++) {
      const i = queue[head]!
      if (i % width > 0) visit(i - 1, label)
      if (i % width < width - 1) visit(i + 1, label)
      if (i >= width) visit(i - width, label)
      if (i + width < size) visit(i + width, label)
    }
  }
  for (const i of border) visit(i, 1)
  flood(1)
  const remaining = size - tail
  if (remaining < size * .015 || remaining > size * .9) return

  let retained = 0, largest = 0
  for (let i = 0; i < size; i++) {
    if (mask[i]) continue
    tail = 0
    visit(i, 2)
    flood(2)
    if (tail < size * .001) {
      for (let j = 0; j < tail; j++) mask[queue[j]!] = 1
    } else {
      retained += tail
      largest = Math.max(largest, tail)
    }
  }
  if (largest < size * .012 || retained < remaining * .7) return
  return mask
}

export function cutout(frame: Frame) {
  const { data, width, height } = frame
  // Keep existing alpha, including translucent edges and detached pieces of PNGs.
  let transparent = 0
  for (let p = 3; p < data.length; p += 4) {
    if (data[p]! < 250 && ++transparent >= width * height * .005) return
  }
  const mask = backgroundMask(frame)
  const radius = Math.min(width, height) * .15
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x
    const alpha = i * 4 + 3
    if (!mask) {
      // An uncertain cutout is worse than a complete, rounded photo.
      const dx = Math.max(0, radius - Math.min(x + .5, width - x - .5))
      const dy = Math.max(0, radius - Math.min(y + .5, height - y - .5))
      if (dx && dy) data[alpha] = Math.min(data[alpha]!, (radius + .5 - Math.hypot(dx, dy)) * 255)
    } else if (x && y && x < width - 1 && y < height - 1) {
      let coverage = 0
      for (let row = i - width; row <= i + width; row += width) {
        coverage += mask[row - 1]! + mask[row]! + mask[row + 1]! - 3
      }
      data[alpha] = Math.min(data[alpha]!, (coverage - 2) * 51)
    } else if (mask[i] === 1) {
      data[alpha] = 0
    }
  }
}

function tone(channel: number, gray: number, ink: number, tint: number) {
  const vibrant = gray + (channel - gray) * 1.15
  const shade = vibrant * .4 + Math.round(vibrant / 26) * 26 * .6
  return (shade * .9 + 21) * (1 - ink) + tint * ink
}

/** Mutates a bounded working frame, returning the visible part in source coordinates. */
export function stylizePixels(frame: Frame) {
  const { data, width, height } = frame
  smooth(frame)
  cutout(frame)
  const source = data.slice()
  let left = width, top = height, right = -1, bottom = -1
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const p = (y * width + x) * 4
    if (source[p + 3]! < 8) continue
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
    let ink = 0
    if (x > 1 && y > 1 && x < width - 2 && y < height - 2) {
      const edge = Math.max(difference(source, p - 8, p + 8), difference(source, p - width * 8, p + width * 8))
      ink = Math.min(.62, Math.max(0, (edge - 38) / 180))
    }
    const gray = source[p]! * .299 + source[p + 1]! * .587 + source[p + 2]! * .114
    data[p] = tone(source[p]!, gray, ink, 72)
    data[p + 1] = tone(source[p + 1]!, gray, ink, 43)
    data[p + 2] = tone(source[p + 2]!, gray, ink, 59)
  }
  if (right < 0) throw new Error('图片完全透明，请更换照片。')
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 }
}
