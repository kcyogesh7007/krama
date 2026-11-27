import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.WEB_PORT ?? 5180),
    strictPort: true,
    // Same-origin API in development, mirroring the Vercel rewrite in production.
    // This keeps the refresh cookie first-party (SameSite=Lax) everywhere.
    // Browser tests point it at their own API with API_PROXY_TARGET.
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET ?? 'http://localhost:3000',
        changeOrigin: false,
      },
    },
  },
});
