import { Coins, Shield } from 'lucide-react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { formatScruple } from '../../lib/amount';
import { HiddenValue } from '../components/HiddenValue';
import { Card, TelemetryNumber } from '../components/ui';

export interface CoinsTabProps {
  status: EngineStatusSnapshot;
}

export function CoinsTab({ status }: CoinsTabProps) {
  const { metadata, activeWallet } = status;
  const spendable = formatScruple(activeWallet?.balanceGrains ?? '0', {
    unit: metadata.unit,
    minDecimals: metadata.unit === 'xsl' ? 2 : 0,
  });
  const zero = formatScruple(0n, {
    unit: metadata.unit,
    minDecimals: metadata.unit === 'xsl' ? 2 : 0,
  });

  return (
    <div className="space-y-3">
      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h2 className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
              UTXO Coin Control
            </h2>
          </div>
          <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
            0 outputs
          </span>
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
              <HiddenValue hidden={metadata.hideBalances} size="sm" stalks={3}>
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
              <HiddenValue hidden={metadata.hideBalances} size="sm" stalks={3}>
                <TelemetryNumber size="sm" value={zero} />
              </HiddenValue>
            </div>
          </div>
        </div>
      </Card>

      <Card className="space-y-2.5 py-6 text-center">
        <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border" style={{ backgroundColor: 'var(--accent-soft)', borderColor: 'var(--accent-border)', color: 'var(--accent)' }}>
          <Shield className="h-4 w-4" />
        </div>
        <h3 className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
          No Unspent Outputs Synced Yet
        </h3>
        <p className="mx-auto max-w-[260px] text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
          Phase 2 wires Scruple JSON-RPC UTXO scanning with manual coin selection and maturity tracking.
          Phase 4 adds <code className="font-mono">xsl2:</code> multisig descriptors.
        </p>
      </Card>
    </div>
  );
}
