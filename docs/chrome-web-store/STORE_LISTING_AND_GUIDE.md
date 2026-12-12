# Chrome Web Store Listing & Submission Guide (Mill v0.3.0)

Everything needed to configure and submit **Mill** (`v0.3.0`) in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).

---

## 1. Pre-Submission Checklist

1. **Developer account:** Sign in at [chrome.google.com/webstore/devconsole](https://chrome.google.com/webstore/devconsole) (one-time \$5 registration fee and 2FA enabled on your Google account).
2. **Push `PRIVACY.md` to `main`:** Commit and push [`PRIVACY.md`](../../PRIVACY.md) so `https://github.com/dmnyc/mill/blob/main/PRIVACY.md` is live for reviewers.
3. **Upload archive:** Confirm [`releases/mill-chrome-web-store-v0.3.0.zip`](../../releases/mill-chrome-web-store-v0.3.0.zip) is current (rebuild with `pnpm test && pnpm package:chrome`).
4. **Graphic assets:** Confirm all PNGs in [`docs/chrome-web-store/`](./) are current (rebuild with `pnpm screenshots && pnpm store:assets`).

---

## 2. Step-by-Step Setup in the Developer Dashboard

### Step A: Upload Package (`Package` tab)

1. Click **New Item** in the Developer Dashboard.
2. Upload **`releases/mill-chrome-web-store-v0.3.0.zip`**.
3. Wait for the dashboard to parse `manifest.json` (`Mill | Post-Quantum Scruple Wallet`, `v0.3.0`, MV3).

---

### Step B: Store Listing (`Store listing` tab)

#### Product Details

- **Title:** *(auto-populated from `manifest.json`)*
  ```text
  Mill | Post-Quantum Scruple Wallet
  ```
- **Summary:** *(auto-populated from `manifest.json`, under 132 characters)*
  ```text
  Independent browser extension wallet for Scruple (XSL / ℈).
  ```
- **Category:** `Tools`
- **Language:** `English (United States)`

#### Detailed Description *(copy and paste)*

```text
Mill is an independent, open-source, self-custodial browser wallet for Scruple (XSL / ℈) with a built-in, isolated NIP-07 Nostr signer (window.nostr). Everything runs in Chrome's native side panel.

POST-QUANTUM SCRUPLE WALLET
• 24-word BIP-39 recovery phrase generation and restore, compatible with the reference Scruple CLI wallet (scruple-hd-v1 receive and change derivation).
• Local SQIsign Level 1 key derivation and UTXO transaction signing compiled from Rust to WebAssembly. Private keys never leave your device.
• Exact BigInt grain accounting (1 ℈ = 100,000,000 grains) tracking spendable balances and immature coinbase outputs separately.
• UTXO Coin Control: inspect confirmations, freeze outputs, or select exact coins when building transactions.
• Canonical Bech32m addresses (xsl1 / txsl1 / dxsl1), receive QR codes, and a domain-separated QR scanner.
• Create a wallet from your own dice rolls or coin flips (99 rolls or 256 flips), checkable independently with SHA-256.
• Pending activity at a glance: incoming payments show while still in the mempool, and change from your own sends shows as pending until it confirms.

ELECTRUM RPC AND LOCAL NODE SYNC
• Connects out of the box to the Scruple Electrum server (https://electrum.scruple.money) over JSON-RPC 2.0 so you can check balances, UTXOs, and activity and broadcast locally signed transactions immediately without installing a node.
• For the most privacy and independent verification, we recommend running your own Scruple full node: connect Mill to it (http://127.0.0.1:18332) or a custom RPC endpoint with a 1-click .cookie loader.
• Wallet-only by design: Mill includes no browser miner and never mines cryptocurrency.

INDEPENDENT NOSTR SIGNER (window.nostr)
• Manage separate secp256k1 Nostr identities that are never derived from your Scruple seed.
• Full NIP-07 web provider (getPublicKey, getRelays, signEvent) with NIP-44 and NIP-04 encryption plus off-thread NIP-49 (ncryptsec1) import and export.
• Per-identity, per-site signing rules (Ask, Trust, Block, standing event kinds, and 15-minute relax windows) with a readable approval popup.
• Edit and publish kind:0 profiles and kind:10002 relay lists, with collapsible bios, clickable links, and NIP-21 nostr: mention resolution.

LOCAL VAULT AND BACKUPS
• Envelope-encrypted local vault (AES-GCM with PBKDF2-SHA256 at 600,000 iterations), RAM-only unlocked sessions, and configurable auto-lock.
• Password-encrypted .mill-vault.json archives with non-destructive restore, printable vector PDF recovery sheets, and SeedQR recovery phrase backups and restores.
• Zero telemetry, zero analytics, and locally bundled fonts.

OPEN SOURCE
MIT-licensed and auditable at https://github.com/dmnyc/mill.
```

#### Graphic Assets (Upload in Order)

All files live in [`docs/chrome-web-store/`](./) and are sized as 24-bit RGB PNGs with no alpha channel (except the 128x128 icon):

| Store Field | Required Size | File to Upload |
| --- | --- | --- |
| **Store icon** | `128 x 128` PNG | `docs/chrome-web-store/store-icon-128x128.png` |
| **Screenshot 1 (Overview)** | `1280 x 800` PNG | `docs/chrome-web-store/01-overview-gallery.png` |
| **Screenshot 2 (Wallet)** | `1280 x 800` PNG | `docs/chrome-web-store/02-post-quantum-wallet.png` |
| **Screenshot 3 (Coin Control)** | `1280 x 800` PNG | `docs/chrome-web-store/03-coin-control.png` |
| **Screenshot 4 (Nostr Signer)** | `1280 x 800` PNG | `docs/chrome-web-store/04-nostr-signer.png` |
| **Screenshot 5 (Vault & Node)** | `1280 x 800` PNG | `docs/chrome-web-store/05-local-node-security.png` |
| **Small promo tile** | `440 x 280` PNG | `docs/chrome-web-store/promo-small-440x280.png` |
| **Marquee promo tile** *(optional)* | `1400 x 560` PNG | `docs/chrome-web-store/promo-marquee-1400x560.png` |

#### Additional Fields

- **Official URL / Homepage URL:** `https://github.com/dmnyc/mill`
- **Support URL:** `https://github.com/dmnyc/mill/issues`
- **Mature content:** Leave unchecked.

---

### Step C: Privacy Practices (`Privacy` tab)

Copy and paste the exact justifications below for each permission declared in `manifest.json`.

#### Single Purpose Description

```text
Mill is a self-custodial Chrome side-panel wallet for the Scruple (XSL) post-quantum cryptocurrency and a local NIP-07 Nostr key signer (window.nostr) allowing users to manage Scruple wallets, sign SQIsign transactions, and approve Nostr signing requests on web apps.
```

#### Permission Justifications

- **`sidePanel`:**
  ```text
  Mill's primary interface runs in Chrome's native Side Panel so users can inspect Scruple balances, manage UTXO coin control, copy addresses, and review Nostr signing permissions alongside web pages without losing state when switching tabs.
  ```

- **`storage`:**
  ```text
  Used strictly for local storage of the encrypted keystore vault (chrome.storage.local), wallet labels, RPC node and Nostr relay settings, per-site Nostr signing permissions, and a RAM-only unlocked session key (chrome.storage.session) cleared on lock or browser exit. No data is synced to external servers.
  ```

- **`alarms`:**
  ```text
  Used to drive the user-configured vault auto-lock timer in the Manifest V3 service worker so the RAM-only unlocked session key is cleared after inactivity even when the service worker goes idle.
  ```

- **Host permissions (`http://127.0.0.1/*`, `http://localhost/*`, `https://electrum.scruple.money/*`), optional host permissions (`http://*/*`, `https://*/*`), and content script (`http://*/*`, `https://*/*`):**
  ```text
  1. http://127.0.0.1/* and http://localhost/* allow Mill to communicate with the user's locally running Scruple full node JSON-RPC server (default port 18332) to sync balances/UTXOs and broadcast signed transactions.
  2. https://electrum.scruple.money/* connects to the default Scruple Electrum JSON-RPC 2.0 server so users can sync balances/UTXOs/history and broadcast locally signed transactions without running a local full node.
  3. Optional host permissions (http://*/*, https://*/*) are requested at runtime only when a user explicitly configures a custom remote Scruple RPC or Electrum URL in Settings.
  4. The content script on http://*/* and https://*/* injects the standard NIP-07 window.nostr provider bridge so users can sign into any decentralized Nostr web client (which can be self-hosted on any domain). The script remains idle unless a page explicitly invokes window.nostr.*, never reads or transmits page content or browsing history, and gates every signing action behind an explicit user approval popup.
  ```

#### Remote Code

- **Are you using remote code?** Select **`No, I am not using remote code`**.
  - All JavaScript and the compiled SQIsign WebAssembly binary (`scruple_wasm_bg.wasm`) are statically bundled inside the extension package. `'wasm-unsafe-eval'` in `content_security_policy` is used solely to instantiate the local `.wasm` file.

#### Data Usage Disclosures

- **What user data do you plan to collect from users now or in the future?**
  - Leave **all** data collection checkboxes **unchecked**. Mill does not collect or transmit any personal, financial, authentication, location, web history, or usage data to the developer or any third party. All keys and vault records stay locally encrypted on the user's device; network calls go only to the Scruple Electrum server or node and the Nostr relays configured by the user.
- **Certifications:** Check all three Limited Use disclosures:
  - `[x]` I do not sell or transfer user data to third parties, outside of the approved use cases
  - `[x]` I do not use or transfer user data for purposes that are unrelated to my item's single purpose
  - `[x]` I do not use or transfer user data to determine creditworthiness or for lending purposes

#### Privacy Policy URL

```text
https://github.com/dmnyc/mill/blob/main/PRIVACY.md
```

---

### Step D: Distribution and Review Notes (`Distribution` tab)

- **Visibility:** Choose **Public** (or **Unlisted** first for a private smoke test link).
- **Pricing:** `Free`
- **Regions:** `All regions`
- **Test Instructions for Reviewers** *(paste into the reviewer notes field during submission)*:

```text
Testing Mill requires no external account or paid service:

1. Click the Mill toolbar icon to open Chrome's Side Panel.
2. Create a new local vault by choosing a password and generating a 24-word Scruple wallet (all cryptography runs locally via bundled WebAssembly).
3. Mill defaults to the Scruple Electrum RPC server (https://electrum.scruple.money), so the Wallet, Explorer, Coins, and Settings tabs work immediately (including sending) without running a local Scruple node.
4. Open the Nostr tab to create an independent Nostr identity and inspect relay and profile management. Visiting any Nostr web client (such as https://primal.net or https://coracle.social) and choosing "Log in with extension (NIP-07)" triggers Mill's explicit window.nostr approval prompt.
5. Mill is strictly wallet-only and contains no cryptocurrency miner. All WASM and font assets are statically bundled inside the package.
```

---

## 3. Submitting Future Updates

1. Bump `"version"` in both `package.json` and `src/manifest.ts`.
2. Run `pnpm typecheck && pnpm test && pnpm package:chrome`.
3. If the UI changed, refresh screenshots and store graphics with `pnpm screenshots && pnpm store:assets`.
4. Upload the new `releases/mill-chrome-web-store-v<version>.zip` under the **Package** tab and click **Submit for review**.
