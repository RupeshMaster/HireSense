import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/setupTests.js',
    // Keeps a developer's local .env from changing the URL the tests expect.
    env: { VITE_API_URL: '' },
  },
})
