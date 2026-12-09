import { Coins, KeyRound, RefreshCw, Settings, Shield } from 'lucide-react';
import { useState } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { formatScruple } from '../../lib/amount';
import { HiddenValue } from '../components/HiddenValue';
import { useToast } from '../components/Toast';
import { Button, Card, CopyButton, LoadingPill, TelemetryNumber } from '../components/ui';
import { walletClient } from '../wallet-client';

export interface CoinsTabProps {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
  onOpenSettings?: () => void;
}

function shortOutpoint(txidHex: string, outIndex: number): string {
  if (txidHex.length <= 16) return `${txidHex}:${outIndex}`;
  return `${txidHex.slice(0, 8)}…${txidHex.slice(-6)}:${outIndex}`;
}

export function CoinsTab({ status, onStatusChange, onOpenSettings }: CoinsTabProps) {
  const { pushToast } = useToast();
  const [rescanning, setRescanning] = useState(false);

  const { metadata, activeWallet, activeWalletSync, node } = status;
  const utxos = activeWalletSync?.utxos ?? [];
  const isSyncing = rescanning || Boolean(activeWalletSync?.syncing);

  const spendable = formatScruple(activeWallet?.balanceGrains ?? '0', {
    unit: metadata.unit,
    minDecimals: metadata.unit === 'xsl' ? 2 : 0,
  });
  const immature = formatScruple(activeWallet?.immatureBalanceGrains ?? '0', {
    unit: metadata.unit,
    minDecimals: metadata.unit === 'xsl' ? 2 : 0,
  });

  async function handleRescan() {
    if (!activeWallet) return;
    setRescanning(true);
    try {
      const next = await walletClient.syncWallet({
        walletId: activeWallet.id,
        rescan: true,
      });
      onStatusChange(next);
      if (next.node.state === 'connected') {
        const count = next.activeWalletSync?.utxos.length ?? 0;
        pushToast(`Rescan complete · ${count} unspent ${count === 1 ? 'output' : 'outputs'}`, 'success');
      } else if (next.node.errorCode === 'UNAUTHORIZED') {
        pushToast('Configure your Scruple node .cookie in Settings first', 'warning');
      } else if (next.node.errorMessage) {
        pushToast(next.node.errorMessage, 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Rescan failed', 'danger');
    } finally {
      setRescanning(false);
    }
  }

  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
              UTXO Coin Control
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
              {utxos.length} {utxos.length === 1 ? 'output' : 'outputs'}
            </span>
            <Button
              variant="secondary"
              size="sm"
              loading={isSyncing}
              onClick={() => void handleRescan()}
            >
              <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>Rescan</span>
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div
            className="rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>
              Spendable
            </p>
            <div className="mt-1">
              <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                <TelemetryNumber size="sm" value={spendable} />
              </HiddenValue>
            </div>
          </div>

          <div
            className="rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>
              Immature Coinbase
            </p>
            <div className="mt-1">
              <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                <TelemetryNumber size="sm" value={immature} />
              </HiddenValue>
            </div>
          </div>
        </div>

        {activeWalletSync?.discoveredAddresses ? (
          <div
            className="flex items-center justify-between text-[10px] font-mono"
            style={{ color: 'var(--text-subtle)' }}
          >
            <span>{activeWalletSync.discoveredAddresses} HD addresses tracked</span>
            {activeWalletSync.syncedHeight !== null ? (
              <span>Tip #{activeWalletSync.syncedHeight.toLocaleString()}</span>
            ) : null}
          </div>
        ) : null}
      </Card>

      {node.errorCode === 'UNAUTHORIZED' ? (
        <Card
          className="space-y-2.5"
          style={{
            backgroundColor: 'var(--warning-soft)',
            borderColor: 'var(--warning-text)',
          }}
        >
          <div className="flex items-start gap-2">
            <KeyRound className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--warning-text)' }} />
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                RPC cookie required to scan UTXOs
              </p>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                Load or paste your Scruple node&apos;s <code className="font-mono">.cookie</code>{' '}
                in Settings to inspect unspent outputs.
              </p>
            </div>
          </div>
          {onOpenSettings ? (
            <Button fullWidth variant="secondary" size="sm" onClick={onOpenSettings}>
              <Settings className="h-3.5 w-3.5" />
              <span>Open Node Settings</span>
            </Button>
          ) : null}
        </Card>
      ) : null}

      {isSyncing && utxos.length === 0 ? (
        <Card className="flex justify-center py-6">
          <LoadingPill label="Scanning HD addresses & UTXO set…" />
        </Card>
      ) : utxos.length === 0 ? (
        <Card className="space-y-2.5 py-6 text-center">
          <div
            className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border"
            style={{
              backgroundColor: 'var(--accent-soft)',
              borderColor: 'var(--accent-border)',
              color: 'var(--accent)',
            }}
          >
            <Shield className="h-4 w-4" />
          </div>
          <h3 className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
            {node.state === 'connected' ? 'No Unspent Outputs Found' : 'No Unspent Outputs Synced Yet'}
          </h3>
          <p
            className="mx-auto max-w-[260px] text-[11px] leading-relaxed"
            style={{ color: 'var(--text-subtle)' }}
          >
            {node.state === 'connected'
              ? 'No UTXOs were found across your derived receive and change addresses. Click Rescan to scan further along the HD gap limit.'
              : 'Connect and authenticate your Scruple node in Settings to scan your HD wallet UTXOs.'}
          </p>
        </Card>
      ) : (
        <div className="space-y-2">
          {utxos.map((utxo) => {
            const amountText = formatScruple(utxo.amountGrains, {
              unit: metadata.unit,
              showSymbol: true,
              minDecimals: metadata.unit === 'xsl' ? 2 : 0,
            });
            return (
              <Card key={utxo.outpointKey} className="space-y-2 py-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase"
                        style={{
                          backgroundColor: utxo.mature ? 'var(--success-soft)' : 'var(--warning-soft)',
                          color: utxo.mature ? 'var(--success-text)' : 'var(--warning-text)',
                        }}
                      >
                        {utxo.mature ? 'Mature' : 'Immature'}
                      </span>
                      {utxo.isCoinbase ? (
                        <span
                          className="rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            color: 'var(--accent-strong)',
                          }}
                        >
                          Coinbase
                        </span>
                      ) : null}
                      <span
                        className="rounded px-1.5 py-0.5 font-mono text-[9px]"
                        style={{
                          backgroundColor: 'var(--surface-soft)',
                          color: 'var(--text-subtle)',
                        }}
                      >
                        {utxo.addressKind === 'change' ? 'Change' : 'Receive'} #{utxo.hdIndex}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <code
                        className="truncate font-mono text-[10px]"
                        style={{ color: 'var(--text-subtle)' }}
                      >
                        {shortOutpoint(utxo.txidHex, utxo.outIndex)}
                      </code>
                      <CopyButton
                        value={utxo.txidHex}
                        label="Copy txid"
                        compact
                        onCopied={() => pushToast('UTXO txid copied', 'success')}
                      />
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <div
                      className="font-mono text-xs font-semibold"
                      style={{ color: 'var(--telemetry-fg)' }}
                    >
                      <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                        <span>{amountText}</span>
                      </HiddenValue>
                    </div>
                    <p className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
                      #{utxo.height.toLocaleString()} · {utxo.confirmations.toLocaleString()} conf
                    </p>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

