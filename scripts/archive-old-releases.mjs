import fs from 'node:fs';
import path from 'node:path';

/**
 * Move release archives for other versions into `releases/archive/`, so `releases/`
 * only holds the version being packaged. `pattern` must capture the version as group 1.
 */
export function archiveOldReleases(releasesDir, pattern, currentVersion) {
  if (!fs.existsSync(releasesDir)) return;
  const archiveDir = path.join(releasesDir, 'archive');
  for (const name of fs.readdirSync(releasesDir)) {
    const match = pattern.exec(name);
    if (!match || match[1] === currentVersion) continue;
    fs.mkdirSync(archiveDir, { recursive: true });
    const dest = path.join(archiveDir, name);
    if (fs.existsSync(dest)) {
      console.warn(`  Left ${name} in place: releases/archive/${name} already exists.`);
      continue;
    }
    fs.renameSync(path.join(releasesDir, name), dest);
    console.log(`  Archived ${name} -> releases/archive/`);
  }
}
