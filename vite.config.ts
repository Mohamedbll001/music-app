import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: { target: 'safari17' },
  server: {
    fs: {
      deny: [
        '.env',
        '.env.*',
        '**/.dev.vars*',
        '**/.wrangler/**',
        '**/*.{crt,pem}',
        '**/.git/**',
        '**/client_secret*.json',
        '**/credentials*.json',
        '**/service_account*.json',
      ],
    },
    proxy: { '/api': 'http://127.0.0.1:8787' },
    port: 5173,
    strictPort: true,
  },
})
