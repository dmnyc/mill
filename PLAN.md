# Mill — Clean-Room Architecture & Roadmap (Phases 0–4)

**Mill** is an independent browser extension wallet for **Scruple (`XSL` / `℈`)** and **Nostr** identity management & signing. It is a wallet and signer only: it never mines.

---

## Core Architectural Principles

1. **Strict Clean-Room Independence**
   - All protocols, storage schemas, manifests, cryptographic domains, and UI primitives are authored cleanly for Mill.
   - Identifiers:
     - Display Name: `Mill` (`Mill | Post-Quantum Scruple Wallet`)
     - Engine Port: `mill-engine`
     - Keystore Format: `mill-keystore-v2` (DEK + Key Slots; auto-migrates `mill-keystore-v1`)
     - Vault Backup Format: `mill-vault-backup-v1` (`.mill-vault.json`)
     - Card Surface Class: `mill-panel`
     - Firefox Add-on ID: `mill@scruple.money`
     - dApp Providers: `window.scruple` (`{ id: "mill", name: "Mill" }`) and `window.nostr` (NIP-07 + NIP-44 + NIP-04)

2. **Strict Cryptographic Independence Between Scruple & Nostr**
   - **Scruple wallets** (`scruple-hd-v1` / post-quantum SQIsign L1 / 24-word BIP-39) and **Nostr identities** (`secp256k1` / 32-byte random keys / NIP-19 `npub`+`nsec` / NIP-49 `ncryptsec`) are **completely independent cryptographic domains**.
   - Mill **never** derives Nostr keys from a Scruple mnemonic, and **never** derives Scruple wallets from a Nostr key.
   - Each domain can be created, imported, renamed, reordered, backed up, restored, or deleted independently — users may hold Scruple wallets without Nostr identities, Nostr identities alongside Scruple wallets, or both.

3. **Wallet-Only Scope**
   - Mill holds keys, syncs balances, builds and signs transactions, and signs Nostr events. It contains no mining code, and none is planned; mining is done with the native [`scruple`](https://github.com/scruple-money/scruple) node.
   - Every Chrome and Firefox build is checked by `scripts/check-store-bundle.mjs`, which fails if mining terms appear in the shipped bundle.

4. **MV3 Dual-Target Runtime**
   - **Stack:** Vite 7 + React 19 + TypeScript 5.9 (strict) + Tailwind CSS v4 (`@tailwindcss/vite`) + `@crxjs/vite-plugin` + Vitest + `qrcode.react`.
   - **Chrome MV3 (`dist/`, min Chrome 116):**
     - `sidePanel` UI, MV3 service worker hosting `engine-core.ts` using a dedicated point-to-point `runtime.connect({ name: "mill-engine" })` port (no broadcast `runtime.sendMessage` for sensitive engine payloads).
     - Strict CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'self'`.
   - **Firefox MV3 (`dist-firefox/`, min Firefox 128):**
     - `sidebar_action` UI, ES-module background event page (`type: "module"`) hosting `engine-core.ts` directly.
     - `browser_specific_settings.gecko`: `id: "mill@scruple.money"`, `strict_min_version: "128.0"`, `data_collection_permissions: { required: ["none"] }`.

5. **Hardened Security & Keystore Architecture (`mill-keystore-v2`)**
   - **DEK + Key-Slot Envelope:**
     - A single random 256-bit AES-GCM **Data Encryption Key (DEK)** encrypts individual vault secrets inside `storage.local`.
     - One or more **Key Slots** wrap that DEK under a Key-Encrypting Key (KEK) — starting with a `password` slot derived via PBKDF2-SHA256 (`600,000` iterations, fresh 16-byte random salt) + AES-GCM-256 wrap with fresh 12-byte IV. Additional unlock factors can be added as slots without rewriting secret payloads.
     - A **verifier ciphertext** (AES-GCM of a fixed domain constant under the DEK) validates both password unlocks and restored `storage.session` RAM-only DEKs after service-worker/background restarts.
     - **Atomic password rotation:** Changing the vault password only re-wraps the 32-byte DEK in the password slot — Scruple wallet and Nostr identity ciphertexts are untouched, eliminating partial-rewrap corruption.
     - **Safe `v1 → v2` migration:** Legacy `mill-keystore-v1` vaults migrate automatically on first unlock while keeping a one-cycle `mill_keystore_v1_backup` safety snapshot in `storage.local`, automatically cleared on the next successful `v2` unlock.
   - **Separate Encrypted Collections Inside the Vault:**
     - `scrupleWallets`: per-wallet encrypted BIP-39 24-word mnemonics + separated non-sensitive public metadata (label, network, receive/change indices, cached address).
     - `nostrIdentities`: per-identity encrypted 32-byte `secp256k1` private keys + separated non-sensitive public metadata (`pubkey` hex, `npub`, user label, optional profile metadata, display order, per-identity relay preferences).
   - **Serialized Mutation Queue:**
     - All keystore lifecycle and read-modify-write operations (`initialize`, `unlock`, `lock`, `ensureLoaded`, `changePassword`, and all Scruple/Nostr CRUD mutators) execute through a single async promise queue (`serialized(...)`), preventing lost updates and preventing session rehydration (`ensureLoaded`) from racing with explicit `lock()`.
   - **Memory Hygiene & Engine Isolation:**
     - Unlocked secrets live exclusively inside `engine-core.ts` (never in the side panel UI bundle).
     - Sensitive `Uint8Array` buffers are explicitly zeroed (`bytes.fill(0)`) on lock, auto-lock (`alarms`), or deletion; cached NIP-44 ECDH conversation keys are purged on lock.
     - Strict UI seam: `src/sidepanel/wallet-client.ts` is the sole bridge from UI to background/engine; UI never imports keystore crypto or engine internals (enforced by `scripts/check-prebuild.mjs`).

6. **End-to-End Nostr Signing, Permissions & Backups**
   - **Identity Lifecycle:**
     - Generate fresh random 32-byte `secp256k1` keypair (validated against curve order), or import `nsec1...` (NIP-19), 64-hex private key, or password-protected `ncryptsec1...` (NIP-49).
     - Rename, reorder, set active identity, delete identity (purging its per-identity origin permissions, standing kind grants, and ephemeral relax windows).
     - QR scanner domain safety: the standalone `src/scanner/` QR tab explicitly tags scan purpose (`scruple-address` vs `nostr-secret`) so a Nostr paper backup QR (`nsec1`/`ncryptsec1`) is rejected if scanned in the Scruple Send flow.
   - **NIP-07 `window.nostr` Provider & NIP-44 / NIP-04:**
     - Page-context `window.nostr` bridged via content script → background → `engine-core`: `getPublicKey`, `signEvent`, `getRelays`, `nip44.encrypt/decrypt`, `nip04.encrypt/decrypt`.
   - **Per-Identity, Per-Origin Permissions & Canonical Signing Policy:**
     - Per-account, per-host trust tiers stored as `{ [pubkey]: { [host]: { level, updatedAt } } }` (`blocked`, `ask` default, `readonly`, `trusted`). Trust granted to one Nostr identity **never** leaks to another identity.
     - Single canonical **Signing Policy** classifying high-risk event kinds that **never** auto-relax, **never** receive standing per-kind grants, and **never** batch-approve:
       - Account/wallet control: `24133` (NIP-46), `23194`/`23195` (NWC)
       - Replaceable state overwrites (no merge/undo): `0` (profile), `3` (follow list), `10000`–`19999` (mutes, NIP-65 relay lists, bookmarks, DM relays, etc.)
       - Destructive actions: `5` (NIP-09 deletion), `62` (NIP-62 request to vanish)
       - Payment commitments: `9734` (NIP-57 zap request)
       - Relay authentication: `22242` (NIP-42 — auto-allowed only when structurally valid AND host is already authorized for that pubkey)
     - Fail closed if `event.pubkey` specifies an author that does not match a known identity in the keystore.
     - Optional **ephemeral timed relax windows** (`storage.session`, max 30 minutes, cleared via `alarms`, scoped to `(host, pubkey)`, excluding high-risk kinds) and **standing per-kind grants** (non-high-risk kinds only, suppressed on multi-account shared hosts).
     - Dedicated human-readable signing approval prompt showing kind label, event summary, target identity, origin, and explicit warnings for replaceable/destructive kinds.
   - **End-to-End Backup Suite (Independent Domains + Full Vault Archive):**
     - **Scruple Wallets:** 24-word BIP-39 phrase display with interactive 3-word verification + password-gated reveal + printable vector PDF recovery sheet.
     - **Nostr Identities:**
       - Password-gated plain `nsec1...` reveal with auto-hide.
       - **NIP-49 (`ncryptsec1...`)** password-encrypted export & import (scrypt `log_n = 16` + XChaCha20-Poly1305 run off the UI thread in a dedicated Web Worker so the side panel stays responsive).
       - **Printable vector PDF paper backup** (hand-rolled zero-dependency PDF 1.4 writer with vector QR modules crisp at any DPI, supporting both plain `nsec` and password-encrypted `ncryptsec` sheets with plain, direct security warnings).
     - **Encrypted Mill Vault Archive (`mill-vault-backup-v1`, `.mill-vault.json`):**
       - Encrypted with a user-chosen export password (PBKDF2-SHA256 `600,000` iterations + AES-GCM-256, independent of the local unlock password).
       - Supports exporting/restoring Scruple wallets, Nostr identities, or both inside separate top-level payload arrays (zero cross-dependency).
       - **Non-destructive additive restore:** adds any wallet or identity not already present on the device, skips duplicates without overwriting, and reports imported vs skipped counts.

7. **Exact Accounting**
   - All Scruple balances and fees use exact `bigint` grain arithmetic (`1 ℈ = 100,000,000 grains`), never floating-point arithmetic.

---

## Phased Delivery Roadmap

### Phase 0 — Clean-Room Repo Scaffold, Mill Theme & UI Primitives *(Completed)*
- Initialize repository, finalized SVG wordmark (`mill-logo.svg`) and grain symbol (`mill-symbol.svg`), and crisp raster PNG extension icons (`16`, `32`, `48`, `128`).
- Dual-target Chrome MV3 (`dist/`) and Firefox MV3 (`dist-firefox/`) build pipeline, plus `scripts/check-prebuild.mjs` and `scripts/check-store-bundle.mjs`.
- Earth-tone design token system (`src/sidepanel/theme.css`) in **Dark Umber** (default), **Light Vellum** (`[data-theme="light"]`), and **Pitch** blackout (`[data-theme="pitch"]`), self-hosted variable fonts (Plus Jakarta Sans & JetBrains Mono), zero hardcoded colors in UI components.
- Core runtime seams, UI primitives, and standalone `src/scanner/` QR tab scaffold.

### Phase 1 — Post-Quantum Scruple Wallet Core (`crates/scruple-wasm`) *(Completed)*
- Rust → WASM crate `crates/scruple-wasm` with pinned post-quantum dependencies (`sqisign-rs = "=0.6.1"`, `rand_chacha = "=0.3.1"`).
- Deterministic `scruple-hd-v1` HD key derivation from 24-word recovery phrase, Bech32m `xsl1`/`txsl1`/`dxsl1` address generation & validation, canonical UTXO transaction construction, and SQIsign signing inside `engine-core.ts` verified against Scruple consensus golden vectors.
- Live onboarding flows (create + 3-word verification / import / multi-wallet vault management), even-index receive address derivation, network switching, and QR scanner handoff.

### Phase 2 — Hardened `mill-keystore-v2`, Independent Nostr Identities, NIP-07 Signer & End-to-End Backups *(Next)*
- Upgrade keystore to **`mill-keystore-v2`** (DEK + Key-Slot envelope, atomic password rotation, session verifier, one-cycle `v1 → v2` migration backup, serialized mutation queue, memory wiping) holding completely independent `scrupleWallets` and `nostrIdentities` collections.
- Pure Nostr crypto & policy core (`src/nostr/`): secp256k1 keygen & NIP-19 (`npub`/`nsec`), BIP-340 Schnorr signing, NIP-44 v2 + NIP-04 encrypt/decrypt (session-cached ECDH keys cleared on lock), Web-Worker NIP-49 (`ncryptsec1...`) encrypt/decrypt, canonical high-risk kind Signing Policy, and per-identity per-origin permissions (trust tiers, standing per-kind grants, ephemeral timed relax windows).
- End-to-end backups: zero-dependency vector PDF paper backup generator (Nostr plain `nsec` / encrypted `ncryptsec` + Scruple 24-word sheet), NIP-49 export/import modal, and `mill-vault-backup-v1` encrypted `.mill-vault.json` export & non-destructive additive restore.
- Side panel **`Nostr`** tab (tabs: `Wallet`, `Explorer`, `Coins`, `Nostr`, `Settings`), QR scanner domain separation, injected `window.nostr` provider (`content` + `page` bridge), and human-readable signing approval prompt window.

### Phase 3 — Scruple Node JSON-RPC & Full UTXO Lifecycle
- Typed JSON-RPC client for the Scruple wallet endpoints (chain tip, block headers/blocks, mempool, UTXO set queries, balance/history scans, fee estimation, raw transaction broadcast, and node info).
- Optional host permission requests (`optional_host_permissions`) for user-configured local (`127.0.0.1` / `localhost`) or remote Scruple nodes with automatic health checks reflected in `ConnectionBar`.
- Full Coin Control (`Coins` tab): UTXO listing, maturity/confirmations tracking, coin selection, fee breakdown, send confirmation modal, and transaction history.

### Phase 4 — Scruple Multisig (`xsl2:`), `window.scruple` dApp Provider & Store Release *(v1 Wallet + Signer)*
- `xsl2:` M-of-N post-quantum multisig descriptors, partial signature exchange (QR + clipboard/file bundles), and cosigner verification.
- Injected page provider `window.scruple` (`{ id: "mill", name: "Mill" }`) with per-origin permission prompts, account/network queries, and explicit user-approved transaction/message signing dialogs.
- End-to-end hardening, store packaging (Chrome Web Store, and Firefox `mill@scruple.money`), and security audit checklist.

