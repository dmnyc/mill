/**
 * Pure planning of `window.scruple` provider events.
 *
 * Account events are computed per connected origin from the wallet that origin is bound to
 * (never from the globally active wallet), and are addressed only to the origins affected.
 */

export interface ScrupleEventApp {
  host: string; // normalized origin (`scheme://host[:port]`)
  walletId: string;
  level: 'blocked' | 'ask' | 'connected';
  isDefaultForSite: boolean;
}

export interface ScrupleEventWallet {
  id: string;
  primaryAddress: string;
}

export interface ScrupleEventPlanInput {
  /** Last address each connected origin was told about. */
  previous: ReadonlyMap<string, string>;
  apps: readonly ScrupleEventApp[];
  wallets: readonly ScrupleEventWallet[];
  previousNetwork: string | null;
  nextNetwork: string;
  uninitialized: boolean;
}

export interface ScrupleEventPlan {
  /** Origins that lost their connection (or whose wallet vanished): send `accountsChanged([])`. */
  disconnected: string[];
  /** Origins whose bound wallet address changed, grouped by new address. */
  accountChanges: Array<{ address: string; origins: string[] }>;
  /** Connected origins to notify when the network changed. */
  networkOrigins: string[];
  /** State to remember after these events are sent. */
  next: Map<string, string>;
}

export function planScrupleProviderEvents(input: ScrupleEventPlanInput): ScrupleEventPlan {
  if (input.uninitialized) {
    return {
      disconnected: Array.from(input.previous.keys()),
      accountChanges: [],
      networkOrigins: [],
      next: new Map(),
    };
  }

  const next = new Map<string, string>();
  const addressOf = (walletId: string) =>
    input.wallets.find((w) => w.id === walletId)?.primaryAddress || null;

  // Prefer the wallet the site is bound to; fall back to any wallet it is connected with.
  for (const app of input.apps) {
    if (app.level !== 'connected' || !app.isDefaultForSite) continue;
    const addr = addressOf(app.walletId);
    if (addr) next.set(app.host, addr);
  }
  for (const app of input.apps) {
    if (app.level !== 'connected' || next.has(app.host)) continue;
    const addr = addressOf(app.walletId);
    if (addr) next.set(app.host, addr);
  }

  const disconnected: string[] = [];
  for (const origin of input.previous.keys()) {
    if (!next.has(origin)) disconnected.push(origin);
  }

  const byAddress = new Map<string, string[]>();
  for (const [origin, address] of next) {
    const before = input.previous.get(origin);
    // A brand-new connection gets its address from connect(); only real changes emit.
    if (before !== undefined && before !== address) {
      const list = byAddress.get(address) ?? [];
      list.push(origin);
      byAddress.set(address, list);
    }
  }

  const networkOrigins =
    input.previousNetwork !== null && input.previousNetwork !== input.nextNetwork
      ? Array.from(next.keys())
      : [];

  return {
    disconnected,
    accountChanges: Array.from(byAddress, ([address, origins]) => ({ address, origins })),
    networkOrigins,
    next,
  };
}
