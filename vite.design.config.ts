import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { MILL_VERSION } from './manifest.shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      {
        find: /^@mill\/miner-feature$/,
        replacement: path.resolve(__dirname, 'src/engine/miner-feature.store.ts'),
      },
      {
        find: /^@mill\/mine-ui$/,
        replacement: path.resolve(__dirname, 'src/sidepanel/features/mine-ui.store.tsx'),
      },
    ],
  },
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(''),
    __MILL_FLAVOR__: JSON.stringify('store'),
    __MILL_MINING__: JSON.stringify(false),
  },
  server: {
    host: '127.0.0.1',
    port: 5179,
    strictPort: false,
    open: false,
  },
});
