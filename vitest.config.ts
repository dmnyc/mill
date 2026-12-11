import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { MILL_VERSION } from './manifest.shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      {
        find: /^@mill\/miner-feature$/,
        replacement: path.resolve(__dirname, 'src/engine/miner-feature.full.ts'),
      },
      {
        find: /^@mill\/mine-ui$/,
        replacement: path.resolve(__dirname, 'src/sidepanel/features/mine-ui.full.tsx'),
      },
    ],
  },
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(''),
    __MILL_FLAVOR__: JSON.stringify('full'),
    __MILL_MINING__: JSON.stringify(true),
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
