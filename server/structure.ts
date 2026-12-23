// Thin structural edges for ControlNet. These are conditioning data, never the artwork.
export function structure(rgb: Uint8Array, width: number, height: number) {
  const size = width * height
  const gray = new Float32Array(size)
  const blur = new Float32Array(size)
  for (let i = 0; i < size; i++) {
    gray[i] = .299 * rgb[i * 3]! + .587 * rgb[i * 3 + 1]! + .114 * rgb[i * 3 + 2]!
  }
  for (const stride of [1, width]) {
    for (let i = 2 * stride; i < size - 2 * stride; i++) {
      blur[i] = (gray[i - 2 * stride]! + gray[i + 2 * stride]! +
        4 * (gray[i - stride]! + gray[i + stride]!) + 6 * gray[i]!) / 16
    }
    gray.set(blur)
  }
  const magnitude = new Float32Array(size)
  const direction = new Int32Array(size)
  for (let i = width + 1; i < size - width - 1; i++) {
    const a = gray[i + width + 1]! - gray[i - width - 1]!
    const b = gray[i - width + 1]! - gray[i + width - 1]!
    const dx = a + b + 2 * (gray[i + 1]! - gray[i - 1]!)
    const dy = a - b + 2 * (gray[i + width]! - gray[i - width]!)
    magnitude[i] = Math.hypot(dx, dy)
    direction[i] = Math.abs(dx) > 2.414 * Math.abs(dy) ? 1 :
      Math.abs(dy) > 2.414 * Math.abs(dx) ? width : dx * dy > 0 ? width + 1 : width - 1
  }
  const edges = new Uint8Array(size)
  const strong: number[] = []
  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      const i = y * width + x
      const d = direction[i]!
      const m = magnitude[i]!
      if (m < 55 || m <= magnitude[i - d]! || m < magnitude[i + d]!) continue
      if (m >= 120) strong.push(i)
      else edges[i] = 1
    }
  }
  // Retain weak contours only where they continue a strong one.
  const neighbors = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1]
  while (strong.length) {
    const i = strong.pop()!
    edges[i] = 255
    for (const d of neighbors) {
      if (edges[i + d] === 1) {
        edges[i + d] = 255
        strong.push(i + d)
      }
    }
  }
  for (let i = 0; i < size; i++) if (edges[i] === 1) edges[i] = 0
  return edges
}
