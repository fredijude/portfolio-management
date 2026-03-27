import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/upload': 'http://localhost:8000',
      '/portfolio': 'http://localhost:8000',
      '/suggestions': 'http://localhost:8000',
      '/analytics': 'http://localhost:8000',
    },
  },
})
