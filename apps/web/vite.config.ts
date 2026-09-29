import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API (apps/server) runs on :5174; Vite proxies /api, including the RealTime WebSocket.
// The Synth tab needs SharedArrayBuffer, which the browser only gives to cross-origin isolated pages,
// so the dev server sends the same two headers the studio server adds to the built app
// (`credentialless`, not `require-corp`, so the Edit page's Freesound previews still load).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5175,
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless' },
    proxy: { '/api': { target: 'http://127.0.0.1:5174', ws: true } },
  },
})
