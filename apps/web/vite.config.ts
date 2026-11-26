import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5180,
    strictPort: true,
    // Same-origin API in development, mirroring the Vercel rewrite in production.
    // This keeps the refresh cookie first-party (SameSite=Lax) everywhere.
    proxy: { '/api': { target: 'http://localhost:3000', changeOrigin: false } },
  },
});
