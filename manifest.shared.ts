import pkg from './package.json' with { type: 'json' };

export const MILL_VERSION = pkg.version;
export const MILL_SHORT_NAME = 'Mill';

export const MILL_NAME = 'Mill | Post-Quantum Scruple Wallet';
export const MILL_DESCRIPTION =
  'Independent browser extension wallet for Scruple (XSL / ℈).';

export const MILL_ENGINE_PORT = 'mill-engine';
export const MILL_KEYSTORE_FORMAT = 'mill-keystore-v2';
export const MILL_VAULT_BACKUP_FORMAT = 'mill-vault-backup-v1';
export const MILL_USER_AGENT = `mill/${MILL_VERSION}`;
export const MILL_GECKO_ID = 'mill@scruple.money';

export const MILL_ICONS = {
  '16': 'icons/icon-16.png',
  '32': 'icons/icon-32.png',
  '48': 'icons/icon-48.png',
  '128': 'icons/icon-128.png',
} as const;

export const MILL_LOOPBACK_HOST_PERMISSIONS = [
  'http://127.0.0.1/*',
  'http://localhost/*',
] as const;

export const MILL_ELECTRUM_HOST_PERMISSION = 'https://electrum.scruple.money/*' as const;

export const MILL_OPTIONAL_HOST_PERMISSIONS = [
  'http://*/*',
  'https://*/*',
] as const;

export const MILL_EXTENSION_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

export function buildSharedManifest() {
  return {
    manifest_version: 3 as const,
    name: MILL_NAME,
    short_name: MILL_SHORT_NAME,
    version: MILL_VERSION,
    description: MILL_DESCRIPTION,
    icons: { ...MILL_ICONS },
    action: {
      default_title: MILL_SHORT_NAME,
      default_icon: { ...MILL_ICONS },
    },
    host_permissions: [...MILL_LOOPBACK_HOST_PERMISSIONS, MILL_ELECTRUM_HOST_PERMISSION],
    optional_host_permissions: [...MILL_OPTIONAL_HOST_PERMISSIONS],
    content_security_policy: {
      extension_pages: MILL_EXTENSION_CSP,
    },
    web_accessible_resources: [
      {
        resources: ['nostr-page.js'],
        matches: ['http://*/*', 'https://*/*'],
      },
    ],
  };
}

export function buildChromeManifest() {
  return {
    ...buildSharedManifest(),
    minimum_chrome_version: '116',
    // `offscreen` hosts the eCash proving Worker (MV3 service workers cannot spawn Workers).
    permissions: ['sidePanel', 'storage', 'alarms', 'offscreen'],
    side_panel: {
      default_path: 'src/sidepanel/index.html',
    },
    background: {
      service_worker: 'src/background/index.ts',
      type: 'module' as const,
    },
    content_scripts: [
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['src/provider/nostr-content.ts'],
        run_at: 'document_start' as const,
        all_frames: false,
      },
    ],
  };
}

export function buildFirefoxManifest() {
  return {
    ...buildSharedManifest(),
    permissions: ['storage', 'alarms'],
    sidebar_action: {
      default_title: MILL_SHORT_NAME,
      default_panel: 'src/sidepanel/index.html',
      default_icon: {
        '16': MILL_ICONS['16'],
        '32': MILL_ICONS['32'],
      },
    },
    background: {
      scripts: ['background.js'],
      type: 'module' as const,
    },
    content_scripts: [
      {
        matches: ['http://*/*', 'https://*/*'],
        js: ['nostr-content.js'],
        run_at: 'document_start' as const,
        all_frames: false,
      },
    ],
    browser_specific_settings: {
      gecko: {
        id: MILL_GECKO_ID,
        strict_min_version: '128.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  };
}
