/// <reference types="vitest/config" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  [
    "connect-src 'self' blob: data:",
    'https://openrouter.ai',
    'https://api.openai.com',
    'https://api.anthropic.com',
    'https://generativelanguage.googleapis.com',
    'https://huggingface.co',
    'https://*.hf.co',
    'https://cdn-lfs.hf.co',
    'https://cdn-lfs-us-1.hf.co',
    'https://cdn-lfs-eu-1.hf.co',
  ].join(' '),
].join('; ');

function normalizeBasePath(raw: string | undefined): string {
  if (!raw || raw.trim() === '') return '/';
  const trimmed = raw.trim();
  if (trimmed === './') return './';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export default defineConfig({
  base: normalizeBasePath(process.env.VITE_BASE_PATH),
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'epistemic-atlas-production-csp',
      apply: 'build',
      transformIndexHtml() {
        return [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: PRODUCTION_CSP,
            },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  ],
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
