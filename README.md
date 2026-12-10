<p align="center">
  <img src="./docs/readme-banner.png" alt="Mill — Post-quantum browser wallet for Scruple (℈ XSL)" width="100%" />
</p>

# Mill — Scruple Browser Wallet

**Mill** is an independent, open-source browser extension wallet for **[Scruple (`XSL` / `℈`)](https://github.com/scruple-money/scruple)**, built for Manifest V3 on Chrome (116+) and Firefox (128+).

## Origins

Mill was created as a self-custodial browser companion for **[Scruple](https://github.com/scruple-money/scruple)** — a post-quantum, RandomX proof-of-work cryptocurrency using NIST-level **SQIsign** signatures and a UTXO ledger where `1 ℈ = 100,000,000 grains`.

The name **Mill** comes directly from Scruple's base unit (*grains*) and apothecary heritage: a mill is where raw grains are gathered, weighed, and worked into usable form. While the reference [`scruple`](https://github.com/scruple-money/scruple) repository provides the full node, miner, and CLI wallet in Rust, Mill brings Scruple's exact cryptographic primitives (`scruple-hd-v1` HD key derivation, SQIsign Level 1 signing compiled from Rust to WebAssembly, and canonical `xsl1` Bech32m addresses) into a daily-driver Chrome and Firefox side-panel extension.

Wallets created or restored in Mill use the exact same 24-word BIP-39 recovery phrase and deterministic `scruple-hd-v1` derivation scheme as the reference [`scruple`](https://github.com/scruple-money/scruple) wallet, so existing Scruple seeds import seamlessly and sync directly against your own Scruple node.

## Highlights

- **Post-Quantum SQIsign L1 in WebAssembly (`crates/scruple-wasm`)** — Full BIP-39 24-word generation & restoration, deterministic `scruple-hd-v1` key derivation (even receive indices `0, 2, 4, …` and odd change indices `1, 3, 5, …`), Bech32m address encoding/validation (`xsl1` / `txsl1` / `dxsl1`), and canonical Scruple UTXO transaction signing running locally in-browser.
- **Live Scruple Node JSON-RPC Sync** — Connects directly to your local (`127.0.0.1:18332`) or remote Scruple node with `.cookie` or static RPC token (`X-Scruple-Cookie`) authentication, performs automatic HD gap-limit address discovery across receive and change chains, tracks both **spendable** and **immature coinbase** balances in exact `BigInt` grains, lists UTXOs & recent activity, and broadcasts signed transactions.
- **Hardened Local Vault (`mill-keystore-v2`)** — Envelope-encrypted DEK + PBKDF2-SHA256 (`600,000` iterations) key slots with verifier ciphertext, atomic password rotation (without re-encrypting every secret record), automatic one-cycle `v1 → v2` migration backup, serialized mutation queue, separated public metadata, RAM-only session keys in `storage.session` cleared on lock or auto-lock alarm, and guided 3-word seed backup verification.
- **Independent Nostr Signer (`window.nostr` · NIP-07 / NIP-44 / NIP-04 / NIP-49)** — Cryptographically independent `secp256k1` Nostr identities (never derived from Scruple seeds) with full NIP-07 web provider (`getPublicKey`, `getRelays`, `signEvent`, `nip44`, `nip04`), per-identity per-origin permissions (ask / trust / block / standing kinds / 15-minute relax windows), human-readable approval popup with inline vault unlock and high-risk kind warnings, and off-thread NIP-49 (`ncryptsec1…`) encryption/decryption.
- **End-to-End Encrypted & Printable Paper Backups** — Password-encrypted `mill-vault-backup-v1` (`.mill-vault.json`) vault archives with non-destructive additive restore (preserving existing wallets and identities), plus zero-dependency vector PDF 1.4 printable recovery sheets for Scruple 24-word mnemonics and Nostr `nsec` / `ncryptsec` keys.
- **MV3 Dual-Target Build** — Single codebase building Chrome MV3 (`dist/`, Side Panel + MV3 Service Worker) and Firefox MV3 (`dist-firefox/`, Sidebar Action + ES-module Background Event Page), plus a standalone domain-separated camera QR scanner tab (`scruple-address` vs `nostr-secret`).
- **Strict UI/Engine Boundary & Earth-Tone Theme** — Side panel and approval popup UIs never import engine, keystore, or cryptographic modules directly; all state flows over typed extension protocols. Styled in **Dark Umber** (default) and **Light Parchment** with locally bundled fonts and zero external network/font requests.
- **Planned Multisig & Full-Flavor Miner (Roadmap)** — `xsl2:` multisig descriptors and optional `full`-flavor RandomX mining are specified in [PLAN.md](./PLAN.md).

## Distribution Flavors (`VITE_MILL_FLAVOR`)

Mill compiles into two distinct, compile-time tree-shaken flavors controlled by `VITE_MILL_FLAVOR=store|full` (`__MILL_MINING__`):

| Flavor | Target Distribution | Capabilities | Manifest Name & Headers |
| --- | --- | --- | --- |
| **`store`** *(default)* | Chrome Web Store & Firefox AMO (`mill@scruple.money`) | **Pure wallet & signer — zero mining capacity.** All miner UI, engine handlers, pool strings, and RandomX workers are excluded at compile time and verified by `scripts/check-store-bundle.mjs`. | `Mill \| Post-Quantum Scruple Wallet` · Strict CSP · **No COOP/COEP headers** |
| **`full`** | Direct / sideloaded releases *(future)* | Full Scruple wallet & signer **plus** opt-in RandomX CPU miner (`scruple-pool-v1` & Solo RPC) + `ConnectionBar` miner telemetry. | `Mill \| Post-Quantum Scruple Wallet & Miner` · Strict CSP · COOP/COEP (`SharedArrayBuffer`) |

## Run Your Own Local Scruple Node *(Recommended)*

Out of the box, Mill bootstraps in **read-only mode** via `https://explorer.scruple.money` so new users can immediately view balances, UTXOs, and history before installing a node. However, Explorer mode is **strictly read-only (cannot broadcast transactions)** — Mill displays a clear disclaimer and directs you to download and run your own **[Scruple](https://github.com/scruple-money/scruple)** full node (`http://127.0.0.1:18332`):

- **Enables sending XSL** — broadcasting signed SQIsign transactions requires a Scruple RPC node.
- **Reduces shared load** on the public Scruple explorer and avoids rate limits or downtime.
- **Preserves privacy** — your derived HD addresses, UTXO queries, and transaction history never leave your machine.
- **Direct verification** — balances and broadcasts go straight to your own validating node.

### Setup

1. Download, install, and run your local **[Scruple](https://github.com/scruple-money/scruple)** node (default mainnet RPC: `http://127.0.0.1:18332`).
2. Open Mill and navigate to **Settings → Scruple Node & Network**, then select **Local Scruple Node**.
3. Load or paste your node's `.cookie` authentication token (on macOS, `~/Library/Application Support/Scruple/.cookie`; Mill includes both a **Load `.cookie`** picker and a 1-click terminal copy command).
4. Click **Save & Sync** — Mill verifies the node network, scans your HD receive and change addresses across the gap limit, and enables full sending and live node sync.

> You can also change the **RPC Endpoint URL** in Settings at any time to point to another self-hosted or remote Scruple RPC server.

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

# Run prebuild hygiene checks and Vitest unit tests (keystore, nostr, backups, scruple-wasm, RPC & engine)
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
pnpm build:all             # Build both Chrome and Firefox store bundles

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
├── public/
│   ├── icons/                  # Mill SVG brand marks & PNG extension icons
│   └── nostr-page.js           # Zero-dependency MAIN-world window.nostr (NIP-07/44/04) provider
├── scripts/
│   ├── build-firefox.ts        # Firefox 128+ MV3 bundler -> dist-firefox/
│   ├── build-wasm.mjs          # wasm-pack builder -> src/wasm/scruple-wasm/
│   ├── check-prebuild.mjs      # Prebuild hygiene, CSP, token, and UI boundary guard
│   ├── check-store-bundle.mjs  # Post-build store-flavor verifier (0 mining code/copy)
│   └── generate-icons.mjs      # Crisp raster icon generator
├── src/
│   ├── background/             # Chrome SW / Firefox background host, Nostr coordinator, alarms, badge
│   ├── backup/                 # Encrypted .mill-vault.json archives & vector PDF 1.4 paper sheets
│   ├── crypto/                 # Lazy browser/Node scruple-wasm TypeScript bridge
│   ├── engine/                 # Typed protocol, MillEngine, HD gap-limit sync, tx send & Nostr engine
│   ├── keystore/               # mill-keystore-v2 DEK + key-slot envelope vault & v1->v2 migrations
│   ├── lib/                    # Cross-browser WebExtension helper & BigInt XSL/grain math
│   ├── nostr/                  # secp256k1, NIP-44/04, Web-Worker NIP-49, policy & site permissions
│   ├── offscreen/              # Chrome MV3 offscreen document scaffold
│   ├── prompt/                 # Human-readable Nostr signing/encryption approval popup
│   ├── provider/               # Content-script bridge & popup prompt protocol
│   ├── rpc/                    # Authenticated Scruple node JSON-RPC client (.cookie / token)
│   ├── scanner/                # Domain-separated camera QR scanner tab (Scruple vs Nostr)
│   ├── sidepanel/              # React 19 UI, earth-tone theme, Wallet/Coins/Nostr/Settings screens
│   └── wasm/scruple-wasm/      # Prebuilt release WebAssembly package (1.16 MiB)
├── LICENSE                     # MIT License
├── PLAN.md                     # Architecture & Phases 0–4 roadmap
└── package.json
```

## Related Projects

- **[Scruple (`scruple-money/scruple`)](https://github.com/scruple-money/scruple)** — Reference Scruple full node, RandomX proof-of-work consensus engine, SQIsign cryptography, and CLI wallet.

## License

Licensed under the [MIT License](./LICENSE).
