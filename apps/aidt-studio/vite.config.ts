// WORKSPACEX_MONOREPO_MANAGED
import { defineConfig } from 'vite';

const entryMode = process.env.VITE_AIDT_ENTRY_MODE === 'standalone' ? 'standalone' : 'embedded';
const apiProxyTarget = process.env.VITE_AIDT_API_PROXY_TARGET || 'http://127.0.0.1:3456';

export default defineConfig({
  root: 'web',
  base: entryMode === 'standalone' ? '/' : './',
  publicDir: '../public',
  envPrefix: ['VITE_'],
  define: {
    __AIDT_ENTRY_MODE__: JSON.stringify(entryMode),
  },
  build: {
    outDir: entryMode === 'standalone' ? '../dist-standalone' : '../dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiProxyTarget,
    },
  },
});
