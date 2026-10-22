import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const alias = {
  '@shared': resolve('src/shared'),
  '@core': resolve('src/core'),
};

export default defineConfig({
  main: {
    resolve: { alias },
    build: { rollupOptions: { input: resolve('src/main/index.ts') } },
  },
  preload: {
    resolve: { alias },
    build: {
      rollupOptions: {
        input: resolve('src/preload/index.ts'),
        // Sandboxed preload scripts must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: { alias: { ...alias, '@renderer': resolve('src/renderer') } },
    plugins: [react(), tailwindcss()],
    build: { minify: true, rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
});
