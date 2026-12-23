import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { healing, negativeFor, promptFor, type Options, type Subject } from '../src/data/healingAnime.ts'
import { prepareEngine, type Report } from './modelCache.ts'
import { describeTone, identify, isolate, PhotoError, readPhoto, side, SubjectMismatch, transparentArtwork } from './subject.ts'
import { structure } from './structure.ts'

export function messageFor(error: unknown) {
  if (error instanceof PhotoError) return error.message
  const message = error instanceof Error ? error.message : ''
  return message === 'No Vulkan adapter' ? '未检测到 Vulkan 显卡，请检查显卡驱动。'
    : message === 'Inference failed' ? '本机推理失败，请释放显存后重试。'
      : '本机引擎加载失败，请检查网络、磁盘空间和驱动后重试。'
}

function infer(exe: string, args: string[], cwd: string, report: Report, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const child = spawn(exe, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const cancel = () => { child.kill() }
    signal.addEventListener('abort', cancel, { once: true })
    child.on('error', reject)
    child.on('close', code => {
      signal.removeEventListener('abort', cancel)
      if (code === 0) resolve()
      else reject(new Error('Inference failed'))
    })
    for (const stream of [child.stdout, child.stderr]) {
      let pending = ''
      stream.setEncoding('utf8')
      stream.on('data', data => {
        const lines = (pending + data).split(/[\r\n]/)
        pending = lines.pop()!
        for (const line of lines) {
          const tick = /\|\s*(\d+)\/(\d+) -/.exec(line)
          if (tick && line.includes('#')) report(`载入权重 ${tick[1]} / ${tick[2]}`)
          else if (tick) report(`扩散采样 ${tick[1]} / ${tick[2]}`)
          else if (line.includes('vae_encode completed')) report('编码风格提示词')
          else if (line.includes('sample completed')) report('解码插画')
          else if (line.includes('sampling started')) report('加载结构引导与扩散模型')
        }
      })
    }
  })
}

export async function redraw(input: Buffer, subject: Subject, config: Options,
  report: Report, signal: AbortSignal) {
  signal.throwIfAborted()
  const photo = await readPhoto(input)
  const { exe, device, model, control, segmenter, classifier } = await prepareEngine(report, signal)
  report('IS-Net · 分离照片主体')
  const { rgb, silhouette } = await isolate(photo, segmenter, signal)
  const manual = healing.subjects[subject]
  if (!manual) report('CLIP · 识别主体')
  const label = manual || await identify(rgb, classifier)
  signal.throwIfAborted()
  const tone = describeTone(rgb, silhouette, label)
  const prompt = promptFor(label, config.finish, tone)
  const negative = negativeFor(label)
  const dir = await mkdtemp(join(tmpdir(), 'bubble-anime-'))
  try {
    const header = Buffer.from(`P6\n${side} ${side}\n255\n`)
    const edges = Buffer.alloc(rgb.length)
    structure(rgb, side, side).forEach((v, i) => edges.fill(v, i * 3, i * 3 + 3))
    await writeFile(join(dir, 'input.ppm'), Buffer.concat([header, rgb]))
    await writeFile(join(dir, 'edges.ppm'), Buffer.concat([header, edges]))
    async function paint(strength: number, guidance: number) {
      report(`启动本机扩散模型 · ${config.finish}`)
      await infer(exe, ['--backend', device, '-m', model, '--control-net', control,
        '-i', 'input.ppm', '--control-image', 'edges.ppm', '-o', 'result.png',
        '-W', String(side), '-H', String(side), '--steps', String(config.steps),
        '--strength', String(strength / 100), '--control-strength', String(guidance / 100),
        '--cfg-scale', '8', '--sampling-method', 'dpm++2m', '-s', String(randomInt(1, 2147483647)),
        '-p', prompt, '-n', negative, '--disable-image-metadata'], dir, report, signal)
      signal.throwIfAborted()
      report('IS-Net · 精修透明边缘')
      const result = await transparentArtwork(await readFile(join(dir, 'result.png')), silhouette, segmenter)
      signal.throwIfAborted()
      return result
    }
    try {
      return await paint(config.strength, config.structure)
    } catch (error) {
      if (!(error instanceof SubjectMismatch)) throw error
      report('主体变化过大，增强轮廓引导后重试一次')
      return await paint(Math.min(72, config.strength), Math.max(88, config.structure))
    }
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}
