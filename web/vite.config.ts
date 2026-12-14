import { cpSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

for (const dir of ['wasm', 'standard_fonts', 'cmaps']) {
  cpSync('node_modules/pdfjs-dist/' + dir, 'public/pdf/' + dir, { recursive: true })
}

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2022' },
})
