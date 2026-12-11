import { describe, expect, it } from 'vitest';
import { formatMillVersion } from './version';
import { resolveMillBuild } from '../../build-info';

describe('formatMillVersion', () => {
  it('appends the build ID when known', () => {
    expect(formatMillVersion('0.2.0', '100.0f85197')).toBe('Mill v0.2.0 build 100.0f85197');
    expect(formatMillVersion('0.2.0', '')).toBe('Mill v0.2.0');
  });

  it('resolves a git build ID, or honors MILL_BUILD', () => {
    expect(resolveMillBuild('ci-42')).toBe('ci-42');
    expect(resolveMillBuild(undefined)).toMatch(/^(\d+\.[0-9a-f]{7}(-dirty)?)?$/);
  });
});
