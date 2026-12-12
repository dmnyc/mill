import { defineConfig } from 'vitest/config';
import { MILL_VERSION } from './manifest.shared';

export default defineConfig({
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(''),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    clearMocks: true,
    // Engine tests derive dozens of SQIsign addresses through WASM (~60 ms each locally,
    // slower on shared CI runners), so the 5 s default is too tight.
    testTimeout: 30_000,
  },
});
