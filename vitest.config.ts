import { defineConfig } from 'vitest/config';
import { MILL_VERSION } from './manifest.shared';

export default defineConfig({
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    clearMocks: true,
  },
});
