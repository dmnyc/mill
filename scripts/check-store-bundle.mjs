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
    fail(`Manifest name must be "Mill | Post-Quantum Scruple Wallet", got "${manifest.name}"`);
  }

  if ('cross_origin_opener_policy' in manifest || 'cross_origin_embedder_policy' in manifest) {
    fail('Manifest must not set cross-origin isolation headers');
  }

  const csp = manifest.content_security_policy?.extension_pages;
  if (csp !== "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'") {
    fail(`Unexpected extension_pages CSP in manifest: "${csp}"`);
  }
}

// Mill is a wallet and Nostr signer only. Fail the build if mining terms ever appear
// in shipped code, so the published package always matches that description.
// `mine`, `mined`, `mines` and `mining` keep word boundaries so ordinary words like
// "determining" and "examined" don't match.
const FORBIDDEN_PATTERN = /miner|hashrate|randomx|stratum|\bmin(?:e|ed|es|ing)\b/i;

const bundleFiles = walkFiles(outDir, (f) => /\.(js|html|css)$/.test(f));
if (bundleFiles.length === 0) {
  fail(`No built bundle files found in ${targetArg}`);
}

for (const file of bundleFiles) {
  const rel = path.relative(rootDir, file);
  const content = fs.readFileSync(file, 'utf8');
  const match = content.match(FORBIDDEN_PATTERN);
  if (match) {
    fail(`Build artifact ${rel} contains a mining term: ${match[0]}`);
  }
}

if (errors.length > 0) {
  console.error(`Bundle verification FAILED for ${targetArg}:`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Bundle verification passed for ${targetArg}.`);
