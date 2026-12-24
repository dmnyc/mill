import { describe, expect, it } from 'vitest';
import { MemoryStorageArea } from '../lib/ext';
import { MillEngine } from './engine-core';
import type { EngineEvent } from './protocol';

describe('MillEngine protocol & lock/unlock/auto-lock transitions', () => {
  it('handles full vault create -> lock -> wrong-password -> unlock -> export-words lifecycle', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });

    const initial = await engine.handle({ type: 'WALLET_STATUS' });
    expect(initial.vaultState).toBe('uninitialized');
    expect(initial.wallets).toHaveLength(0);

    // Create vault
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: {
        password: 'harvest-ochre-password',
        walletName: 'Main Mill',
      },
    });
    expect(created.status.vaultState).toBe('unlocked');
    expect(created.status.activeWallet?.name).toBe('Main Mill');
    expect(created.status.activeWallet?.backedUpAt).toBeNull();
    expect(created.recoveryWords).toHaveLength(24);

    // Confirming backup persists backedUpAt across lock/unlock
    clock += 1_000;
    const backedUp = await engine.handle({ type: 'WALLET_MARK_BACKED_UP' });
    expect(backedUp.activeWallet?.backedUpAt).toBe(clock);

    // Renaming trims, rejects empty/oversized/unknown, and persists across lock/unlock
    const walletId = backedUp.activeWallet!.id;
    const renamed = await engine.handle({
      type: 'WALLET_RENAME',
      payload: { walletId, name: '  Daily Stash  ' },
    });
    expect(renamed.activeWallet?.name).toBe('Daily Stash');
    expect(renamed.metadata.wallets.find((w) => w.id === walletId)?.name).toBe('Daily Stash');
    await expect(
      engine.handle({ type: 'WALLET_RENAME', payload: { walletId, name: '   ' } }),
    ).rejects.toThrow(/empty/i);
    await expect(
      engine.handle({ type: 'WALLET_RENAME', payload: { walletId, name: 'x'.repeat(41) } }),
    ).rejects.toThrow(/40 characters/i);
    await expect(
      engine.handle({ type: 'WALLET_RENAME', payload: { walletId: 'missing', name: 'Nope' } }),
    ).rejects.toThrow(/not found/i);

    // Lock vault
    const locked = await engine.handle({ type: 'VAULT_LOCK' });
    expect(locked.vaultState).toBe('locked');

    // Recovery words cannot be exported while locked
    await expect(engine.handle({ type: 'WALLET_EXPORT_WORDS' })).rejects.toThrow(/unlocked/i);
    await expect(
      engine.handle({ type: 'WALLET_RENAME', payload: { walletId, name: 'Locked Rename' } }),
    ).rejects.toThrow(/unlocked/i);

    // Wrong password rejected and remains locked
    await expect(
      engine.handle({ type: 'VAULT_UNLOCK', payload: { password: 'wrong-password' } }),
    ).rejects.toThrow();
    expect((await engine.handle({ type: 'WALLET_STATUS' })).vaultState).toBe('locked');

    // Correct password unlocks and retains backup verification timestamp
    clock += 5_000;
    const unlocked = await engine.handle({
      type: 'VAULT_UNLOCK',
      payload: { password: 'harvest-ochre-password' },
    });
    expect(unlocked.vaultState).toBe('unlocked');
    expect(unlocked.activeWallet?.backedUpAt).toBe(1_700_000_001_000);
    expect(unlocked.activeWallet?.name).toBe('Daily Stash');

    const exported = await engine.handle({ type: 'WALLET_EXPORT_WORDS' });
    expect(exported.words).toEqual(created.recoveryWords);
  });

  it('treats supplied words as restored unless they are a new phrase that needs backing up', async () => {
    const words = (
      'eyebrow obvious such suggest poet seven breeze blame virtual frown dynamic donor ' +
      'harsh pigeon express broccoli easy apology scatter force recipe shadow claim radio'
    ).split(' ');
    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      now: () => 1_700_000_000_000,
    });

    // Dice-made phrase: brand new, so it must go through the backup check.
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'harvest-ochre-password', recoveryWords: words, needsBackup: true },
    });
    expect(created.status.activeWallet?.backedUpAt).toBeNull();
    expect(created.recoveryWords).toEqual(words);

    const added = await engine.handle({
      type: 'WALLET_ADD',
      payload: { recoveryWords: words, needsBackup: true },
    });
    expect(added.wallet.backedUpAt).toBeNull();

    // A restore is already written down somewhere.
    const restored = await engine.handle({ type: 'WALLET_ADD', payload: { recoveryWords: words } });
    expect(restored.wallet.backedUpAt).toBe(1_700_000_000_000);
  });

  it('removes a wallet only when unlocked, confirmed, and not the last one', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => 1_700_000_000_000,
    });
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'remove-wallet-password', walletName: 'Keep Me' },
    });
    const keepId = created.status.activeWallet!.id;

    // The only wallet can't be removed.
    await expect(
      engine.handle({ type: 'WALLET_REMOVE', payload: { walletId: keepId, confirm: 'DELETE' } }),
    ).rejects.toThrow(/only wallet/i);

    const added = await engine.handle({ type: 'WALLET_ADD', payload: { walletName: 'Drop Me' } });
    const dropId = added.wallet.id;
    expect(added.status.activeWallet?.id).toBe(dropId);

    // The typed confirmation is required.
    await expect(
      engine.handle({
        type: 'WALLET_REMOVE',
        payload: { walletId: dropId, confirm: 'delete' as 'DELETE' },
      }),
    ).rejects.toThrow(/DELETE/);
    await expect(
      engine.handle({ type: 'WALLET_REMOVE', payload: { walletId: 'missing', confirm: 'DELETE' } }),
    ).rejects.toThrow(/not found/i);

    // Removing the active wallet switches to the one that's left.
    const removed = await engine.handle({
      type: 'WALLET_REMOVE',
      payload: { walletId: dropId, confirm: 'DELETE' },
    });
    expect(removed.wallets.map((w) => w.id)).toEqual([keepId]);
    expect(removed.metadata.activeWalletId).toBe(keepId);
    expect(removed.activeWallet?.id).toBe(keepId);

    // It's gone from the encrypted vault too: still gone after lock and unlock.
    await engine.handle({ type: 'VAULT_LOCK' });
    await expect(
      engine.handle({ type: 'WALLET_REMOVE', payload: { walletId: keepId, confirm: 'DELETE' } }),
    ).rejects.toThrow(/unlocked/i);
    const unlocked = await engine.handle({
      type: 'VAULT_UNLOCK',
      payload: { password: 'remove-wallet-password' },
    });
    expect(unlocked.wallets.map((w) => w.id)).toEqual([keepId]);
    const vaultJson = JSON.stringify(await localArea.get(null));
    expect(vaultJson).toContain(keepId);
    expect(vaultJson).not.toContain(dropId);
  });

  it('auto-locks after inactivity threshold and clears RAM-only session key', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });

    const events: EngineEvent[] = [];
    engine.subscribe((ev) => events.push(ev));

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'auto-lock-password' },
    });
    await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { autoLockMinutes: 5, theme: 'light', unit: 'grains' },
    });

    // 4 minutes elapsed -> still unlocked
    clock += 4 * 60_000;
    const checkEarly = await engine.handle({ type: 'VAULT_AUTO_LOCK_CHECK' });
    expect(checkEarly.locked).toBe(false);
    expect(checkEarly.status.vaultState).toBe('unlocked');
    expect(checkEarly.status.metadata.theme).toBe('light');
    expect(checkEarly.status.metadata.unit).toBe('grains');

    // Reach 5 minutes elapsed -> auto-locks & emits AUTO_LOCKED
    clock += 60_000;
    const checkExpired = await engine.handle({ type: 'VAULT_AUTO_LOCK_CHECK' });
    expect(checkExpired.locked).toBe(true);
    expect(checkExpired.status.vaultState).toBe('locked');
    expect(events.some((e) => e.type === 'AUTO_LOCKED' && e.reason === 'inactivity')).toBe(true);

    // Fresh engine instance cannot restore expired session
    const restarted = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });
    const restartedStatus = await restarted.handle({ type: 'WALLET_STATUS' });
    expect(restartedStatus.vaultState).toBe('locked');
  });

  it('background wallet syncs do not count as activity for auto-lock', async () => {
    let clock = 1_700_000_000_000;
    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      now: () => clock,
      // Offline node: the sync itself fails, which is fine; only activity tracking matters here.
      fetchImpl: (async () => {
        throw new TypeError('offline');
      }) as typeof fetch,
    });

    await engine.handle({ type: 'VAULT_CREATE', payload: { password: 'poll-lock-password' } });
    await engine.handle({ type: 'SETTINGS_UPDATE', payload: { autoLockMinutes: 5 } });

    // A user-started sync at 4 minutes resets the timer.
    clock += 4 * 60_000;
    await engine.handle({ type: 'WALLET_SYNC' });
    clock += 2 * 60_000;
    expect((await engine.handle({ type: 'VAULT_AUTO_LOCK_CHECK' })).locked).toBe(false);

    // Panel polls every few seconds afterward, but they never hold the vault open.
    for (let i = 0; i < 3; i += 1) {
      clock += 60_000;
      await engine.handle({ type: 'WALLET_SYNC', payload: { background: true } });
    }
    expect((await engine.handle({ type: 'VAULT_AUTO_LOCK_CHECK' })).locked).toBe(true);
  });

  it('tells the panel the vault is locked when a restarted engine finds the session expired', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;
    const opts = { localArea, sessionArea, kdfIterations: 100_000, now: () => clock };

    const first = new MillEngine(opts);
    await first.handle({ type: 'VAULT_CREATE', payload: { password: 'restart-lock-pass' } });
    await first.handle({ type: 'SETTINGS_UPDATE', payload: { autoLockMinutes: 5 } });

    // Chrome stops the idle background worker; it restarts after the session has expired.
    clock += 6 * 60_000;
    const restarted = new MillEngine(opts);
    const events: EngineEvent[] = [];
    restarted.subscribe((ev) => events.push(ev));

    // The panel still shows the unlocked wallet and tries to send.
    await expect(
      restarted.handle({
        type: 'TX_SEND',
        payload: { toAddress: 'txsl1placeholder', amountGrains: '10000000' },
      }),
    ).rejects.toThrow(/unlocked/i);

    const lastState = events.filter((e) => e.type === 'STATE_CHANGED').at(-1);
    expect(lastState?.type === 'STATE_CHANGED' && lastState.snapshot.vaultState).toBe('locked');
  });

  it('restores the last node used on a network when switching networks back', async () => {
    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
    });
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'network-roundtrip-pass', walletName: 'Roundtrip' },
    });
    expect(created.status.metadata.activeNodeId).toBe('electrum-mainnet');

    // Local-node user: testnet and back must not land on public Electrum.
    await engine.handle({ type: 'SETTINGS_UPDATE', payload: { activeNodeId: 'local-mainnet' } });
    const onTestnet = await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { network: 'testnet' },
    });
    expect(onTestnet.metadata.activeNodeId).toBe('local-testnet');
    const backOnMainnet = await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { network: 'mainnet' },
    });
    expect(backOnMainnet.metadata.activeNodeId).toBe('local-mainnet');

    // Electrum user: testnet and back returns to Electrum, not the local node.
    await engine.handle({ type: 'SETTINGS_UPDATE', payload: { activeNodeId: 'electrum-mainnet' } });
    await engine.handle({ type: 'SETTINGS_UPDATE', payload: { network: 'devnet' } });
    const restored = await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { network: 'mainnet' },
    });
    expect(restored.metadata.activeNodeId).toBe('electrum-mainnet');
    expect(restored.metadata.lastActiveNodeIds).toMatchObject({
      mainnet: 'electrum-mainnet',
      testnet: 'local-testnet',
      devnet: 'local-devnet',
    });
  });

  it('restores active RAM session across engine restarts before timeout', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;

    const first = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });
    await first.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'session-restore-pass' },
    });

    // Restart engine 2 minutes later (default autoLockMinutes = 15) -> stays unlocked via storage.session
    clock += 2 * 60_000;
    const second = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });
    const status = await second.handle({ type: 'WALLET_STATUS' });
    expect(status.vaultState).toBe('unlocked');
  });


  it('derives real BIP-39 + SQIsign Bech32m addresses, adds wallets, re-encodes on network switch, and signs UTXO txs', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let clock = 1_700_000_000_000;

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => clock,
    });

    // Rejects invalid 24-word BIP-39 phrase on vault creation
    await expect(
      engine.handle({
        type: 'VAULT_CREATE',
        payload: {
          password: 'quantum-harvest-pass',
          recoveryWords: Array<string>(24).fill('abandon'),
        },
      }),
    ).rejects.toThrow(/BIP-39/i);

    // Creates vault with real BIP-39 mnemonic & mainnet Bech32m xsl1p... primary address
    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: {
        password: 'quantum-harvest-pass',
        walletName: 'Harvest One',
      },
    });
    expect(created.recoveryWords).toHaveLength(24);
    expect(created.status.activeWallet?.primaryAddress).toMatch(/^xsl1p/);
    expect(created.status.activeWallet?.addresses).toHaveLength(1);
    expect(created.status.activeWallet?.nextReceiveIndex).toBe(2);

    // Validates mnemonic & Bech32m address via engine RPC
    const mnemonicCheck = await engine.handle({
      type: 'MNEMONIC_VALIDATE',
      payload: { words: created.recoveryWords },
    });
    expect(mnemonicCheck.valid).toBe(true);

    const addrCheck = await engine.handle({
      type: 'ADDRESS_VALIDATE',
      payload: {
        address: created.status.activeWallet!.primaryAddress,
        expectedNetwork: 'mainnet',
      },
    });
    expect(addrCheck.valid).toBe(true);
    expect(addrCheck.kind).toBe('single_sig');

    // Derives next even receive address (#2) deterministically
    const derived2 = await engine.handle({
      type: 'WALLET_NEXT_ADDRESS',
      payload: { kind: 'receive' },
    });
    expect(derived2.address.index).toBe(2);
    expect(derived2.address.kind).toBe('receive');
    expect(derived2.address.address).toMatch(/^xsl1p/);
    expect(derived2.status.activeWallet?.addresses).toHaveLength(2);
    expect(derived2.status.activeWallet?.nextReceiveIndex).toBe(4);

    // Adds a second wallet via canonical BIP-39 test phrase
    const canonical24 = [...Array<string>(23).fill('abandon'), 'art'];
    const added = await engine.handle({
      type: 'WALLET_ADD',
      payload: {
        walletName: 'Imported Vault',
        recoveryWords: canonical24,
      },
    });
    expect(added.status.wallets).toHaveLength(2);
    expect(added.status.activeWallet?.name).toBe('Imported Vault');
    expect(added.wallet.primaryAddress).toMatch(/^xsl1p/);

    // Switching network to testnet re-encodes all wallet addresses to txsl1p...
    const switched = await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { network: 'testnet' },
    });
    expect(switched.metadata.network).toBe('testnet');
    expect(switched.node.network).toBe('testnet');
    for (const w of switched.wallets) {
      expect(w.primaryAddress).toMatch(/^txsl1p/);
      for (const a of w.addresses) {
        expect(a.address).toMatch(/^txsl1p/);
      }
    }

    // Signs a real testnet UTXO transaction and advances change index from 1 -> 3
    const recipient = switched.wallets[0]!.primaryAddress;
    const signed = await engine.handle({
      type: 'TX_BUILD_AND_SIGN',
      payload: {
        inputs: [
          {
            height: 42,
            txIndex: 0,
            outIndex: 0,
            txidHex: '44'.repeat(32),
            amountGrains: '50000000',
            hdIndex: 0,
          },
        ],
        outputs: [
          {
            address: recipient,
            amountGrains: '20000000',
          },
        ],
        feeRateGrainsPerByte: 1,
      },
    });
    expect(signed.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.wtxid).toMatch(/^[0-9a-f]{64}$/);
    expect(BigInt(signed.changeGrains)).toBeGreaterThan(0n);
    expect(signed.changeAddress).toMatch(/^txsl1p/);
    expect(signed.changeAddressIndex).toBe(1);

    const postSignStatus = await engine.handle({ type: 'WALLET_STATUS' });
    expect(postSignStatus.activeWallet?.nextChangeIndex).toBe(3);
  });

  it('syncs imported wallet via HD gap-limit discovery (receive + change), tracks mature/immature balances, and broadcasts TX_SEND', async () => {
    const { deriveScrupleAddress, mnemonicToMasterSeedHex } = await import('../crypto/scruple-wasm');
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const canonical24 = [...Array<string>(23).fill('abandon'), 'art'];
    const masterSeedHex = await mnemonicToMasterSeedHex(canonical24);

    // Pre-compute receive #2 and change #1 so mock node holds UTXOs on addresses not yet derived at import time.
    const receive2 = await deriveScrupleAddress(masterSeedHex, 2, 'mainnet');
    const change1 = await deriveScrupleAddress(masterSeedHex, 1, 'mainnet');

    const hexToBytes = (hex: string) =>
      Array.from({ length: 32 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16));

    const REQUIRED_COOKIE = 'test-cookie-secret';
    let mockNetwork: 'mainnet' | 'testnet' = 'mainnet';
    let submittedHex: string | null = null;
    // Like a real node, `utxos` keeps listing an input spent in the mempool until it confirms.

    const mockFetch: typeof fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      if (headers.get('X-Scruple-Cookie') !== REQUIRED_COOKIE) {
        return new Response(JSON.stringify({ ok: false, error: 'unauthorized' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      const body = JSON.parse(String(init?.body ?? '{}')) as {
        method: string;
        params: Record<string, unknown>;
      };

      const ok = (result: unknown) =>
        new Response(JSON.stringify({ ok: true, result }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      switch (body.method) {
        case 'info':
          return ok({
            height: 250,
            header_height: 250,
            tip_hash: '11'.repeat(32),
            genesis_hash: '00'.repeat(32),
            mempool_len: submittedHex ? 1 : 0,
            mempool_bytes: submittedHex ? 1500 : 0,
            utxo_count: 500,
            connected_peers: 6,
            network: mockNetwork,
            coinbase_maturity: 100,
            block_reward: 5_000_000_000,
            dust_floor: 5_000,
            txindex: true,
          });

        case 'seen_addresses': {
          const requested = new Set(
            ((body.params.addr_hashes as string[]) ?? []).map((h) => h.toLowerCase()),
          );
          const seen: string[] = [];
          if (requested.has(receive2.addrHashHex)) seen.push(receive2.addrHashHex);
          if (requested.has(change1.addrHashHex)) seen.push(change1.addrHashHex);
          return ok(seen);
        }

        case 'utxos': {
          const requested = new Set(
            ((body.params.addr_hashes as string[]) ?? []).map((h) => h.toLowerCase()),
          );
          const out: unknown[] = [];
          if (requested.has(receive2.addrHashHex)) {
            out.push({
              outpoint: { height: 100, tx_index: 1, out_index: 0 },
              utxo: {
                txid: hexToBytes('aa'.repeat(32)),
                output: {
                  amount: 100_000_000, // 1 XSL mature
                  addr_version: 1,
                  addr_hash: hexToBytes(receive2.addrHashHex),
                },
                is_coinbase: false,
              },
              mature: true,
            });
          }
          if (requested.has(change1.addrHashHex)) {
            out.push({
              outpoint: { height: 245, tx_index: 0, out_index: 0 },
              utxo: {
                txid: hexToBytes('bb'.repeat(32)),
                output: {
                  amount: 50_000_000, // 0.5 XSL immature coinbase
                  addr_version: 1,
                  addr_hash: hexToBytes(change1.addrHashHex),
                },
                is_coinbase: true,
              },
              mature: false,
            });
          }
          return ok(out);
        }

        case 'address_history':
          return ok([
            {
              txid: 'aa'.repeat(32),
              direction: 'received',
              amount: 100_000_000,
              fee: 1_500,
              block_height: 100,
              timestamp: 1_700_000_100,
              confirmations: 151,
              coinbase: false,
            },
          ]);

        case 'submit_tx':
          submittedHex = String(body.params.tx_hex ?? '');
          return ok({
            txid: 'cc'.repeat(32),
            fee: 1_600,
            bytes: Math.floor(submittedHex.length / 2),
            fast_fluff: Boolean(body.params.fast_fluff),
          });

        default:
          throw new Error(`Unexpected mock RPC method: ${body.method}`);
      }
    };

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      fetchImpl: mockFetch,
    });

    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: {
        password: 'sync-test-password',
        walletName: 'Imported Mainnet',
        recoveryWords: canonical24,
      },
    });
    expect(created.status.activeWallet?.addresses).toHaveLength(1);
    expect(created.status.activeWallet?.balanceGrains).toBe('0');

    // Switch from default Scruple Electrum RPC to local full RPC node
    expect(created.status.metadata.activeNodeId).toBe('electrum-mainnet');
    expect(created.status.node.mode).toBe('electrum');
    await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { activeNodeId: 'local-mainnet' },
    });

    // Without cookie -> NODE_PING reports UNAUTHORIZED
    const unauthNode = await engine.handle({ type: 'NODE_PING' });
    expect(unauthNode.state).toBe('error');
    expect(unauthNode.errorCode).toBe('UNAUTHORIZED');
    expect(unauthNode.mode).toBe('rpc');

    // Configure cookie on local-mainnet profile
    const updatedProfiles = created.status.metadata.nodeProfiles.map((p) =>
      p.id === 'local-mainnet' ? { ...p, rpcToken: REQUIRED_COOKIE } : p,
    );
    await engine.handle({
      type: 'SETTINGS_UPDATE',
      payload: { nodeProfiles: updatedProfiles, activeNodeId: 'local-mainnet' },
    });

    // Wrong network from node -> NETWORK_MISMATCH
    mockNetwork = 'testnet';
    const mismatchNode = await engine.handle({ type: 'NODE_PING' });
    expect(mismatchNode.state).toBe('error');
    expect(mismatchNode.errorCode).toBe('NETWORK_MISMATCH');

    // Mainnet node -> connected + HD gap-limit sync discovers receive #2 and change #1!
    mockNetwork = 'mainnet';
    const synced = await engine.handle({ type: 'WALLET_SYNC', payload: { rescan: true } });
    expect(synced.node.state).toBe('connected');
    expect(synced.node.blockHeight).toBe(250);
    expect(synced.node.peerCount).toBe(6);
    expect(synced.activeWallet?.balanceGrains).toBe('100000000');
    expect(synced.activeWallet?.immatureBalanceGrains).toBe('50000000');
    expect(synced.activeWallet?.nextReceiveIndex).toBe(4);
    expect(synced.activeWallet?.nextChangeIndex).toBe(3);
    expect(synced.activeWalletSync?.utxos).toHaveLength(2);
    expect(synced.activeWalletSync?.history).toHaveLength(1);

    const exported = await engine.handle({ type: 'WALLET_EXPORT_HISTORY' });
    expect(exported.walletId).toBe(synced.activeWallet?.id);
    expect(exported.network).toBe('mainnet');
    expect(exported.truncated).toBe(false);
    expect(exported.entries).toHaveLength(1);
    expect(exported.entries[0]).toMatchObject({ txid: 'aa'.repeat(32), amountGrains: '100000000' });

    // Send 0.25 XSL -> selects mature UTXO on receive #2, signs SQIsign tx, broadcasts & re-syncs
    const sent = await engine.handle({
      type: 'TX_SEND',
      payload: {
        toAddress: created.status.activeWallet!.primaryAddress,
        amountGrains: '25000000',
        feeRateGrainsPerByte: 1,
      },
    });
    expect(submittedHex).toBeTruthy();
    expect(sent.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(BigInt(sent.feeGrains)).toBeGreaterThan(0n);
    expect(sent.status.activeWallet?.balanceGrains).toBe('0');
    expect(sent.status.activeWallet?.immatureBalanceGrains).toBe('50000000');
    expect(sent.status.activeWalletSync?.pendingChangeGrains).toBe(sent.changeGrains);
  });

  it('manages Nostr identities, NIP-49/PDF backups, atomic password rotation, and additive archive restore', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      nip49LogN: 12,
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'initial-password-1', walletName: 'Scruple Primary' },
    });

    // Create two independent Nostr identities
    const n1 = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Personal' } });
    const n2 = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Work' } });
    expect(n2.status.nostrIdentities).toHaveLength(2);
    expect(n2.status.activeNostrIdentity?.id).toBe(n2.identity.id);

    // Rename & reorder
    await engine.handle({
      type: 'NOSTR_RENAME',
      payload: { identityId: n2.identity.id, name: 'Studio' },
    });
    const reordered = await engine.handle({
      type: 'NOSTR_REORDER',
      payload: { orderedIds: [n2.identity.id, n1.identity.id] },
    });
    expect(reordered.nostrIdentities[0]?.name).toBe('Studio');
    expect(reordered.nostrIdentities[1]?.name).toBe('Personal');

    // Password-gated nsec export rejects wrong password, succeeds with right password
    await expect(
      engine.handle({
        type: 'NOSTR_EXPORT_NSEC',
        payload: { identityId: n1.identity.id, password: 'wrong-password' },
      }),
    ).rejects.toThrow(/password/i);

    const exportedNsec = await engine.handle({
      type: 'NOSTR_EXPORT_NSEC',
      payload: { identityId: n1.identity.id, password: 'initial-password-1' },
    });
    expect(exportedNsec.nsec).toMatch(/^nsec1/);

    // NIP-49 export + Printable PDFs (Scruple + Nostr NIP-49)
    const nip49 = await engine.handle({
      type: 'NOSTR_EXPORT_NIP49',
      payload: { identityId: n1.identity.id, nip49Password: 'backup-secret-123' },
    });
    expect(nip49.ncryptsec).toMatch(/^ncryptsec1/);

    const scruplePdf = await engine.handle({
      type: 'SCRUPLE_PAPER_BACKUP_PDF',
      payload: { password: 'initial-password-1' },
    });
    expect(scruplePdf.filename).toMatch(/\.pdf$/);
    expect(atob(scruplePdf.pdfBase64).startsWith('%PDF-1.4')).toBe(true);

    const nostrPdf = await engine.handle({
      type: 'NOSTR_PAPER_BACKUP_PDF',
      payload: {
        identityId: n1.identity.id,
        mode: 'ncryptsec',
        nip49Password: 'backup-secret-123',
      },
    });
    expect(nostrPdf.filename).toMatch(/nip49.*\.pdf$/);
    expect(atob(nostrPdf.pdfBase64).startsWith('%PDF-1.4')).toBe(true);

    // Export full encrypted archive
    const exportedArchive = await engine.handle({
      type: 'VAULT_EXPORT_ARCHIVE',
      payload: {
        exportPassword: 'archive-passphrase-99',
        includeScruple: true,
        includeNostr: true,
      },
    });
    expect(exportedArchive.counts).toEqual({ scrupleWallets: 1, nostrIdentities: 2 });

    // Atomic vault password rotation
    await engine.handle({
      type: 'VAULT_CHANGE_PASSWORD',
      payload: {
        currentPassword: 'initial-password-1',
        newPassword: 'rotated-password-2',
      },
    });
    await engine.handle({ type: 'VAULT_LOCK' });
    await expect(
      engine.handle({ type: 'VAULT_UNLOCK', payload: { password: 'initial-password-1' } }),
    ).rejects.toThrow();
    const unlockedAfterRotate = await engine.handle({
      type: 'VAULT_UNLOCK',
      payload: { password: 'rotated-password-2' },
    });
    expect(unlockedAfterRotate.nostrIdentities).toHaveLength(2);
    expect(unlockedAfterRotate.wallets).toHaveLength(1);

    // Delete n1 -> purges its permissions, then non-destructive archive restore re-imports only missing n1!
    await engine.handle({
      type: 'NOSTR_PERMISSION_SET_TRUST',
      payload: { pubkey: n1.identity.pubkey, host: 'primal.net', level: 'trusted' },
    });
    await engine.handle({ type: 'NOSTR_DELETE', payload: { identityId: n1.identity.id } });
    const permsAfterDelete = await engine.handle({
      type: 'NOSTR_PERMISSIONS_GET',
      payload: { pubkey: n1.identity.pubkey },
    });
    expect(permsAfterDelete.hosts).toHaveLength(0);

    const restored = await engine.handle({
      type: 'VAULT_RESTORE_ARCHIVE',
      payload: {
        archiveJson: exportedArchive.json,
        exportPassword: 'archive-passphrase-99',
      },
    });
    expect(restored.importedScruple).toBe(0);
    expect(restored.skippedScruple).toBe(1);
    expect(restored.importedNostr).toBe(1);
    expect(restored.skippedNostr).toBe(1);
    expect(restored.status.nostrIdentities).toHaveLength(2);

    // Re-importing duplicate NIP-49 fails cleanly; deleting and importing NIP-49 succeeds
    const restoredN1 = restored.status.nostrIdentities.find(
      (i) => i.pubkey === n1.identity.pubkey,
    )!;
    await engine.handle({ type: 'NOSTR_DELETE', payload: { identityId: restoredN1.id } });
    const importedNip49 = await engine.handle({
      type: 'NOSTR_IMPORT',
      payload: {
        name: 'Restored NIP-49',
        secret: nip49.ncryptsec,
        nip49Password: 'backup-secret-123',
      },
    });
    expect(importedNip49.identity.pubkey).toBe(n1.identity.pubkey);
  });

  it('enforces NIP-07 policy evaluation, standing grants, relax windows, and signing execution', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let now = 1_700_000_000_000;
    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => now,
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'nostr-policy-pass' },
    });
    const created = await engine.handle({
      type: 'NOSTR_CREATE',
      payload: { name: 'Main Nostr' },
    });
    const pubkey = created.identity.pubkey;

    // Fresh origin -> prompts for getPublicKey
    const eval1 = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: { origin: 'https://snort.social', method: 'getPublicKey' },
    });
    expect(eval1.decision.outcome).toBe('prompt');

    // Approve with standing grant for kind 1
    const signRes = await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://snort.social',
        method: 'signEvent',
        event: {
          kind: 1,
          created_at: 1_700_000_000,
          tags: [],
          content: 'hello from mill',
        },
        grant: { standingKind: 1 },
      },
    });
    const signed = signRes.result as { id: string; sig: string; pubkey: string };
    expect(signed.pubkey).toBe(pubkey);
    expect(signed.id).toMatch(/^[0-9a-f]{64}$/);
    expect(signed.sig).toMatch(/^[0-9a-f]{128}$/);

    // Subsequent kind 1 auto-allows, while kind 0 (high-risk profile metadata) MUST still prompt
    const evalKind1 = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://snort.social',
        method: 'signEvent',
        event: { kind: 1, created_at: 1_700_000_001, tags: [], content: 'second note' },
      },
    });
    expect(evalKind1.decision.outcome).toBe('allow');

    const evalKind0 = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://snort.social',
        method: 'signEvent',
        event: { kind: 0, created_at: 1_700_000_002, tags: [], content: '{}' },
      },
    });
    expect(evalKind0.decision.outcome).toBe('prompt');
    expect(evalKind0.decision.classification?.highRisk).toBe(true);

    // NIP-44 round-trip via provider execute
    const peer = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Peer' } });
    await engine.handle({ type: 'NOSTR_SELECT', payload: { identityId: created.identity.id } });
    const enc = await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://snort.social',
        method: 'nip44.encrypt',
        peerPubkey: peer.identity.pubkey,
        text: 'encrypted via mill provider',
      },
    });
    const dec = await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://snort.social',
        method: 'nip44.decrypt',
        peerPubkey: peer.identity.pubkey,
        text: String(enc.result),
      },
    });
    expect(dec.result).toBe('encrypted via mill provider');
  });

  it('resolves per-site remembered identities, routes explicit event.pubkey, fails closed on unknown authors, and emits NOSTR_PERMISSIONS_CHANGED', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const now = 1_700_000_000_000;
    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => now,
    });

    const permissionEvents: Array<{ pubkey?: string; host?: string }> = [];
    engine.subscribe((event) => {
      if (event.type === 'NOSTR_PERMISSIONS_CHANGED') {
        permissionEvents.push({ pubkey: event.pubkey, host: event.host });
      }
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'multi-id-test-pass' },
    });
    const idA = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Personal' } });
    const idB = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Work' } });
    await engine.handle({ type: 'NOSTR_SELECT', payload: { identityId: idA.identity.id } });

    // Interactive execution with rememberSiteIdentity binds jumble.social -> Personal (idA)
    await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://jumble.social',
        method: 'getPublicKey',
        pubkey: idA.identity.pubkey,
        grant: { trustLevel: 'readonly' },
        rememberSiteIdentity: true,
      },
    });
    expect(permissionEvents.some((e) => e.host === 'jumble.social')).toBe(true);

    // Switch global active identity to Work (idB)
    await engine.handle({ type: 'NOSTR_SELECT', payload: { identityId: idB.identity.id } });

    // jumble.social still resolves to Personal via site_binding and auto-allows getPublicKey
    const boundEval = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: { origin: 'https://jumble.social', method: 'getPublicKey' },
    });
    expect(boundEval.identity?.pubkey).toBe(idA.identity.pubkey);
    expect(boundEval.identitySource).toBe('site_binding');
    expect(boundEval.activeIdentityPubkey).toBe(idB.identity.pubkey);
    expect(boundEval.decision.outcome).toBe('allow');

    // Explicit event.pubkey targeting idB overrides site_binding and locks identity
    const explicitKnown = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://jumble.social',
        method: 'signEvent',
        event: {
          pubkey: idB.identity.pubkey,
          kind: 1,
          created_at: 1_700_000_000,
          tags: [],
          content: 'Work post',
        },
      },
    });
    expect(explicitKnown.identity?.pubkey).toBe(idB.identity.pubkey);
    expect(explicitKnown.identitySource).toBe('explicit_author');
    expect(explicitKnown.identityLocked).toBe(true);
    expect(explicitKnown.decision.outcome).toBe('prompt');

    // Explicit event.pubkey targeting an unknown pubkey fails closed with author_mismatch
    const explicitUnknown = await engine.handle({
      type: 'NOSTR_PROVIDER_EVALUATE',
      payload: {
        origin: 'https://jumble.social',
        method: 'signEvent',
        event: {
          pubkey: 'ff'.repeat(32),
          kind: 1,
          created_at: 1_700_000_000,
          tags: [],
          content: 'Spoofed author',
        },
      },
    });
    expect(explicitUnknown.decision.outcome).toBe('deny');
    if (explicitUnknown.decision.outcome === 'deny') {
      expect(explicitUnknown.decision.code).toBe('author_mismatch');
    }
  });

  it('lists all authorized Nostr apps across identities, updates default site bindings, and records privacy-safe signing history', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    let now = 1_700_000_000_000;
    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      now: () => now,
    });

    const historyEvents: Array<{ pubkey?: string; host?: string }> = [];
    engine.subscribe((event) => {
      if (event.type === 'NOSTR_HISTORY_CHANGED') {
        historyEvents.push({ pubkey: event.pubkey, host: event.host });
      }
    });

    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'nostr-history-pass' },
    });
    const idA = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Personal' } });
    const idB = await engine.handle({ type: 'NOSTR_CREATE', payload: { name: 'Work' } });

    // Authorize primal.net for Personal (and bind default) + Work
    await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://primal.net',
        method: 'signEvent',
        pubkey: idA.identity.pubkey,
        event: {
          kind: 1,
          created_at: 1_700_000_000,
          tags: [],
          content: 'Public hello note',
        },
        grant: { trustLevel: 'trusted', standingKind: 1 },
        rememberSiteIdentity: true,
        auditOutcome: 'approved',
        auditReason: 'Trusted host + standing kind 1',
      },
    });
    now += 1000;
    await engine.handle({
      type: 'NOSTR_PERMISSION_SET_TRUST',
      payload: { pubkey: idB.identity.pubkey, host: 'primal.net', level: 'readonly' },
    });

    // Cross-identity list returns both entries with trust & default binding
    const allApps1 = await engine.handle({ type: 'NOSTR_PERMISSIONS_GET_ALL' });
    expect(allApps1.apps).toHaveLength(2);
    const appA = allApps1.apps.find((a) => a.pubkey === idA.identity.pubkey)!;
    const appB = allApps1.apps.find((a) => a.pubkey === idB.identity.pubkey)!;
    expect(appA.level).toBe('trusted');
    expect(appA.allowedKinds).toEqual([1]);
    expect(appA.isDefaultForSite).toBe(true);
    expect(appB.level).toBe('readonly');
    expect(appB.isDefaultForSite).toBe(false);

    // Switch default identity for primal.net to Work
    await engine.handle({
      type: 'NOSTR_SITE_IDENTITY_SET',
      payload: { host: 'primal.net', pubkey: idB.identity.pubkey },
    });
    const allApps2 = await engine.handle({ type: 'NOSTR_PERMISSIONS_GET_ALL' });
    expect(allApps2.apps.find((a) => a.pubkey === idB.identity.pubkey)?.isDefaultForSite).toBe(true);
    expect(allApps2.apps.find((a) => a.pubkey === idA.identity.pubkey)?.isDefaultForSite).toBe(false);

    // Sign a DM (kind 14) and run nip44.encrypt -> neither secret text may appear in persisted history!
    const secretDmText = 'SUPER_SECRET_DM_PAYLOAD_999';
    const secretNip44Text = 'SUPER_SECRET_NIP44_PAYLOAD_777';
    now += 1000;
    await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://primal.net',
        method: 'signEvent',
        pubkey: idA.identity.pubkey,
        event: {
          kind: 14,
          created_at: 1_700_000_002,
          tags: [['p', idB.identity.pubkey]],
          content: secretDmText,
        },
        auditOutcome: 'approved',
      },
    });
    now += 1000;
    await engine.handle({
      type: 'NOSTR_PROVIDER_EXECUTE',
      payload: {
        origin: 'https://primal.net',
        method: 'nip44.encrypt',
        pubkey: idA.identity.pubkey,
        peerPubkey: idB.identity.pubkey,
        text: secretNip44Text,
        auditOutcome: 'approved',
      },
    });

    expect(historyEvents.length).toBeGreaterThanOrEqual(3);

    const historyRes = await engine.handle({
      type: 'NOSTR_HISTORY_GET',
      payload: { pubkey: idA.identity.pubkey },
    });
    expect(historyRes.entries).toHaveLength(3);
    // Newest first: nip44.encrypt, kind 14 DM, kind 1 note
    expect(historyRes.entries[0]?.method).toBe('nip44.encrypt');
    expect(historyRes.entries[0]?.peerPubkey).toBe(idB.identity.pubkey);
    expect(historyRes.entries[0]?.summary).toBe('Encrypted NIP-44 message');
    expect(historyRes.entries[1]?.eventKind).toBe(14);
    expect(historyRes.entries[1]?.summary).not.toContain(secretDmText);
    expect(historyRes.entries[2]?.eventKind).toBe(1);
    expect(historyRes.entries[2]?.summary).toContain('Public hello note');
    expect(historyRes.entries[2]?.eventId).toMatch(/^[0-9a-f]{64}$/);
    expect(historyRes.entries[2]?.reason).toBe('Trusted host + standing kind 1');

    // Verify raw persisted storage contains ZERO secret plaintext
    const rawHistory = await localArea.get(['mill:nostr_history']);
    const serialized = JSON.stringify(rawHistory);
    expect(serialized).not.toContain(secretDmText);
    expect(serialized).not.toContain(secretNip44Text);

    // Clear history for idA
    const cleared = await engine.handle({
      type: 'NOSTR_HISTORY_CLEAR',
      payload: { pubkey: idA.identity.pubkey },
    });
    expect(cleared.entries).toHaveLength(0);
  });

  it('finds funds past the old gap limit when restoring a phrase over default Electrum RPC', async () => {
    const { deriveScrupleAddress, mnemonicToMasterSeedHex } = await import('../crypto/scruple-wasm');
    const canonical24 = [...Array<string>(23).fill('abandon'), 'art'];
    const masterSeedHex = await mnemonicToMasterSeedHex(canonical24);
    // Receive chain uses even HD indexes, so index 20 is the 11th receive address:
    // beyond the old scan (4 receive addresses) and old node rescan (10).
    const far = await deriveScrupleAddress(masterSeedHex, 20, 'mainnet');
    const queriedHistoryHashes = new Set<string>();

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (url === 'https://electrum.scruple.money/health') {
        return json({
          status: 'ok',
          network: 'mainnet',
          height: 900,
          node_height: 900,
          synced: true,
          tip_hash: 'ee'.repeat(32),
          mempool_txs: 0,
        });
      }
      if (url === 'https://electrum.scruple.money/') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        if (!Array.isArray(parsed)) {
          if (parsed.method === 'server.features') {
            return json({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                network: 'mainnet',
                genesis_hash: '00'.repeat(32),
                coinbase_maturity: 24,
                block_reward: 100_000_000,
                dust_floor: 5_000,
                max_batch_size: 100,
              },
            });
          }
          return json({ jsonrpc: '2.0', id: parsed.id, error: { code: -32601, message: 'not found' } });
        }

        const batch = parsed as Array<{ id: number; method: string; params: unknown[] }>;
        return json(
          batch.map((req) => {
            if (req.method === 'blockchain.address.get_history') {
              const hash = String(req.params[0]).toLowerCase();
              queriedHistoryHashes.add(hash);
              if (hash === far.addrHashHex.toLowerCase()) {
                return {
                  jsonrpc: '2.0',
                  id: req.id,
                  result: {
                    items: [
                      {
                        tx_hash: 'cd'.repeat(32),
                        height: 850,
                        tx_index: 1,
                        timestamp: 1_796_500_000,
                        fee: 1_000,
                        net_delta: 42_000_000,
                        is_coinbase: false,
                      },
                    ],
                    total: 1,
                    offset: 0,
                    limit: 50,
                    has_more: false,
                  },
                };
              }
              return {
                jsonrpc: '2.0',
                id: req.id,
                result: { items: [], total: 0, offset: 0, limit: 50, has_more: false },
              };
            }
            if (req.method === 'blockchain.address.listunspent') {
              const hash = String(req.params[0]).toLowerCase();
              if (hash === far.addrHashHex.toLowerCase()) {
                return {
                  jsonrpc: '2.0',
                  id: req.id,
                  result: [
                    {
                      tx_hash: 'cd'.repeat(32),
                      height: 850,
                      tx_index: 1,
                      out_index: 0,
                      outpoint: '850:1:0',
                      value: 42_000_000,
                      addr_version: 1,
                      is_coinbase: false,
                      mature: true,
                      spent_in_mempool: false,
                    },
                  ],
                };
              }
              return { jsonrpc: '2.0', id: req.id, result: [] };
            }
            return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'not found' } };
          }),
        );
      }
      return new Response('{}', { status: 404 });
    };

    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      fetchImpl: mockFetch,
    });
    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'gap-limit-pass', walletName: 'Restored', recoveryWords: canonical24 },
    });

    const synced = await engine.handle({ type: 'WALLET_SYNC', payload: { rescan: true } });
    expect(synced.activeWallet?.balanceGrains).toBe('42000000');
    // Scanning continues a full gap of 20 receive addresses past the funded one.
    expect(queriedHistoryHashes.size).toBeGreaterThanOrEqual(20 + 11 + 20);
  }, 60_000);

  it('hands out receive addresses that are neither used nor shared, even across a sync', async () => {
    const paid = new Set<string>();
    let duringHistory: (() => Promise<void>) | null = null;
    const mockFetch: typeof fetch = async (input, init) => {
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      if (String(input).endsWith('/health')) {
        return json({
          status: 'ok',
          network: 'mainnet',
          height: 900,
          node_height: 900,
          synced: true,
          tip_hash: 'ee'.repeat(32),
          mempool_txs: 0,
        });
      }
      const parsed = JSON.parse(String(init?.body ?? '{}'));
      if (!Array.isArray(parsed)) {
        return json({
          jsonrpc: '2.0',
          id: parsed.id,
          result: {
            network: 'mainnet',
            genesis_hash: '00'.repeat(32),
            coinbase_maturity: 24,
            block_reward: 100_000_000,
            dust_floor: 5_000,
            max_batch_size: 100,
          },
        });
      }
      const batch = parsed as Array<{ id: number; method: string; params: unknown[] }>;
      if (duringHistory && batch[0]?.method === 'blockchain.address.get_history') {
        const run = duringHistory;
        duringHistory = null;
        await run();
      }
      return json(
        batch.map((req) => {
          if (req.method !== 'blockchain.address.get_history') {
            return { jsonrpc: '2.0', id: req.id, result: [] };
          }
          const items = paid.has(String(req.params[0]).toLowerCase())
            ? [
                {
                  tx_hash: 'cd'.repeat(32),
                  height: 850,
                  tx_index: 1,
                  timestamp: 1_796_500_000,
                  fee: 1_000,
                  net_delta: 42_000,
                  is_coinbase: false,
                },
              ]
            : [];
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: { items, total: items.length, offset: 0, limit: 50, has_more: false },
          };
        }),
      );
    };

    const engine = new MillEngine({
      localArea: new MemoryStorageArea(),
      sessionArea: new MemoryStorageArea(),
      kdfIterations: 100_000,
      fetchImpl: mockFetch,
    });
    await engine.handle({
      type: 'VAULT_CREATE',
      payload: { password: 'fresh-address-pass', walletName: 'Fresh' },
    });
    const receive = (skipIndex?: number) =>
      engine.handle({ type: 'WALLET_RECEIVE_ADDRESS', payload: { skipIndex } });

    // Opening Receive twice without sharing doesn't burn through addresses.
    const first = await receive();
    expect(first.address.index).toBe(0);
    expect((await receive()).address.index).toBe(0);

    // Sharing or skipping moves on.
    await engine.handle({ type: 'WALLET_MARK_ADDRESS_SHARED', payload: { index: 0 } });
    const second = await receive();
    expect(second.address.index).toBe(2);
    expect((await receive(2)).address.index).toBe(4);

    // An address paid without ever being marked shared is retired by sync, while one
    // shared in the middle of that sync keeps its mark.
    const third = await receive();
    paid.add(third.address.addressHashHex.toLowerCase());
    duringHistory = async () => {
      expect((await receive(4)).address.index).toBe(6);
      expect((await receive(6)).address.index).toBe(8);
    };
    const synced = await engine.handle({ type: 'WALLET_SYNC', payload: { rescan: true } });
    expect(duringHistory).toBeNull();
    const byIndex = new Map(synced.activeWallet!.addresses.map((a) => [a.index, a]));
    expect(byIndex.get(4)?.usedOn?.mainnet).toBeTypeOf('number');
    expect(byIndex.get(2)?.usedOn).toBeUndefined();
    expect(byIndex.get(6)?.sharedOn?.mainnet).toBeTypeOf('number');
    expect(byIndex.has(8)).toBe(true);
    expect((await receive()).address.index).toBe(8);

    // The marks survive a lock and unlock.
    await engine.handle({ type: 'VAULT_LOCK' });
    await expect(receive()).rejects.toThrow(/unlocked/);
    await engine.handle({ type: 'VAULT_UNLOCK', payload: { password: 'fresh-address-pass' } });
    expect((await receive()).address.index).toBe(8);
  }, 60_000);

  it('defaults to electrum.scruple.money for sync, history export, and TX_SEND broadcast', async () => {
    const { deriveScrupleAddress, mnemonicToMasterSeedHex } = await import('../crypto/scruple-wasm');
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();
    const canonical24 = [...Array<string>(23).fill('abandon'), 'art'];
    const masterSeedHex = await mnemonicToMasterSeedHex(canonical24);
    const receive0 = await deriveScrupleAddress(masterSeedHex, 0, 'mainnet');
    const receive2 = await deriveScrupleAddress(masterSeedHex, 2, 'mainnet');

    let broadcastedTxHex: string | null = null;
    let spentInMempool = false;
    let sendConfirmed = false;
    let serverFeaturesCalls = 0;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      if (url === 'https://electrum.scruple.money/health') {
        return json({
          status: 'ok',
          network: 'mainnet',
          height: 412,
          node_height: 412,
          synced: true,
          tip_hash: 'ee'.repeat(32),
          mempool_txs: spentInMempool ? 2 : 1,
        });
      }

      if (url === 'https://electrum.scruple.money/') {
        const parsed = JSON.parse(String(init?.body ?? '{}'));
        if (!Array.isArray(parsed)) {
          if (parsed.method === 'server.features') {
            serverFeaturesCalls += 1;
            return json({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                network: 'mainnet',
                genesis_hash: '00'.repeat(32),
                coinbase_maturity: 24,
                block_reward: 100_000_000,
                dust_floor: 5_000,
                max_batch_size: 100,
              },
            });
          }
          if (parsed.method === 'blockchain.transaction.broadcast') {
            broadcastedTxHex = String(parsed.params[0]);
            spentInMempool = true;
            return json({
              jsonrpc: '2.0',
              id: parsed.id,
              result: {
                txid: 'ff'.repeat(32),
                fee: 2_000,
                bytes: broadcastedTxHex.length / 2,
                fast_fluff: Boolean(parsed.params[1]),
              },
            });
          }
          return json({ jsonrpc: '2.0', id: parsed.id, error: { code: -32601, message: 'not found' } });
        }

        const batch = parsed as Array<{ id: number; method: string; params: unknown[] }>;
        return json(
          batch.map((req) => {
            const hash = String(req.params[0]).toLowerCase();
            if (req.method === 'blockchain.address.get_history') {
              if (hash === receive2.addrHashHex.toLowerCase()) {
                return {
                  jsonrpc: '2.0',
                  id: req.id,
                  result: {
                    items: [
                      ...(spentInMempool
                        ? [
                            {
                              tx_hash: 'ff'.repeat(32),
                              height: sendConfirmed ? 413 : -1,
                              tx_index: sendConfirmed ? 1 : 0,
                              timestamp: 1_796_600_000,
                              fee: 2_000,
                              net_delta: -12_000_000,
                              is_coinbase: false,
                            },
                          ]
                        : []),
                      {
                        tx_hash: 'ab'.repeat(32),
                        height: 400,
                        tx_index: 1,
                        timestamp: 1_796_500_000,
                        fee: 2_000,
                        net_delta: 75_000_000,
                        is_coinbase: false,
                      },
                    ],
                    total: spentInMempool ? 2 : 1,
                    offset: 0,
                    limit: 50,
                    has_more: false,
                  },
                };
              }
              return {
                jsonrpc: '2.0',
                id: req.id,
                result: { items: [], total: 0, offset: 0, limit: 50, has_more: false },
              };
            }
            if (req.method === 'blockchain.address.listunspent') {
              if (hash === receive2.addrHashHex.toLowerCase()) {
                return {
                  jsonrpc: '2.0',
                  id: req.id,
                  result: [
                    {
                      tx_hash: 'ab'.repeat(32),
                      height: 400,
                      tx_index: 1,
                      out_index: 0,
                      outpoint: '400:1:0',
                      value: 75_000_000,
                      addr_version: 1,
                      is_coinbase: false,
                      mature: true,
                      spent_in_mempool: spentInMempool,
                    },
                  ],
                };
              }
              return { jsonrpc: '2.0', id: req.id, result: [] };
            }
            return { jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'not found' } };
          }),
        );
      }

      return new Response(JSON.stringify({ error: `Unexpected URL: ${url}` }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const engine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      fetchImpl: mockFetch,
    });

    const created = await engine.handle({
      type: 'VAULT_CREATE',
      payload: {
        password: 'electrum-default-pass',
        walletName: 'Electrum Wallet',
        recoveryWords: canonical24,
      },
    });
    expect(created.status.metadata.activeNodeId).toBe('electrum-mainnet');
    expect(created.status.node.mode).toBe('electrum');
    expect(created.status.node.url).toBe('https://electrum.scruple.money');

    const synced = await engine.handle({ type: 'WALLET_SYNC', payload: { rescan: true } });
    expect(synced.node.state).toBe('connected');
    expect(synced.node.mode).toBe('electrum');
    expect(synced.node.blockHeight).toBe(412);
    expect(synced.node.peerCount).toBeNull();
    expect(synced.activeWallet?.balanceGrains).toBe('75000000');
    expect(synced.activeWallet?.nextReceiveIndex).toBe(4);
    expect(synced.activeWalletSync?.utxos).toHaveLength(1);
    expect(synced.activeWalletSync?.history).toHaveLength(1);
    expect(synced.activeWalletSync?.history[0]?.txid).toBe('ab'.repeat(32));

    const exported = await engine.handle({ type: 'WALLET_EXPORT_HISTORY' });
    expect(exported.entries.map((e) => e.txid)).toEqual(['ab'.repeat(32)]);

    // Default Electrum RPC signs locally and broadcasts TX_SEND without requiring a local node
    const sent = await engine.handle({
      type: 'TX_SEND',
      payload: {
        toAddress: receive0.address,
        amountGrains: '10000000',
        feeRateGrainsPerByte: 1,
      },
    });
    expect(broadcastedTxHex).toMatch(/^[0-9a-f]+$/);
    expect(sent.txid).toBe('ff'.repeat(32));
    // Post-broadcast re-sync excludes the outpoint now marked spent_in_mempool
    expect(sent.status.activeWalletSync?.utxos).toHaveLength(0);
    expect(sent.status.activeWallet?.balanceGrains).toBe('0');
    // ...but the change coming back is shown as pending until the send confirms
    expect(BigInt(sent.changeGrains)).toBeGreaterThan(0n);
    expect(sent.status.activeWalletSync?.pendingChangeGrains).toBe(sent.changeGrains);
    const stillPending = await engine.handle({ type: 'WALLET_SYNC' });
    expect(stillPending.activeWalletSync?.pendingChangeGrains).toBe(sent.changeGrains);

    sendConfirmed = true;
    const confirmed = await engine.handle({ type: 'WALLET_SYNC' });
    expect(confirmed.activeWalletSync?.pendingChangeGrains).toBe('0');
    expect(await sessionArea.get('mill:pendingSends')).toEqual({});
    // Static server.features is cached across initial sync and post-broadcast re-sync
    expect(serverFeaturesCalls).toBe(1);

    await engine.handle({ type: 'VAULT_LOCK' });
    await expect(engine.handle({ type: 'WALLET_EXPORT_HISTORY' })).rejects.toThrow(/unlocked/i);
  });
});
