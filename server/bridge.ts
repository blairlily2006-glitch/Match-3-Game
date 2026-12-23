import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { maxPhotoBytes, readSettings } from '../src/data/healingAnime.ts'
import { messageFor, redraw } from './redraw.ts'

export const site = 'https://blairlily2006-glitch.github.io/Match-3-Game/'
const origin = new URL(site).origin

type Job = {
  controller: AbortController
  expires: number
  status: string
  error?: string
  png?: Buffer
}

export function createBridge(token: string, paint = redraw) {
  const auth = Buffer.from(`Bearer ${token}`)
  const jobs = new Map<string, Job>()
  let tail = Promise.resolve()
  function remove(id: string) {
    jobs.get(id)?.controller.abort()
    jobs.delete(id)
  }

  const server = createServer({ requestTimeout: 90000 }, async (req, res) => {
    const end = (code: number) => { res.writeHead(code).end() }
    const json = (value: object) => {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(value))
    }
    res.setHeader('Cache-Control', 'private, no-store')
    if (req.headers.origin !== origin) return end(403)
    const [path, query] = req.url!.split('?')
    const route = /^\/healing(?:\/([a-f0-9-]{36}))?$/.exec(path!)
    if (!route) return end(404)
    res.setHeader('Access-Control-Allow-Origin', origin)
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE')
      res.setHeader('Access-Control-Max-Age', '600')
      return end(204)
    }
    const supplied = Buffer.from(req.headers.authorization ?? '')
    if (supplied.length !== auth.length || !timingSafeEqual(supplied, auth)) return end(401)
    const id = route[1]
    if (!id) return req.method === 'GET' ? json({ supported: true }) : end(405)
    if (req.method === 'DELETE') {
      remove(id)
      return end(204)
    }
    if (req.method === 'GET') {
      const job = jobs.get(id)
      if (!job) return end(404)
      if (job.png) {
        res.writeHead(200, { 'Content-Type': 'image/png' }).end(job.png)
        return
      }
      if (!job.error) job.expires = Date.now() + 90000
      return json({ status: job.status, error: job.error })
    }
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/octet-stream') return end(405)
    if (jobs.has(id) || jobs.size >= 4) return end(429)
    const settings = readSettings(new URLSearchParams(query))
    if (!settings) return end(400)
    const length = Number(req.headers['content-length'])
    if (!Number.isSafeInteger(length) || length < 1 || length > maxPhotoBytes) return end(413)

    const job: Job = { controller: new AbortController(), expires: Date.now() + 90000, status: '显卡排队中' }
    jobs.set(id, job)
    const chunks: Buffer[] = []
    try {
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > length) throw new Error()
        chunks.push(chunk)
      }
      if (bytes !== length) throw new Error()
    } catch {
      if (jobs.get(id) === job) remove(id)
      return end(400)
    }
    if (job.controller.signal.aborted) return end(408)
    end(202)
    // Polling keeps long GPU runs independent of the tunnel's HTTP request timeout.
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(3600000)])
    signal.addEventListener('abort', () => { chunks.length = 0 }, { once: true })
    tail = tail.then(async () => {
      try {
        signal.throwIfAborted()
        const input = Buffer.concat(chunks)
        chunks.length = 0
        job.png = await paint(input, settings.subject, settings.options, status => { job.status = status }, signal)
      } catch (error) {
        job.error = signal.aborted ? '任务已停止，请重试。' : messageFor(error)
      } finally {
        job.expires = Date.now() + 90000
      }
    })
  })
  const cleanup = setInterval(() => {
    for (const [id, job] of jobs) if (job.expires <= Date.now()) remove(id)
  }, 5000).unref()
  server.on('close', () => {
    clearInterval(cleanup)
    for (const id of jobs.keys()) remove(id)
  })
  return server
}
