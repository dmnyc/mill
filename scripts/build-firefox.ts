import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build, type Plugin } from 'vite';
import {
  buildFirefoxManifest,
  MILL_NAME,
  MILL_VERSION,
} from '../manifest.shared';
import { MILL_BUILD } from '../build-info';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function millHtmlTitlePlugin(): Plugin {
  const title = MILL_NAME;
  return {
    name: 'mill-html-title',
    transformIndexHtml(html) {
      return html.replace(/__MILL_HTML_TITLE__/g, title.replace(/&/g, '&amp;'));
    },
  };
}

async function buildFirefox() {
  const outDirName = 'dist-firefox';
  const outDir = path.join(rootDir, outDirName);

  console.log(`Building Mill ${MILL_VERSION} for Firefox MV3 -> ${outDirName}/`);

  await build({
    root: rootDir,
    configFile: false,
    publicDir: path.join(rootDir, 'public'),
    plugins: [react(), tailwindcss(), millHtmlTitlePlugin()],
    define: {
      __MILL_TARGET__: JSON.stringify('firefox'),
      __MILL_VERSION__: JSON.stringify(MILL_VERSION),
      __MILL_BUILD__: JSON.stringify(MILL_BUILD),
    },
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: {
        input: {
          sidepanel: path.resolve(rootDir, 'src/sidepanel/index.html'),
          scanner: path.resolve(rootDir, 'src/scanner/scanner.html'),
          prompt: path.resolve(rootDir, 'src/prompt/prompt.html'),
          background: path.resolve(rootDir, 'src/background/index.ts'),
          'nostr-content': path.resolve(rootDir, 'src/provider/nostr-content.ts'),
          'scruple-content': path.resolve(rootDir, 'src/provider/scruple-content.ts'),
        },
        output: {
          entryFileNames: (chunk) => {
            if (chunk.name === 'background') return 'background.js';
            if (chunk.name === 'nostr-content') return 'nostr-content.js';
            if (chunk.name === 'scruple-content') return 'scruple-content.js';
            return 'assets/[name]-[hash].js';
          },
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });

  const manifest = buildFirefoxManifest();
  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Verify every asset referenced in the Firefox manifest exists in the output directory.
  const requiredFiles = [
    manifest.sidebar_action.default_panel,
    'src/prompt/prompt.html',
    'nostr-page.js',
    'nostr-content.js',
    'scruple-page.js',
    'scruple-content.js',
    ...manifest.background.scripts,
    ...Object.values(manifest.icons),
  ];

  for (const relPath of requiredFiles) {
    const absPath = path.join(outDir, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Firefox build missing manifest target: ${relPath}`);
    }
  }

  console.log(`Firefox MV3 build verified -> ${outDirName}/manifest.json`);
}

buildFirefox().catch((err) => {
  console.error(err);
  process.exit(1);
});
