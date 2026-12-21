import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Pages serves from /Spotlight/. The cloud preview runs in dev mode at the
// origin root, and the Electron build uses relative asset paths under app://.
export default defineConfig(({ command, mode }) => ({
  base: command === 'serve' ? '/' : mode === 'desktop' ? './' : '/Spotlight/',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
  server: {
    allowedHosts: process.env.FREECODE_PREVIEW_HOST ? [process.env.FREECODE_PREVIEW_HOST] : [],
  },
  preview: {
    allowedHosts: process.env.FREECODE_PREVIEW_HOST ? [process.env.FREECODE_PREVIEW_HOST] : [],
  },
}));
