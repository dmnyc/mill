/**
 * Local, grain-themed placeholder names for new Nostr identities. They read as everyday
 * names but each part nods to a grain or to milling. Only used as the local label;
 * nothing is published to the identity's kind:0 profile.
 */
export const GRAIN_FIRST_NAMES = [
  'Milo', // sorghum
  'Riley', // rye clearing
  'Barley',
  'Bran',
  'Ceres', // Roman goddess of grain
  'Rye',
  'Zea', // botanical name for corn
  'Kasha', // toasted buckwheat
  'Emmer', // ancient wheat
  'Millie', // millet
  'Graham', // whole-wheat flour
  'Oatie',
  'Farrah', // farro
  'Amara', // amaranth
  'Durum',
  'Teff',
] as const;

export const GRAIN_LAST_NAMES = [
  'Graham',
  'Wheaton',
  'Miller',
  'Mills',
  'Baker',
  'Fields',
  'Spelt',
  'Farro',
  'Maize',
  'Quinoa',
  'Grainger',
  'Oates',
  'Barlow',
  'Ryland',
  'Thresher',
  'Branford',
  'Millet',
  'Kernel',
] as const;

function randomIndex(length: number, rand?: () => number): number {
  if (rand) return Math.floor(rand() * length) % length;
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! % length;
}

/**
 * Pick a random grain name not already in `taken` (case-insensitive). Falls back to
 * `Identity N` in the unlikely case every combination is in use.
 */
export function pickGrainName(taken: Iterable<string> = [], rand?: () => number): string {
  const used = new Set(Array.from(taken, (n) => n.trim().toLowerCase()));
  const all: string[] = [];
  for (const first of GRAIN_FIRST_NAMES) {
    for (const last of GRAIN_LAST_NAMES) {
      if (first !== last) all.push(`${first} ${last}`);
    }
  }
  const free = all.filter((n) => !used.has(n.toLowerCase()));
  if (free.length === 0) return `Identity ${used.size + 1}`;
  return free[randomIndex(free.length, rand)]!;
}
