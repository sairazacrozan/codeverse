import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  optimizeDeps: {
    include: [
      "@babel/parser",
      "@xyflow/react",
      "dagre",
      "three",
      "@react-three/fiber",
      "@react-three/drei",
      "highlight.js",
    ],
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
})
