import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { diffusionPlugin } from './server/diffusion.ts'
import { packModels } from './server/packModels.ts'

const redraw: Plugin = {
  name: 'pack-redraw',
  buildStart: packModels,
  transformIndexHtml(_, { bundle }) {
    if (!bundle) return
    const files = Object.keys(bundle)
    const worker = files.find(path => /^assets\/redraw\.worker-.*\.js$/.test(path))
    if (!worker) throw new Error('Missing AI worker')
    // BrowserRedraw owns model fetches: WebKit may download link preloads twice.
    return [{
      tag: 'script', injectTo: 'head-prepend',
      children: `if (location.hash === '#/create' && navigator.onLine && window.Worker && window.WebAssembly) {
        try {
          const worker = window.redrawPreload = new Worker(${JSON.stringify(worker)}, {type:'module'})
          worker.onerror = () => { worker.terminate(); delete window.redrawPreload }
        } catch {}
      }`,
    }]
  },
}

export default defineConfig({
  plugins: [diffusionPlugin, react(), tailwindcss(), redraw],
  optimizeDeps: { include: ['@tensorflow/tfjs-core', '@tensorflow/tfjs-backend-wasm'] },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tools/**'] } },
  test: { include: ['tests/**/*.test.ts'] },
})
