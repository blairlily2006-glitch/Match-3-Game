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
    const urls = Object.keys(bundle).filter(path => /^assets\/(runtime|facepaint|u2netp)-.*\.bin$/.test(path))
    // Start the downloads alongside the app bundle on direct creation links.
    return [{
      tag: 'script', injectTo: 'head-prepend',
      children: `if (location.hash === '#/create' && navigator.onLine && window.OffscreenCanvas && window.DecompressionStream) {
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
