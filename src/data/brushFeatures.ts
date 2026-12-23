// Local colour and contrast at three scales. Shared by training and the
// embedded brush, whose inputs are square, opaque, interleaved RGB.
export const inputs = 12
export const hidden = 20
export const weights = (inputs + 1) * hidden + (hidden + 1) * 3

export function features(rgb: Float32Array, side: number) {
  const stride = (side + 1) * 3
  const sums = new Float32Array((side + 1) * stride)
  for (let y = 0; y < side; y++) for (let i = 0; i < side * 3; i++) {
    const j = (y + 1) * stride + i + 3
    sums[j] = rgb[y * side * 3 + i]! + sums[j - 3]! + sums[j - stride]! - sums[j - stride - 3]!
  }
  return (index: number, out: Float32Array) => {
    const x = index % side, y = Math.floor(index / side)
    out.set(rgb.subarray(3 * index, 3 * index + 3))
    for (let k = 1, radius = 2; k <= 3; k++, radius *= 4) {
      const l = Math.max(0, x - radius), t = Math.max(0, y - radius)
      const r = Math.min(side, x + radius + 1), b = Math.min(side, y + radius + 1)
      for (let c = 0; c < 3; c++) {
        const mean = (sums[b * stride + r * 3 + c]! - sums[t * stride + r * 3 + c]!
          - sums[b * stride + l * 3 + c]! + sums[t * stride + l * 3 + c]!) / ((r - l) * (b - t))
        out[3 * k + c] = (out[c]! - mean) * (4 / k)
      }
    }
  }
}

export function predict(w: Float32Array, x: Float32Array, h: Float32Array, y: Float32Array) {
  let p = 0
  for (let j = 0; j < hidden; j++) {
    let sum = w[p++]!
    for (let i = 0; i < inputs; i++) sum += w[p++]! * x[i]!
    h[j] = Math.max(0, sum)
  }
  for (let c = 0; c < 3; c++) {
    let sum = w[p++]!
    for (let j = 0; j < hidden; j++) sum += w[p++]! * h[j]!
    y[c] = x[c]! + sum
  }
}
