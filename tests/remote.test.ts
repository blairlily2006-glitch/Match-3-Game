import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { createBridge, site } from '../server/bridge'
import { parsePairing } from '../src/data/remote'
import { defaults } from '../src/data/healingAnime'

const token = 'a'.repeat(32)
const code = `my-test-pc.${token}`
const headers = { Origin: new URL(site).origin, Authorization: `Bearer ${token}` }
const params = new URLSearchParams({ subject: '自动识别', ...Object.fromEntries(
  Object.entries(defaults).map(([k, v]) => [k, String(v)])) })

it('only accepts a single temporary tunnel label and a session token', () => {
  expect(parsePairing(code)?.endpoint).toBe('https://my-test-pc.trycloudflare.com/healing')
  for (const text of [`http://${code}`, `foo.bar.${token}`, `user@${code}`, 'my-test-pc.secret']) {
    expect(parsePairing(text)).toBeUndefined()
  }
})

it('restricts the bridge to paired requests, serializes jobs and releases cancelled jobs', async () => {
  const paint = vi.fn(async (input: Buffer, _subject, _options, report, signal: AbortSignal) => {
    report('绘画中')
    if (input.toString() === 'wait') await once(signal, 'abort')
    return Buffer.from(input)
  })
  const server = createBridge(token, paint)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw new Error()
    const base = `http://127.0.0.1:${addr.port}/healing`
    const submit = (url: string, body: string, query = params.toString()) => fetch(`${url}?${query}`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/octet-stream' }, body,
    })
    const preflight = await fetch(base, { method: 'OPTIONS', headers: { Origin: headers.Origin } })
    expect(preflight.headers.get('access-control-allow-origin')).toBe(headers.Origin)
    expect((await fetch(base, { headers: { ...headers, Origin: 'https://other.example' } })).status).toBe(403)
    expect((await fetch(base, { headers: { Origin: headers.Origin } })).status).toBe(401)
    expect((await fetch(base, { headers })).status).toBe(200)
    expect((await fetch(`${base}/other`, { headers })).status).toBe(404)
    const a = `${base}/${randomUUID()}`, b = `${base}/${randomUUID()}`
    expect((await submit(a, 'bad', 'steps=100')).status).toBe(400)
    expect((await submit(a, 'wait')).status).toBe(202)
    expect((await submit(b, 'result')).status).toBe(202)
    expect(paint).toHaveBeenCalledTimes(1)
    expect(await (await fetch(b, { headers })).json()).toMatchObject({ status: expect.stringContaining('排队') })
    await fetch(a, { method: 'DELETE', headers })
    expect((await fetch(a, { headers })).status).toBe(404)
    expect(await (await fetch(b, { headers })).text()).toBe('result')
    expect(paint).toHaveBeenCalledTimes(2)
  } finally {
    server.close()
  }
})
