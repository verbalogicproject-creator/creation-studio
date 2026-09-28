import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API (apps/server) runs on :5174; Vite proxies /api, including the RealTime WebSocket.
export default defineConfig({
  plugins: [react()],
  server: { port: 5175, proxy: { '/api': { target: 'http://127.0.0.1:5174', ws: true } } },
})
