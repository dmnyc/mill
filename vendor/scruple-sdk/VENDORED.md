# Vendored @scruple/sdk

Built from https://github.com/scruple-money/scruple-ts-sdk at commit `b3a683f550df553f71833460833aeb2f4e9d1f53` (MIT license, see LICENSE)
by `scripts/vendor-scruple-sdk.mjs`, with these patches from `vendor/patches/` applied:
`scruple-sdk-saved-sends.patch`. Do not edit these files by hand; rerun the script.

- `lib/`: the SDK's ESM build (tsup) and type declarations
- `lib/wasm/scruple_sdk_wasm_bg.wasm`: the SDK's WebAssembly engine (wasm-bindgen 0.2.130)
  - sha256 `4b2473468cba417cb506dff744b92353da2dd22dd31ae1ac6bec44b6c02ffc41`
