import { ConnectionBarMinerBadge } from '@mill/mine-ui';
import type { MinerStatusSnapshot, NodeStatusSnapshot } from '../../engine/protocol';
import { StatusDot, type StatusTone } from './ui';

export interface ConnectionBarProps {
  node: NodeStatusSnapshot;
  miner?: MinerStatusSnapshot;
  onOpenSettings?: () => void;
}

function getNodeTone(node: NodeStatusSnapshot): StatusTone {
  switch (node.state) {
    case 'connected':
      return node.readOnly ? 'warning' : 'success';
    case 'connecting':
      return 'warning';
    case 'error':
      return node.errorCode === 'UNAUTHORIZED' ? 'warning' : 'danger';
    default:
      return 'neutral';
  }
}

export function ConnectionBar({ node, miner, onOpenSettings }: ConnectionBarProps) {
  const tone = getNodeTone(node);
  const statusLabel =
    node.state === 'connected' && node.blockHeight !== null
      ? `#${node.blockHeight.toLocaleString()}`
      : node.state === 'connecting'
        ? 'Syncing…'
        : node.errorCode === 'UNAUTHORIZED'
          ? 'Auth needed'
          : node.errorCode === 'NETWORK_MISMATCH'
            ? 'Wrong net'
            : 'Offline';

  const displayLabel = node.readOnly
    ? node.label.replace(/\s*\(read-only\)\s*$/i, '')
    : node.label;

  return (
    <footer
      className="relative z-20 flex items-center justify-between gap-2 border-t px-3.5 py-2 text-xs"
      style={{
        backgroundColor: 'var(--surface-card)',
        borderColor: 'var(--border-default)',
      }}
    >
      <button
        type="button"
        onClick={onOpenSettings}
        className="flex min-w-0 items-center gap-2 text-left cursor-pointer hover:opacity-90"
        title={
          node.readOnly
            ? `${displayLabel} (${node.url}) — Read-only bootstrap (balances & history only)`
            : `${displayLabel} (${node.url})`
        }
      >
        <StatusDot tone={tone} pulse={node.state === 'connecting'} label={displayLabel} />
        <span
          className="truncate font-medium"
          style={{ color: 'var(--text-secondary)' }}
        >
          {displayLabel}
        </span>
        {node.readOnly ? (
          <span
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] uppercase font-semibold"
            style={{
              backgroundColor: 'var(--warning-soft)',
              color: 'var(--warning-text)',
            }}
          >
            Read-Only
          </span>
        ) : (
          <span
            className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase"
            style={{
              backgroundColor: 'var(--surface-soft)',
              color: 'var(--text-subtle)',
            }}
          >
            {node.network}
          </span>
        )}
      </button>

      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-[11px] whitespace-nowrap" style={{ color: 'var(--text-subtle)' }}>
          {statusLabel}
        </span>
        {__MILL_MINING__ ? <ConnectionBarMinerBadge miner={miner} /> : null}
      </div>
    </footer>
  );
}
