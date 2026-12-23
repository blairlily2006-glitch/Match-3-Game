export function parsePairing(code: string) {
  const match = /^([a-z0-9-]{1,63})\.([a-f0-9]{32})$/.exec(code.trim())
  if (!match) return
  return { endpoint: `https://${match[1]}.trycloudflare.com/healing`, token: match[2]! }
}
export type Pairing = NonNullable<ReturnType<typeof parsePairing>>
export class RemoteUnavailable extends Error {}

// Never persist a pairing in browser storage or the router's history.
export const connection: { invite: string; paired?: Pairing } = { invite: '' }
export function takeInvite() {
  const prefix = '#/create?pair='
  if (location.hash.startsWith(prefix)) {
    connection.invite = location.hash.slice(prefix.length)
    history.replaceState(null, '', '#/create')
  }
}

async function request(pair: Pairing, suffix: string, signal: AbortSignal, method = 'GET', body?: Blob) {
  const response = await fetch(pair.endpoint + suffix, {
    method, body, signal, redirect: 'error', credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { Authorization: `Bearer ${pair.token}` },
  }).catch(() => { throw new RemoteUnavailable('无法连接重绘电脑，请检查网络和配对码。') })
  if (response.status === 401) throw new RemoteUnavailable('配对码已失效，请重新配对。')
  if (response.status === 429) throw new RemoteUnavailable('重绘队列已满，请稍后重试。')
  if (!response.ok) throw new RemoteUnavailable('远程任务不可用，请检查电脑是否在线。')
  return response
}

export async function connect(code: string) {
  const pair = parsePairing(code)
  if (!pair) throw new Error('配对码格式不正确，请核对电脑上的配对码。')
  const result = await request(pair, '', AbortSignal.timeout(15000))
  if ((await result.json()).supported !== true) throw new Error('远程引擎暂时不可用。')
  return pair
}

export async function remoteRedraw(pair: Pairing, file: Blob, query: URLSearchParams,
  report: (status: string) => void, signal: AbortSignal) {
  const path = `/${crypto.randomUUID()}`
  try {
    report('正在上传照片')
    await request(pair, `${path}?${query}`, AbortSignal.any([signal, AbortSignal.timeout(120000)]), 'POST',
      file.slice(0, file.size, 'application/octet-stream'))
    while (true) {
      signal.throwIfAborted()
      const response = await request(pair, path, AbortSignal.any([signal, AbortSignal.timeout(30000)]))
      if (response.headers.get('Content-Type') === 'image/png') return await response.blob()
      const event = await response.json()
      if (event.error) throw new Error(event.error)
      report(event.status)
      await new Promise(resolve => setTimeout(resolve, 1100))
    }
  } finally {
    void request(pair, path, AbortSignal.timeout(10000), 'DELETE').catch(() => {})
  }
}
