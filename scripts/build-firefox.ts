import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build, type Plugin } from 'vite';
import {
  buildFirefoxManifest,
  isMiningFlavor,
  MILL_FULL_NAME,
  MILL_STORE_NAME,
  MILL_VERSION,
  resolveMillFlavor,
  type MillFlavor,
} from '../manifest.shared';
import { MILL_BUILD } from '../build-info';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function millHtmlTitlePlugin(activeFlavor: MillFlavor): Plugin {
  const title = isMiningFlavor(activeFlavor) ? MILL_FULL_NAME : MILL_STORE_NAME;
  return {
    name: 'mill-html-title',
    transformIndexHtml(html) {
      return html.replace(/__MILL_HTML_TITLE__/g, title.replace(/&/g, '&amp;'));
    },
  };
}

async function buildFirefox() {
  const flavor = resolveMillFlavor();
  const miningEnabled = isMiningFlavor(flavor);
  const outDirName = miningEnabled ? 'dist-firefox-full' : 'dist-firefox';
  const outDir = path.join(rootDir, outDirName);

  console.log(`Building Mill ${MILL_VERSION} (${flavor}) for Firefox MV3 -> ${outDirName}/`);

  await build({
    root: rootDir,
    configFile: false,
    publicDir: path.join(rootDir, 'public'),
    plugins: [react(), tailwindcss(), millHtmlTitlePlugin(flavor)],
    resolve: {
      alias: [
        {
          find: /^@mill\/miner-feature$/,
          replacement: path.resolve(
            rootDir,
            miningEnabled
              ? 'src/engine/miner-feature.full.ts'
              : 'src/engine/miner-feature.store.ts',
          ),
        },
        {
          find: /^@mill\/mine-ui$/,
          replacement: path.resolve(
            rootDir,
            miningEnabled
              ? 'src/sidepanel/features/mine-ui.full.tsx'
              : 'src/sidepanel/features/mine-ui.store.tsx',
          ),
        },
      ],
    },
    define: {
      __MILL_TARGET__: JSON.stringify('firefox'),
      __MILL_VERSION__: JSON.stringify(MILL_VERSION),
      __MILL_BUILD__: JSON.stringify(MILL_BUILD),
      __MILL_FLAVOR__: JSON.stringify(flavor),
      __MILL_MINING__: JSON.stringify(miningEnabled),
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
        },
        output: {
          entryFileNames: (chunk) => {
            if (chunk.name === 'background') return 'background.js';
            if (chunk.name === 'nostr-content') return 'nostr-content.js';
            return 'assets/[name]-[hash].js';
          },
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });

  const manifest = buildFirefoxManifest(flavor);
  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Verify every asset referenced in the Firefox manifest exists in the output directory.
  const requiredFiles = [
    manifest.sidebar_action.default_panel,
    'src/prompt/prompt.html',
    'nostr-page.js',
    'nostr-content.js',
    ...manifest.background.scripts,
    ...Object.values(manifest.icons),
  ];

  for (const relPath of requiredFiles) {
    const absPath = path.join(outDir, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Firefox build missing manifest target: ${relPath}`);
    }
  }

  console.log(`Firefox MV3 (${flavor}) build verified -> ${outDirName}/manifest.json`);
}

buildFirefox().catch((err) => {
  console.error(err);
  process.exit(1);
});
