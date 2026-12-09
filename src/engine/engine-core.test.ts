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
    expect(created.recoveryWords).toHaveLength(24);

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

    // Correct password unlocks
    clock += 5_000;
    const unlocked = await engine.handle({
      type: 'VAULT_UNLOCK',
      payload: { password: 'harvest-ochre-password' },
    });
    expect(unlocked.vaultState).toBe('unlocked');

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
});
