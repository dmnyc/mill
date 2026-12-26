import type { EcashNetwork } from './host-core';

/** A federation Mill can suggest. Suggesting is not joining: the user still reviews and joins it. */
export interface KnownFederation {
  /** Pinned ID. A gateway that serves any other federation is refused. */
  federationId: string;
  network: EcashNetwork;
  threshold: number;
  guardians: Array<{ name: string; url: string }>;
}

export const KNOWN_FEDERATIONS: readonly KnownFederation[] = [
  {
    federationId: '927995125a1100a2e1ee6d56d048632008d18a52911047bec85b2f7ffbf0f9f5',
    network: 'mainnet',
    threshold: 4,
    guardians: [
      { name: 'satoshirouter', url: 'https://scruple.satoshirouter.com' },
      { name: 'grownostr', url: 'https://scruple.grownostr.org' },
      { name: 'nostrlobby', url: 'https://scruple.nostrlobby.com' },
      { name: 'scruple-eu', url: 'https://mint.scruple.eu' },
      { name: 'peekbtc', url: 'https://scruple.peekbtc.com' },
    ],
  },
];
