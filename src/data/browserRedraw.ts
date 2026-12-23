import type { Options } from './healingAnime'
import runtime from '../../models/packed/runtime.bin?url'
import facepaint from '../../models/packed/facepaint.bin?url'
import u2netp from '../../models/packed/u2netp.bin?url'

const resources = { runtime, facepaint, u2netp }
export type Resource = keyof typeof resources
export type RedrawRequest = { id: string; file: Blob; options: Options } | { resource: Resource; bytes?: ArrayBuffer }
export type RedrawEvent = { status: string } | { png: Blob } | { error: string; fatal: boolean }
export class BrowserUnavailable extends Error {}

declare global {
  interface Window { redrawPreload?: Worker }
}

// One worker per creation page. The page awaits each image before sending the next.
export class BrowserRedraw {
  private worker?: Worker
  private downloads?: AbortController

  private start() {
    if (!window.Worker || !window.WebAssembly || !window.OffscreenCanvas || !window.createImageBitmap || !window.DecompressionStream) {
      throw new BrowserUnavailable('浏览器不支持设备端 AI，请更新浏览器或导入原图。')
    }
    if (!this.worker) {
      const worker = this.worker = window.redrawPreload ??
        new Worker(new URL('./redraw.worker.ts', import.meta.url), { type: 'module' })
      delete window.redrawPreload
      const controller = this.downloads = new AbortController()
      const timer = setTimeout(() => controller.abort(), 30000)
      const keys = Object.keys(resources) as Resource[]
      void Promise.all(keys.map(key => this.download(worker, key, controller.signal)))
        .finally(() => clearTimeout(timer))
    }
    return this.worker
  }

  private async download(worker: Worker, resource: Resource, signal: AbortSignal) {
    try {
      const response = await fetch(resources[resource], {
        signal, cache: import.meta.env.PROD ? 'force-cache' : 'default',
      })
      if (!response.ok) throw new Error(`AI resource: ${response.status}`)
      const bytes = await response.arrayBuffer()
      if (worker === this.worker) worker.postMessage({ resource, bytes } satisfies RedrawRequest, [bytes])
    } catch {
      if (worker === this.worker) worker.postMessage({ resource } satisfies RedrawRequest)
    }
  }

  warmup() {
    if (this.worker) return
    try {
      this.start().onerror = () => this.close()
    } catch {
      // Optional preloading must not block importing originals.
    }
  }

  close() {
    this.downloads?.abort()
    this.downloads = undefined
    this.worker?.terminate()
    this.worker = undefined
  }

  async run(id: string, file: Blob, options: Options, report: (status: string) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    const worker = this.start()
    let cancel: () => void
    try {
      return await new Promise<Blob>((resolve, reject) => {
        cancel = () => {
          this.close()
          reject(signal.reason)
        }
        signal.addEventListener('abort', cancel, { once: true })
        worker.onerror = () => reject(new BrowserUnavailable('AI 启动失败，请检查网络并刷新页面重试。'))
        worker.onmessage = ({ data }: MessageEvent<RedrawEvent>) => {
          if ('status' in data) report(data.status)
          else if ('png' in data) resolve(data.png)
          else reject(data.fatal ? new BrowserUnavailable(data.error) : new Error(data.error))
        }
        worker.postMessage({ id, file, options } satisfies RedrawRequest)
      })
    } catch (error) {
      if (error instanceof BrowserUnavailable) this.close()
      throw error
    } finally {
      signal.removeEventListener('abort', cancel!)
      worker.onmessage = worker.onerror = null
    }
  }
}
