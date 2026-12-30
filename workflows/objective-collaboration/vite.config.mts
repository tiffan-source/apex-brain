/// <reference types='vitest' />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/workflows/objective-collaboration',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'objective-collaboration',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
    passWithNoTests: true,
    coverage: {
      reportsDirectory: '../../coverage/workflows/objective-collaboration',
      provider: 'v8' as const,
    },
  },
}));
