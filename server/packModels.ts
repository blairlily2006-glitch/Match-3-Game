import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import { faceSize, maskSize, paintSize } from '../src/data/redrawSizes.ts'
import type { RedrawGraph, Step } from '../src/data/redrawGraph.ts'

const require = createRequire(import.meta.url)
const { onnx }: typeof import('../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js') =
  require('../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js')

function packKernel(data: Buffer, channels: number, segment: boolean) {
  const values = new Float32Array(data.buffer, data.byteOffset, data.length / 4)
  const stride = values.length / channels
  const scales = new Float32Array(channels)
  // Keep the low nibbles separate so gzip can still compress the high bytes.
  const high = Buffer.alloc(values.length)
  const low = Buffer.alloc(segment ? Math.ceil(values.length / 2) : 0)
  for (let c = 0; c < channels; c++) {
    const start = c * stride
    let peak = 0
    for (let i = start; i < start + stride; i++) peak = Math.max(peak, Math.abs(values[i]!))
    const scale = scales[c] = peak / (segment ? 2047 : 127) || 1
    for (let i = start; i < start + stride; i++) {
      const q = Math.round(values[i]! / scale)
      high[i] = segment ? q >> 4 : q
      if (segment) low[i >> 1] = low[i >> 1]! | ((q & 15) << ((i & 1) * 4))
    }
  }
  return [Buffer.from(scales.buffer), high, low]
}

// Compile the fixed ONNX exports at build time. Shape-only subgraphs
// become constants and the browser never needs a protobuf or ONNX interpreter.
function compactModel(bytes: Buffer, name: string) {
  const segment = name === 'u2netp', detect = name === 'yunet'
  const graph = onnx.ModelProto.decode(bytes).graph!
  const nodes = graph.node!
  const tensors = new Map(graph.initializer!.map(t => [t.name!, t]))
  const raw = (key: string) => Buffer.from(tensors.get(key)!.rawData!)
  const input = graph.input![0]!.name!
  const sizes = new Map([[input, detect ? faceSize : segment ? maskSize : paintSize]])
  const heads: string[] | undefined = detect ? [] : undefined
  const steps: Step[] = []
  const weights: Buffer[] = []
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!
    const attr = (name: string) => node.attribute!.find(a => a.name === name)!
    const op = node.opType
    const inputs = node.input!
    const x = inputs[0]!
    let output = node.output![0]!
    let size = sizes.get(x)!
    if (op === 'Conv') {
      const key = inputs[1]!
      const shape = tensors.get(key)!.dims!.map(Number) as [number, number, number, number]
      weights.push(...packKernel(raw(key), shape[0], segment))
      if (inputs[2]) weights.push(raw(inputs[2]))
      const stride = Number(attr('strides').ints![0])
      const dilation = Number(attr('dilations').ints![0])
      const depthwise = Number(attr('group').i) > 1
      const relu = nodes[i + 1]?.opType === 'Relu'
      if (relu) output = nodes[++i]!.output![0]!
      steps.push({ op, inputs: [x], output, shape, stride, dilation, depthwise, relu, bias: !!inputs[2] })
      size /= stride
    } else if (detect && op === 'Transpose') {
      // YuNet's final transpose/reshape only flattens HWC. Apply the two
      // confidence sigmoids during decoding, keeping the native NHWC heads.
      heads!.push(x)
      continue
    } else if (detect && (op === 'Reshape' || op === 'Sigmoid')) continue
    else if (op === 'Reshape' && !segment) {
      // FacePortrait flattens the whole image to [1,1,-1] for normalization.
      // Fuse the restore-shape, channel scale, offset and optional activation.
      const start = i
      const norm = nodes[++i]!
      if (nodes[i + 1]!.opType === 'Shape') i++
      const restore = nodes[++i]!, mul = nodes[++i]!, add = nodes[++i]!
      if (norm.opType !== 'InstanceNormalization' || restore.opType !== 'Reshape' ||
          mul.opType !== 'Mul' || add.opType !== 'Add') throw new Error(`Unexpected normalization at ${start}`)
      const scale = raw(mul.input![1]!)
      weights.push(scale, raw(add.input![1]!))
      const activate = nodes[i + 1]?.opType === 'LeakyRelu'
      output = activate ? nodes[++i]!.output![0]! : add.output![0]!
      steps.push({ op: 'Normalize', inputs: [x], output, channels: scale.length / 4, activate })
    } else if (op === 'Pad') {
      const pads = raw(inputs[1]!)
      steps.push({ op, inputs: [x], output, before: pads.readInt32LE(16), after: pads.readInt32LE(48) })
    } else if (op === 'Resize') {
      // U2-NetP takes H,W from the first Shape in each resize subgraph.
      const target = nodes[i - 18]!
      if (segment && target.opType !== 'Shape') throw new Error(`Unexpected Resize at ${i}`)
      size = segment ? sizes.get(target.input![0]!)! : size * 2
      steps.push({ op, inputs: [x], output, size })
    } else if (op === 'MaxPool' || op === 'Add' || op === 'Tanh' || op === 'Sigmoid' ||
      (op === 'Concat' && Number(attr('axis').i) === 1)) {
      if (op === 'MaxPool') size = Math.ceil(size / 2)
      steps.push({ op, inputs, output })
    } else continue
    if (!size || steps.at(-1)!.inputs.some(key => !sizes.has(key))) throw new Error(`Missing input for ${output}`)
    sizes.set(output, size)
    if (output === graph.output![0]!.name) break
  }
  if (heads ? heads.length !== 12 : steps.at(-1)?.output !== graph.output![0]!.name) throw new Error('Missing model output')
  const header = Buffer.from(JSON.stringify({ input, segment, steps, heads } satisfies RedrawGraph) + '\n')
  return Buffer.concat([header, ...weights])
}

export function packModels() {
  mkdirSync('models/packed', { recursive: true })
  function pack(name: string, source: string) {
    const target = `models/packed/${name}.bin`
    const modified = Math.max(...[source, 'server/packModels.ts', 'src/data/redrawSizes.ts'].map(p => statSync(p).mtimeMs))
    if ((statSync(target, { throwIfNoEntry: false })?.mtimeMs ?? 0) > modified) return
    const bytes = readFileSync(source)
    writeFileSync(target, gzipSync(source.endsWith('.wasm') ? bytes : compactModel(bytes, name), { level: 9 }))
  }
  pack('u2netp', 'models/u2netp.onnx')
  pack('facepaint', 'models/facepaint.onnx')
  pack('yunet', 'models/yunet.onnx')
  pack('runtime', require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm-simd.wasm'))
  pack('scalar', require.resolve('@tensorflow/tfjs-backend-wasm/dist/tfjs-backend-wasm.wasm'))
}
