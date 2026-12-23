import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rename, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const assets = [
  {
    name: 'vulkan.zip', title: 'Vulkan 引擎', bytes: 32809092,
    url: 'https://github.com/leejet/stable-diffusion.cpp/releases/download/master-1282-96eeca1/sd-master-96eeca1-bin-win-vulkan-x64.zip',
    hash: 'd485f1439d70c6f2d7a768e2e69206281e591fc448da7da2cca22a8b23ac1550',
  },
  {
    name: 'dream.safetensors', title: 'DreamShaper 8', bytes: 2132625894,
    url: 'https://huggingface.co/Lykon/DreamShaper/resolve/228d79cb20811466f5c5710aa91f05dabd0b8a14/DreamShaper_8_pruned.safetensors?download=true',
    hash: '879db523c30d3b9017143d56705015e15a2cb5628762c11d086fed9538abd7fd',
  },
  {
    name: 'canny.safetensors', title: 'ControlNet', bytes: 722601100,
    url: 'https://huggingface.co/comfyanonymous/ControlNet-v1-1_fp16_safetensors/resolve/ab830a51c5c573a5b85bfdbaa3ae0ab7e1baf5f7/control_v11p_sd15_canny_fp16.safetensors?download=true',
    hash: '8932b66e15aae835b3490dbf989f56c253104cee08a88bf21283762f557c9f10',
  },
  {
    name: 'isnet.onnx', title: 'IS-Net 主体分割', bytes: 178648008,
    url: 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx',
    hash: '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a',
  },
  {
    name: 'clip.onnx', title: 'CLIP 主体识别', bytes: 153695702,
    url: 'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/6b7c523703ae26e39be4b03774966f8571c7f523/onnx/model_quantized.onnx?download=true',
    hash: '0898a3facfdb27f0a041e57649b4989cfd094e4a0040d6ae75ed69917dfc7328',
  },
]

export type Report = (status: string) => void
const run = promisify(execFile)
const cache = join(process.env.LOCALAPPDATA ?? '', 'BubblePlay', 'diffusion-v1')
const verified = new Map<string, number>()
const size = (path: string) => stat(path).then(file => file.size, () => 0)

async function ensureAsset(asset: typeof assets[number], report: Report, signal: AbortSignal) {
  const path = join(cache, asset.name)
  const part = `${path}.part`
  const existing = await stat(path).catch(() => undefined)
  if (existing?.size === asset.bytes && existing.mtimeMs === verified.get(path)) return
  const source = existing ? path : part
  if (!existing && await size(part) < asset.bytes) {
    let received = await size(part)
    report(`连接下载源 · ${asset.title}`)
    const response = await fetch(asset.url, {
      signal, headers: received ? { Range: `bytes=${received}-` } : {},
    })
    if (!response.ok || !response.body) throw new Error('Download failed')
    if (response.status === 200) received = 0
    else if (!response.headers.get('content-range')?.startsWith(`bytes ${received}-`)) throw new Error('Range mismatch')
    let percent = -1
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        received += chunk.length
        if (received > asset.bytes) throw new Error('Unexpected size')
        const next = Math.floor(received * 100 / asset.bytes)
        if (next !== percent) report(`下载 ${asset.title} · ${next}%`)
        percent = next
        yield chunk
      }
    }, createWriteStream(part, { flags: received ? 'a' : 'w' }), { signal })
    if (received !== asset.bytes) throw new Error('Incomplete download')
  }
  report(`校验 ${asset.title}`)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(source, { signal })) hash.update(chunk)
  if (hash.digest('hex') !== asset.hash) {
    await rm(source)
    throw new Error('Checksum mismatch')
  }
  if (!existing) await rename(part, path)
  verified.set(path, (await stat(path)).mtimeMs)
}

let device: string | undefined
async function detectDevice(exe: string, signal: AbortSignal) {
  const { stdout } = await run(exe, ['--list-devices'], { signal, windowsHide: true })
  const adapters = [...stdout.matchAll(/^(Vulkan\d+)\s+(.+)$/gm)]
  const selected = (adapters.find(a => /NVIDIA|Radeon RX|Arc.*[AB]\d/i.test(a[2]!)) ?? adapters[0])?.[1]
  if (!selected) throw new Error('No Vulkan adapter')
  return selected
}

export async function prepareEngine(report: Report, signal: AbortSignal) {
  await mkdir(cache, { recursive: true })
  const engine = join(cache, 'sd-96eeca1')
  const exe = join(engine, 'sd-cli.exe')
  await ensureAsset(assets[0]!, report, signal)
  if (!await size(exe)) {
    report('解压本机推理引擎')
    const temp = await mkdtemp(join(cache, 'install-'))
    try {
      await run(join(process.env.SystemRoot!, 'System32', 'tar.exe'),
        ['-xf', join(cache, 'vulkan.zip'), '-C', temp], { windowsHide: true, signal })
      report('检测 Vulkan 显卡')
      const gpu = await detectDevice(join(temp, 'sd-cli.exe'), signal)
      await rename(temp, engine)
      device = gpu
    } finally {
      await rm(temp, { recursive: true, force: true, maxRetries: 3 })
    }
  } else if (!device) {
    report('检测 Vulkan 显卡')
    device = await detectDevice(exe, signal)
  }
  for (const asset of assets.slice(1)) await ensureAsset(asset, report, signal)
  return { exe, device, model: join(cache, assets[1]!.name), control: join(cache, assets[2]!.name),
    segmenter: join(cache, 'isnet.onnx'), classifier: join(cache, 'clip.onnx') }
}
