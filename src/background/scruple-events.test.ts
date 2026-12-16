import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  planScrupleProviderEvents,
  type ScrupleEventApp,
  type ScrupleEventWallet,
} from './scruple-account-events';

const SHOP = 'https://shop.example';
const GAMES = 'https://games.example';

const walletA: ScrupleEventWallet = { id: 'w-a', primaryAddress: 'xsl1paaaa' };
const walletB: ScrupleEventWallet = { id: 'w-b', primaryAddress: 'xsl1pbbbb' };

function app(
  host: string,
  walletId: string,
  level: ScrupleEventApp['level'] = 'connected',
  isDefaultForSite = true,
): ScrupleEventApp {
  return { host, walletId, level, isDefaultForSite };
}

describe('planScrupleProviderEvents (per-origin account events)', () => {
  it('does not announce the active wallet to a site bound to a different wallet', () => {
    // shop is bound to wallet A. The user switching their active wallet to B changes
    // nothing for shop: the plan is derived from the binding, not the active wallet.
    const plan = planScrupleProviderEvents({
      previous: new Map([[SHOP, walletA.primaryAddress]]),
      apps: [app(SHOP, walletA.id)],
      wallets: [walletA, walletB],
      previousNetwork: 'mainnet',
      nextNetwork: 'mainnet',
      uninitialized: false,
    });
    expect(plan.disconnected).toEqual([]);
    expect(plan.accountChanges).toEqual([]);
    expect(plan.networkOrigins).toEqual([]);
  });

  it('emits only to origins whose bound wallet address actually changed', () => {
    // Network switch re-encodes wallet A's address; games is bound to B and is unaffected.
    const aAfter = { ...walletA, primaryAddress: 'txsl1paaaa' };
    const plan = planScrupleProviderEvents({
      previous: new Map([
        [SHOP, walletA.primaryAddress],
        [GAMES, walletB.primaryAddress],
      ]),
      apps: [app(SHOP, walletA.id), app(GAMES, walletB.id)],
      wallets: [aAfter, walletB],
      previousNetwork: 'mainnet',
      nextNetwork: 'testnet',
      uninitialized: false,
    });
    expect(plan.accountChanges).toEqual([{ address: 'txsl1paaaa', origins: [SHOP] }]);
    expect(plan.networkOrigins.sort()).toEqual([GAMES, SHOP].sort());
    expect(plan.disconnected).toEqual([]);
  });

  it('sends accountsChanged([]) when a site is disconnected, blocked, or its wallet is removed', () => {
    const plan = planScrupleProviderEvents({
      previous: new Map([
        [SHOP, walletA.primaryAddress],
        [GAMES, walletB.primaryAddress],
      ]),
      // shop is now blocked; games' wallet B no longer exists.
      apps: [app(SHOP, walletA.id, 'blocked'), app(GAMES, walletB.id)],
      wallets: [walletA],
      previousNetwork: 'mainnet',
      nextNetwork: 'mainnet',
      uninitialized: false,
    });
    expect(plan.disconnected.sort()).toEqual([GAMES, SHOP].sort());
    expect(plan.next.size).toBe(0);
  });

  it('never targets sites that are not connected (ask or blocked) and stays quiet for new connections', () => {
    const plan = planScrupleProviderEvents({
      previous: new Map(),
      apps: [app(SHOP, walletA.id, 'ask'), app(GAMES, walletB.id, 'blocked')],
      wallets: [walletA, walletB],
      previousNetwork: 'mainnet',
      nextNetwork: 'testnet',
      uninitialized: false,
    });
    expect(plan.disconnected).toEqual([]);
    expect(plan.accountChanges).toEqual([]);
    expect(plan.networkOrigins).toEqual([]);

    const fresh = planScrupleProviderEvents({
      previous: new Map(),
      apps: [app(SHOP, walletA.id)],
      wallets: [walletA],
      previousNetwork: 'mainnet',
      nextNetwork: 'mainnet',
      uninitialized: false,
    });
    // A brand-new connection learns its address from connect(), not from an event.
    expect(fresh.accountChanges).toEqual([]);
    expect(fresh.next.get(SHOP)).toBe(walletA.primaryAddress);
  });

  it('emits the disconnect once on the uninitialized transition, then stays silent', () => {
    const first = planScrupleProviderEvents({
      previous: new Map([[SHOP, walletA.primaryAddress]]),
      apps: [],
      wallets: [],
      previousNetwork: 'mainnet',
      nextNetwork: 'mainnet',
      uninitialized: true,
    });
    expect(first.disconnected).toEqual([SHOP]);

    const repeat = planScrupleProviderEvents({
      previous: first.next,
      apps: [],
      wallets: [],
      previousNetwork: 'mainnet',
      nextNetwork: 'mainnet',
      uninitialized: true,
    });
    expect(repeat.disconnected).toEqual([]);
  });

  it('prefers the bound wallet when a site is connected under several wallets', () => {
    const plan = planScrupleProviderEvents({
      previous: new Map(),
      apps: [app(SHOP, walletA.id, 'connected', false), app(SHOP, walletB.id, 'connected', true)],
      wallets: [walletA, walletB],
      previousNetwork: null,
      nextNetwork: 'mainnet',
      uninitialized: false,
    });
    expect(plan.next.get(SHOP)).toBe(walletB.primaryAddress);
  });
});

describe('scruple-content.ts event delivery', () => {
  type Listener = (msg: unknown) => void;
  let runtimeListener: Listener | null;
  let postMessage: ReturnType<typeof vi.fn>;
  const g = globalThis as Record<string, unknown>;

  beforeEach(async () => {
    runtimeListener = null;
    postMessage = vi.fn();
    const win: Record<string, unknown> = {
      location: { protocol: 'https:', origin: 'https://shop.example' },
      addEventListener: vi.fn(),
      postMessage,
    };
    win.top = win;
    g.window = win;
    g.document = {
      createElement: () => ({ remove: vi.fn() }),
      head: { appendChild: vi.fn() },
    };
    g.chrome = {
      runtime: {
        getURL: (p: string) => `chrome-extension://mill/${p}`,
        sendMessage: vi.fn(),
        onMessage: {
          addListener: (cb: Listener) => {
            runtimeListener = cb;
          },
        },
      },
    };
    vi.resetModules();
    await import('../provider/scruple-content');
  });

  afterEach(() => {
    delete g.window;
    delete g.document;
    delete g.chrome;
  });

  const event = (allowedOrigins?: unknown) => ({
    channel: 'mill-scruple-event',
    event: 'accountsChanged',
    payload: ['xsl1paaaa'],
    allowedOrigins,
  });

  it('drops events that carry no allowedOrigins list', () => {
    expect(runtimeListener).toBeTypeOf('function');
    runtimeListener!(event(undefined));
    runtimeListener!(event('https://shop.example'));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('drops events addressed to other origins, including an empty list', () => {
    runtimeListener!(event(['https://other.example']));
    runtimeListener!(event([]));
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('delivers events addressed to this origin only', () => {
    runtimeListener!(event(['https://other.example', 'https://shop.example']));
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0]![0]).toMatchObject({
      channel: 'mill-scruple',
      direction: 'ext-to-page',
      pushEvent: 'accountsChanged',
      payload: ['xsl1paaaa'],
    });
  });
});
