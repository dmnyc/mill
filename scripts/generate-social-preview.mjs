import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'docs');
const outPath = path.join(outDir, 'social-preview.png');

const WIDTH = 1280;
const HEIGHT = 640;

const candidateFonts = [
  '/Library/Fonts/SF-Pro-Display-Medium.otf',
  '/Library/Fonts/SF-Pro-Display-Regular.otf',
  '/Library/Fonts/SF-Pro-Display-Semibold.otf',
  '/System/Library/Fonts/SFNS.ttf',
  '/System/Library/Fonts/Apple Symbols.ttf',
  '/System/Library/Fonts/Supplemental/STIXTwoMath.otf',
];
const fontFiles = candidateFonts.filter((p) => fs.existsSync(p));

const SANS_DISPLAY = 'SF Pro Display, Helvetica Neue, sans-serif';
const SCRUPLE_GLYPH = '<tspan font-family="Apple Symbols, STIX Two Math">&#8456;</tspan>';

// Subtle architectural background dot grid
const gridDots = [];
for (let x = 48; x <= WIDTH - 48; x += 48) {
  for (let y = 40; y <= HEIGHT - 40; y += 48) {
    gridDots.push(`<circle cx="${x}" cy="${y}" r="1.1" fill="#463f30" opacity="0.28" />`);
  }
}

// Center the Mill wordmark (visual bounds x: 12..217 -> center 114.5, y: 10..114 -> height 104)
const LOGO_SCALE = 2.25;
const LOGO_X = (WIDTH / 2 - 114.5 * LOGO_SCALE).toFixed(2);
const LOGO_Y = 140;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" fill="none">
  <defs>
    <radialGradient id="ochreGlow" cx="50%" cy="44%" r="48%">
      <stop offset="0%" stop-color="#c4923f" stop-opacity="0.18" />
      <stop offset="55%" stop-color="#c4923f" stop-opacity="0.05" />
      <stop offset="100%" stop-color="#12100b" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="stalkGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#e8c47a" />
      <stop offset="55%" stop-color="#d49b4b" />
      <stop offset="100%" stop-color="#c4923f" />
    </linearGradient>
    <clipPath id="canvasClip">
      <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" />
    </clipPath>
  </defs>

  <g clip-path="url(#canvasClip)">
    <!-- Deep Dark Umber Base -->
    <rect width="${WIDTH}" height="${HEIGHT}" fill="#12100b" />
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#ochreGlow)" />

    <!-- Subtle Dot Grid -->
    <g>
      ${gridDots.join('\n      ')}
    </g>

    <!-- Subtle Perimeter Frame -->
    <rect x="24" y="24" width="${WIDTH - 48}" height="${HEIGHT - 48}" rx="20" fill="none" stroke="#2e291f" stroke-width="1.5" />

    <!-- Centered Mill Official Wordmark -->
    <g transform="translate(${LOGO_X}, ${LOGO_Y}) scale(${LOGO_SCALE})">
      <!-- m -->
      <path fill="#f3efe4" d="M12 44 H25.2 V53.6 C29.4 46.8 36.4 42.8 45.2 42.8 C54.8 42.8 61.6 46.9 65.4 54.4 C70.2 46.9 77.6 42.8 86.8 42.8 C102.6 42.8 112 52.6 112 69.2 V114 H98 V70.8 C98 60.6 92.6 55.2 83.4 55.2 C74.4 55.2 69 61 69 71.2 V114 H55 V70.8 C55 60.6 49.6 55.2 40.4 55.2 C31.4 55.2 26 61 26 71.2 V114 H12 V44 Z" />
      <!-- i (3-tier grain head + vertical stalk in harvest ochre) -->
      <g fill="url(#stalkGrad)">
        <g transform="translate(120.5, 6) scale(0.67)">
          <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
          <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
          <path d="M8 61 C8 81 19.5 92 32 92 C44.5 92 56 81 56 61 C44.5 61 36.2 71.5 35.2 85.2 L28.8 85.2 C27.8 71.5 19.5 61 8 61 Z" />
          <path d="M8 88 C8 108 19.5 119 32 119 C44.5 119 56 108 56 88 C44.5 88 36.2 98.5 35.2 112.2 L28.8 112.2 C27.8 98.5 19.5 88 8 88 Z" />
        </g>
        <rect x="137.5" y="84" width="9" height="30" />
      </g>
      <!-- l -->
      <rect fill="#f3efe4" x="172" y="12" width="14" height="102" />
      <!-- l -->
      <rect fill="#f3efe4" x="203" y="12" width="14" height="102" />
    </g>

    <!-- Single-Line Tagline -->
    <text x="${WIDTH / 2}" y="470" text-anchor="middle" fill="#c2baa8" font-family="${SANS_DISPLAY}" font-size="34" font-weight="400" letter-spacing="-0.3">Post-quantum browser wallet for Scruple (${SCRUPLE_GLYPH} XSL)</text>
  </g>
</svg>`;

fs.mkdirSync(outDir, { recursive: true });
const resvg = new Resvg(svg, {
  fitTo: { mode: 'width', value: WIDTH },
  shapeRendering: 2,
  textRendering: 2,
  font: {
    fontFiles,
    loadSystemFonts: false,
    defaultFontFamily: 'SF Pro Display',
  },
});

const rendered = resvg.render();
if (rendered.width !== WIDTH || rendered.height !== HEIGHT) {
  throw new Error(`Expected ${WIDTH}x${HEIGHT}, got ${rendered.width}x${rendered.height}`);
}

const pngBuffer = rendered.asPng();
fs.writeFileSync(outPath, pngBuffer);
console.log(
  `Generated ${path.relative(rootDir, outPath)} (${rendered.width}x${rendered.height}, ${pngBuffer.length} bytes)`,
);
