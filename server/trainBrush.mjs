// Offline only: node server/trainBrush.mjs. Distill local shading, not
// silhouettes or facial features. Never read uploads or the photo library.
import { writeFile } from 'node:fs/promises'
import ort from 'onnxruntime-node'
import sharp from 'sharp'
import { features, predict, inputs, hidden, weights } from '../src/data/brushFeatures.ts'

let seed = 157
const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 | 0) >>> 0) / 4294967296
const teacher = await ort.InferenceSession.create('models/facepaint.onnx', { intraOpNumThreads: 4 })
const samples = []
const side = 512, n = side * side
for (const name of ['cards', 'heart', 'orbit', 'star', 'sky', 'valley', 'souvenirs', 'momo', 'pad', 'bloom']) {
  const pixels = await sharp(`public/${name}.webp`).resize(side, side).flatten({ background: '#fff' }).raw().toBuffer()
  const rgb = Float32Array.from(pixels, v => v / 127.5 - 1)
  const planar = Float32Array.from(rgb, (_, i) => rgb[(i % n) * 3 + Math.floor(i / n)])
  const result = await teacher.run({ input_image: new ort.Tensor('float32', planar, [1, 3, side, side]) })
  const target = result.output_image.data
  const sample = features(rgb, side)
  for (let i = 0; i < 24000; i++) {
    const index = Math.floor(random() * n)
    const x = new Float32Array(inputs)
    sample(index, x)
    samples.push({ x, target: [target[index], target[index + n], target[index + 2 * n]] })
  }
}
await teacher.release()
const w = Float32Array.from({ length: weights }, () => (random() - .5) * .36)
const h = new Float32Array(hidden), y = new Float32Array(3)
const g = new Float32Array(weights), m = g.slice(), v = g.slice(), dh = h.slice()
for (let step = 1; step <= 7000; step++) {
  g.fill(0)
  let error = 0
  for (let item = 0; item < 128; item++) {
    const { x, target } = samples[Math.floor(random() * samples.length)]
    predict(w, x, h, y)
    let p = (inputs + 1) * hidden
    dh.fill(0)
    for (let c = 0; c < 3; c++) {
      const loss = y[c] - target[c]
      error += Math.abs(loss)
      const d = Math.max(-.25, Math.min(.25, loss))
      g[p++] += d
      for (let j = 0; j < hidden; j++) {
        dh[j] += d * w[p]
        g[p++] += d * h[j]
      }
    }
    for (let j = 0; j < hidden; j++) if (h[j] > 0) {
      let offset = j * (inputs + 1)
      g[offset++] += dh[j]
      for (let i = 0; i < inputs; i++) g[offset++] += dh[j] * x[i]
    }
  }
  for (let i = 0; i < weights; i++) {
    m[i] = .9 * m[i] + .1 * g[i]
    v[i] = .999 * v[i] + .001 * g[i] * g[i]
    w[i] -= .003 * (1 - step / 8000) * m[i] / (Math.sqrt(v[i]) + 1e-7)
  }
  if (!(step % 1000)) console.log(step, 'mean absolute error', error / 384)
}
await writeFile('src/data/brushWeights.json', JSON.stringify(Array.from(w, x => +x.toFixed(6))) + '\n')
