import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const targetArg = process.argv[2];
if (!targetArg) {
  console.error('Usage: node scripts/check-store-bundle.mjs <dist-dir>');
  process.exit(1);
}

const outDir = path.resolve(rootDir, targetArg);
const manifestPath = path.join(outDir, 'manifest.json');

const errors = [];
function fail(message) {
  errors.push(message);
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

if (!fs.existsSync(manifestPath)) {
  fail(`Missing manifest.json in ${targetArg}`);
} else {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  if (manifest.name !== 'Mill | Post-Quantum Scruple Wallet') {
    fail(
      `Store manifest name must be "Mill | Post-Quantum Scruple Wallet", got "${manifest.name}"`,
    );
  }

  const metaText = `${manifest.name ?? ''} ${manifest.description ?? ''}`;
  if (/\b(miner|mining|randomx|hashrate)\b/i.test(metaText)) {
    fail(`Store manifest metadata must not mention mining: "${metaText}"`);
  }

  if ('cross_origin_opener_policy' in manifest) {
    fail('Store manifest must omit cross_origin_opener_policy');
  }
  if ('cross_origin_embedder_policy' in manifest) {
    fail('Store manifest must omit cross_origin_embedder_policy');
  }

  const csp = manifest.content_security_policy?.extension_pages;
  if (csp !== "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'") {
    fail(`Unexpected extension_pages CSP in store manifest: "${csp}"`);
  }
}

const FORBIDDEN_STORE_PATTERNS = [
  { label: 'RandomX', pattern: /RandomX/i },
  { label: 'scruple-pool-v1', pattern: /scruple-pool-v1/i },
  { label: 'MINER_STATUS', pattern: /MINER_STATUS/ },
  { label: 'MINER_CONFIGURE', pattern: /MINER_CONFIGURE/ },
  { label: 'Start Mining', pattern: /Start Mining/i },
  { label: 'CPU Miner', pattern: /CPU\s+Miner/i },
  { label: 'Mining Mode', pattern: /Mining Mode/i },
  { label: 'hashrateHps', pattern: /hashrateHps/ },
  { label: 'acceptedShares', pattern: /acceptedShares/ },
  { label: 'rejectedShares', pattern: /rejectedShares/ },
  { label: 'SharedArrayBuffer', pattern: /SharedArrayBuffer/ },
  { label: 'sharedArrayBufferAvailable', pattern: /sharedArrayBufferAvailable/ },
  { label: 'MineTab', pattern: /MineTab/ },
];

const bundleFiles = walkFiles(outDir, (f) => /\.(js|html|css)$/.test(f));
if (bundleFiles.length === 0) {
  fail(`No built bundle files found in ${targetArg}`);
}

for (const file of bundleFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  for (const { label, pattern } of FORBIDDEN_STORE_PATTERNS) {
    if (pattern.test(content)) {
      fail(`Store build artifact ${rel} contains forbidden mining symbol/copy: ${label}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`Store-flavor verification FAILED for ${targetArg}:`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Store-flavor verification passed for ${targetArg} (0 mining bundles/symbols).`);
