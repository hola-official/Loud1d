import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const API = process.env.LOUD1D_API ?? 'http://127.0.0.1:3000';

const proxyTo = (target: string) => ({
  '/api': { target, changeOrigin: true, rewrite: (p: string) => p.replace(/^\/api/, '') },
});

export default defineConfig({
  plugins: [react()],
  // The Loud1d server holds the only route to the node, which stays on loopback.
  // Both dev and preview need the proxy: preview does not inherit server.proxy.
  server: { proxy: proxyTo(API) },
  preview: { proxy: proxyTo(API) },
});
