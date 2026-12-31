/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { webviewCssCompatPlugin } from './src/lib/webview-css-compat';

export default defineConfig({
  plugins: [react(), tailwindcss(), webviewCssCompatPlugin()],
  test: {
    // 单测并发上限（docs/RULES.md §4.4）：本机 16 物理核 / 32 逻辑线程 → 上限 16。
    maxWorkers: 16,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3001',
        ws: true,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    rollupOptions: {
      output: {
        // 基础分包：Three.js 生态与动效库各自独立成 chunk，避免首屏主包吞下全部 3D/面板代码。
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/')) {
            if (
              normalized.includes('/three/') ||
              normalized.includes('/three-stdlib/') ||
              normalized.includes('/three-mesh-bvh/') ||
              normalized.includes('/@react-three/') ||
              normalized.includes('/postprocessing/') ||
              normalized.includes('/troika-')
            ) {
              return 'vendor-three';
            }
            if (
              normalized.includes('/framer-motion/') ||
              normalized.includes('/motion-dom/') ||
              normalized.includes('/motion-utils/')
            ) {
              return 'vendor-motion';
            }
          }
          return undefined;
        },
      },
    },
  },
});
