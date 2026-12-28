import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const server = 'http://127.0.0.1:8080'   // npm start

export default defineConfig({
  plugins: [react()],
  base: './',
  server: { host: '127.0.0.1', port: 5180, proxy: { '/api': server, '/run': server, '/bluepixel': server } },
  test: { include: ['src/**/*.test.js'] },
})
