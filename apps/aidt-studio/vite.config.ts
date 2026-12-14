// WORKSPACEX_MONOREPO_MANAGED
import { defineConfig } from 'vite';

const apiProxyTarget = process.env.VITE_AIDT_API_PROXY_TARGET || 'http://127.0.0.1:3456';

export default defineConfig({
  root: 'web',
  base: './',
  publicDir: '../public',
  envPrefix: ['VITE_'],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiProxyTarget,
    },
  },
});
