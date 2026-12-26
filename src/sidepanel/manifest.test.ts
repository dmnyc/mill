import { describe, expect, it } from 'vitest';
import { buildChromeManifest, buildFirefoxManifest, MILL_NAME } from '../../manifest.shared';
import { getMainTabs, tabForScreen } from './navigation';

describe('Mill manifests and navigation', () => {
  it('builds Chrome and Firefox manifests with the wallet name, strict CSP, and no isolation headers', () => {
    const chrome = buildChromeManifest();
    const firefox = buildFirefoxManifest();

    for (const manifest of [chrome, firefox]) {
      expect(manifest.name).toBe(MILL_NAME);
      expect(manifest.name).toBe('Mill | Post-Quantum Scruple Wallet');
      expect('cross_origin_opener_policy' in manifest).toBe(false);
      expect('cross_origin_embedder_policy' in manifest).toBe(false);
      expect(manifest.content_security_policy.extension_pages).toBe(
        "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
      );
      expect(manifest.host_permissions).toContain('https://electrum.scruple.money/*');
      expect(manifest.host_permissions).not.toContain('https://explorer.scruple.money/*');
    }

    expect(chrome.minimum_chrome_version).toBe('116');
    expect(chrome.permissions).toEqual(['sidePanel', 'storage', 'alarms', 'offscreen']);
    expect(firefox.browser_specific_settings.gecko.id).toBe('mill@scruple.money');
  });

  it('keeps the tab bar to four tabs', () => {
    expect(getMainTabs()).toEqual([
      { id: 'wallet', label: 'Wallet' },
      { id: 'explorer', label: 'Explorer' },
      { id: 'nostr', label: 'Nostr' },
      { id: 'settings', label: 'Settings' },
    ]);
  });

  it('highlights Wallet on the screens about a wallet', () => {
    expect(tabForScreen('ecash')).toBe('wallet');
    expect(tabForScreen('coins')).toBe('wallet');
    expect(tabForScreen('explorer')).toBe('explorer');
    expect(tabForScreen('settings')).toBe('settings');
  });
});
