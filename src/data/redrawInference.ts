import * as tf from '@tensorflow/tfjs-core'
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm'
import type { RedrawGraph, Step } from './redrawGraph'

export async function initialize(bytes: ArrayBuffer) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/wasm' }))
  try {
    tf.env().set('WASM_HAS_MULTITHREAD_SUPPORT', false)
    setWasmPaths({
      'tfjs-backend-wasm.wasm': url,
      'tfjs-backend-wasm-simd.wasm': url,
      'tfjs-backend-wasm-threaded-simd.wasm': url,
    })
    if (!await tf.setBackend('wasm')) throw new Error('WASM initialization failed')
  } finally {
    URL.revokeObjectURL(url)
  }
}

type Layer = (x: tf.Tensor4D, ...rest: tf.Tensor4D[]) => tf.Tensor4D

export function compileModel(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const end = bytes.indexOf(10)
  const { segment, steps, input, heads }: RedrawGraph = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)))
  let offset = end + 1
  function floats(length: number) {
    const start = offset
    offset += length * 4
    return new Float32Array(buffer.slice(start, offset))
  }

  function compile(step: Step): Layer {
    switch (step.op) {
      case 'Conv': {
        const [outputs, inputs, h, w] = step.shape
        const scale = floats(outputs)
        const count = outputs * inputs * h * w
        const high = new Int8Array(buffer, offset, count)
        offset += count
        const low = segment ? new Uint8Array(buffer, offset, Math.ceil(count / 2)) : undefined
        offset += low?.length ?? 0
        // Convert OIHW to HWIO once, while restoring the signed weights.
        const values = new Float32Array(count)
        let i = 0
        for (let o = 0; o < outputs; o++) for (let c = 0; c < inputs; c++) for (let k = 0; k < h * w; k++, i++) {
          const q = low ? high[i]! * 16 + ((low[i >> 1]! >> (i % 2 * 4)) & 15) : high[i]!
          values[(k * inputs + c) * outputs + o] = q * scale[o]!
        }
        const filter = tf.tensor4d(values, step.depthwise ? [h, w, outputs, 1] : [h, w, inputs, outputs])
        const bias = step.bias ? tf.tensor1d(floats(outputs)) : undefined
        if (step.depthwise) return x => {
          const conv = tf.depthwiseConv2d(x, filter, step.stride, heads ? 'same' : 'valid')
          const y = bias ? tf.add(conv, bias) as tf.Tensor4D : conv
          return step.relu ? tf.relu(y) : y
        }
        return x => tf.fused.conv2d({
          x: heads && step.stride === 2 ? tf.pad(x, [[0, 0], [1, 1], [1, 1], [0, 0]]) : x,
          filter, bias, strides: step.stride, pad: segment || (heads && step.stride === 1) ? 'same' : 'valid',
          dilations: step.dilation, activation: step.relu ? 'relu' : 'linear',
        })
      }
      case 'Normalize': {
        const scale = tf.tensor1d(floats(step.channels))
        const bias = tf.tensor1d(floats(step.channels))
        return x => {
          const { mean, variance } = tf.moments(x)
          const broadcast = (v: tf.Tensor) => tf.fill<tf.Rank.R1>([step.channels], v.dataSync()[0]!)
          const y = tf.batchNorm4d(x, broadcast(mean), broadcast(variance), bias, scale, 1e-5)
          return step.activate ? tf.leakyRelu(y, .2) : y
        }
      }
      case 'Pad': return x => tf.mirrorPad(x, [[0, 0], [step.before, step.after], [step.before, step.after], [0, 0]], 'reflect')
      case 'Resize': return x => heads ? tf.image.resizeNearestNeighbor(x, [step.size, step.size])
        : tf.image.resizeBilinear(x, [step.size, step.size], !segment, segment)
      case 'MaxPool': return x => tf.maxPool(x, 2, 2, 'same')
      case 'Concat': return (...xs) => tf.concat(xs, 3)
      case 'Add': return (x, y) => tf.add(x, y)
      case 'Tanh': return x => tf.tanh(x)
      case 'Sigmoid': return x => tf.sigmoid(x)
    }
  }

  const layers = steps.map(compile)
  if (offset !== bytes.length) throw new Error('Invalid model weights')
  const last = new Map<string, number>()
  steps.forEach((s, i) => s.inputs.forEach(key => last.set(key, i)))
  return (rgb: Float32Array, size: number) => tf.tidy(() => {
    const tensors = new Map([[input, tf.tensor4d(rgb, [1, size, size, 3])]])
    steps.forEach((step, i) => {
      const [x, ...rest] = step.inputs.map(key => tensors.get(key)!)
      const result = tf.tidy(() => layers[i]!(x!, ...rest))
      tensors.set(step.output, result)
      // Skip connections can hold large feature maps. Free each at its last consumer.
      for (const key of step.inputs) if (last.get(key) === i) {
        tensors.get(key)!.dispose()
        tensors.delete(key)
      }
    })
    return (heads ?? [steps[steps.length - 1]!.output]).map(key => tensors.get(key)!.dataSync() as Float32Array)
  })
}
