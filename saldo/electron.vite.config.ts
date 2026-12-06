import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// Alla paket buntas (package.json har inga "dependencies"), så den paketerade appen innehåller
// ingen node_modules och inga källkartor. Bara byggd kod hamnar i app.asar.
export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()], build: { sourcemap: false } },
  preload: { plugins: [externalizeDepsPlugin()], build: { sourcemap: false } },
  renderer: {
    resolve: { alias: { '@': resolve(__dirname, 'src/renderer/src') } },
    plugins: [react()],
    build: { sourcemap: false }
  }
})
