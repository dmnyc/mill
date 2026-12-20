# Mill eCash foundation (`feat/ecash-sdk-foundation`)

First slice of Mill's SIP-0002 eCash support, per [docs/mill-ecash-gap-analysis.md](https://github.com/dmnyc/crumbs/blob/master/docs/mill-ecash-gap-analysis.md) (PRs A + B from the sequence; this PR is pure-additive and independent of PR #22).

## What's here

- **`src/ecash/policy-core.ts`** — the fail-closed spend-policy engine, ported from [Crumbs](https://github.com/dmnyc/crumbs) and upgraded to native `bigint` throughout (the crumbs version's safe-integer projection is gone; amounts beyond `Number.MAX_SAFE_INTEGER` are exact end-to-end). Normative checks enforced at load: `auto_swap_on_receive` cannot be false (SIP-0002 §3.6), `k_out` bounded 1..4, federation allowlists, per-note/per-day caps.
- **`src/ecash/quorum.ts`** — SIP-0002 §5.1 quorum verification: `3M > 2N`, `1 ≤ M ≤ N ≤ 15`, `single_xsl1` only for explicit 1-of-1 mode, `extractQuorum()` handling the normative `custody:{threshold,guardians_total,guardians[]}` `/v1/info` shape, and `verifyFederationJoin()` (allowlist + recomputed-`federation_id` match + quorum, fail-closed).
- **`src/ecash/trail.ts`** — the audit trail: append-only events, written before any network call, with SHA-256 token fingerprints (`token_hash`) so raw `scashA...` bearer notes never enter logs. WebCrypto-based (works in MV3 service worker + Firefox background).
- **`src/ecash/ecash-core.test.ts`** — 16 tests covering policy enforcement (including 2^53+1 precision), quorum edge cases (2-of-3 rejection, N>15, single_xsl1), trail fingerprinting.

## What's intentionally NOT here (next PRs)

- SDK wiring into the engine (PR C) — `@scruple/sdk` is the planned dependency for all PQ crypto (`EcashWallet`, `ScrupleMintClient`, STARK/ML-DSA-65); the built dist validates the dependency works end-to-end before it lands in the bundle.
- UI surfaces (PR D), restore + vault-archive v2 (PR E), `window.scruple.ecash.*` provider (PR G, stacks on #22).

## Verification

- `npx vitest run src/ecash/ecash-core.test.ts` — 16/16
- Full suite: 167/167 across 25 files, no regressions
- `@scruple/sdk` builds from source (Rust→WASM via wasm-bindgen 0.2.130) — its `dist/` was validated (EcashWallet, ScrupleMintClient, scashA codec, STARK/ML-DSA-65 exports) but is **not yet added to Mill's bundle**; that lands with PR C so the store-bundle scanner and prebuild boundary checks run against it in one review.

## Notes for reviewers

- `src/ecash/*` never imports `engine-core`, `keystore/*`, or `crypto|wasm/*` — prebuild UI boundary respected (these modules are engine-side by construction).
- No mining code, no miner-adjacent strings (store-bundle scanner stays green).
- The policy core deliberately matches crumbs' semantics (same DENY reasons, same normative invariants) so the two wallets stay behaviorally identical; the shared-module extraction (one package consumed by both) remains the M-level follow-up.
