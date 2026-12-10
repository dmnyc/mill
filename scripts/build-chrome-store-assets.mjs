import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const screenshotsDir = path.join(rootDir, 'docs', 'screenshots');
const galleryBannerPath = path.join(rootDir, 'docs', 'screenshot-gallery.png');
const outDir = path.join(rootDir, 'docs', 'chrome-web-store');
const logoSvgPath = path.join(rootDir, 'public', 'icons', 'mill-logo.svg');
const icon128Path = path.join(rootDir, 'public', 'icons', 'icon-128.png');

const jakartaFontUrl = pathToFileURL(
  path.join(
    rootDir,
    'node_modules',
    '@fontsource-variable',
    'plus-jakarta-sans',
    'files',
    'plus-jakarta-sans-latin-wght-normal.woff2',
  ),
).href;

const monoFontUrl = pathToFileURL(
  path.join(
    rootDir,
    'node_modules',
    '@fontsource-variable',
    'jetbrains-mono',
    'files',
    'jetbrains-mono-latin-wght-normal.woff2',
  ),
).href;

const FEATURE_SLIDES = [
  {
    file: '02-post-quantum-wallet.png',
    index: '01 / WALLET',
    title: 'Post-quantum Scruple wallet',
    subtitle:
      'Self-custodial XSL balances, receive addresses, and transaction activity right inside Chrome’s side panel.',
    specs: [
      ['Signatures', 'SQIsign L1 compiled to WebAssembly'],
      ['Derivation', '24-word BIP-39 (scruple-hd-v1)'],
      ['Sync', 'Explorer bootstrap or local RPC node'],
    ],
    shot: path.join(screenshotsDir, 'mill-screenshot-2.png'),
  },
  {
    file: '03-coin-control.png',
    index: '02 / COINS',
    title: 'Coin control, down to the grain',
    subtitle:
      'Inspect every receive, change, and coinbase UTXO before constructing and signing a transaction.',
    specs: [
      ['Accounting', 'Exact BigInt grains (1 ℈ = 100M grains)'],
      ['Control', 'Freeze coins or select specific UTXOs'],
      ['Addresses', 'Canonical Bech32m xsl1 / txsl1 / dxsl1'],
    ],
    shot: path.join(screenshotsDir, 'mill-screenshot-3.png'),
  },
  {
    file: '04-nostr-signer.png',
    index: '03 / NOSTR',
    title: 'Independent Nostr signer',
    subtitle:
      'Built-in window.nostr provider with isolated secp256k1 keys, readable approval prompts, and profile tools.',
    specs: [
      ['Standards', 'NIP-07, NIP-44, NIP-04, and NIP-49'],
      ['Permissions', 'Per-site ask, trust, block, and kind rules'],
      ['Profiles', 'kind:0 metadata, relays, and nostr: links'],
    ],
    shot: path.join(screenshotsDir, 'mill-screenshot-4.png'),
  },
  {
    file: '05-local-node-security.png',
    index: '04 / SECURITY',
    title: 'Local vault and direct node sync',
    subtitle:
      'Keys stay encrypted on your machine. Connect directly to your local Scruple full node to broadcast transactions.',
    specs: [
      ['Keystore', 'AES-GCM vault, PBKDF2-SHA256 (600k)'],
      ['Backups', 'Encrypted JSON and printable PDF sheets'],
      ['Telemetry', 'None. Open-source MIT, no browser miner'],
    ],
    shot: path.join(screenshotsDir, 'mill-screenshot-5.png'),
  },
];

function findChromeBinary() {
  const candidates = [
    process.env.CHROME_BIN,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'Could not find a Chrome/Chromium executable. Set CHROME_BIN to your Chrome binary path.',
  );
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(new Error(msg.error.message || 'CDP error'));
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.listeners.get(msg.method);
        if (handlers) {
          for (const fn of handlers) fn(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  once(method, timeoutMs = 15_000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`Timed out waiting for CDP event ${method}`));
      }, timeoutMs);
      const handler = (params) => {
        cleanup();
        resolve(params);
      };
      const cleanup = () => {
        clearTimeout(timer);
        const set = this.listeners.get(method);
        if (set) set.delete(handler);
      };
      if (!this.listeners.has(method)) {
        this.listeners.set(method, new Set());
      }
      this.listeners.get(method).add(handler);
    });
  }

  close() {
    this.ws.close();
  }
}

async function launchChromeCdp(chromeBin, userDataDir) {
  const proc = spawn(
    chromeBin,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--remote-debugging-port=0',
      `--user-data-dir=${userDataDir}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const wsUrl = await new Promise((resolve, reject) => {
    let stderr = '';
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for Chrome DevTools URL.\n${stderr}`));
    }, 15_000);

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1]);
      }
    });

    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Chrome exited prematurely (${code}).\n${stderr}`));
    });
  });

  const debugOrigin = wsUrl.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
  const targets = await (await fetch(`${debugOrigin}/json/list`)).json();
  const pageTarget = targets.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  if (!pageTarget) {
    proc.kill('SIGTERM');
    throw new Error('Could not find a Chrome page target for CDP');
  }

  const ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', (err) => reject(err), { once: true });
  });

  const cdp = new CdpClient(ws);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  return { proc, cdp };
}

async function renderHtmlToPng(cdp, { html, outPath, width, height, tmpDir, name }) {
  const htmlPath = path.join(tmpDir, `${name}.html`);
  fs.writeFileSync(htmlPath, html, 'utf8');

  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });

  const loadPromise = cdp.once('Page.loadEventFired', 20_000);
  await cdp.send('Page.navigate', { url: pathToFileURL(htmlPath).href });
  await loadPromise;

  await cdp.send('Runtime.evaluate', {
    awaitPromise: true,
    expression: `
      (async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          if (Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0)) break;
          await new Promise((r) => setTimeout(r, 60));
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      })()
    `,
  });

  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  });
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
}

function styleLogo(logoSvg, className) {
  return logoSvg
    .replace('<svg ', `<svg class="${className}" `)
    .replace('data-part="stalk" fill="currentColor"', 'data-part="stalk" fill="#d49b4b"');
}

function sharedFontCss() {
  return `
    @font-face {
      font-family: 'Plus Jakarta Sans';
      src: url('${jakartaFontUrl}') format('woff2');
      font-weight: 400 800;
      font-style: normal;
      font-display: swap;
    }
    @font-face {
      font-family: 'JetBrains Mono';
      src: url('${monoFontUrl}') format('woff2');
      font-weight: 400 700;
      font-style: normal;
      font-display: swap;
    }
  `;
}

function buildFeatureSlideHtml(logoSvg, slide) {
  const specsMarkup = slide.specs
    .map(
      ([label, value]) => `
        <div class="spec-row">
          <dt>${label}</dt>
          <dd>${value}</dd>
        </div>`,
    )
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    ${sharedFontCss()}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1280px;
      height: 800px;
      overflow: hidden;
      font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
      color: #f3efe4;
      background: #211c14;
      -webkit-font-smoothing: antialiased;
    }
    .canvas {
      width: 1280px;
      height: 800px;
      display: grid;
      grid-template-columns: 1fr 480px;
      padding: 64px 84px 0 84px;
      gap: 64px;
    }
    .copy {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding-bottom: 68px;
    }
    .top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 24px;
      border-bottom: 1px solid #352e23;
    }
    .brand-logo {
      height: 34px;
      width: auto;
      color: #f3efe4;
      display: block;
    }
    .index {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 500;
      letter-spacing: 0.08em;
      color: #a99f8c;
    }
    .headline-block {
      display: flex;
      flex-direction: column;
      gap: 20px;
      margin-top: -12px;
    }
    h1 {
      font-size: 52px;
      line-height: 1.08;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: #f6f2e8;
      max-width: 560px;
    }
    .subtitle {
      font-size: 20px;
      line-height: 1.55;
      color: #bfb7a5;
      max-width: 540px;
    }
    .specs {
      border-top: 1px solid #352e23;
    }
    .spec-row {
      display: grid;
      grid-template-columns: 132px 1fr;
      gap: 16px;
      padding: 15px 0;
      border-bottom: 1px solid #352e23;
      align-items: baseline;
    }
    .spec-row dt {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #d49b4b;
    }
    .spec-row dd {
      font-size: 15.5px;
      font-weight: 500;
      color: #e9e2d3;
    }
    .stage {
      display: flex;
      align-items: flex-end;
      justify-content: center;
      height: 100%;
    }
    .frame {
      width: 392px;
      height: 736px;
      border-radius: 14px 14px 0 0;
      overflow: hidden;
      background: #12100b;
      border: 1px solid #3a3226;
      border-bottom: 0;
      box-shadow: 0 24px 56px rgba(0, 0, 0, 0.45);
    }
    .frame img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
  </style>
</head>
<body>
  <div class="canvas">
    <section class="copy">
      <header class="top">
        ${styleLogo(logoSvg, 'brand-logo')}
        <span class="index">${slide.index}</span>
      </header>
      <div class="headline-block">
        <h1>${slide.title}</h1>
        <p class="subtitle">${slide.subtitle}</p>
      </div>
      <dl class="specs">
        ${specsMarkup}
      </dl>
    </section>
    <section class="stage">
      <div class="frame">
        <img src="${pathToFileURL(slide.shot).href}" alt="" />
      </div>
    </section>
  </div>
</body>
</html>`;
}

function buildSmallPromoHtml(logoSvg, shotPath) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    ${sharedFontCss()}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 440px;
      height: 280px;
      overflow: hidden;
      font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
      color: #f3efe4;
      background: #211c14;
      -webkit-font-smoothing: antialiased;
    }
    .tile {
      width: 440px;
      height: 280px;
      padding: 26px 22px 0 28px;
      display: grid;
      grid-template-columns: 1fr 158px;
      gap: 20px;
    }
    .left {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding-bottom: 26px;
    }
    .brand-logo {
      height: 36px;
      width: auto;
      color: #f3efe4;
      display: block;
    }
    .text {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    h1 {
      font-size: 21px;
      line-height: 1.2;
      font-weight: 700;
      letter-spacing: -0.02em;
      color: #f6f2e8;
    }
    p {
      font-size: 12.5px;
      line-height: 1.45;
      color: #bfb7a5;
    }
    .card {
      width: 158px;
      height: 254px;
      border-radius: 10px 10px 0 0;
      overflow: hidden;
      border: 1px solid #3a3226;
      border-bottom: 0;
      box-shadow: 0 14px 32px rgba(0, 0, 0, 0.45);
      background: #12100b;
    }
    .card img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
  </style>
</head>
<body>
  <div class="tile">
    <div class="left">
      ${styleLogo(logoSvg, 'brand-logo')}
      <div class="text">
        <h1>Post-quantum Scruple wallet</h1>
        <p>Self-custodial XSL and local Nostr signer.</p>
      </div>
    </div>
    <div class="card">
      <img src="${pathToFileURL(shotPath).href}" alt="" />
    </div>
  </div>
</body>
</html>`;
}

function buildMarqueePromoHtml(logoSvg, shotPaths) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    ${sharedFontCss()}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1400px;
      height: 560px;
      overflow: hidden;
      font-family: 'Plus Jakarta Sans', -apple-system, sans-serif;
      color: #f3efe4;
      background: #211c14;
      -webkit-font-smoothing: antialiased;
    }
    .marquee {
      width: 1400px;
      height: 560px;
      padding: 56px 64px 0 72px;
      display: grid;
      grid-template-columns: 500px 1fr;
      gap: 52px;
    }
    .copy {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding-bottom: 56px;
    }
    .brand-logo {
      height: 46px;
      width: auto;
      color: #f3efe4;
      display: block;
    }
    .body {
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    h1 {
      font-size: 46px;
      line-height: 1.08;
      font-weight: 700;
      letter-spacing: -0.03em;
      color: #f6f2e8;
    }
    p {
      font-size: 18px;
      line-height: 1.5;
      color: #bfb7a5;
      max-width: 470px;
    }
    .meta {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12.5px;
      color: #d49b4b;
      letter-spacing: 0.04em;
      padding-top: 18px;
      border-top: 1px solid #352e23;
    }
    .panels {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 16px;
      align-items: end;
      height: 100%;
    }
    .shot {
      height: 504px;
      border-radius: 10px 10px 0 0;
      overflow: hidden;
      background: #12100b;
      border: 1px solid #3a3226;
      border-bottom: 0;
      box-shadow: 0 18px 42px rgba(0, 0, 0, 0.45);
    }
    .shot img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
      display: block;
    }
  </style>
</head>
<body>
  <div class="marquee">
    <div class="copy">
      ${styleLogo(logoSvg, 'brand-logo')}
      <div class="body">
        <h1>Post-quantum Scruple wallet and Nostr signer</h1>
        <p>SQIsign L1 signing, UTXO coin control, and isolated window.nostr keys in Chrome’s side panel.</p>
      </div>
      <div class="meta">Self-custodial · Local node RPC · Open source</div>
    </div>
    <div class="panels">
      <div class="shot"><img src="${pathToFileURL(shotPaths[0]).href}" alt="" /></div>
      <div class="shot"><img src="${pathToFileURL(shotPaths[1]).href}" alt="" /></div>
      <div class="shot"><img src="${pathToFileURL(shotPaths[2]).href}" alt="" /></div>
    </div>
  </div>
</body>
</html>`;
}

async function main() {
  for (const required of [
    galleryBannerPath,
    logoSvgPath,
    icon128Path,
    ...FEATURE_SLIDES.map((s) => s.shot),
  ]) {
    if (!fs.existsSync(required)) {
      throw new Error(
        `Missing prerequisite asset: ${path.relative(rootDir, required)}. Run \`pnpm screenshots\` first.`,
      );
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const logoSvg = fs.readFileSync(logoSvgPath, 'utf8');

  // 1. Copy 1280x800 overview gallery banner & 128x128 store icon
  const overviewOut = path.join(outDir, '01-overview-gallery.png');
  fs.copyFileSync(galleryBannerPath, overviewOut);
  const iconOut = path.join(outDir, 'store-icon-128x128.png');
  fs.copyFileSync(icon128Path, iconOut);

  const chromeBin = findChromeBinary();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mill-cws-assets-'));
  const chromeProfileDir = path.join(tmpDir, 'chrome-profile');
  let chrome = null;

  try {
    chrome = await launchChromeCdp(chromeBin, chromeProfileDir);

    for (const slide of FEATURE_SLIDES) {
      const outPath = path.join(outDir, slide.file);
      await renderHtmlToPng(chrome.cdp, {
        html: buildFeatureSlideHtml(logoSvg, slide),
        outPath,
        width: 1280,
        height: 800,
        tmpDir,
        name: slide.file.replace(/\.png$/, ''),
      });
      console.log(`  Wrote ${path.relative(rootDir, outPath)} (1280x800)`);
    }

    const smallPromoOut = path.join(outDir, 'promo-small-440x280.png');
    await renderHtmlToPng(chrome.cdp, {
      html: buildSmallPromoHtml(logoSvg, path.join(screenshotsDir, 'mill-screenshot-2.png')),
      outPath: smallPromoOut,
      width: 440,
      height: 280,
      tmpDir,
      name: 'promo-small',
    });
    console.log(`  Wrote ${path.relative(rootDir, smallPromoOut)} (440x280)`);

    const marqueeOut = path.join(outDir, 'promo-marquee-1400x560.png');
    await renderHtmlToPng(chrome.cdp, {
      html: buildMarqueePromoHtml(logoSvg, [
        path.join(screenshotsDir, 'mill-screenshot-2.png'),
        path.join(screenshotsDir, 'mill-screenshot-3.png'),
        path.join(screenshotsDir, 'mill-screenshot-4.png'),
      ]),
      outPath: marqueeOut,
      width: 1400,
      height: 560,
      tmpDir,
      name: 'promo-marquee',
    });
    console.log(`  Wrote ${path.relative(rootDir, marqueeOut)} (1400x560)`);
    console.log(`  Copied ${path.relative(rootDir, overviewOut)} (1280x800)`);
    console.log(`  Copied ${path.relative(rootDir, iconOut)} (128x128)`);
  } finally {
    if (chrome) {
      try {
        chrome.cdp.close();
      } catch {
        // Ignore already-closed socket.
      }
      const exited = new Promise((resolve) => {
        chrome.proc.once('exit', resolve);
        setTimeout(resolve, 2000);
      });
      chrome.proc.kill('SIGTERM');
      await exited;
    }
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Best-effort cleanup.
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
