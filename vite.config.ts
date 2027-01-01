import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'chrome116',
    rollupOptions: {
      input: {
        analyzer: resolve(__dirname, 'analyzer.html'),
        background: resolve(__dirname, 'src/background.ts'),
      },
      output: {
        // The manifest needs a stable name for the service worker.
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'] },
});
