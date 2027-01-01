// Rebuild the vendored @scruple/sdk from a pinned upstream commit.
//
// The SDK is not published to npm and its repository does not commit build output,
// so Mill vendors the ESM build (plus its WebAssembly engine) under vendor/scruple-sdk.
// Changes Mill needs before upstream has them are patches in vendor/patches, applied to the
// pinned commit. This script reproduces that directory from source:
//
//   node scripts/vendor-scruple-sdk.mjs [--src <existing checkout>]
//
// Requirements: git, Node 20+, npm, Rust with the wasm32-unknown-unknown target, and
// wasm-bindgen-cli matching the SDK's pinned wasm-bindgen version (see SDK_WASM_BINDGEN).
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SDK_REPO = 'https://github.com/scruple-money/scruple-ts-sdk';
export const SDK_COMMIT = 'b3a683f550df553f71833460833aeb2f4e9d1f53';
export const SDK_WASM_BINDGEN = '0.2.130';
export const SDK_PATCHES = ['scruple-sdk-saved-sends.patch'];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'vendor', 'scruple-sdk');

function run(cmd, args, cwd) {
  execFileSync(cmd, args, { cwd, stdio: 'inherit' });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

const srcFlag = process.argv.indexOf('--src');
let srcDir;
if (srcFlag !== -1 && process.argv[srcFlag + 1]) {
  srcDir = path.resolve(process.argv[srcFlag + 1]);
} else {
  srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scruple-sdk-'));
  run('git', ['clone', '--quiet', SDK_REPO, srcDir]);
}
run('git', ['checkout', '--quiet', SDK_COMMIT], srcDir);

const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: srcDir }).toString().trim();
if (head !== SDK_COMMIT) {
  throw new Error(`SDK checkout is at ${head}, expected ${SDK_COMMIT}`);
}
const dirty = execFileSync('git', ['status', '--porcelain'], { cwd: srcDir }).toString().trim();
if (dirty) throw new Error(`SDK checkout has local changes:\n${dirty}`);
for (const patch of SDK_PATCHES) {
  run('git', ['apply', path.join(rootDir, 'vendor', 'patches', patch)], srcDir);
}
const bindgen = execFileSync('wasm-bindgen', ['--version']).toString().trim();
if (!bindgen.endsWith(SDK_WASM_BINDGEN)) {
  throw new Error(`wasm-bindgen ${SDK_WASM_BINDGEN} is required (found "${bindgen}")`);
}

run('npm', ['ci', '--silent'], srcDir);
run('npm', ['run', 'build:wasm'], srcDir);
run('npx', ['tsup'], srcDir);

const distDir = path.join(srcDir, 'dist');
const wasmSrc = path.join(srcDir, 'src', 'wasm', 'pkg', 'scruple_sdk_wasm_bg.wasm');

fs.rmSync(outDir, { recursive: true, force: true });
const libDir = path.join(outDir, 'lib');
fs.mkdirSync(path.join(libDir, 'wasm'), { recursive: true });

// Copy the ESM build and its type declarations only (no CommonJS, no source maps).
function copyEsm(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'wasm') continue;
      fs.mkdirSync(dst, { recursive: true });
      copyEsm(src, dst);
    } else if (/\.(js|d\.ts)$/.test(entry.name)) {
      // Source maps are not vendored, so drop the comments that point at them.
      const text = fs.readFileSync(src, 'utf8').replace(/^\/\/# sourceMappingURL=.*\n?/gm, '');
      fs.writeFileSync(dst, text);
    }
  }
}
copyEsm(distDir, libDir);
fs.copyFileSync(wasmSrc, path.join(libDir, 'wasm', 'scruple_sdk_wasm_bg.wasm'));
for (const f of ['LICENSE', 'README.md']) {
  fs.copyFileSync(path.join(srcDir, f), path.join(outDir, f));
}

const upstream = JSON.parse(fs.readFileSync(path.join(srcDir, 'package.json'), 'utf8'));
const entry = (name) => ({ types: `./lib/${name}.d.ts`, import: `./lib/${name}.js` });
const pkg = {
  name: upstream.name,
  version: upstream.version,
  description: upstream.description,
  license: upstream.license,
  private: true,
  type: 'module',
  sideEffects: false,
  exports: {
    '.': entry('index'),
    './crypto': entry('crypto/index'),
    './ecash': entry('ecash/index'),
    './storage': entry('storage/index'),
    './wasm': './lib/wasm/scruple_sdk_wasm_bg.wasm',
  },
};
fs.writeFileSync(path.join(outDir, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

const wasmHash = sha256(path.join(libDir, 'wasm', 'scruple_sdk_wasm_bg.wasm'));
fs.writeFileSync(
  path.join(outDir, 'VENDORED.md'),
  `# Vendored @scruple/sdk

Built from ${SDK_REPO} at commit \`${SDK_COMMIT}\` (MIT license, see LICENSE)
by \`scripts/vendor-scruple-sdk.mjs\`, with these patches from \`vendor/patches/\` applied:
${SDK_PATCHES.map((p) => `\`${p}\``).join(', ')}. Do not edit these files by hand; rerun the script.

- \`lib/\`: the SDK's ESM build (tsup) and type declarations
- \`lib/wasm/scruple_sdk_wasm_bg.wasm\`: the SDK's WebAssembly engine (wasm-bindgen ${SDK_WASM_BINDGEN})
  - sha256 \`${wasmHash}\`
`,
);
console.log(`Vendored @scruple/sdk ${upstream.version} @ ${SDK_COMMIT.slice(0, 12)} -> ${path.relative(rootDir, outDir)}`);
console.log(`wasm sha256 ${wasmHash}`);
