import pkg from './package.json' with { type: 'json' };

export type MillFlavor = 'store' | 'full';

export function resolveMillFlavor(raw: string | undefined = process.env.VITE_MILL_FLAVOR): MillFlavor {
  if (!raw || raw === 'store') return 'store';
  if (raw === 'full') return 'full';
  throw new Error(`Invalid VITE_MILL_FLAVOR="${raw}". Expected "store" or "full".`);
}

export function isMiningFlavor(flavor: MillFlavor): boolean {
  return flavor === 'full';
}

export const MILL_VERSION = pkg.version;
export const MILL_SHORT_NAME = 'Mill';

export const MILL_STORE_NAME = 'Mill | Post-Quantum Scruple Wallet';
export const MILL_STORE_DESCRIPTION =
  'Independent browser extension wallet for Scruple (XSL / ℈).';

export const MILL_FULL_NAME = 'Mill | Post-Quantum Scruple Wallet & Miner';
export const MILL_FULL_DESCRIPTION =
  'Independent browser extension wallet and CPU miner for Scruple (XSL / ℈).';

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

export const MILL_EXPLORER_HOST_PERMISSION = 'https://explorer.scruple.money/*' as const;

export const MILL_OPTIONAL_HOST_PERMISSIONS = [
  'http://*/*',
  'https://*/*',
] as const;

export const MILL_EXTENSION_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

export function buildSharedManifest(flavor: MillFlavor = resolveMillFlavor()) {
  const mining = isMiningFlavor(flavor);
  const base = {
    manifest_version: 3 as const,
    name: mining ? MILL_FULL_NAME : MILL_STORE_NAME,
    short_name: MILL_SHORT_NAME,
    version: MILL_VERSION,
    description: mining ? MILL_FULL_DESCRIPTION : MILL_STORE_DESCRIPTION,
    icons: { ...MILL_ICONS },
    action: {
      default_title: MILL_SHORT_NAME,
      default_icon: { ...MILL_ICONS },
    },
    host_permissions: [...MILL_LOOPBACK_HOST_PERMISSIONS, MILL_EXPLORER_HOST_PERMISSION],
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

  // COOP/COEP headers are only included in the `full` flavor for SharedArrayBuffer RandomX Light cache.
  if (mining) {
    return {
      ...base,
      cross_origin_opener_policy: {
        value: 'same-origin' as const,
      },
      cross_origin_embedder_policy: {
        value: 'require-corp' as const,
      },
    };
  }

  return base;
}

export function buildChromeManifest(flavor: MillFlavor = resolveMillFlavor()) {
  const mining = isMiningFlavor(flavor);
  return {
    ...buildSharedManifest(flavor),
    minimum_chrome_version: '116',
    permissions: mining
      ? ['sidePanel', 'offscreen', 'storage', 'alarms']
      : ['sidePanel', 'storage', 'alarms'],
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

export function buildFirefoxManifest(flavor: MillFlavor = resolveMillFlavor()) {
  return {
    ...buildSharedManifest(flavor),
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
