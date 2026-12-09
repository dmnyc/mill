# Mill — Scruple Wallet & Miner

**Mill** is an independent, clean-room browser extension wallet and CPU miner for **Scruple (`XSL` / `℈`)**, built for Manifest V3 on Chrome (116+) and Firefox (128+).

## Highlights

- **Independent Scruple Architecture** — Designed specifically for Scruple's post-quantum SQIsign cryptography, UTXO model (`1 ℈ = 100,000,000 grains`), `xsl1` / `xsl2:` Bech32m addresses, and RandomX CPU mining.
- **MV3 Dual-Target Build** — Single codebase building Chrome MV3 (`dist/`, Side Panel + Offscreen Document over a dedicated `mill-engine` port) and Firefox MV3 (`dist-firefox/`, Sidebar Action + ES-module Background Event Page).
- **Hardened Vault (`mill-keystore-v1`)** — WebCrypto PBKDF2-SHA256 (`600,000` iterations) + AES-GCM-256 encrypted vault in `storage.local`, separated public metadata, and RAM-only session keys in `storage.session` cleared on lock or auto-lock alarm.
- **Strict UI/Engine Boundary** — The side panel UI never imports engine or cryptographic modules directly; all state transitions flow over the typed `wallet-client` ↔ `mill-engine` protocol.
- **Earth-Tone Theme System** — Harmonized with `scruple.money` in **Dark Umber** (default) and **Light Parchment**, using semantic CSS custom properties and locally bundled fonts (strict MV3 CSP, zero external font requests).

## Development

### Prerequisites

- Node.js `>= 22`
- pnpm `>= 10`

### Commands

```bash
# Install dependencies
pnpm install

# Run TypeScript strict type-checking
pnpm typecheck

# Run prebuild hygiene checks and Vitest unit tests
pnpm test

# Build Chrome MV3 extension -> dist/
pnpm build

# Build Firefox MV3 extension -> dist-firefox/
pnpm build:firefox

# Regenerate raster extension icons from SVG
pnpm icons:generate
```

### Loading Locally

- **Chrome / Chromium (116+):** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`.
- **Firefox (128+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `dist-firefox/manifest.json`.

## Repository Layout

```text
mill/
├── manifest.shared.ts          # Shared MV3 metadata, permissions, and CSP
├── manifest.config.ts          # Chrome MV3 manifest entry (@crxjs/vite-plugin)
├── public/icons/               # Finalized Mill SVG brand marks & PNG extension icons
├── scripts/
│   ├── build-firefox.ts        # Firefox 128+ MV3 bundler -> dist-firefox/
│   ├── check-prebuild.mjs      # Prebuild hygiene, CSP, and manifest guard
│   └── generate-icons.mjs      # Crisp raster icon generator
├── src/
│   ├── background/             # Chrome SW / Firefox background host, alarms, badge
│   ├── engine/                 # Typed engine protocol & core state machine
│   ├── keystore/               # mill-keystore-v1 PBKDF2-600k + AES-GCM vault & migrations
│   ├── lib/                    # Cross-browser WebExtension helper & BigInt XSL/grain math
│   ├── offscreen/              # Chrome MV3 offscreen document hosting mill-engine
│   ├── scanner/                # Standalone camera QR scanner tab scaffold
│   └── sidepanel/              # React 19 UI, earth-tone theme, primitives, and screens
├── PLAN.md                     # Clean-room architecture & Phases 0–4 roadmap
└── package.json
```

## Roadmap

See [PLAN.md](./PLAN.md) for the full clean-room architecture and Phases 0–4 implementation plan.
