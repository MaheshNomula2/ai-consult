import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  root: 'frontend',
  publicDir: '../public',
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./frontend/src', import.meta.url)), '@inbox': fileURLToPath(new URL('./task2-inbox/src', import.meta.url)) } },
  server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': 'http://127.0.0.1:8000', '/openapi.json': 'http://127.0.0.1:8000', '/docs': 'http://127.0.0.1:8000' } },
  build: { outDir: '../dist', emptyOutDir: true },
});
