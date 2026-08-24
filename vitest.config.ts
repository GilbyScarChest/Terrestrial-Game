import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    // Node environment — no DOM/Canvas/WebGL needed for pure logic tests
    environment: 'node',
    // Explicit imports preferred (no globals), but enabled for convenience
    globals: false,
    // Collect only the new unit test files.
    // controls.test.ts uses a legacy browser-export format (not describe/it),
    // so it is excluded here and called manually via window.testShipControls().
    include: ['src/tests/**/*.test.ts'],
    exclude: [
      'src/tests/performance.runtime.ts',
      'src/tests/controls.test.ts',
    ],
    // Show each test by name in the reporter
    reporter: 'verbose',
  },
});
