import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const errors = [];

function fail(message) {
  errors.push(message);
}

function readText(relPath) {
  const abs = path.join(rootDir, relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing required file: ${relPath}`);
    return '';
  }
  return fs.readFileSync(abs, 'utf8');
}

function walkFiles(dir, predicate) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, predicate));
    } else if (predicate(full)) {
      results.push(full);
    }
  }
  return results;
}

// 1. Block accidental .env secret files in repository root.
for (const entry of fs.readdirSync(rootDir)) {
  if (/^\.env(\..+)?$/i.test(entry) && entry !== '.env.example') {
    fail(`Unexpected environment secret file detected in repo root: ${entry}`);
  }
}

// 2. Verify finalized brand assets and provider script exist.
const requiredIcons = [
  'public/icons/mill-logo.svg',
  'public/icons/mill-symbol.svg',
  'public/icons/icon-16.png',
  'public/icons/icon-32.png',
  'public/icons/icon-48.png',
  'public/icons/icon-128.png',
  'public/nostr-page.js',
];
for (const rel of requiredIcons) {
  if (!fs.existsSync(path.join(rootDir, rel))) {
    fail(`Missing required asset: ${rel}`);
  }
}

// 3. Verify manifest consistency, strict CSP, flavor-split COOP/COEP, and dual-target identifiers.
const sharedManifest = readText('manifest.shared.ts');
const chromeManifest = readText('manifest.config.ts');

const requiredSharedMarkers = [
  "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
  "value: 'same-origin' as const",
  "value: 'require-corp' as const",
  "MILL_STORE_NAME = 'Mill | Post-Quantum Scruple Wallet'",
  "MILL_FULL_NAME = 'Mill | Post-Quantum Scruple Wallet & Miner'",
  "MILL_GECKO_ID = 'mill@scruple.money'",
  "strict_min_version: '128.0'",
  'data_collection_permissions',
  "MILL_ENGINE_PORT = 'mill-engine'",
  "MILL_KEYSTORE_FORMAT = 'mill-keystore-v2'",
  "minimum_chrome_version: '116'",
  "'sidePanel'",
  "'offscreen'",
  "'storage'",
  "'alarms'",
];
for (const marker of requiredSharedMarkers) {
  if (!sharedManifest.includes(marker)) {
    fail(`manifest.shared.ts is missing required invariant: ${marker}`);
  }
}

if (!chromeManifest.includes('buildChromeManifest')) {
  fail('manifest.config.ts must build its Chrome manifest via buildChromeManifest');
}

// 4. Verify zero external font/CDN URLs in src/ (strict MV3 CSP compliance).
const srcDir = path.join(rootDir, 'src');
const srcFiles = walkFiles(srcDir, (f) => /\.(ts|tsx|css|html)$/.test(f));
const forbiddenCdnPatterns = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
];

for (const file of srcFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  for (const re of forbiddenCdnPatterns) {
    if (re.test(content)) {
      fail(`External CDN/font reference forbidden by MV3 CSP in ${rel}`);
    }
  }
}

// 5. Verify zero hardcoded hex colors in UI components/screens/prompt (must use theme tokens).
const uiFiles = [
  ...walkFiles(path.join(srcDir, 'sidepanel', 'components'), (f) => /\.(ts|tsx)$/.test(f)),
  ...walkFiles(path.join(srcDir, 'sidepanel', 'screens'), (f) => /\.(ts|tsx)$/.test(f)),
  ...walkFiles(path.join(srcDir, 'sidepanel', 'features'), (f) => /\.(ts|tsx)$/.test(f)),
  ...walkFiles(path.join(srcDir, 'prompt'), (f) => /\.(ts|tsx)$/.test(f)),
];
const hexColorPattern = /['"`]#[0-9a-fA-F]{3,8}['"`]/;
for (const file of uiFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  if (hexColorPattern.test(content)) {
    fail(`Hardcoded hex color literal found in UI file ${rel} — use semantic theme tokens`);
  }
}

// 6. Enforce strict UI/engine boundary: UI must not import engine-core, keystore, or crypto/WASM directly.
const boundedUiFiles = [
  ...walkFiles(path.join(srcDir, 'sidepanel'), (f) => /\.(ts|tsx)$/.test(f)),
  ...walkFiles(path.join(srcDir, 'prompt'), (f) => /\.(ts|tsx)$/.test(f)),
];
for (const file of boundedUiFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  if (/from\s+['"][^'"]*engine\/engine-core['"]/.test(content)) {
    fail(`UI must not import engine-core directly (${rel})`);
  }
  if (/from\s+['"][^'"]*keystore\//.test(content)) {
    fail(`UI must not import keystore internals directly (${rel})`);
  }
  if (/from\s+['"][^'"]*(crypto|wasm)\//.test(content)) {
    fail(`UI must not import crypto/WASM internals directly (${rel})`);
  }
}

if (errors.length > 0) {
  console.error('Prebuild hygiene check FAILED:');
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('Prebuild hygiene check passed.');
