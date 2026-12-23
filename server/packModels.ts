import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'
import { maskSize, paintSize } from '../src/data/redrawSizes.ts'

const require = createRequire(import.meta.url)
const { onnx }: typeof import('../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js') =
  require('../node_modules/onnxruntime-web/lib/onnxjs/ort-schema/protobuf/onnx.js')

function compactModel(bytes: Buffer, size: number, segment: boolean) {
  const model = onnx.ModelProto.decode(bytes)
  const graph = model.graph!
  graph.valueInfo = []
  graph.output = graph.output!.slice(0, 1)
  for (const value of [graph.input![0]!, graph.output[0]!]) {
    const dims = value.type!.tensorType!.shape!.dim!
    dims.splice(2, 2, { dimValue: size }, { dimValue: size })
  }
  if (segment) {
    graph.node = graph.node!.filter(n => n.opType !== 'Sigmoid' || n.output![0] === graph.output![0]!.name)
  } else {
    // FacePortrait's exported Reshape and Resize constants include channel counts.
    // Scale only the spatial axes, including the final scalar resize target.
    for (const name of ['107', '145', '227', '341', '431', '724', '811']) {
      const target = graph.initializer!.find(t => t.name === name)!
      const data = Buffer.from(target.rawData!)
      for (let i = name === '811' ? 0 : 16; i < data.length; i += 8) {
        data.writeBigInt64LE(data.readBigInt64LE(i) * BigInt(size) / 512n, i)
      }
      target.rawData = data
    }
  }

  // Store signed weights per output channel. Constant folding restores
  // float kernels once at session creation, including on opset 11 (U2-Net).
  const weights = new Set(graph.node!.filter(n => n.opType === 'Conv').map(n => n.input![1]))
  for (const tensor of [...graph.initializer!]) {
    const name = tensor.name!
    if (!weights.has(name)) continue
    const values = new Float32Array(Uint8Array.from(tensor.rawData!).buffer)
    const channels = Number(tensor.dims![0])
    const stride = values.length / channels
    const scales = new Float32Array(channels)
    const packed = segment ? new Int16Array(values.length) : new Int8Array(values.length)
    for (let c = 0; c < channels; c++) {
      const start = c * stride
      let peak = 0
      for (let i = start; i < start + stride; i++) peak = Math.max(peak, Math.abs(values[i]!))
      const scale = scales[c] = peak / (segment ? 2047 : 127) || 1
      for (let i = start; i < start + stride; i++) packed[i] = Math.round(values[i]! / scale)
    }
    tensor.name = `${name}.packed`
    tensor.dataType = segment ? onnx.TensorProto.DataType.INT16 : onnx.TensorProto.DataType.INT8
    tensor.rawData = new Uint8Array(packed.buffer)
    graph.initializer!.push({ name: `${name}.scale`, dims: [channels, 1, 1, 1],
      dataType: onnx.TensorProto.DataType.FLOAT, rawData: new Uint8Array(scales.buffer) })
    graph.node!.unshift(
      { opType: 'Cast', input: [tensor.name], output: [`${name}.float`],
        attribute: [{ name: 'to', type: onnx.AttributeProto.AttributeType.INT, i: onnx.TensorProto.DataType.FLOAT }] },
      { opType: 'Mul', input: [`${name}.float`, `${name}.scale`], output: [name] },
    )
  }
  return onnx.ModelProto.encode(model).finish()
}

export function packModels() {
  mkdirSync('models/packed', { recursive: true })
  function pack(name: string, source: string, size?: number) {
    const target = `models/packed/${name}.bin`
    const modified = Math.max(...[source, 'server/packModels.ts', 'src/data/redrawSizes.ts'].map(p => statSync(p).mtimeMs))
    if ((statSync(target, { throwIfNoEntry: false })?.mtimeMs ?? 0) > modified) return
    const bytes = readFileSync(source)
    writeFileSync(target, gzipSync(size ? compactModel(bytes, size, name === 'u2netp') : bytes, { level: 9 }))
  }
  pack('u2netp', 'models/u2netp.onnx', maskSize)
  pack('facepaint', 'models/facepaint.onnx', paintSize)
  pack('runtime', require.resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm'))
}
