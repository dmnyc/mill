/**
 * Builds the source-code archive that accompanies an addons.mozilla.org submission.
 *
 * AMO requires source for any add-on whose shipped code is machine-generated. Mill's
 * package is bundled and minified by Vite and includes a WebAssembly binary compiled from
 * Rust, so the source archive is uploaded with every Firefox submission.
 *
 * The archive is `git archive` of the release tag: every tracked file, including the
 * lockfile, the Rust crate, the build scripts, and REVIEWERS.md (the build and
 * verification instructions). A reviewer can reproduce the submitted package from it alone.
 *
 * Usage: node scripts/package-source.mjs [vX.Y.Z]   (default: v<package.json version>)
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { archiveOldReleases } from './archive-old-releases.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const tag = process.argv[2] ?? `v${pkg.version}`;
const version = tag.replace(/^v/, '');

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', ...options });
}

try {
  git(['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`]);
} catch {
  console.error(`Tag '${tag}' not found. Usage: node scripts/package-source.mjs [vX.Y.Z]`);
  process.exit(1);
}

const prefix = `mill-${version}-source/`;
const releasesDir = path.join(rootDir, 'releases');
fs.mkdirSync(releasesDir, { recursive: true });
archiveOldReleases(releasesDir, /^mill-(.+)-source\.zip$/, version);
const zipPath = path.join(releasesDir, `mill-${version}-source.zip`);
if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

// git archive stamps every entry with the tag's commit time, so the same tag gives the same bytes.
git(['archive', '--format=zip', `--prefix=${prefix}`, '-o', zipPath, tag]);

// Releases tagged before REVIEWERS.md existed get the current copy added, so the archive
// is never shipped without build instructions. It is documentation only; no build step reads it.
let reviewersAdded = false;
try {
  git(['cat-file', '-e', `${tag}:REVIEWERS.md`], { stdio: 'ignore' });
} catch {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'mill-source-'));
  fs.mkdirSync(path.join(stage, prefix), { recursive: true });
  fs.copyFileSync(path.join(rootDir, 'REVIEWERS.md'), path.join(stage, prefix, 'REVIEWERS.md'));
  execFileSync('zip', ['-q', '-X', zipPath, `${prefix}REVIEWERS.md`], { cwd: stage, stdio: 'inherit' });
  fs.rmSync(stage, { recursive: true, force: true });
  reviewersAdded = true;
}

execFileSync('unzip', ['-t', '-q', zipPath], { stdio: 'inherit' });
const entries = execFileSync('unzip', ['-Z1', zipPath], { encoding: 'utf8' }).split('\n').filter(Boolean);
const zipBytes = fs.readFileSync(zipPath);
const sha256 = crypto.createHash('sha256').update(zipBytes).digest('hex');
const commit = git(['rev-list', '-n', '1', tag]).trim();

console.log('AMO source archive ready:');
console.log(`  Archive:  ${zipPath}`);
console.log(`  Tag:      ${tag} (${commit.slice(0, 7)})`);
console.log(`  Files:    ${entries.length}`);
console.log(`  SHA-256:  ${sha256}`);
if (reviewersAdded) {
  console.log(`  Note:     ${tag} predates REVIEWERS.md; the current copy was added to the archive.`);
}
