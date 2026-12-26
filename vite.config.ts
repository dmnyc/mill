import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crx } from '@crxjs/vite-plugin';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import manifest from './manifest.config';
import { MILL_NAME, MILL_VERSION } from './manifest.shared';
import { MILL_BUILD } from './build-info';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function millHtmlTitlePlugin(): Plugin {
  const title = MILL_NAME;
  return {
    name: 'mill-html-title',
    transformIndexHtml(html) {
      return html.replace(/__MILL_HTML_TITLE__/g, title.replace(/&/g, '&amp;'));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), millHtmlTitlePlugin(), crx({ manifest })],
  define: {
    __MILL_TARGET__: JSON.stringify('chrome'),
    __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    __MILL_BUILD__: JSON.stringify(MILL_BUILD),
  },
  // Module workers: the eCash host Worker code-splits (the SDK uses dynamic imports).
  worker: { format: 'es' },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        sidepanel: path.resolve(__dirname, 'src/sidepanel/index.html'),
        scanner: path.resolve(__dirname, 'src/scanner/scanner.html'),
        dice: path.resolve(__dirname, 'src/dice/dice.html'),
        prompt: path.resolve(__dirname, 'src/prompt/prompt.html'),
        'ecash-host': path.resolve(__dirname, 'src/offscreen/ecash-host.html'),
      },
    },
  },
});
