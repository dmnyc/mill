/** Build ID baked in at bundle time (`<commit count>.<short sha>[-dirty]`); empty if unknown. */
export const MILL_BUILD = typeof __MILL_BUILD__ !== 'undefined' ? __MILL_BUILD__ : '';

/** `Mill v0.2.0 build 100.0f85197`, or `Mill v0.2.0` when the build ID is unknown. */
export function formatMillVersion(version: string, build: string = MILL_BUILD): string {
  return `Mill v${version}${build ? ` build ${build}` : ''}`;
}
