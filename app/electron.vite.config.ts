import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } } }
  },
  preload: {
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } } }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: { alias: { '@assets': resolve(__dirname, '../assets') } },
    server: { fs: { allow: [resolve(__dirname, '..')] } },
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html'), chat: resolve(__dirname, 'src/renderer/chat.html'), settings: resolve(__dirname, 'src/renderer/settings.html'), guide: resolve(__dirname, 'src/renderer/guide.html') } } }
  }
})
