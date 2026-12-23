import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import qrcode from 'qrcode-generator'
import { createBridge, site } from './bridge.ts'

const local = '127.0.0.1'
const admin = `http://${local}:5188`
const token = randomBytes(16).toString('hex')
const bridge = createBridge(token)
const sha256 = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
const exe = join(process.cwd(), '.tools', 'cloudflared.exe')
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')

async function installTunnel() {
  const file = await readFile(exe).catch(() => undefined)
  if (file && digest(file) === sha256) return
  console.log('正在下载 Cloudflare 隧道工具…')
  const response = await fetch('https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe',
    { signal: AbortSignal.timeout(300000) })
  if (!response.ok) throw new Error('隧道工具下载失败，请检查网络后重试。')
  const data = Buffer.from(await response.arrayBuffer())
  if (digest(data) !== sha256) throw new Error('隧道工具校验失败。')
  await mkdir('.tools', { recursive: true })
  await writeFile(exe, data)
}

function pairingPage(label: string) {
  const code = `${label}.${token}`
  const link = `${site}#/create?pair=${code}`
  const qr = qrcode(0, 'M')
  qr.addData(link)
  qr.make()
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><title>泡泡玩 · 远程重绘</title>
    <style>
    body{margin:32px auto;max-width:540px;padding:0 16px;text-align:center;font:16px/1.6 "Microsoft YaHei",sans-serif;color:#423961;background:#f5f3ff}
    h1{font-size:24px;margin:0}p{font-size:14px}svg{display:block;max-width:100%;margin:20px auto;height:auto}
    a,button,input{font:inherit;color:inherit;border:1px solid #665785;border-radius:8px;padding:9px 14px}
    input{width:100%;box-sizing:border-box;font:14px monospace;text-align:center}button,a{display:inline-block;cursor:pointer;margin:6px;background:#fff;text-decoration:none}
    a{background:#b9eed8}form button{color:#912749;font-size:14px}
    </style><h1>泡泡玩 · 远程 AI 重绘</h1><p>手机扫码配对，或把邀请链接发给可信的朋友。</p>
    ${qr.createSvgTag(5, 20)}
    <label>本次配对码<input readonly value="${code}" onclick="this.select()"></label>
    <p><a href="${link}" target="_blank" rel="noreferrer">打开线上重绘</a>
    <button onclick="navigator.clipboard.writeText(document.querySelector('a').href).then(()=>this.textContent='已复制')">复制邀请链接</button></p>
    <p>持有邀请的人可以使用这台电脑的显卡。不要公开分享二维码或配对码。照片经 Cloudflare 传输。关闭网页不会停止服务，重启服务后请重新配对。</p>
    <form method="post" action="/stop"><button>停止线上重绘</button></form></html>`
}

let page = ''
let tunnel: ReturnType<typeof spawn> | undefined
let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  tunnel?.kill()
  bridge.close()
  bridge.closeAllConnections()
  panel.close()
}

// The pairing code and shutdown action are served on a separate, never-tunnelled listener.
const panel = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'")
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  if (`http://${req.headers.host}` !== admin) return res.writeHead(403).end()
  if (req.method === 'POST' && req.url === '/stop' && req.headers.origin === admin) {
    res.end('线上重绘已停止，本次邀请已失效。')
    stop()
  } else if (req.method === 'GET' && req.url === '/') {
    res.end(page || '<meta http-equiv="refresh" content="3">正在连接 Cloudflare…')
  } else res.writeHead(404).end()
})

async function start() {
  panel.listen(5188, local)
  await once(panel, 'listening')
  console.log(`本机配对页：${admin}/`)
  await installTunnel()
  if (stopping) return
  bridge.listen(0, local)
  await once(bridge, 'listening')
  const address = bridge.address()
  if (!address || typeof address === 'string') throw new Error('无法启动重绘接口。')
  console.log('正在建立临时隧道…')
  const child = spawn(exe, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url',
    `http://${local}:${address.port}`], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
  tunnel = child
  const timeout = setTimeout(() => {
    console.error('隧道连接超时，请检查网络后重试。')
    stop(1)
  }, 90000).unref()
  child.once('error', () => { console.error('隧道工具启动失败。'); stop(1) })
  child.once('exit', () => {
    clearTimeout(timeout)
    if (!stopping) { console.error('隧道已退出，请重启线上重绘。'); stop(1) }
  })
  let label = ''
  for await (const line of createInterface({ input: child.stderr })) {
    const match = /https:\/\/([a-z0-9-]{1,63})\.trycloudflare\.com\b/.exec(line)
    if (match) label = match[1]!
    if (label && line.includes('Registered tunnel connection') && !page) {
      clearTimeout(timeout)
      page = pairingPage(label)
      console.log(`线上重绘已启动。请打开 ${admin}/ 扫码配对，按 Ctrl+C 停止。`)
      if (process.argv.includes('--open')) {
        spawn('rundll32.exe', ['url.dll,FileProtocolHandler', `${admin}/`], { windowsHide: true })
      }
    }
  }
}

process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())
process.on('SIGHUP', () => stop())
process.on('exit', () => tunnel?.kill())
start().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? `端口已占用，请检查已有的配对页 ${admin}/` : error.message)
  stop(1)
})
