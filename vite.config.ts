/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (id.includes('world-atlas') || id.includes('topojson-client') || id.includes('d3-geo')) {
            return 'geo-map-vendor';
          }
          if (id.includes('react-force-graph-2d') || id.includes('force-graph') || id.includes('d3-')) {
            return 'force-graph-vendor';
          }
          if (id.includes('@ai-sdk') || id.includes('/ai/') || id.includes('\\ai\\')) {
            return 'ai-sdk-vendor';
          }
          if (id.includes('dexie') || id.includes('zod')) {
            return 'storage-schema-vendor';
          }
          if (
            id.includes('katex') ||
            id.includes('react-markdown') ||
            id.includes('remark-') ||
            id.includes('rehype-') ||
            id.includes('micromark') ||
            id.includes('mdast') ||
            id.includes('hast') ||
            id.includes('unified')
          ) {
            return 'markdown-math-vendor';
          }
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('\\react\\')) {
            return 'react-vendor';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/',
      },
    },
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
