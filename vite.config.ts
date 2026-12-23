import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { diffusionPlugin } from './server/diffusion.ts'
import { packModels } from './server/packModels.ts'
import { simdProbe } from './src/data/redrawSizes.ts'

const redraw: Plugin = {
  name: 'pack-redraw',
  buildStart: packModels,
  transformIndexHtml(_, { bundle }) {
    if (!bundle) return
    const files = Object.keys(bundle)
    const worker = files.find(path => /^assets\/redraw\.worker-.*\.js$/.test(path))
    const urls = Object.fromEntries(['runtime', 'scalar', 'u2netp', 'yunet', 'facepaint'].map(name =>
      [name, files.find(path => path.startsWith(`assets/${name}-`) && path.endsWith('.bin'))]))
    if (!worker || Object.values(urls).some(url => !url)) throw new Error('Missing AI assets')
    // Share actual fetches with BrowserRedraw: WebKit can fetch link preloads twice.
    return [{
      tag: 'script', injectTo: 'head-prepend',
      children: `if (location.hash === '#/create' && navigator.onLine && window.Worker && window.WebAssembly) {
        try {
          const worker = window.redrawPreload = new Worker(${JSON.stringify(worker)}, {type:'module'})
          worker.onerror = () => { worker.terminate(); delete window.redrawPreload }
          const urls = ${JSON.stringify(urls)}
          if (!WebAssembly.validate(new Uint8Array(${JSON.stringify(simdProbe)}))) urls.runtime = urls.scalar
          delete urls.scalar
          window.redrawDownloads = {}
          for (const [key, url] of Object.entries(urls)) {
            const controller = new AbortController()
            const response = fetch(url, {signal:controller.signal, cache:'force-cache'}).catch(() => undefined)
            window.redrawDownloads[key] = {controller, response}
          }
        } catch {}
      }`,
    }]
  },
}

export default defineConfig({
  build: { target: 'es2020' },
  plugins: [diffusionPlugin, react(), tailwindcss(), redraw],
  optimizeDeps: { include: ['@tensorflow/tfjs-core', '@tensorflow/tfjs-backend-wasm'] },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tools/**'] } },
  test: { include: ['tests/**/*.test.ts'] },
})
