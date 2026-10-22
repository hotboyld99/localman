import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // JSX for React Testing Library component tests (tests/unit/renderer/*.test.tsx).
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@core': resolve('src/core'),
      '@renderer': resolve('src/renderer'),
    },
  },
  test: {
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    environment: 'node',
    coverage: {
      // Logic layers; React views are covered by e2e (tests/e2e) and a few component tests.
      include: ['src/core/**', 'src/main/services/**', 'src/main/database/**', 'src/shared/**', 'src/renderer/stores/**', 'src/renderer/features/**/*.ts'],
      exclude: ['src/shared/ipc/**', 'src/shared/constants/http-headers.ts'],
      thresholds: { lines: 85, statements: 85, functions: 80, branches: 75 },
    },
  },
});
