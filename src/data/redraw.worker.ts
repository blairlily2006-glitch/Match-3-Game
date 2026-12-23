import { gunzipSync } from 'fflate'
import { compileModel, initialize } from './redrawInference'
import type { RedrawEvent, RedrawRequest, Resource } from './browserRedraw'

// Workers only receive small pixel buffers, never full camera files or canvases.
const receive = new Map<Resource, (bytes?: ArrayBuffer) => void>()
function unpack(resource: Resource) {
  return new Promise<ArrayBuffer | undefined>(resolve => receive.set(resource, resolve)).then(bytes => {
    if (!bytes) throw new Error(`Failed to load ${resource}`)
    const data = gunzipSync(new Uint8Array(bytes))
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.length) as ArrayBuffer
  })
}

const ready = unpack('runtime').then(initialize)
async function load(resource: Exclude<Resource, 'runtime'>) {
  const session = await Promise.all([unpack(resource), ready]).then(([bytes]) => compileModel(bytes))
    .catch(error => { console.error(error); return undefined })
  postMessage({ ready: resource, loaded: !!session } satisfies RedrawEvent)
  return session
}
const models = { u2netp: load('u2netp'), facepaint: load('facepaint'), yunet: load('yunet') }

self.onmessage = async ({ data }: MessageEvent<RedrawRequest>) => {
  if ('resource' in data) {
    receive.get(data.resource)?.(data.bytes)
    receive.delete(data.resource)
    return
  }
  const { model, pixels, width } = data
  try {
    const session = await models[model]
    if (!session) throw new Error(`Cannot initialize ${model}`)
    const segment = model === 'u2netp'
    const rgb = new Float32Array(width * width * 3)
    const mean = segment ? [.485, .456, .406] : [.5, .5, .5]
    const std = segment ? [.229, .224, .225] : [.5, .5, .5]
    let peak = segment ? 1 : 255
    if (segment) for (let i = 0; i < pixels.length; i += 4) {
      peak = Math.max(peak, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!)
    }
    for (let i = 0; i < width * width; i++) {
      const alpha = pixels[i * 4 + 3]! / 255
      for (let c = 0; c < 3; c++) {
        const value = pixels[i * 4 + c]! * alpha + 255 * (1 - alpha)
        if (model === 'yunet') rgb[i * 3 + 2 - c] = value
        else rgb[i * 3 + c] = (value / peak - mean[c]!) / std[c]!
      }
    }
    const output = session(rgb, width)
    if (!output.every(tensor => tensor.every(Number.isFinite))) throw new Error('Invalid model output')
    postMessage({ output } satisfies RedrawEvent)
  } catch (error) {
    console.error('Browser redraw failed', error)
    postMessage({ error: model } satisfies RedrawEvent)
  }
}
