# Mill Privacy Policy

**Effective Date:** December 10, 2026
**Applies to:** Mill | Post-Quantum Scruple Wallet (`Chrome` and `Firefox` browser extensions)
**Repository:** [github.com/dmnyc/mill](https://github.com/dmnyc/mill)

Mill is an independent, open-source, self-custodial browser wallet for the Scruple (`XSL` / `℈`) network (including the `window.scruple` web provider) and an independent NIP-07 Nostr signer (`window.nostr`). Privacy and local key ownership are foundational to Mill's design.

## Summary

- **Zero telemetry or analytics:** Mill does not collect, log, sell, or transmit usage analytics, crash telemetry, advertising identifiers, or browsing history.
- **Local-only key storage:** All Scruple 24-word recovery phrases, derived SQIsign private keys, and Nostr (`secp256k1`) private keys are encrypted locally on your device inside the browser extension's isolated `chrome.storage.local` vault using AES-GCM with a PBKDF2-SHA256 (`600,000` iterations) derived key.
- **No Mill servers:** Mill operates no proprietary backend, account server, or remote key custody service.

## Data Stored Locally on Your Device

Mill uses the browser `storage` API solely to store your local wallet and extension state:

- **`chrome.storage.local`:** Your encrypted vault (`mill-keystore-v2`), wallet labels, node RPC profile settings, connected Scruple site permissions, Nostr relay preferences, per-site Nostr signing permissions, and non-sensitive UI preferences (such as theme and auto-lock timeout).
- **`chrome.storage.session`:** A RAM-only unlocked session key held temporarily while your vault is unlocked, automatically cleared when you lock Mill, when the auto-lock alarm triggers, or when the browser closes.

No private keys, recovery phrases, vault passwords, or decrypted secrets are ever sent off your device.

## Network Requests Initiated by Mill

Because Mill communicates directly with decentralized networks you configure, it only makes outbound network requests for the following explicit purposes:

1. **Scruple Electrum / Node Sync:**
   - **Scruple Electrum server (default):** Connects to `https://electrum.scruple.money` over JSON-RPC 2.0 with your derived public Scruple address hashes to sync balances, UTXOs, and transaction history, and to broadcast transactions signed locally on your device.
   - **Local or Custom Scruple Node (recommended):** Connects directly to `http://127.0.0.1:18332` (or another Scruple RPC or Electrum endpoint you explicitly configure in **Settings → Scruple node**). Scruple RPC nodes authenticate with your node's `.cookie` or RPC token; Electrum endpoints never receive an auth token. When connected to your local node, address queries and signed transaction broadcasts stay on your machine.
2. **Nostr Relays (when using Nostr features):**
   - Connects over WebSocket (`wss://…`) to the public or custom Nostr relays configured for your identity to fetch or publish your public profile (`kind:0`), relay list (`kind:10002`), or resolve `nostr:` mentions in profile bios.
3. **Optional Profile Media Uploads:**
   - Only when you explicitly choose to upload an avatar or banner image in **Nostr → Edit Profile**, Mill strips image EXIF/GPS metadata locally in the browser and uploads the image to `nostr.build` (Blossom) signed with your Nostr identity.

## Web Page Interaction (`window.scruple` & `window.nostr` Content Scripts)

Mill injects minimal provider bridge scripts (`scruple-content` / `scruple-page.js` and `nostr-content` / `nostr-page.js`) into top-level `http`/`https` pages solely to expose `window.scruple` and `window.nostr` to web apps you choose to use.

- Both scripts remain idle unless a page explicitly calls a `window.scruple` or `window.nostr` method.
- Mill never scrapes, inspects, modifies, or transmits web page content, form inputs, cookies, or browsing history.
- Wallet addresses and network changes are announced (`accountsChanged` / `networkChanged`) only to sites you have connected, scoped to the exact origin (scheme, host and port) and the wallet you connected with. Sites you have not connected, or have blocked, never receive them.
- Every site connection, SQIsign message signature, XSL payment, and Nostr signing request requires Mill to be unlocked and is gated by your explicit approval and per-origin permission rules.

## Third-Party Sharing

Mill does not sell, rent, or share user data with any third party, data broker, or advertising network.

## Open Source & Contact

Mill's entire source code is publicly auditable at [github.com/dmnyc/mill](https://github.com/dmnyc/mill).
If you have privacy questions or security concerns, please open an issue at [github.com/dmnyc/mill/issues](https://github.com/dmnyc/mill/issues).
