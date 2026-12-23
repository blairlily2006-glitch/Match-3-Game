import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { diffusionPlugin } from './server/diffusion.ts'
import { packModels } from './server/packModels.ts'

export default defineConfig({
  plugins: [diffusionPlugin, react(), tailwindcss(), { name: 'pack-redraw', buildStart: packModels }],
  optimizeDeps: { include: ['onnxruntime-web/wasm'] },
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tools/**'] } },
  test: { include: ['tests/**/*.test.ts'] },
})
