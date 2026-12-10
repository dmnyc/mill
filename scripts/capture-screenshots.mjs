import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const screenshotsDir = path.join(rootDir, 'docs', 'screenshots');
const galleryBannerPath = path.join(rootDir, 'docs', 'screenshot-gallery.png');
const logoSvgPath = path.join(rootDir, 'public', 'icons', 'mill-logo.svg');

const PORT = Number(process.env.MILL_SCREENSHOT_PORT || 5189);
const BASE_URL = `http://127.0.0.1:${PORT}/src/sidepanel/index.html`;

const SHOTS = [
  {
    file: 'mill-screenshot-1.png',
    caption: 'Onboarding',
    query: 'demo=gallery&screen=onboarding',
  },
  {
    file: 'mill-screenshot-2.png',
    caption: 'Balance and activity',
    query: 'demo=gallery&tab=wallet',
  },
  {
    file: 'mill-screenshot-3.png',
    caption: 'Coin control',
    query: 'demo=gallery&tab=coins',
  },
  {
    file: 'mill-screenshot-4.png',
    caption: 'Nostr signer',
    query: 'demo=gallery&tab=nostr',
  },
  {
    file: 'mill-screenshot-5.png',
    caption: 'Settings',
    query: 'demo=gallery&tab=settings',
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

async function waitForServer(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still booting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for Vite design server at ${url}`);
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

  // Discover the page target WebSocket URL so Page/Emulation domains work cleanly.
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

async function captureViewport(cdp, { url, outPath, width, height, scale = 1, waitReadyExpr }) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: scale,
    mobile: false,
  });

  const loadPromise = cdp.once('Page.loadEventFired', 20_000);
  await cdp.send('Page.navigate', { url });
  await loadPromise;

  // Wait for webfonts and React hydration/data effects to settle.
  await cdp.send('Runtime.evaluate', {
    awaitPromise: true,
    expression: `
      (async () => {
        if (document.fonts && document.fonts.ready) {
          await document.fonts.ready;
        }
        const deadline = Date.now() + 8000;
        while (Date.now() < deadline) {
          if (${waitReadyExpr || 'true'}) break;
          await new Promise((r) => setTimeout(r, 80));
        }
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await new Promise((r) => setTimeout(r, 450));
      })()
    `,
  });

  const { data } = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  });
  fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
}

function buildCompositeHtml(logoSvg, shotPaths) {
  const styledLogo = logoSvg
    .replace('<svg ', '<svg class="brand-logo" ')
    .replace('data-part="stalk" fill="currentColor"', 'data-part="stalk" fill="#d49b4b"');

  const panelMarkup = shotPaths
    .map(
      (absPath, idx) =>
        `<div class="panel"><img src="${pathToFileURL(absPath).href}" alt="Mill screenshot ${idx + 1}" /></div>`,
    )
    .join('\n      ');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 1280px;
      height: 800px;
      overflow: hidden;
      background:
        radial-gradient(ellipse 75% 42% at 50% 0%, rgba(196, 146, 63, 0.14) 0%, rgba(196, 146, 63, 0) 70%),
        #262017;
      position: relative;
    }
    .header {
      height: 168px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding-top: 6px;
    }
    .brand-logo {
      height: 82px;
      width: auto;
      color: #f3efe4;
      display: block;
      filter: drop-shadow(0 4px 14px rgba(0, 0, 0, 0.32));
    }
    .panels {
      position: absolute;
      left: 11px;
      right: 11px;
      top: 168px;
      height: 622px;
      display: grid;
      grid-template-columns: repeat(5, 242px);
      gap: 12px;
    }
    .panel {
      width: 242px;
      height: 622px;
      border-radius: 8px;
      overflow: hidden;
      background: #12100b;
      border: 1px solid rgba(243, 239, 228, 0.08);
      box-shadow: 0 10px 26px rgba(0, 0, 0, 0.38);
    }
    .panel img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      object-position: top center;
    }
  </style>
</head>
<body>
  <header class="header">
    ${styledLogo}
  </header>
  <main class="panels">
      ${panelMarkup}
  </main>
</body>
</html>`;
}

async function main() {
  const chromeBin = findChromeBinary();
  fs.mkdirSync(screenshotsDir, { recursive: true });

  console.log(`Starting Mill dev server on port ${PORT}...`);
  const viteBin = path.join(rootDir, 'node_modules', '.bin', 'vite');
  const server = spawn(
    viteBin,
    ['--config', 'vite.design.config.ts', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'],
    {
      cwd: rootDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  let serverStderr = '';
  server.stderr.on('data', (chunk) => {
    serverStderr += chunk.toString();
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mill-gallery-'));
  const chromeProfileDir = path.join(tmpDir, 'chrome-profile');
  let chrome = null;

  try {
    await waitForServer(BASE_URL);
    console.log('Launching headless Chrome via CDP...');
    chrome = await launchChromeCdp(chromeBin, chromeProfileDir);

    console.log('Capturing 5 side-panel screenshots (356x913 @2x -> 712x1826)...');
    const capturedPaths = [];
    for (const shot of SHOTS) {
      const outPath = path.join(screenshotsDir, shot.file);
      const url = `${BASE_URL}?${shot.query}`;
      await captureViewport(chrome.cdp, {
        url,
        outPath,
        width: 356,
        height: 913,
        scale: 2,
        waitReadyExpr:
          "!document.body.innerText.includes('Connecting to mill-engine') && document.body.innerText.trim().length > 40",
      });
      capturedPaths.push(outPath);
      console.log(`  Captured ${path.relative(rootDir, outPath)} (${shot.caption})`);
    }

    console.log('Compositing 1280x800 gallery banner...');
    const logoSvg = fs.readFileSync(logoSvgPath, 'utf8');
    const compositeHtmlPath = path.join(tmpDir, 'composite.html');
    fs.writeFileSync(compositeHtmlPath, buildCompositeHtml(logoSvg, capturedPaths), 'utf8');

    await captureViewport(chrome.cdp, {
      url: pathToFileURL(compositeHtmlPath).href,
      outPath: galleryBannerPath,
      width: 1280,
      height: 800,
      scale: 1,
      waitReadyExpr:
        'Array.from(document.images).every((img) => img.complete && img.naturalWidth > 0)',
    });
    console.log(`  Wrote ${path.relative(rootDir, galleryBannerPath)}`);
  } catch (err) {
    if (serverStderr.trim()) {
      console.error('Vite stderr:\n', serverStderr.trim());
    }
    throw err;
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
    server.kill('SIGTERM');
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      // Best-effort temp profile cleanup.
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
