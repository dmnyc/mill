import { AlertTriangle, Trash2 } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { formatScruple } from '../../lib/amount';
import { walletClient } from '../wallet-client';
import { useToast } from './Toast';
import { Button, ErrorText, Field, Input, Modal, Select } from './ui';

type WalletRow = EngineStatusSnapshot['wallets'][number];

const CONFIRM_WORD = 'DELETE';

/**
 * Remove one wallet from the vault, with two confirmations: first a warning about
 * what's lost (its balance, and whether it was ever backed up), then typing DELETE.
 * Only the wallet's keys leave this browser; its coins stay on the chain and come
 * back with its 24 words.
 */
export function RemoveWalletModal({
  open,
  wallets,
  activeWalletId,
  onClose,
  onRemoved,
}: {
  open: boolean;
  wallets: WalletRow[];
  activeWalletId: string | null;
  onClose: () => void;
  onRemoved: (status: EngineStatusSnapshot) => void;
}) {
  const { pushToast } = useToast();
  const [step, setStep] = useState<'warn' | 'type'>('warn');
  const [walletId, setWalletId] = useState<string>(activeWalletId ?? wallets[0]?.id ?? '');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Start fresh each time it opens, on the active wallet.
  useEffect(() => {
    if (!open) return;
    setStep('warn');
    setWalletId(activeWalletId ?? wallets[0]?.id ?? '');
    setTyped('');
    setError(null);
  }, [open]);

  const wallet = wallets.find((w) => w.id === walletId) ?? null;
  const hasFunds =
    wallet !== null &&
    (BigInt(wallet.balanceGrains || '0') > 0n || BigInt(wallet.immatureBalanceGrains || '0') > 0n);
  const notBackedUp = wallet !== null && wallet.backedUpAt === null;

  async function handleRemove(event: FormEvent) {
    event.preventDefault();
    if (!wallet || typed !== CONFIRM_WORD) return;
    setBusy(true);
    setError(null);
    try {
      const next = await walletClient.removeWallet(wallet.id);
      pushToast(`Removed ${wallet.name}`, 'warning');
      onRemoved(next);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the wallet');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} title="Remove a wallet" onClose={busy ? () => {} : onClose}>
      {step === 'warn' ? (
        <div className="space-y-3">
          <Field label="Wallet" htmlFor="mill-remove-wallet">
            <Select
              id="mill-remove-wallet"
              value={walletId}
              onChange={(e) => setWalletId(e.target.value)}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                  {w.id === activeWalletId ? ' (active)' : ''}
                </option>
              ))}
            </Select>
          </Field>

          <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
            This deletes the keys for{' '}
            <span className="font-semibold" style={{ color: 'var(--text-strong)' }}>
              {wallet?.name ?? 'this wallet'}
            </span>{' '}
            from this browser. Its coins stay on the Scruple chain, but the only way
            to get them back is its 24-word recovery phrase.
          </p>

          {hasFunds || notBackedUp ? (
            <div
              className="flex items-start gap-2.5 rounded-xl border p-3 text-[11px] leading-relaxed text-pretty"
              style={{
                backgroundColor: 'var(--danger-soft)',
                borderColor: 'var(--danger-border)',
                color: 'var(--danger-text)',
              }}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div className="space-y-1">
                {hasFunds && wallet ? (
                  <p>
                    <span className="font-semibold">It still holds{' '}
                      {formatScruple(wallet.balanceGrains, { unit: 'xsl', showSymbol: true, minDecimals: 2 })}.
                    </span>{' '}
                    Send it to another wallet first, or make sure you have the 24 words.
                  </p>
                ) : null}
                {notBackedUp ? (
                  <p>
                    <span className="font-semibold">Its recovery phrase was never backed up.</span>{' '}
                    Make it the active wallet and write it down from Settings → Recovery phrase first.
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="flex gap-2 pt-1">
            <Button variant="secondary" fullWidth onClick={onClose}>
              Cancel
            </Button>
            <Button variant="danger" fullWidth disabled={!wallet} onClick={() => setStep('type')}>
              <span>Continue</span>
            </Button>
          </div>
        </div>
      ) : (
        <form className="space-y-3" onSubmit={(e) => void handleRemove(e)}>
          <p className="text-xs leading-relaxed text-pretty" style={{ color: 'var(--text-secondary)' }}>
            Type <span className="font-mono font-semibold" style={{ color: 'var(--danger-text)' }}>{CONFIRM_WORD}</span>{' '}
            to remove{' '}
            <span className="font-semibold" style={{ color: 'var(--text-strong)' }}>
              {wallet?.name}
            </span>
            . This can&apos;t be undone.
          </p>
          <Field label="Confirmation" htmlFor="mill-remove-wallet-confirm">
            <Input
              id="mill-remove-wallet-confirm"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                if (error) setError(null);
              }}
              placeholder={CONFIRM_WORD}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              autoFocus
              disabled={busy}
            />
          </Field>
          {error ? <ErrorText>{error}</ErrorText> : null}
          <div className="flex gap-2 pt-1">
            <Button variant="secondary" fullWidth disabled={busy} onClick={() => setStep('warn')}>
              Back
            </Button>
            <Button
              type="submit"
              variant="danger"
              fullWidth
              loading={busy}
              disabled={typed !== CONFIRM_WORD}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Remove wallet</span>
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
