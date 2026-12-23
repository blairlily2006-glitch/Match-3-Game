import { healing, maxPhotoBytes, type Options, type Subject } from './healingAnime'
import { remoteRedraw, type Pairing } from './remote'

const endpoint = '/__local/healing'
const isLocal = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname)

export async function supportsHealing(): Promise<boolean> {
  if (!isLocal) return false
  try {
    const response = await fetch(endpoint, { redirect: 'error', mode: 'same-origin' })
    return response.ok && (await response.json()).supported === true
  } catch {
    return false
  }
}

export async function redrawPhoto(file: Blob, subject: Subject, options: Options,
  report: (status: string) => void, signal: AbortSignal, pair?: Pairing): Promise<Blob> {
  if (!file.size || file.size > maxPhotoBytes) throw new Error('照片为空或超过 25 MB。')
  const query = new URLSearchParams({ subject })
  for (const [key, value] of Object.entries(options)) query.set(key, String(value))
  if (pair) return remoteRedraw(pair, file, query, report, signal)
  if (!isLocal) throw new Error('请先连接重绘电脑。')
  const response = await fetch(`${endpoint}?${query}`, {
    method: 'POST', mode: 'same-origin', redirect: 'error', signal,
    body: file.slice(0, file.size, 'application/octet-stream'),
  }).catch(() => { throw new Error('本机引擎连接失败，请检查本地网站后重试。') })
  if (response.status === 409) throw new Error('本机显卡正在执行其他任务，请稍后重试。')
  if (!response.ok || !response.body) throw new Error('本机引擎不可用，请重新启动本地网站。')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ''
  let result: Blob | undefined
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    const lines = (buffer + value).split('\n')
    buffer = lines.pop()!
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.error) throw new Error(event.error)
      if (event.status) report(event.status)
      if (event.png) {
        const bytes = Uint8Array.from(atob(event.png), char => char.charCodeAt(0))
        result = new Blob([bytes], { type: healing.output })
      }
    }
  }
  if (!result) throw new Error('本机推理中断，请重试。')
  return result
}
