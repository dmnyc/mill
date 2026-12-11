import { execFileSync } from 'node:child_process';

function git(args: string[]): string | null {
  try {
    return execFileSync('git', args, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return null;
  }
}

/**
 * Build identifier baked into bundles for bug reports: `<commit count>.<short sha>`,
 * with `-dirty` when built from uncommitted changes (e.g. `100.0f85197-dirty`).
 * `MILL_BUILD` overrides it; outside a git checkout it is empty.
 */
export function resolveMillBuild(override: string | undefined = process.env.MILL_BUILD): string {
  if (override?.trim()) return override.trim();
  const count = git(['rev-list', '--count', 'HEAD']);
  const sha = git(['rev-parse', '--short=7', 'HEAD']);
  if (!count || !sha) return '';
  const dirty = git(['status', '--porcelain', '--untracked-files=no']);
  return `${count}.${sha}${dirty ? '-dirty' : ''}`;
}

export const MILL_BUILD = resolveMillBuild();
