import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'vite';
import { buildFirefoxManifest, MILL_VERSION } from '../manifest.shared';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-firefox');

async function buildFirefox() {
  console.log(`Building Mill ${MILL_VERSION} for Firefox MV3 -> dist-firefox/`);

  await build({
    root: rootDir,
    configFile: false,
    publicDir: path.join(rootDir, 'public'),
    plugins: [react(), tailwindcss()],
    define: {
      __MILL_TARGET__: JSON.stringify('firefox'),
      __MILL_VERSION__: JSON.stringify(MILL_VERSION),
    },
    build: {
      outDir,
      emptyOutDir: true,
      target: 'es2022',
      rollupOptions: {
        input: {
          sidepanel: path.resolve(rootDir, 'src/sidepanel/index.html'),
          scanner: path.resolve(rootDir, 'src/scanner/scanner.html'),
          background: path.resolve(rootDir, 'src/background/index.ts'),
        },
        output: {
          entryFileNames: (chunk) =>
            chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
          chunkFileNames: 'assets/[name]-[hash].js',
          assetFileNames: 'assets/[name]-[hash][extname]',
        },
      },
    },
  });

  const manifest = buildFirefoxManifest();
  const manifestPath = path.join(outDir, 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  // Verify every asset referenced in the Firefox manifest exists in dist-firefox/.
  const requiredFiles = [
    manifest.sidebar_action.default_panel,
    ...manifest.background.scripts,
    ...Object.values(manifest.icons),
  ];

  for (const relPath of requiredFiles) {
    const absPath = path.join(outDir, relPath);
    if (!fs.existsSync(absPath)) {
      throw new Error(`Firefox build missing manifest target: ${relPath}`);
    }
  }

  console.log('Firefox MV3 build verified -> dist-firefox/manifest.json');
}

buildFirefox().catch((err) => {
  console.error(err);
  process.exit(1);
});
