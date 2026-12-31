import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
    plugins: [react(), tsconfigPaths()],
    test: {
        environment: 'node', // tests of components ask for jsdom in their first line
        globals: true,
        setupFiles: [], // Add setup file if we need global jest-dom matchers later
        include: ['src/tests/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
        exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**', '**/*.spec.ts'],
        silent: 'passed-only', // the engine logs a lot; show it only for a test that fails
        testTimeout: 30000, // Increase timeout to 30s for slow tests
        hookTimeout: 30000,
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json', 'html'],
        },
    },
});
