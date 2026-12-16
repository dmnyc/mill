# Build and verification instructions for reviewers

This document accompanies the source-code submission for Mill on
addons.mozilla.org. It explains how the uploaded Firefox package is produced,
how to rebuild it from this source archive, and where every piece of generated
code comes from.

**Short version:** the package is a Vite build of the TypeScript and React
source in `src/`. The JavaScript is bundled and minified, and the wallet's
cryptography is a WebAssembly binary compiled from the Rust crate in
`crates/scruple-wasm/`. Both can be rebuilt from this archive, and the rebuilt
package matches the submitted one file for file.

---

## 1. Toolchain

| Tool | Purpose | Version used for releases |
|---|---|---|
| Node.js | build | 22.x (tested with 22.22.2; `>= 22` required) |
| pnpm | install dependencies from `pnpm-lock.yaml` | 12.x (tested with 12.23.0) |
| `zip`, `unzip` | packaging | any recent |
| Rust + `wasm32-unknown-unknown` target | *only* to rebuild the WebAssembly binary (§4) | rustc 1.93.0 |
| wasm-pack | *only* to rebuild the WebAssembly binary (§4) | 0.15.0 |

Everything else is pinned in `pnpm-lock.yaml` (JavaScript) and
`crates/scruple-wasm/Cargo.lock` (Rust).

## 2. Rebuild the submitted package

From the root of the extracted source archive:

```sh
pnpm install --frozen-lockfile
MILL_BUILD=<build id> pnpm build:firefox
```

The unpacked extension is written to `dist-firefox/`. To zip it the same way
the release is packaged, with `manifest.json` at the archive root:

```sh
(cd dist-firefox && zip -r -q -9 -X ../mill-firefox.zip . -x '*.DS_Store' '*.map')
```

**`MILL_BUILD`** is the build ID shown in Mill's version string
(for example `Mill v0.3.0 build 108.57cf26c`). Normal builds read it from git
as `<commit count>.<short commit hash>`, but a source archive has no git
history, so pass it explicitly. The ID for each release is in its GitHub
release notes, and you can read it from the submitted package:

```sh
grep -oh '"[0-9]*\.[0-9a-f]\{7\}"' <submitted package>/assets/*.js | sort -u
```

| Release | `MILL_BUILD` |
|---|---|
| v0.3.0 | `108.57cf26c` |

Without `MILL_BUILD`, the build is otherwise identical; only that string is
left out of the version text.

## 3. Compare with the submitted package

```sh
mkdir submitted && unzip -q mill-firefox-v<version>.zip -d submitted
diff -r submitted dist-firefox && echo IDENTICAL
```

The contents are identical. Compare extracted files rather than archive
checksums: zip archives record file timestamps from the moment of packaging, so
two zips with the same contents can have different hashes.

## 4. Generated code and where it comes from

| Shipped file(s) | Source | Produced by |
|---|---|---|
| `background.js`, `nostr-content.js`, `scruple-content.js`, `assets/*.js`, `assets/*.css` | `src/` (TypeScript, React, Tailwind CSS) and npm dependencies pinned in `pnpm-lock.yaml` | `scripts/build-firefox.ts` (Vite, minified) |
| `src/**/*.html` | `src/sidepanel/index.html`, `src/scanner/scanner.html`, `src/prompt/prompt.html` | Vite |
| `assets/scruple_wasm_bg-*.wasm` | `crates/scruple-wasm/` (Rust) | `scripts/build-wasm.mjs` (wasm-pack), committed to `src/wasm/scruple-wasm/` |
| `assets/*.woff2` | `@fontsource-variable/jetbrains-mono` and `@fontsource-variable/plus-jakarta-sans` | copied from npm by Vite |
| `nostr-page.js`, `scruple-page.js`, `icons/` | `public/` | copied as-is |
| `manifest.json` | `manifest.shared.ts` | `scripts/build-firefox.ts` |

### Why `scruple-content.js` and `scruple-page.js` run on `http://*/*` and `https://*/*`

`scruple-content.js` (isolated-world content script) and `scruple-page.js` (page-world script) expose `window.scruple` on top-level `http`/`https` frames so Scruple web apps can detect Mill and request an address, a message signature, or a payment. Both scripts are inert until the page itself calls `window.scruple`: they never read the DOM, cookies, form fields, or browsing history, and the page receives no wallet data until the user approves a connection in Mill. Signing and payment requests additionally require an existing connection and an explicit per-request approval.

Provider events (`accountsChanged`, `networkChanged`) are sent by the background only to the exact origins that are connected, each tagged with an explicit `allowedOrigins` list; the content script discards any event without a matching list, so unconnected and blocked sites never receive them. Message signatures are made over a domain-separated digest (`BLAKE3("scruple-signed-message-v1" || message)`), and the WebAssembly module exposes no raw-message signing entry point.

### Rebuilding the WebAssembly binary

The WebAssembly module (`src/wasm/scruple-wasm/scruple_wasm_bg.wasm` and its
JavaScript bindings) is committed so the extension build doesn't need a Rust
toolchain. To rebuild it from the crate and check it against the committed
copy:

```sh
rustup target add wasm32-unknown-unknown
shasum -a 256 src/wasm/scruple-wasm/scruple_wasm_bg.wasm
node scripts/build-wasm.mjs
shasum -a 256 src/wasm/scruple-wasm/scruple_wasm_bg.wasm   # same hash
```

With rustc 1.93.0 and wasm-pack 0.15.0, the rebuilt binary and bindings are
byte-identical to the committed ones. Other compiler versions can produce a
different binary with the same behavior.

The crate implements Scruple's HD key derivation, address encoding, and SQIsign
transaction signing. Its dependencies (including `sqisign-rs`) are pinned in
`crates/scruple-wasm/Cargo.lock`.

## 5. No remote code

All JavaScript and the WebAssembly module ship inside the package. Mill never
downloads or evaluates code at runtime. The `'wasm-unsafe-eval'` entry in the
content security policy exists only to instantiate the bundled `.wasm` file.

## 6. Build checks

`pnpm build:firefox` runs two guards:

- `scripts/check-prebuild.mjs` checks the source tree before building: no
  `.env` secret files, no external font or CDN URLs, a strict content security
  policy, and that the UI never imports the key store or WebAssembly directly.
- `scripts/check-store-bundle.mjs dist-firefox` checks the output: the manifest,
  and that no mining terms appear in the bundle. Mill is a wallet and Nostr
  signer only. It contains no mining code and never mines.

## 7. What the extension does on the network

See [`PRIVACY.md`](PRIVACY.md). In short: it talks to the Scruple Electrum
server (`https://electrum.scruple.money`) by default, or to a Scruple node the
user configures, and to the Nostr relays the user configures. There is no
telemetry or analytics.
