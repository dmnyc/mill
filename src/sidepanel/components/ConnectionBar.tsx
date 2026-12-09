import { Cpu } from 'lucide-react';
import type { MinerStatusSnapshot, NodeStatusSnapshot } from '../../engine/protocol';
import { formatHashrate } from '../../lib/amount';
import { StatusDot, type StatusTone } from './ui';

export interface ConnectionBarProps {
  node: NodeStatusSnapshot;
  miner: MinerStatusSnapshot;
  onOpenSettings?: () => void;
}

function getNodeTone(state: NodeStatusSnapshot['state']): StatusTone {
  switch (state) {
    case 'connected':
      return 'success';
    case 'connecting':
      return 'warning';
    case 'error':
      return 'danger';
    default:
      return 'neutral';
  }
}

export function ConnectionBar({ node, miner, onOpenSettings }: ConnectionBarProps) {
  const tone = getNodeTone(node.state);
  const statusLabel =
    node.state === 'connected' && node.blockHeight !== null
      ? `#${node.blockHeight.toLocaleString()}`
      : node.state === 'connecting'
        ? 'Syncing…'
        : 'Offline (Phase 2 RPC)';

  const miningActive = miner.state === 'mining';

  return (
    <footer
      className="relative z-20 flex items-center justify-between gap-2 border-t px-3 py-2 text-[11px]"
      style={{
        backgroundColor: 'var(--surface-card)',
        borderColor: 'var(--border-default)',
      }}
    >
      <button
        type="button"
        onClick={onOpenSettings}
        className="flex min-w-0 items-center gap-2 text-left cursor-pointer hover:opacity-90"
        title={`${node.label} (${node.url})`}
      >
        <StatusDot tone={tone} pulse={node.state === 'connecting'} label={node.label} />
        <span
          className="truncate font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          {node.label}
        </span>
        <span
          className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
          style={{
            backgroundColor: 'var(--surface-soft)',
            color: 'var(--text-subtle)',
          }}
        >
          {node.network}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
          {statusLabel}
        </span>
        <span
          className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
          style={{
            backgroundColor: miningActive ? 'var(--accent-soft)' : 'var(--surface-soft)',
            borderColor: miningActive ? 'var(--accent-border)' : 'var(--border-default)',
            color: miningActive ? 'var(--telemetry-fg)' : 'var(--text-subtle)',
          }}
        >
          <Cpu className="h-3 w-3" />
          <span>{miningActive ? formatHashrate(miner.hashrateHps) : 'Idle'}</span>
        </span>
      </div>
    </footer>
  );
}
