import { defineManifest } from '@crxjs/vite-plugin';
import { MILL_SHARED_MANIFEST } from './manifest.shared';

// Chrome MV3 manifest (min Chrome 116) with Side Panel, Offscreen Document, and COOP/COEP for SharedArrayBuffer.
const chromeManifest = {
  ...MILL_SHARED_MANIFEST,
  minimum_chrome_version: '116',
  permissions: ['sidePanel', 'offscreen', 'storage', 'alarms'],
  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module' as const,
  },
};

export default defineManifest(chromeManifest as unknown as Parameters<typeof defineManifest>[0]);
