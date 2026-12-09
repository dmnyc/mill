import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const crateDir = path.join(rootDir, 'crates', 'scruple-wasm');
const outDir = path.join(rootDir, 'src', 'wasm', 'scruple-wasm');

fs.mkdirSync(outDir, { recursive: true });

console.log('Building crates/scruple-wasm (wasm32-unknown-unknown, release)...');
execFileSync(
  'wasm-pack',
  [
    'build',
    crateDir,
    '--target',
    'web',
    '--release',
    '--out-dir',
    outDir,
    '--out-name',
    'scruple_wasm',
  ],
  { stdio: 'inherit', cwd: rootDir },
);

// Remove wasm-pack's auto-generated .gitignore and package.json so bindings commit cleanly.
for (const extra of ['.gitignore', 'package.json']) {
  const extraPath = path.join(outDir, extra);
  if (fs.existsSync(extraPath)) {
    fs.unlinkSync(extraPath);
  }
}

const wasmFile = path.join(outDir, 'scruple_wasm_bg.wasm');
const stat = fs.statSync(wasmFile);
console.log(
  `Built ${path.relative(rootDir, wasmFile)} (${(stat.size / 1024).toFixed(1)} KiB)`,
);
