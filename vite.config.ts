import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In dev, the Inkwell API server runs separately (npm run dev:server) on 4747.
export default defineConfig({
  root: 'src/client',
  plugins: [react()],
  server: {
    port: 5173,
    // Trailing slash matters: '/api' alone would also capture the client's own /api.ts module.
    proxy: { '/api/': 'http://localhost:4747' },
  },
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    // Served from localhost, so bundle size barely matters.
    chunkSizeWarningLimit: 2000,
  },
})
