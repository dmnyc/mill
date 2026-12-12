import { defineManifest } from '@crxjs/vite-plugin';
import { buildChromeManifest } from './manifest.shared';

const chromeManifest = buildChromeManifest();

export default defineManifest(chromeManifest as unknown as Parameters<typeof defineManifest>[0]);
