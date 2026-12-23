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
    const urls = ['runtime', 'u2netp', 'facepaint'].map(name =>
      files.find(path => path.startsWith(`assets/${name}-`) && path.endsWith('.bin')))
    if (!worker || urls.some(url => !url)) throw new Error('Missing AI assets')
    // Start the downloads alongside the app bundle on direct creation links.
    return [{
      tag: 'script', injectTo: 'head-prepend',
      children: `if (location.hash === '#/create' && navigator.onLine && window.Worker && window.OffscreenCanvas && window.DecompressionStream) {
        try {
          const worker = window.redrawPreload = new Worker(${JSON.stringify(worker)}, {type:'module'})
          worker.onerror = () => { worker.terminate(); delete window.redrawPreload }
        } catch {}
        for (const href of ${JSON.stringify(urls)}) {
          const link = document.createElement('link')
          Object.assign(link, {rel:'preload', as:'fetch', crossOrigin:'anonymous', href})
          document.head.append(link)
        }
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
