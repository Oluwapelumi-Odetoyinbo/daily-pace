import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Same-origin /api in dev, mirroring the production Vercel rewrite,
    // so the HttpOnly session cookie is first-party. Note the cookie is
    // Secure/__Host-, which browsers may refuse over plain http://
    // localhost; use an HTTPS dev origin if sign-in does not persist.
    proxy: {
      '/api': {
        target: 'https://api.dailypace.com.ng',
        changeOrigin: true,
      },
    },
  },
})
