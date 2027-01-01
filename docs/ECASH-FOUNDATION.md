# Mill eCash foundation (`feat/ecash-sdk-foundation`)

First slice of Mill's SIP-0002 eCash support, per [docs/mill-ecash-gap-analysis.md](https://github.com/dmnyc/crumbs/blob/master/docs/mill-ecash-gap-analysis.md) (PRs A + B from the sequence; this PR is pure-additive and independent of PR #22).

## What's here

- **`src/ecash/policy-core.ts`** — the fail-closed spend-policy engine, ported from [Crumbs](https://github.com/dmnyc/crumbs) and upgraded to native `bigint` throughout (the crumbs version's safe-integer projection is gone; amounts beyond `Number.MAX_SAFE_INTEGER` are exact end-to-end). Normative checks enforced at load: `auto_swap_on_receive` cannot be false (SIP-0002 §3.6), `k_out` bounded 1..4, federation allowlists, per-note/per-day caps.
- **`src/ecash/quorum.ts`** — SIP-0002 §5.1 quorum verification: `3M > 2N`, `1 ≤ M ≤ N ≤ 15`, `single_node_dev` (alias `single_xsl1`) only for explicit 1-of-1 mode, `extractQuorum()` handling the normative `custody:{threshold,guardians_total,guardians[]}` `/v1/info` shape, and `verifyFederationJoin()` (allowlist + recomputed-`federation_id` match + quorum, fail-closed).
- **`src/ecash/trail.ts`** — the audit trail: append-only events, written before any network call, with SHA-256 token fingerprints (`token_hash`) so raw `scashA...` bearer notes never enter logs. WebCrypto-based (works in MV3 service worker + Firefox background).
- **`src/ecash/ecash-core.test.ts`** — 16 tests covering policy enforcement (including 2^53+1 precision), quorum edge cases (2-of-3 rejection, N>15, single_node_dev), trail fingerprinting.

- **`vendor/scruple-sdk/`**: `@scruple/sdk`, built from a pinned commit by `scripts/vendor-scruple-sdk.mjs`. See `REVIEWERS.md` to reproduce it.
- **Wallet host** (`host-core.ts`, `host.worker.ts`, `src/offscreen/`, `src/background/ecash-host-launcher.ts`): runs the SDK in a Worker, through an offscreen document on Chrome.
- **`src/ecash/service.ts`** and the `ECASH_*` engine requests: join, refresh, deposit, send, receive, withdraw and restore, with state encrypted under the vault key.
- **eCash card and screen** (`src/sidepanel/components/EcashCard.tsx`, `src/sidepanel/screens/EcashScreen.tsx`): the selected wallet's balance on the Wallet screen, which opens a screen to review and join a federation.
- **Send and Receive** (`src/sidepanel/components/EcashTransfer.tsx`): create a token, claim one by pasting or scanning it, and a list of sent tokens that can be shown again or taken back.
- **Emoji tokens** (`src/ecash/emoji-token.ts`): a token can be hidden in an emoji as invisible variation selectors, one per byte. Receive accepts that emoji, a bare token, or any text with either in it.
- **Claimed status** (`src/ecash/claimed-tokens.ts`): see below.

## Refresh

The same recovery phrase can be open in two apps, and neither sees the other's note counter. Reusing a counter can lose money, so `ECASH_REFRESH` runs three steps per federation, and all of them must succeed:

1. `syncFederation`: current trees and an attested root.
2. `recoverPending`: finishes sends whose reply was lost and marks notes spent elsewhere.
3. `restoreFromSeed`: finds notes created elsewhere and moves the counter past them.

It runs on join, on unlock, when the Wallet or eCash screen opens with a balance checked over a minute ago, and from the Refresh button. It also runs before every action that creates notes, and the action stops if it fails. Two apps acting at the same moment can still collide. Closing that gap needs an upstream change.

## Sending without losing the token

A token's secret isn't derived from the recovery phrase, so if it's lost, the money is too. Upstream, the SDK keeps it only in memory until the federation replies. `vendor/patches/scruple-sdk-saved-sends.patch` changes that:

1. The send, with its secret and request ID, is saved before anything is submitted.
2. If the federation refuses it outright, or it never got that far, the notes go back to the balance.
3. If the reply is lost, the send stays open and its notes stay reserved. Every refresh, and the background watcher, submits the same request again. The federation answers a repeated request ID with its original reply, for 14 days by default.
4. If the federation no longer remembers the request, the wallet looks for the send's outputs in the attested note tree.
5. The send is dropped only when it can't settle: its notes were spent by something else, or the federation refuses it more than 10 minutes after the last attempt with an unknown outcome and a quorum says the notes are unspent.
6. The SDK keeps the finished token until Mill has stored it in its own encrypted outbox.

Drop the patch once upstream has an equivalent fix.

## Knowing when a token was claimed

While the eCash screen is open, Mill asks the guardians every 30 seconds whether sent tokens have been spent. Receive asks the same about a pasted token.

- A token only counts as claimed when the federation's threshold of guardians say so. One guardian could be wrong, and a claimed token is one the user may remove.
- Made-up notes are mixed into each request, as the SDK does, so a guardian can't tell how many are real.
- Only joined federations are asked. A token's own address could be anything.
- If the reply to a take-back is lost, Mill can't tell who claimed the token, and says so.

## Not exposed in the UI yet

The engine requests for these exist, but stay out of the UI until:

- **Deposit:** the SDK moves its deposit-key counter forward after a restore. Today it reuses deposit keys.
- **Withdraw:** ships together with deposit.

## Verification

- `pnpm test`, including real STARK proofs against a mock mint in `src/ecash/engine-ecash*.test.ts`
- `pnpm build` and `pnpm build:firefox`, including the store bundle scan

## Notes for reviewers

- `src/ecash/*` never imports `engine-core`, `keystore/*`, or `crypto|wasm/*` — prebuild UI boundary respected (these modules are engine-side by construction).
- No mining code, no miner-adjacent strings (store-bundle scanner stays green).
- The policy core deliberately matches crumbs' semantics (same DENY reasons, same normative invariants) so the two wallets stay behaviorally identical; the shared-module extraction (one package consumed by both) remains the M-level follow-up.
