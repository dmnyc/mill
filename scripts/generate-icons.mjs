import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const iconsDir = path.join(rootDir, 'public', 'icons');
const symbolPath = path.join(iconsDir, 'mill-symbol.svg');

const SIZES = [16, 32, 48, 128];

const symbolSvg = fs.readFileSync(symbolPath, 'utf8');
const innerGroupMatch = symbolSvg.match(/<g fill="currentColor">([\s\S]*?)<\/g>/);
if (!innerGroupMatch) {
  throw new Error('Could not extract grain stalk paths from public/icons/mill-symbol.svg');
}
const grainPaths = innerGroupMatch[1].trim();

function buildBadgeSvg(size) {
  // Slightly fuller badge framing at small sizes for crisp browser toolbar legibility.
  const inset = size <= 32 ? 2 : 4;
  const rectSize = 128 - inset * 2;
  const radius = size <= 32 ? 26 : 28;
  const strokeWidth = size <= 16 ? 0 : 2.5;
  const scale = size <= 32 ? 0.69 : 0.65;
  const tx = (64 - 32 * scale).toFixed(3);
  const ty = (64 - 83.5 * scale).toFixed(3);

  const borderRect =
    strokeWidth > 0
      ? `<rect x="${inset + strokeWidth / 2}" y="${inset + strokeWidth / 2}" width="${rectSize - strokeWidth}" height="${rectSize - strokeWidth}" rx="${radius - 1}" fill="none" stroke="#2e291f" stroke-width="${strokeWidth}" />`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="${size}" height="${size}" fill="none">
  <rect x="${inset}" y="${inset}" width="${rectSize}" height="${rectSize}" rx="${radius}" fill="#12100b" />
  ${borderRect}
  <g transform="translate(${tx}, ${ty}) scale(${scale})" fill="#c4923f">
    ${grainPaths}
  </g>
</svg>`;
}

for (const size of SIZES) {
  const svg = buildBadgeSvg(size);
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: size },
    shapeRendering: 2,
  });
  const pngData = resvg.render();
  const pngBuffer = pngData.asPng();
  const outPath = path.join(iconsDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, pngBuffer);
  console.log(`Generated ${path.relative(rootDir, outPath)} (${pngBuffer.length} bytes)`);
}
