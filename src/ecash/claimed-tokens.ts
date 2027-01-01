/**
 * Asks a federation's guardians whether tokens have been claimed.
 *
 * One guardian can be wrong or lie, and a token called claimed is one the user may throw away,
 * so a note only counts as spent when the federation's threshold of guardians say so. Runs in the
 * wallet host.
 */
import { computeNotePrimitives, decodeEcashToken } from '@scruple/sdk/crypto';
import { CHECKSTATE_PADDING_MULTIPLE, ScrupleMintClient } from '@scruple/sdk/ecash';
import type { FederationInfo } from '@scruple/sdk';

interface RequestOptions {
  fetch?: typeof fetch;
  timeoutMs?: number;
}

const randomHex32 = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('');

/** The order says nothing about which are real. */
function shuffled(values: string[]): string[] {
  return values
    .map((value) => ({ value, key: randomHex32() }))
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(({ value }) => value);
}

/** Those of `nullifiers` that at least the threshold of guardians say are spent. */
async function findSpent(
  info: FederationInfo,
  treeId: number,
  nullifiers: string[],
  options: RequestOptions,
): Promise<Set<string>> {
  const { guardians, threshold } = info.custody;
  // One address per guardian, so none of them gets two votes.
  const byId = new Map(guardians.map((g) => [g.guardian_id, g.url.trim().replace(/\/+$/, '')]));
  const urls = [...new Set(byId.values())].filter(Boolean);
  // Made-up ones are mixed in, as the SDK does, so a guardian can't tell how many are ours.
  const asked = [...nullifiers];
  while (asked.length % CHECKSTATE_PADDING_MULTIPLE !== 0) asked.push(randomHex32());

  const votes = new Map<string, number>();
  let answers = 0;
  await Promise.all(
    urls.map(async (url) => {
      const order = shuffled(asked);
      try {
        const client = new ScrupleMintClient({ urls: [url], ...options });
        const reply = await client.checkState(treeId, order);
        if (reply.tree_id !== treeId || reply.states.length !== order.length) return;
        answers += 1;
        reply.states.forEach((state, i) => {
          if (state === 'SPENT') votes.set(order[i]!, (votes.get(order[i]!) ?? 0) + 1);
        });
      } catch {
        // Counted as no answer.
      }
    }),
  );
  if (answers < threshold) {
    throw new Error(`Only ${answers} of the ${threshold} guardians needed answered`);
  }
  return new Set(nullifiers.filter((n) => (votes.get(n) ?? 0) >= threshold));
}

/**
 * Whether each token has been claimed, or null where its federation isn't joined or can't say.
 * Only joined federations are asked: a token's own address could be anything.
 */
export async function findClaimedTokens(
  federations: FederationInfo[],
  tokens: string[],
  options: RequestOptions = {},
): Promise<Array<boolean | null>> {
  const byId = new Map(federations.map((f) => [f.federation_id.toLowerCase(), f]));
  /** Nullifiers to check, by federation and tree, each with the tokens that hold it. */
  const groups = new Map<
    string,
    { info: FederationInfo; treeId: number; holders: Map<string, number[]> }
  >();
  const claimed: Array<boolean | null> = tokens.map(() => null);

  for (const [index, token] of tokens.entries()) {
    try {
      const { federationId, notes } = await decodeEcashToken(token);
      const info = byId.get(federationId.toLowerCase());
      if (!info) continue;
      for (const note of notes) {
        const { nullifierHex } = await computeNotePrimitives({
          federationId,
          treeId: note.treeId,
          amountGrains: note.amount,
          lockHashHex: note.lockHashHex,
          secretHex: note.secretHex,
        });
        const key = `${federationId.toLowerCase()}|${note.treeId}`;
        const group = groups.get(key) ?? { info, treeId: note.treeId, holders: new Map() };
        groups.set(key, group);
        group.holders.set(nullifierHex, [...(group.holders.get(nullifierHex) ?? []), index]);
      }
    } catch {
      // Not a token this wallet can read.
    }
  }

  await Promise.all(
    [...groups.values()].map(async ({ info, treeId, holders }) => {
      try {
        const spent = await findSpent(info, treeId, [...holders.keys()], options);
        for (const [nullifier, indexes] of holders) {
          // A token's notes are claimed together, so one spent note settles it.
          for (const i of indexes) claimed[i] = claimed[i] === true || spent.has(nullifier);
        }
      } catch {
        // These stay unknown.
      }
    }),
  );
  return claimed;
}
