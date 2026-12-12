import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveOldReleases } from './archive-old-releases.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const releasesDir = path.join(rootDir, 'releases');
const manifestPath = path.join(distDir, 'manifest.json');

if (!fs.existsSync(manifestPath)) {
  console.error('Missing dist/manifest.json. Run `pnpm build:store` first.');
  process.exit(1);
}

// Remove any OS metadata junk inside dist/ before packaging.
function purgeOsMetadata(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      purgeOsMetadata(full);
    } else if (entry.name === '.DS_Store' || entry.name === 'Thumbs.db' || entry.name.endsWith('.map')) {
      fs.unlinkSync(full);
    }
  }
}

purgeOsMetadata(distDir);

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const version = manifest.version;
if (!version || !/^\d+(\.\d+){0,3}$/.test(version)) {
  console.error(`Invalid Chrome Web Store manifest version: "${version}"`);
  process.exit(1);
}

if (manifest.manifest_version !== 3) {
  console.error(`Expected manifest_version 3, got ${manifest.manifest_version}`);
  process.exit(1);
}

for (const iconPath of Object.values(manifest.icons ?? {})) {
  const absIcon = path.join(distDir, String(iconPath));
  if (!fs.existsSync(absIcon)) {
    console.error(`Manifest references missing icon: ${iconPath}`);
    process.exit(1);
  }
}

fs.mkdirSync(releasesDir, { recursive: true });
archiveOldReleases(releasesDir, /^mill-chrome-web-store-v(.+)\.zip$/, version);
const zipName = `mill-chrome-web-store-v${version}.zip`;
const zipPath = path.join(releasesDir, zipName);
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

// Package contents of dist/ so manifest.json sits at the archive root (required by Chrome Web Store).
execFileSync('zip', ['-r', '-q', '-9', zipPath, '.', '-x', '*.DS_Store', '*/.DS_Store', '*.map'], {
  cwd: distDir,
  stdio: 'inherit',
});

// Verify zip integrity and confirm manifest.json is at root.
execFileSync('unzip', ['-t', '-q', zipPath], { stdio: 'inherit' });
const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' })
  .split('\n')
  .filter(Boolean);

if (!entries.includes('manifest.json')) {
  console.error('Archive verification failed: manifest.json is not at archive root.');
  process.exit(1);
}

const zipBytes = fs.readFileSync(zipPath);
const sha256 = crypto.createHash('sha256').update(zipBytes).digest('hex');
const sizeKiB = (zipBytes.length / 1024).toFixed(1);
const sizeMiB = (zipBytes.length / (1024 * 1024)).toFixed(2);

console.log(`Chrome Web Store release package ready:`);
console.log(`  Archive:  ${zipPath}`);
console.log(`  Version:  ${version}`);
console.log(`  Name:     ${manifest.name}`);
console.log(`  Files:    ${entries.length}`);
console.log(`  Size:     ${sizeKiB} KiB (${sizeMiB} MiB)`);
console.log(`  SHA-256:  ${sha256}`);
