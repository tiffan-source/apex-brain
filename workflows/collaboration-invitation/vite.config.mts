/// <reference types='vitest' />
import { defineConfig } from 'vite';

export default defineConfig(() => ({
  root: import.meta.dirname,
  cacheDir: '../../node_modules/.vite/workflows/collaboration-invitation',
  resolve: { tsconfigPaths: true },
  test: {
    name: 'collaboration-invitation',
    watch: false,
    globals: true,
    environment: 'node',
    include: ['src/**/*.spec.ts'],
    reporters: ['default'],
    passWithNoTests: true,
    coverage: {
      reportsDirectory: '../../coverage/workflows/collaboration-invitation',
      provider: 'v8' as const,
    },
  },
}));
