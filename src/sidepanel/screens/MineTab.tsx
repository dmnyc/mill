import { Cpu, Layers, Play } from 'lucide-react';
import type { EngineStatusSnapshot, MinerMode } from '../../engine/protocol';
import { formatHashrate } from '../../lib/amount';
import { useToast } from '../components/Toast';
import { Button, Card, StatusDot, TelemetryNumber } from '../components/ui';
import { walletClient } from '../wallet-client';

export interface MineTabProps {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
}

export function MineTab({ status, onStatusChange }: MineTabProps) {
  const { pushToast } = useToast();
  const { miner, metadata } = status;
  if (!miner) return null;
  const activePool =
    metadata.poolProfiles.find((p) => p.id === metadata.activePoolId) ?? metadata.poolProfiles[0];

  async function updateMode(mode: MinerMode) {
    try {
      await walletClient.configureMiner({ mode });
      const refreshed = await walletClient.getStatus();
      onStatusChange(refreshed);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update miner mode', 'danger');
    }
  }

  async function updateThreads(threads: number) {
    try {
      await walletClient.configureMiner({ threads });
      const refreshed = await walletClient.getStatus();
      onStatusChange(refreshed);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Failed to update thread count', 'danger');
    }
  }

  return (
    <div className="space-y-3">
      <Card className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <div>
              <h2 className="text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
                RandomX CPU Miner
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Light cache · SIMD128 · <code className="font-mono">{miner.userAgent}</code>
              </p>
            </div>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-mono"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-secondary)',
            }}
          >
            <StatusDot tone="neutral" />
            <span>{miner.state.toUpperCase()}</span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div
            className="rounded-xl border p-2.5"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            <p className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>
              Hashrate
            </p>
            <div className="mt-1">
              <TelemetryNumber size="md" value={formatHashrate(miner.hashrateHps)} />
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
              Accepted
            </p>
            <div className="mt-1">
              <TelemetryNumber size="md" value={String(miner.acceptedShares)} />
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
              Rejected
            </p>
            <div className="mt-1">
              <TelemetryNumber size="md" value={String(miner.rejectedShares)} />
            </div>
          </div>
        </div>

        <Button
          fullWidth
          size="lg"
          variant="primary"
          disabled
          title="RandomX WASM engine lands in Phase 3"
        >
          <Play className="h-3.5 w-3.5" />
          <span>Start Mining (Phase 3 WASM)</span>
        </Button>
      </Card>

      <Card className="space-y-3.5">
        <div className="space-y-1.5">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Mining Mode
          </span>
          <div
            className="grid grid-cols-2 gap-1 rounded-xl border p-1"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
            }}
          >
            {(
              [
                { id: 'pool', label: 'Pool (scruple-pool-v1)' },
                { id: 'solo', label: 'Solo (Node RPC)' },
              ] as const
            ).map((opt) => {
              const active = miner.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => void updateMode(opt.id)}
                  className="h-8 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                    color: active ? 'var(--text-strong)' : 'var(--text-subtle)',
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span style={{ color: 'var(--text-secondary)' }}>Worker Threads</span>
            <TelemetryNumber size="sm" value={`${miner.threads} / ${miner.maxThreads}`} />
          </div>
          <input
            type="range"
            min={1}
            max={miner.maxThreads}
            value={miner.threads}
            onChange={(e) => void updateThreads(Number(e.target.value))}
            className="w-full cursor-pointer accent-[var(--accent)]"
            aria-label="Worker thread count"
          />
        </div>

        <div
          className="rounded-xl border p-2.5 space-y-1.5 text-[11px]"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <Layers className="h-3.5 w-3.5" />
              <span>SharedArrayBuffer</span>
            </span>
            <span
              className="font-mono text-[10px] font-semibold"
              style={{
                color: miner.sharedArrayBufferAvailable
                  ? 'var(--success-text)'
                  : 'var(--warning-text)',
              }}
            >
              {miner.sharedArrayBufferAvailable ? 'COOP/COEP Ready' : 'Fallback Mode'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span style={{ color: 'var(--text-subtle)' }}>Active Target</span>
            <span className="font-mono truncate max-w-[180px]" style={{ color: 'var(--text-secondary)' }}>
              {miner.mode === 'pool' ? activePool?.url ?? 'Unconfigured' : status.node.url}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
