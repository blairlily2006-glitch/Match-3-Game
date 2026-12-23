import type { Options } from './healingAnime'

export type RedrawRequest = { file: Blob; options: Options }
export type RedrawEvent = { status: string } | { png: Blob } | { error: string; fatal: boolean }
export class BrowserUnavailable extends Error {}

// One worker per creation page. The page awaits each image before sending the next.
export class BrowserRedraw {
  private worker?: Worker

  private start() {
    if (!window.Worker || !window.WebAssembly || !window.OffscreenCanvas || !window.createImageBitmap || !window.DecompressionStream) {
      throw new BrowserUnavailable('浏览器不支持设备端 AI，请更新浏览器或导入原图。')
    }
    return this.worker ??= new Worker(new URL('./redraw.worker.ts', import.meta.url), { type: 'module' })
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
    this.worker?.terminate()
    this.worker = undefined
  }

  async run(file: Blob, options: Options, report: (status: string) => void, signal: AbortSignal) {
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
        worker.postMessage({ file, options } satisfies RedrawRequest)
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
