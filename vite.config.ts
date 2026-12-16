import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { Agent } from 'node:https'
import * as tls from 'node:tls'
import { defineConfig } from 'vite'

// Let the local proxy use the same trusted roots as the system browser.
const systemRoots = tls.getCACertificates?.('system') ?? []
const agent = systemRoots.length
  ? new Agent({ ca: [...(tls.getCACertificates?.('default') ?? tls.rootCertificates), ...systemRoots] })
  : undefined

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '^/api(?:/|$)': {
        target: 'https://daily-pace-backend-production.up.railway.app',
        changeOrigin: true,
        agent,
      },
    },
  },
})
