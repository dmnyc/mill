import pkg from './package.json' with { type: 'json' };

export const MILL_VERSION = pkg.version;
export const MILL_NAME = 'Mill — Scruple Wallet & Miner';
export const MILL_SHORT_NAME = 'Mill';
export const MILL_DESCRIPTION =
  'Independent browser extension wallet and CPU miner for Scruple (XSL / ℈).';

export const MILL_ENGINE_PORT = 'mill-engine';
export const MILL_KEYSTORE_FORMAT = 'mill-keystore-v1';
export const MILL_USER_AGENT = `mill/${MILL_VERSION}`;
export const MILL_GECKO_ID = 'mill@scruple.money';

export const MILL_ICONS = {
  '16': 'icons/icon-16.png',
  '32': 'icons/icon-32.png',
  '48': 'icons/icon-48.png',
  '128': 'icons/icon-128.png',
} as const;

export const MILL_OPTIONAL_HOST_PERMISSIONS = [
  'http://127.0.0.1/*',
  'http://localhost/*',
  'http://*/*',
  'https://*/*',
] as const;

export const MILL_EXTENSION_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";

export const MILL_SHARED_MANIFEST = {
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
  optional_host_permissions: [...MILL_OPTIONAL_HOST_PERMISSIONS],
  cross_origin_opener_policy: {
    value: 'same-origin',
  },
  cross_origin_embedder_policy: {
    value: 'require-corp',
  },
  content_security_policy: {
    extension_pages: MILL_EXTENSION_CSP,
  },
} as const;

export function buildFirefoxManifest() {
  return {
    ...MILL_SHARED_MANIFEST,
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
      type: 'module',
    },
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
