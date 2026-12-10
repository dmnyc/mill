import { ChevronRight, KeyRound, RefreshCw } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { formatScruple, XSL_GLYPH, XSL_TICKER } from '../../lib/amount';
import { HiddenValue } from '../components/HiddenValue';
import { MillGrain } from '../components/MillLogo';
import { useToast } from '../components/Toast';
import { Button, InlineCopyText, LoadingPill, TelemetryNumber } from '../components/ui';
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

  const spendableGrains = activeWallet?.balanceGrains ?? '0';
  const immatureGrains = activeWallet?.immatureBalanceGrains ?? '0';
  const unit = metadata.unit;

  const spendableFormatted = formatScruple(spendableGrains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });
  const immatureFormatted = formatScruple(immatureGrains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });
  const spendableUnit =
    unit === 'xsl' ? XSL_TICKER : BigInt(spendableGrains) === 1n ? 'grain' : 'grains';
  const immatureUnit =
    unit === 'xsl' ? XSL_TICKER : BigInt(immatureGrains) === 1n ? 'grain' : 'grains';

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
        pushToast(
          `Rescan complete · ${count} unspent ${count === 1 ? 'output' : 'outputs'}`,
          'success',
        );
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
    <div className="space-y-4">
      {/* Coins Summary Hero */}
      <section className="mill-hero p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="mill-section-title truncate">Coins</h2>
            <p
              className="font-mono text-[10px] mt-0.5 whitespace-nowrap"
              style={{ color: 'var(--text-subtle)' }}
            >
              {utxos.length} {utxos.length === 1 ? 'unspent output' : 'unspent outputs'}
              {activeWalletSync?.syncedHeight !== null && activeWalletSync?.syncedHeight !== undefined
                ? ` · tip #${activeWalletSync.syncedHeight.toLocaleString()}`
                : ''}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            loading={isSyncing}
            onClick={() => void handleRescan()}
          >
            {!isSyncing ? <RefreshCw className="h-3 w-3" /> : null}
            <span>Rescan</span>
          </Button>
        </div>

        <div className="divide-y border-t" style={{ borderColor: 'var(--divider)' }}>
          <div className="py-2.5 space-y-0.5">
            <p
              className="text-[10.5px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: 'var(--text-subtle)' }}
            >
              Spendable
            </p>
            <div className="overflow-x-auto">
              <HiddenValue hidden={metadata.hideBalances} size="sm" grains={4}>
                <TelemetryNumber
                  size="md"
                  value={unit === 'xsl' ? `${XSL_GLYPH} ${spendableFormatted}` : spendableFormatted}
                  unit={spendableUnit}
                />
              </HiddenValue>
            </div>
          </div>

          <div className="pt-2.5 space-y-0.5" style={{ borderColor: 'var(--divider)' }}>
            <p
              className="text-[10.5px] font-semibold uppercase tracking-[0.08em]"
              style={{ color: 'var(--text-subtle)' }}
            >
              Immature Coinbase
            </p>
            <div className="overflow-x-auto">
              <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                <TelemetryNumber
                  size="md"
                  value={unit === 'xsl' ? `${XSL_GLYPH} ${immatureFormatted}` : immatureFormatted}
                  unit={immatureUnit}
                />
              </HiddenValue>
            </div>
          </div>
        </div>

        {activeWalletSync?.discoveredAddresses ? (
          <p
            className="font-mono text-[10px] whitespace-nowrap"
            style={{ color: 'var(--text-subtle)' }}
          >
            {activeWalletSync.discoveredAddresses} HD addresses tracked
          </p>
        ) : null}
      </section>

      {/* Slim Unauthorized Notice */}
      {node.errorCode === 'UNAUTHORIZED' ? (
        <button
          type="button"
          onClick={onOpenSettings}
          disabled={!onOpenSettings}
          className="mill-notice w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-default"
          style={{ borderLeftColor: 'var(--warning-text)' }}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--warning-text)' }} />
            <span className="text-xs font-medium truncate" style={{ color: 'var(--text-strong)' }}>
              RPC cookie required to scan UTXOs
            </span>
          </span>
          {onOpenSettings ? (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-medium shrink-0"
              style={{ color: 'var(--accent-strong)' }}
            >
              <span>Settings</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          ) : null}
        </button>
      ) : null}

      {/* Unspent Outputs List */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="mill-section-title">Unspent outputs</h3>
          {utxos.length > 0 ? (
            <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
              {utxos.length} total
            </span>
          ) : null}
        </div>

        {isSyncing && utxos.length === 0 ? (
          <div className="flex justify-center py-8">
            <LoadingPill label="Scanning HD addresses & UTXOs…" />
          </div>
        ) : utxos.length === 0 ? (
          <div
            className="border-t py-8 px-2 text-center space-y-1.5"
            style={{ borderColor: 'var(--divider)' }}
          >
            <div className="flex justify-center">
              <MillGrain className="h-5 w-5 opacity-55" />
            </div>
            <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              {node.state === 'connected' ? 'No unspent outputs' : 'Not synced yet'}
            </p>
            <p
              className="mx-auto max-w-[260px] text-[11px] leading-relaxed"
              style={{ color: 'var(--text-subtle)' }}
            >
              {node.state === 'connected'
                ? 'No UTXOs found across derived receive and change addresses. Tap Rescan to extend the scan.'
                : 'Connect your Scruple node in Settings to scan your HD wallet UTXOs.'}
            </p>
          </div>
        ) : (
          <div className="mill-list">
            {utxos.map((utxo, index) => {
              const amountText = formatScruple(utxo.amountGrains, {
                unit: metadata.unit,
                showSymbol: true,
                minDecimals: metadata.unit === 'xsl' ? 2 : 0,
              });
              const kindLabel = `${utxo.addressKind === 'change' ? 'Change' : 'Receive'} #${utxo.hdIndex}`;
              return (
                <div
                  key={utxo.outpointKey}
                  className="mill-stagger-item py-2.5 px-1 flex items-start justify-between gap-3"
                  style={{ '--stagger-index': index } as CSSProperties}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center">
                      <InlineCopyText
                        value={utxo.txidHex}
                        display={shortOutpoint(utxo.txidHex, utxo.outIndex)}
                        label="Copy UTXO txid"
                        onCopied={() => pushToast('UTXO txid copied', 'success')}
                      />
                    </div>
                    <p
                      className="font-mono text-[10px] leading-snug truncate"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      <span>{kindLabel}</span>
                      {utxo.isCoinbase ? (
                        <>
                          <span> · </span>
                          <span style={{ color: 'var(--accent-strong)' }}>Coinbase</span>
                        </>
                      ) : null}
                      <span> · </span>
                      <span
                        style={{
                          color: utxo.mature ? 'var(--success-text)' : 'var(--warning-text)',
                        }}
                      >
                        {utxo.mature ? 'Mature' : 'Immature'}
                      </span>
                      <span> · {utxo.confirmations.toLocaleString()} conf</span>
                    </p>
                  </div>

                  <div className="shrink-0 text-right whitespace-nowrap">
                    <div
                      className="mill-telemetry text-xs font-semibold"
                      style={{ color: 'var(--telemetry-fg)' }}
                    >
                      <HiddenValue hidden={metadata.hideBalances} size="sm" grains={3}>
                        <span className="select-text cursor-text">{amountText}</span>
                      </HiddenValue>
                    </div>
                    <p
                      className="font-mono text-[10px] select-text cursor-text"
                      style={{ color: 'var(--text-subtle)' }}
                    >
                      #{utxo.height.toLocaleString()}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}


