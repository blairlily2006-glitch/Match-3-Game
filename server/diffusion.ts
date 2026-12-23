import type { Connect, Plugin } from 'vite'
import { setTimeout as delay } from 'node:timers/promises'
import { controls, healing, maxPhotoBytes, type Finish, type Subject } from '../src/data/healingAnime.ts'

const loopback = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1'])
const supported = process.platform === 'win32' && process.arch === 'x64' && !!process.env.LOCALAPPDATA
let current: AbortController | undefined

const handler: Connect.NextHandleFunction = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  function fail(code: number) { res.writeHead(code).end() }
  const host = req.headers.host ?? ''
  if (!loopback.has(req.socket.remoteAddress ?? '') || !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) ||
    req.headers['sec-fetch-site'] !== 'same-origin') return fail(403)
  if (req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ supported }))
    return
  }
  if (!supported || req.method !== 'POST' || req.headers.origin !== `http://${host}` ||
    req.headers['content-type'] !== 'application/octet-stream') return fail(403)
  const length = Number(req.headers['content-length'])
  if (!Number.isSafeInteger(length) || length <= 0 || length > maxPhotoBytes) return fail(413)
  const params = new URL(req.url!, 'http://localhost').searchParams
  const subject = params.get('subject') as Subject
  const finish = params.get('finish') as Finish
  const options = { finish, strength: Number(params.get('strength')), structure: Number(params.get('structure')),
    steps: Number(params.get('steps')) }
  if (!Object.hasOwn(healing.subjects, subject) || !Object.hasOwn(healing.finishes, finish) ||
    controls.some(key => {
      const { min, max } = healing.parameters[key]
      return !Number.isInteger(options[key]) || options[key] < min || options[key] > max
    })) return fail(400)

  // A cancelled native inference may need a moment to release the GPU.
  for (let i = 0; current?.signal.aborted && i < 40; i++) await delay(100)
  if (res.destroyed) return
  if (current) return fail(409)
  const controller = new AbortController()
  current = controller
  res.on('close', () => controller.abort())
  const timer = setTimeout(() => controller.abort(), 3600000)
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8')
  const send = (event: Record<string, string>) => {
    if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`)
  }
  try {
    const chunks: Buffer[] = []
    let bytes = 0
    for await (const chunk of req) {
      bytes += chunk.length
      if (bytes > length) return fail(413)
      chunks.push(chunk)
    }
    if (bytes !== length) return fail(400)
    const { redraw, messageFor } = await import('./redraw.ts')
    try {
      const png = await redraw(Buffer.concat(chunks), subject, options, status => send({ status }), controller.signal)
      send({ png: png.toString('base64') })
    } catch (error) {
      send({ error: controller.signal.aborted ? '本机任务已停止，请重试。' : messageFor(error) })
    }
  } catch {
    send({ error: '本机引擎启动失败，请检查依赖安装后重试。' })
  } finally {
    clearTimeout(timer)
    current = undefined
    if (!res.writableEnded) res.end()
  }
}

export const diffusionPlugin: Plugin = {
  name: 'local-healing',
  configureServer(server) { server.middlewares.use('/__local/healing', handler) },
  configurePreviewServer(server) { server.middlewares.use('/__local/healing', handler) },
}
