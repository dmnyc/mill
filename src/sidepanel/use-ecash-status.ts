import { useCallback, useEffect, useRef, useState } from 'react';
import type { EcashStatus } from '../engine/protocol';
import { walletClient } from './wallet-client';

/** A balance last checked longer ago than this refreshes on its own when it's shown. */
const STALE_AFTER_MS = 60_000;

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

/**
 * One wallet's eCash, kept current while it's on screen. Remount (with a key) to switch
 * wallet or network, so one wallet's balance never shows under another's name.
 */
export function useEcashStatus(walletId: string | null) {
  const [cash, setCash] = useState<EcashStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const requestRef = useRef(0);
  const autoRefreshedRef = useRef(false);

  const load = useCallback(async () => {
    if (!walletId) return;
    const request = ++requestRef.current;
    try {
      const next = await walletClient.getEcashStatus(walletId);
      if (request !== requestRef.current) return;
      setCash(next);
      setError(null);
    } catch (err) {
      if (request === requestRef.current) setError(messageOf(err, 'Could not load eCash'));
    }
  }, [walletId]);

  const refresh = useCallback(
    async (background: boolean) => {
      if (!walletId) return;
      setRequesting(true);
      try {
        await walletClient.refreshEcash({ walletId, background });
      } catch (err) {
        setError(messageOf(err, 'Could not refresh eCash'));
      } finally {
        setRequesting(false);
        void load();
      }
    },
    [walletId, load],
  );

  /** Takes the status a join just returned, which was refreshed as part of joining. */
  const acceptJoined = useCallback((next: EcashStatus) => {
    requestRef.current += 1;
    autoRefreshedRef.current = true;
    setCash(next);
  }, []);

  useEffect(() => {
    void load();
    return walletClient.subscribe((event) => {
      if (event.type === 'ECASH_CHANGED' && event.walletId === walletId) void load();
    });
  }, [walletId, load]);

  useEffect(() => {
    if (!cash || autoRefreshedRef.current) return;
    autoRefreshedRef.current = true;
    const stale = cash.federations.some(
      (f) => !f.refreshing && Date.now() - (f.refreshedAt ?? 0) > STALE_AFTER_MS,
    );
    if (stale) void refresh(true);
  }, [cash, refresh]);

  return {
    cash,
    error,
    setError,
    load,
    refresh,
    acceptJoined,
    refreshing: requesting || Boolean(cash?.federations.some((f) => f.refreshing)),
  };
}
