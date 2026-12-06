import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The API is served by server/index.ts (npm run dev / npm start), not by a separate proxy.
export default defineConfig({
  plugins: [react()],
})
