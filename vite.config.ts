import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import manifest from './manifest.config';
import {
  isMiningFlavor,
  MILL_FULL_NAME,
  MILL_STORE_NAME,
  MILL_VERSION,
  resolveMillFlavor,
  type MillFlavor,
} from './manifest.shared';
import { MILL_BUILD } from './build-info';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const flavor: MillFlavor = resolveMillFlavor();
const miningEnabled = isMiningFlavor(flavor);

function millHtmlTitlePlugin(activeFlavor: MillFlavor): Plugin {
  const title = isMiningFlavor(activeFlavor) ? MILL_FULL_NAME : MILL_STORE_NAME;
  return {
    name: 'mill-html-title',
    transformIndexHtml(html) {
      return html.replace(/__MILL_HTML_TITLE__/g, title.replace(/&/g, '&amp;'));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), millHtmlTitlePlugin(flavor), crx({ manifest })],
  resolve: {
    alias: [
      {
        find: /^@mill\/miner-feature$/,
        replacement: path.resolve(
          __dirname,
          miningEnabled
            ? 'src/engine/miner-feature.full.ts'
            : 'src/engine/miner-feature.store.ts',
        ),
      },
      {
        find: /^@mill\/mine-ui$/,
        replacement: path.resolve(
          __dirname,
          miningEnabled
            ? 'src/sidepanel/features/mine-ui.full.tsx'
            : 'src/sidepanel/features/mine-ui.store.tsx',
        ),
      },
    ],
  },
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(MILL_BUILD),
    __MILL_FLAVOR__: JSON.stringify(flavor),
    __MILL_MINING__: JSON.stringify(miningEnabled),
  },
  build: {
    outDir: miningEnabled ? 'dist-full' : 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        sidepanel: path.resolve(__dirname, 'src/sidepanel/index.html'),
        ...(miningEnabled
          ? { offscreen: path.resolve(__dirname, 'src/offscreen/offscreen.html') }
          : {}),
        scanner: path.resolve(__dirname, 'src/scanner/scanner.html'),
        dice: path.resolve(__dirname, 'src/dice/dice.html'),
        prompt: path.resolve(__dirname, 'src/prompt/prompt.html'),
      },
    },
  },
});
