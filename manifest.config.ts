import { defineManifest } from '@crxjs/vite-plugin';
import { buildChromeManifest, resolveMillFlavor } from './manifest.shared';

const flavor = resolveMillFlavor();
const chromeManifest = buildChromeManifest(flavor);

export default defineManifest(chromeManifest as unknown as Parameters<typeof defineManifest>[0]);
