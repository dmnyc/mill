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

    // Lock vault
    const locked = await engine.handle({ type: 'VAULT_LOCK' });
    expect(locked.vaultState).toBe('locked');

    // Recovery words cannot be exported while locked
    await expect(engine.handle({ type: 'WALLET_EXPORT_WORDS' })).rejects.toThrow(/unlocked/i);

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

    const exported = await engine.handle({ type: 'WALLET_EXPORT_WORDS' });
    expect(exported.words).toEqual(created.recoveryWords);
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

  it('restores active RAM session across engine restarts before timeout and updates miner config', async () => {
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

    const miner = await second.handle({
      type: 'MINER_CONFIGURE',
      payload: { mode: 'solo', threads: 999 },
    });
    expect(miner.mode).toBe('solo');
    expect(miner.threads).toBeLessThanOrEqual(miner.maxThreads);
    expect(miner.userAgent).toMatch(/^mill\//);
  });

  it('excludes miner state and rejects miner requests when initialized in store flavor', async () => {
    const localArea = new MemoryStorageArea();
    const sessionArea = new MemoryStorageArea();

    const storeEngine = new MillEngine({
      localArea,
      sessionArea,
      kdfIterations: 100_000,
      miningEnabled: false,
    });

    const status = await storeEngine.handle({ type: 'WALLET_STATUS' });
    expect(status.flavor).toBe('store');
    expect(status.miner).toBeUndefined();

    await expect(storeEngine.handle({ type: 'MINER_STATUS' })).rejects.toThrow(
      /wallet-only build/i,
    );
    await expect(
      storeEngine.handle({ type: 'MINER_CONFIGURE', payload: { threads: 2 } }),
    ).rejects.toThrow(/wallet-only build/i);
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
});
