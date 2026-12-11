import { describe, expect, it } from 'vitest';
import {
  buildChromeManifest,
  buildFirefoxManifest,
  isMiningFlavor,
  MILL_FULL_NAME,
  MILL_STORE_NAME,
  resolveMillFlavor,
} from '../../manifest.shared';
import { getMainTabs } from './navigation';

describe('Mill compile-time flavor split (store vs full)', () => {
  it('resolves store as default and rejects invalid flavor strings', () => {
    expect(resolveMillFlavor(undefined)).toBe('store');
    expect(resolveMillFlavor('')).toBe('store');
    expect(resolveMillFlavor('store')).toBe('store');
    expect(resolveMillFlavor('full')).toBe('full');
    expect(isMiningFlavor('store')).toBe(false);
    expect(isMiningFlavor('full')).toBe(true);
    expect(() => resolveMillFlavor('unknown')).toThrow(/Invalid VITE_MILL_FLAVOR/);
  });

  it('builds store manifests without mining copy or COOP/COEP headers', () => {
    const chrome = buildChromeManifest('store');
    const firefox = buildFirefoxManifest('store');

    for (const manifest of [chrome, firefox]) {
      expect(manifest.name).toBe(MILL_STORE_NAME);
      expect(manifest.name).toBe('Mill | Post-Quantum Scruple Wallet');
      expect(manifest.description).not.toMatch(/\b(miner|mining)\b/i);
      expect('cross_origin_opener_policy' in manifest).toBe(false);
      expect('cross_origin_embedder_policy' in manifest).toBe(false);
      expect(manifest.content_security_policy.extension_pages).toBe(
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
      );
      expect(manifest.host_permissions).toContain('https://electrum.scruple.money/*');
      expect(manifest.host_permissions).not.toContain('https://explorer.scruple.money/*');
    }

    expect(chrome.minimum_chrome_version).toBe('116');
    expect(chrome.permissions).toEqual(['sidePanel', 'storage', 'alarms']);
    expect(firefox.browser_specific_settings.gecko.id).toBe('mill@scruple.money');
  });

  it('builds full manifests with wallet+miner metadata and COOP/COEP headers', () => {
    const chrome = buildChromeManifest('full');
    const firefox = buildFirefoxManifest('full');

    for (const manifest of [chrome, firefox]) {
      expect(manifest.name).toBe(MILL_FULL_NAME);
      expect(manifest.name).toBe('Mill | Post-Quantum Scruple Wallet & Miner');
      expect(manifest.description).toMatch(/miner/i);
      expect('cross_origin_opener_policy' in manifest && manifest.cross_origin_opener_policy).toEqual({
        value: 'same-origin',
      });
      expect(
        'cross_origin_embedder_policy' in manifest && manifest.cross_origin_embedder_policy,
      ).toEqual({
        value: 'require-corp',
      });
    }
  });

  it('exposes 5 tabs in store flavor (Explorer in place of Mine) and 5 tabs in full flavor', () => {
    const storeTabs = getMainTabs(false);
    expect(storeTabs.map((t) => t.id)).toEqual(['wallet', 'explorer', 'coins', 'nostr', 'settings']);
    expect(storeTabs.map((t) => t.label)).toEqual([
      'Wallet',
      'Explorer',
      'Coins',
      'Nostr',
      'Settings',
    ]);
    expect(storeTabs.some((t) => t.id === 'mine')).toBe(false);

    const fullTabs = getMainTabs(true);
    expect(fullTabs.map((t) => t.id)).toEqual(['wallet', 'mine', 'coins', 'nostr', 'settings']);
    expect(fullTabs.map((t) => t.label)).toEqual(['Wallet', 'Mine', 'Coins', 'Nostr', 'Settings']);
  });
});
