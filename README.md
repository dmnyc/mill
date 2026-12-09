# Mill — Scruple Wallet

**Mill** is an independent, clean-room browser extension wallet for **Scruple (`XSL` / `℈`)** and **Nostr** identity signing (with an optional direct-release CPU miner flavor sidelined for a future release), built for Manifest V3 on Chrome (116+) and Firefox (128+).

## Distribution Flavors (`VITE_MILL_FLAVOR`)

Mill compiles into two distinct, compile-time tree-shaken flavors controlled by `VITE_MILL_FLAVOR=store|full` (`__MILL_MINING__`):

| Flavor | Target Distribution | Capabilities | Manifest Name & Headers |
| --- | --- | --- | --- |
| **`store`** *(default)* | Chrome Web Store & Firefox AMO (`mill@scruple.money`) | **Pure wallet & signer — zero mining capacity.** All miner UI, engine handlers, pool strings, and RandomX workers are excluded at compile time and verified by `scripts/check-store-bundle.mjs`. | `Mill — Scruple Wallet` · Strict CSP · **No COOP/COEP headers** |
| **`full`** | Direct / sideloaded releases *(future)* | Full Scruple wallet & signer **plus** opt-in RandomX CPU miner (`scruple-pool-v1` & Solo RPC) + `ConnectionBar` miner telemetry. | `Mill — Scruple Wallet & Miner` · Strict CSP · COOP/COEP (`SharedArrayBuffer`) |

## Highlights

- **Independent Scruple Architecture** — Built specifically for Scruple's post-quantum SQIsign cryptography (`scruple-hd-v1`), UTXO model (`1 ℈ = 100,000,000 grains`), `xsl1` / `xsl2:` Bech32m addresses, and (in future `full` builds) RandomX CPU mining.
- **Independent Nostr Identities & Signer (Phase 2)** — Completely separate `secp256k1` Nostr identities (zero cryptographic dependency on Scruple keys and vice versa), NIP-07 (`window.nostr`) + NIP-44/NIP-04 signing with per-identity origin permissions and canonical high-risk kind guards, plus NIP-49 `ncryptsec`, printable vector PDF sheets, and encrypted `.mill-vault.json` backups.
- **MV3 Dual-Target Build** — Single codebase building Chrome MV3 (`dist/`, Side Panel + Offscreen Document over a dedicated `mill-engine` port) and Firefox MV3 (`dist-firefox/`, Sidebar Action + ES-module Background Event Page).
- **Hardened Vault (`mill-keystore-v2` roadmap)** — WebCrypto PBKDF2-SHA256 (`600,000` iterations) + AES-GCM-256 DEK + Key-Slot encrypted vault in `storage.local` (auto-migrating `mill-keystore-v1`), serialized mutation queue, separated public metadata, and RAM-only session keys in `storage.session` cleared on lock or auto-lock alarm.
- **Strict UI/Engine Boundary** — The side panel UI never imports engine or cryptographic modules directly; all state transitions flow over the typed `wallet-client` ↔ `mill-engine` protocol.
- **Earth-Tone Theme System** — Harmonized with `scruple.money` in **Dark Umber** (default) and **Light Parchment**, using semantic CSS custom properties and locally bundled fonts (strict MV3 CSP, zero external font requests).

## Development

### Prerequisites

- Node.js `>= 22`
- pnpm `>= 10`
- *(Optional, only to rebuild `crates/scruple-wasm`)* Rust toolchain with `wasm32-unknown-unknown` target & `wasm-pack`

### Commands

```bash
# Install dependencies
pnpm install

# Run TypeScript strict type-checking
pnpm typecheck

# Run prebuild hygiene checks and Vitest unit tests (including scruple-wasm tests)
pnpm test

# Run Rust tests & golden vectors for crates/scruple-wasm
pnpm wasm:test

# Rebuild src/wasm/scruple-wasm from crates/scruple-wasm (wasm32-unknown-unknown)
pnpm wasm:build

# Build store flavor (default — wallet-only, CWS/AMO policy-compliant, verified)
pnpm build                 # Chrome MV3 -> dist/
pnpm build:store           # Explicit Chrome store build -> dist/
pnpm build:firefox         # Firefox MV3 -> dist-firefox/
pnpm build:firefox:store   # Explicit Firefox store build -> dist-firefox/

# Build full flavor (direct/sideloaded release — wallet + opt-in miner)
pnpm build:full            # Chrome MV3 -> dist/
pnpm build:firefox:full    # Firefox MV3 -> dist-firefox/

# Regenerate raster extension icons from SVG
pnpm icons:generate
```

### Loading Locally

- **Chrome / Chromium (116+):** Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select `dist/`.
- **Firefox (128+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `dist-firefox/manifest.json`.

## Repository Layout

```text
mill/
├── crates/
│   └── scruple-wasm/           # Rust -> WASM SQIsign L1, BIP-39, scruple-hd-v1, Bech32m & UTXO tx signer
├── manifest.shared.ts          # Flavor-aware MV3 manifest builders, permissions, and CSP
├── manifest.config.ts          # Chrome MV3 manifest entry (@crxjs/vite-plugin)
├── public/icons/               # Finalized Mill SVG brand marks & PNG extension icons
├── scripts/
│   ├── build-firefox.ts        # Firefox 128+ MV3 bundler -> dist-firefox/
│   ├── build-wasm.mjs          # wasm-pack builder -> src/wasm/scruple-wasm/
│   ├── check-prebuild.mjs      # Prebuild hygiene, CSP, token, and UI boundary guard
│   ├── check-store-bundle.mjs  # Post-build store-flavor verifier (0 mining code/copy)
│   └── generate-icons.mjs      # Crisp raster icon generator
├── src/
│   ├── background/             # Chrome SW / Firefox background host, alarms, badge
│   ├── crypto/                 # Lazy browser/Node scruple-wasm TypeScript bridge
│   ├── engine/                 # Typed protocol, MillEngine, and store|full miner feature
│   ├── keystore/               # mill-keystore-v1 PBKDF2-600k + AES-GCM vault & migrations
│   ├── lib/                    # Cross-browser WebExtension helper & BigInt XSL/grain math
│   ├── offscreen/              # Chrome MV3 offscreen document hosting mill-engine
│   ├── scanner/                # Standalone camera QR scanner tab with sidepanel handoff
│   ├── sidepanel/              # React 19 UI, earth-tone theme, primitives, and screens
│   └── wasm/scruple-wasm/      # Prebuilt release WebAssembly package (1.16 MiB)
├── PLAN.md                     # Clean-room architecture & Phases 0–4 roadmap
└── package.json
```

## Roadmap

See [PLAN.md](./PLAN.md) for the full clean-room architecture and Phases 0–4 implementation plan.
