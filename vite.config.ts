import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

/// <reference types="vitest/config" />

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    define: {
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    test: {
      environment: 'node',
      include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      proxy: {
        // covers.videotapes.io 只给 videotapes.io 放 CORS；WebGL 贴图走同源转发，目录仍存原始外链。
        '/vhs-covers': {
          target: 'https://covers.videotapes.io',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/vhs-covers/, ''),
        },
      },
    },
    preview: {
      proxy: {
        '/vhs-covers': {
          target: 'https://covers.videotapes.io',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/vhs-covers/, ''),
        },
      },
    },
  };
});
