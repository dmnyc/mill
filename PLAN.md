# Mill — Clean-Room Architecture & Roadmap (Phases 0–4)

**Mill** (`Mill — Scruple Wallet & Miner`) is an independent browser extension wallet and CPU miner for **Scruple (`XSL` / `℈`)**.

---

## Core Architectural Principles

1. **Strict Clean-Room Independence**
   - All protocols, storage schemas, manifests, and UI primitives are authored cleanly for Scruple (`XSL` / `℈`).
   - Identifiers:
     - Display Name: `Mill` (`Mill — Scruple Wallet & Miner`)
     - Engine Port: `mill-engine`
     - Keystore Format: `mill-keystore-v1`
     - Card Surface Class: `mill-panel`
     - Pool User-Agent: `mill/<version>`
     - Firefox Add-on ID: `mill@scruple.money`
     - dApp Provider: `window.scruple` (`{ id: "mill", name: "Mill" }`)

2. **MV3 Dual-Target Runtime**
   - **Stack:** Vite 7 + React 19 + TypeScript 5.9 (strict) + Tailwind CSS v4 (`@tailwindcss/vite`) + `@crxjs/vite-plugin` + Vitest + `qrcode.react`.
   - **Chrome MV3 (`dist/`, min Chrome 116):**
     - `sidePanel` UI, `offscreen` document (`reasons: ["WORKERS"]`) hosting `engine-core.ts`, service worker router using a dedicated point-to-point `runtime.connect({ name: "mill-engine" })` port (no broadcast `runtime.sendMessage` for sensitive engine payloads).
     - `cross_origin_opener_policy: same-origin` and `cross_origin_embedder_policy: require-corp` enabled for `SharedArrayBuffer` RandomX Light cache sharing across worker threads.
     - Strict CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`.
   - **Firefox MV3 (`dist-firefox/`, min Firefox 128):**
     - `sidebar_action` UI, ES-module background event page (`type: "module"`) hosting `engine-core.ts` directly.
     - `browser_specific_settings.gecko`: `id: "mill@scruple.money"`, `strict_min_version: "128.0"`, `data_collection_permissions: { required: ["none"] }`.

3. **Security & Keystore Isolation (`mill-keystore-v1`)**
   - PBKDF2-SHA256 (`600,000` iterations) + AES-GCM-256 with fresh 16-byte random salt and 12-byte random IV per encryption.
   - Encrypted vault blob stored in `storage.local`; non-sensitive public metadata (wallet names, active network, theme, auto-lock minutes, node/pool profiles) stored separately; ephemeral session key stored in `storage.session` (RAM-only, purged on lock or `alarms` auto-lock).
   - Strict UI seam: `src/sidepanel/wallet-client.ts` is the sole bridge from UI to background/engine; UI never imports keystore crypto or engine internals.

4. **Exact Accounting**
   - All balances and fees use exact `bigint` grain arithmetic (`1 ℈ = 100,000,000 grains`), never floating-point arithmetic.

---

## Phased Delivery Roadmap

### Phase 0 — Clean-Room Repo Scaffold, Mill Theme & UI Primitives *(Current)*
- Initialize repository, finalized SVG wordmark (`mill-logo.svg`) and grain symbol (`mill-symbol.svg`), and crisp raster PNG extension icons (`16`, `32`, `48`, `128`).
- Dual-target Chrome MV3 (`dist/`) and Firefox MV3 (`dist-firefox/`) build pipeline plus `scripts/check-prebuild.mjs` hygiene/CSP/manifest verification.
- Earth-tone design token system (`src/sidepanel/theme.css`) in **Dark Umber** (default) and **Light Parchment** (`[data-theme="light"]`), self-hosted variable fonts (Plus Jakarta Sans & JetBrains Mono), zero hardcoded colors in UI components.
- Core runtime seams: `src/lib/ext.ts`, `src/lib/amount.ts`, `src/keystore/` (`mill-keystore-v1`), `src/engine/` (`protocol.ts`, `engine-core.ts`), `src/offscreen/`, `src/background/index.ts`, `src/sidepanel/wallet-client.ts`, UI primitives (`ui.tsx`, `MillLogo`, `HiddenValue`, `MillScene`, `ConnectionBar`, `Toast`, `RecoveryWords`), functional 4-tab side-panel shell (`Wallet`, `Mine`, `Coins`, `Node & Settings`), and standalone `src/scanner/` QR tab scaffold.
- Vitest test suite covering keystore crypto/migrations, exact BigInt `℈ XSL` ↔ `grains` formatting, and engine lock/unlock/auto-lock transitions.

### Phase 1 — Post-Quantum Wallet Core (`crates/scruple-wasm`)
- Rust → WASM crate `crates/scruple-wasm` with pinned post-quantum dependencies:
  - `sqisign-rs = "=0.6.1"`
  - `rand_chacha = "=0.3.1"`
- Deterministic `scruple-hd-v1` HD key derivation from 24-word recovery phrase, Bech32m `xsl1` address generation & validation, transaction construction, change selection, and SQIsign signing inside `engine-core.ts`.
- Complete onboarding flows (create / verify 24 words / import / multi-wallet vault management) and address QR receive + camera scanner integration.

### Phase 2 — Scruple Node JSON-RPC & Full UTXO Lifecycle
- Typed JSON-RPC client implementing all **17 Scruple JSON-RPC endpoints** (chain tip, block headers/blocks, mempool, UTXO set queries, balance/history scans, fee estimation, raw transaction broadcast, node info, and mining templates).
- Optional host permission requests (`optional_host_permissions`) for user-configured local (`127.0.0.1` / `localhost`) or remote Scruple nodes with automatic health checks reflected in `ConnectionBar`.
- Full Coin Control (`Coins` tab): UTXO listing, maturity/confirmations tracking, coin selection, fee breakdown, send confirmation modal, and transaction history.

### Phase 3 — In-Browser RandomX CPU Miner (`crates/randomx-wasm`)
- Emscripten C/C++ → WASM (`SIMD128`) RandomX Light-mode implementation in `crates/randomx-wasm`.
- Multi-worker Web Worker pool sharing the ~256 MiB RandomX Light cache via `SharedArrayBuffer` (enabled by MV3 COOP/COEP headers) with graceful automatic fallback to per-worker memory when `SharedArrayBuffer` is unavailable.
- Dual mining modes:
  - **Pool Mining:** `scruple-pool-v1` WebSocket stratum/pool protocol with `User-Agent: mill/<version>`, share submission, vardiff tracking, and reconnect backoff.
  - **Solo Mining:** Direct Scruple JSON-RPC `getblocktemplate` / `submitblock` loop.
- Live `Mine` tab controls: thread slider, CPU throttle/schedule, live H/s telemetry, accepted/rejected shares, payout address selection, and extension badge hashrate/status indicator.

### Phase 4 — Multisig (`xsl2:`) & dApp Provider (`window.scruple`)
- `xsl2:` M-of-N post-quantum multisig descriptors, partial signature exchange (QR + clipboard/file PSBT-like bundles), and cosigner verification.
- Injected page provider `window.scruple` (`{ id: "mill", name: "Mill" }`) with per-origin permission prompts, account/network queries, and explicit user-approved transaction/message signing dialogs.
- End-to-end hardening, browser store packaging scripts (Chrome Web Store & Firefox AMO `mill@scruple.money`), and security audit checklist.
