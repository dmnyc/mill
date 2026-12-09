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

// Discover crisp macOS system fonts if available for Resvg rendering.
const candidateFonts = [
  '/Library/Fonts/SF-Pro-Display-Bold.otf',
  '/Library/Fonts/SF-Pro-Display-Semibold.otf',
  '/Library/Fonts/SF-Pro-Display-Medium.otf',
  '/Library/Fonts/SF-Pro-Display-Regular.otf',
  '/Library/Fonts/SF-Pro-Text-Semibold.otf',
  '/Library/Fonts/SF-Pro-Text-Medium.otf',
  '/Library/Fonts/SF-Pro-Text-Regular.otf',
  '/Library/Fonts/SourceCodePro-Medium.ttf',
  '/System/Library/Fonts/Menlo.ttc',
  '/System/Library/Fonts/SFNSMono.ttf',
  '/System/Library/Fonts/SFNS.ttf',
  '/System/Library/Fonts/Apple Symbols.ttf',
  '/System/Library/Fonts/Supplemental/STIXTwoMath.otf',
];
const fontFiles = candidateFonts.filter((p) => fs.existsSync(p));

const SANS_DISPLAY = 'SF Pro Display, Helvetica Neue, sans-serif';
const SANS_TEXT = 'SF Pro Text, SF Pro Display, Helvetica Neue, sans-serif';
const MONO = 'Menlo, Source Code Pro, SF Mono, monospace';
const SCRUPLE_GLYPH = '<tspan font-family="Apple Symbols, STIX Two Math">&#8456;</tspan>';
const SWAP_GLYPH = '<tspan font-family="Apple Symbols, Menlo">&#8644;</tspan>';

// Subtle architectural background dot grid
const gridDots = [];
for (let x = 48; x <= WIDTH - 48; x += 40) {
  for (let y = 40; y <= HEIGHT - 40; y += 40) {
    gridDots.push(`<circle cx="${x}" cy="${y}" r="1.15" fill="#463f30" opacity="0.34" />`);
  }
}

// Floating rotated grain kernels (matching Mill's hidden-value / ambient grain glyph)
const grainPath = 'M0 -11 C5.5 -6.8 5.5 2.2 0 7 C-5.5 2.2 -5.5 -6.8 0 -11 Z';
const floatingGrains = [
  { x: 642, y: 112, s: 1.0, r: -24, o: 0.28 },
  { x: 688, y: 184, s: 0.72, r: 34, o: 0.2 },
  { x: 616, y: 512, s: 0.85, r: -14, o: 0.24 },
  { x: 1218, y: 132, s: 0.9, r: 22, o: 0.25 },
  { x: 1226, y: 518, s: 1.05, r: -30, o: 0.22 },
  { x: 74, y: 522, s: 0.75, r: 18, o: 0.2 },
];

const grainElements = floatingGrains
  .map(
    (g) =>
      `<g transform="translate(${g.x}, ${g.y}) rotate(${g.r}) scale(${g.s})" opacity="${g.o}"><path d="${grainPath}" fill="#c4923f" /></g>`,
  )
  .join('\n    ');

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" fill="none">
  <defs>
    <radialGradient id="ochreGlow" cx="28%" cy="44%" r="52%">
      <stop offset="0%" stop-color="#c4923f" stop-opacity="0.18" />
      <stop offset="55%" stop-color="#c4923f" stop-opacity="0.05" />
      <stop offset="100%" stop-color="#12100b" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="earthGlow" cx="84%" cy="76%" r="44%">
      <stop offset="0%" stop-color="#c0562f" stop-opacity="0.14" />
      <stop offset="60%" stop-color="#c4923f" stop-opacity="0.04" />
      <stop offset="100%" stop-color="#12100b" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="stalkGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#e8c47a" />
      <stop offset="55%" stop-color="#d49b4b" />
      <stop offset="100%" stop-color="#c4923f" />
    </linearGradient>
    <linearGradient id="cardEdge" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#c4923f" stop-opacity="0.42" />
      <stop offset="35%" stop-color="#463f30" stop-opacity="0.65" />
      <stop offset="100%" stop-color="#2e291f" stop-opacity="0.9" />
    </linearGradient>
    <linearGradient id="panelBg" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#211c14" />
      <stop offset="100%" stop-color="#17140d" />
    </linearGradient>
    <filter id="cardShadow" x="-10%" y="-10%" width="120%" height="125%">
      <feDropShadow dx="0" dy="18" stdDeviation="24" flood-color="#000000" flood-opacity="0.52" />
    </filter>
    <clipPath id="canvasClip">
      <rect x="0" y="0" width="${WIDTH}" height="${HEIGHT}" />
    </clipPath>
  </defs>

  <g clip-path="url(#canvasClip)">
    <!-- Deep Dark Umber Base -->
    <rect width="${WIDTH}" height="${HEIGHT}" fill="#12100b" />
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#ochreGlow)" />
    <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#earthGlow)" />

    <!-- Subtle Dot Grid -->
    <g>
      ${gridDots.join('\n      ')}
    </g>

    <!-- Oversized Subtle Grain-Stalk Watermark -->
    <g transform="translate(520, -28) scale(4.25)" fill="#c4923f" opacity="0.045">
      <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
      <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
      <path d="M8 61 C8 81 19.5 92 32 92 C44.5 92 56 81 56 61 C44.5 61 36.2 71.5 35.2 85.2 L28.8 85.2 C27.8 71.5 19.5 61 8 61 Z" />
      <path d="M8 88 C8 108 19.5 119 32 119 C44.5 119 56 108 56 88 C44.5 88 36.2 98.5 35.2 112.2 L28.8 112.2 C27.8 98.5 19.5 88 8 88 Z" />
      <rect x="25.25" y="116" width="13.5" height="45" />
    </g>

    <!-- Floating Rotated Grain Accents -->
    ${grainElements}

    <!-- Subtle Perimeter Frame -->
    <rect x="20" y="20" width="${WIDTH - 40}" height="${HEIGHT - 40}" rx="20" fill="none" stroke="#2e291f" stroke-width="1.5" />

    <!-- ====================================================== -->
    <!-- LEFT COLUMN: Brand Identity & Positioning              -->
    <!-- ====================================================== -->

    <!-- Eyebrow Pill -->
    <g transform="translate(88, 92)">
      <rect x="0" y="0" width="318" height="34" rx="17" fill="#1c1811" stroke="#c4923f" stroke-opacity="0.4" stroke-width="1.25" />
      <g transform="translate(20, 17) scale(0.7)">
        <path d="${grainPath}" fill="#d49b4b" />
      </g>
      <text x="36" y="21.5" fill="#e8c47a" font-family="${MONO}" font-size="12" font-weight="600" letter-spacing="1.2">SCRUPLE ECOSYSTEM · XSL</text>
    </g>

    <!-- Mill Official Wordmark (scaled 1.56x from 229x128 viewBox -> ~357x200) -->
    <g transform="translate(69, 146) scale(1.56)">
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

    <!-- Editorial Tagline -->
    <text x="88" y="384" fill="#f3efe4" font-family="${SANS_DISPLAY}" font-size="34" font-weight="600" letter-spacing="-0.6">Post-quantum browser wallet</text>
    <text x="88" y="426" fill="#c2baa8" font-family="${SANS_DISPLAY}" font-size="28" font-weight="400" letter-spacing="-0.3">for Scruple (${SCRUPLE_GLYPH} XSL)</text>

    <!-- Feature Chips -->
    <g transform="translate(88, 466)">
      <rect x="0" y="0" width="122" height="34" rx="10" fill="#1c1811" stroke="#2e291f" stroke-width="1.25" />
      <text x="61" y="21.5" text-anchor="middle" fill="#e8c47a" font-family="${MONO}" font-size="12" font-weight="600">SQIsign L1</text>

      <rect x="134" y="0" width="198" height="34" rx="10" fill="#1c1811" stroke="#2e291f" stroke-width="1.25" />
      <text x="233" y="21.5" text-anchor="middle" fill="#c2baa8" font-family="${MONO}" font-size="12" font-weight="500">Chrome &amp; Firefox MV3</text>

      <rect x="344" y="0" width="146" height="34" rx="10" fill="#1c1811" stroke="#2e291f" stroke-width="1.25" />
      <text x="417" y="21.5" text-anchor="middle" fill="#c2baa8" font-family="${MONO}" font-size="12" font-weight="500">Self-Custodial</text>

      <rect x="502" y="0" width="64" height="34" rx="10" fill="#1c1811" stroke="#2e291f" stroke-width="1.25" />
      <text x="534" y="21.5" text-anchor="middle" fill="#82a878" font-family="${MONO}" font-size="12" font-weight="600">MIT</text>
    </g>

    <!-- ====================================================== -->
    <!-- RIGHT COLUMN: Stylized Mill Side-Panel Wallet Preview  -->
    <!-- ====================================================== -->
    <g transform="translate(756, 76)" filter="url(#cardShadow)">
      <!-- Side-panel shell -->
      <rect x="0" y="0" width="436" height="466" rx="22" fill="url(#panelBg)" stroke="url(#cardEdge)" stroke-width="1.5" />

      <!-- Header Bar -->
      <path d="M1 22 C1 10.4 10.4 1 22 1 H414 C425.6 1 435 10.4 435 22 V56 H1 V22 Z" fill="#1c1811" />
      <line x1="1" y1="56" x2="435" y2="56" stroke="#2e291f" stroke-width="1" />

      <!-- Mini Mill Mark in Header -->
      <g transform="translate(18, 13) scale(0.24)">
        <path fill="#f3efe4" d="M12 44 H25.2 V53.6 C29.4 46.8 36.4 42.8 45.2 42.8 C54.8 42.8 61.6 46.9 65.4 54.4 C70.2 46.9 77.6 42.8 86.8 42.8 C102.6 42.8 112 52.6 112 69.2 V114 H98 V70.8 C98 60.6 92.6 55.2 83.4 55.2 C74.4 55.2 69 61 69 71.2 V114 H55 V70.8 C55 60.6 49.6 55.2 40.4 55.2 C31.4 55.2 26 61 26 71.2 V114 H12 V44 Z" />
        <g fill="#c4923f">
          <g transform="translate(120.5, 6) scale(0.67)">
            <path d="M32 6 C43 14.5 43 32.5 32 42 C21 32.5 21 14.5 32 6 Z" />
            <path d="M8 34 C8 54 19.5 65 32 65 C44.5 65 56 54 56 34 C44.5 34 36.2 44.5 35.2 58.2 L28.8 58.2 C27.8 44.5 19.5 34 8 34 Z" />
            <path d="M8 61 C8 81 19.5 92 32 92 C44.5 92 56 81 56 61 C44.5 61 36.2 71.5 35.2 85.2 L28.8 85.2 C27.8 71.5 19.5 61 8 61 Z" />
            <path d="M8 88 C8 108 19.5 119 32 119 C44.5 119 56 108 56 88 C44.5 88 36.2 98.5 35.2 112.2 L28.8 112.2 C27.8 98.5 19.5 88 8 88 Z" />
          </g>
          <rect x="137.5" y="84" width="9" height="30" />
        </g>
        <rect fill="#f3efe4" x="172" y="12" width="14" height="102" />
        <rect fill="#f3efe4" x="203" y="12" width="14" height="102" />
      </g>
      <rect x="82" y="18" width="54" height="20" rx="6" fill="#c4923f" fill-opacity="0.16" />
      <text x="109" y="31.5" text-anchor="middle" fill="#d49b4b" font-family="${MONO}" font-size="10.5" font-weight="600">${SCRUPLE_GLYPH} XSL</text>

      <!-- Live Node Pill in Header -->
      <rect x="260" y="16" width="156" height="24" rx="12" fill="#14110c" stroke="#2e291f" stroke-width="1" />
      <circle cx="275" cy="28" r="4" fill="#82a878" />
      <text x="287" y="32" fill="#c2baa8" font-family="${MONO}" font-size="10.5">Mainnet · #41,280</text>

      <!-- Balance Card -->
      <g transform="translate(20, 74)">
        <rect x="0" y="0" width="396" height="162" rx="16" fill="#1c1811" stroke="#2e291f" stroke-width="1.2" />
        <text x="20" y="28" fill="#99907d" font-family="${SANS_TEXT}" font-size="11" font-weight="600" letter-spacing="1.2">PRIMARY HARVEST</text>
        <rect x="150" y="15" width="60" height="18" rx="5" fill="#17140d" />
        <text x="180" y="27.5" text-anchor="middle" fill="#99907d" font-family="${MONO}" font-size="9.5" font-weight="600">MAINNET</text>

        <!-- Unit Toggle Pill -->
        <rect x="272" y="14" width="104" height="24" rx="7" fill="#17140d" stroke="#2e291f" stroke-width="1" />
        <text x="324" y="29.5" text-anchor="middle" fill="#c2baa8" font-family="${MONO}" font-size="10">${SCRUPLE_GLYPH} XSL ${SWAP_GLYPH} grains</text>

        <!-- Balance Number -->
        <text x="20" y="72" fill="#e8c47a" font-family="${MONO}" font-size="30" font-weight="700" letter-spacing="-0.5">${SCRUPLE_GLYPH} 142.50</text>
        <text x="188" y="72" fill="#99907d" font-family="${MONO}" font-size="13" font-weight="600">XSL</text>
        <text x="20" y="94" fill="#99907d" font-family="${MONO}" font-size="11.5">14,250,000,000 grains</text>

        <!-- Action Buttons -->
        <rect x="20" y="112" width="112" height="34" rx="10" fill="#c4923f" />
        <text x="76" y="133.5" text-anchor="middle" fill="#12100b" font-family="${SANS_TEXT}" font-size="12.5" font-weight="700">Receive</text>

        <rect x="142" y="112" width="112" height="34" rx="10" fill="#231e15" stroke="#2e291f" stroke-width="1" />
        <text x="198" y="133.5" text-anchor="middle" fill="#f3efe4" font-family="${SANS_TEXT}" font-size="12.5" font-weight="600">Send</text>

        <rect x="264" y="112" width="112" height="34" rx="10" fill="#231e15" stroke="#2e291f" stroke-width="1" />
        <text x="320" y="133.5" text-anchor="middle" fill="#f3efe4" font-family="${SANS_TEXT}" font-size="12.5" font-weight="600">Scan</text>
      </g>

      <!-- Receive Address Card -->
      <g transform="translate(20, 250)">
        <rect x="0" y="0" width="396" height="86" rx="16" fill="#1c1811" stroke="#2e291f" stroke-width="1.2" />
        <text x="20" y="27" fill="#c2baa8" font-family="${SANS_TEXT}" font-size="11" font-weight="600" letter-spacing="0.8">RECEIVE ADDRESS #0</text>
        <rect x="210" y="13" width="166" height="20" rx="6" fill="#c4923f" fill-opacity="0.14" />
        <text x="293" y="26.5" text-anchor="middle" fill="#d49b4b" font-family="${MONO}" font-size="9.5" font-weight="600">SQIsign L1 · scruple-hd-v1</text>

        <rect x="20" y="42" width="356" height="30" rx="9" fill="#14110c" stroke="#2e291f" stroke-width="1" />
        <text x="32" y="61" fill="#f3efe4" font-family="${MONO}" font-size="11">xsl1p9k7m2x4q8v4n3r6w2t5z8y1h0c6f3a9d7e</text>
      </g>

      <!-- Recent Activity Card -->
      <g transform="translate(20, 350)">
        <rect x="0" y="0" width="396" height="96" rx="16" fill="#1c1811" stroke="#2e291f" stroke-width="1.2" />
        <text x="20" y="24" fill="#c2baa8" font-family="${SANS_TEXT}" font-size="10.5" font-weight="600" letter-spacing="0.8">RECENT ACTIVITY</text>
        <text x="376" y="24" text-anchor="end" fill="#99907d" font-family="${MONO}" font-size="10">UTXO Sync Live</text>

        <!-- Row 1 -->
        <rect x="16" y="34" width="364" height="24" rx="7" fill="#17140d" />
        <circle cx="29" cy="46" r="4" fill="#d49b4b" />
        <text x="41" y="50" fill="#f3efe4" font-family="${SANS_TEXT}" font-size="11" font-weight="600">Mined</text>
        <text x="86" y="50" fill="#99907d" font-family="${MONO}" font-size="10">Mature · 118 conf</text>
        <text x="368" y="50" text-anchor="end" fill="#d49b4b" font-family="${MONO}" font-size="11" font-weight="600">+${SCRUPLE_GLYPH} 50.00</text>

        <!-- Row 2 -->
        <rect x="16" y="63" width="364" height="24" rx="7" fill="#17140d" />
        <circle cx="29" cy="75" r="4" fill="#82a878" />
        <text x="41" y="79" fill="#f3efe4" font-family="${SANS_TEXT}" font-size="11" font-weight="600">Received</text>
        <text x="102" y="79" fill="#99907d" font-family="${MONO}" font-size="10">244 conf</text>
        <text x="368" y="79" text-anchor="end" fill="#82a878" font-family="${MONO}" font-size="11" font-weight="600">+${SCRUPLE_GLYPH} 92.50</text>
      </g>
    </g>

    <!-- Footer Telemetry Line -->
    <line x1="88" y1="568" x2="${WIDTH - 88}" y2="568" stroke="#2e291f" stroke-width="1" />
    <text x="88" y="596" fill="#99907d" font-family="${MONO}" font-size="13.5" font-weight="500">github.com/dmnyc/mill</text>
    <text x="${WIDTH - 88}" y="596" text-anchor="end" fill="#99907d" font-family="${MONO}" font-size="13.5" font-weight="500">1 ${SCRUPLE_GLYPH} = 100,000,000 grains · scruple.money</text>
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
