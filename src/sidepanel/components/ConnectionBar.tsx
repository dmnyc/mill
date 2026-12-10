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

function getConciseStatusLabel(node: NodeStatusSnapshot): string {
  if (node.state === 'connecting') return 'Syncing';
  if (node.errorCode === 'UNAUTHORIZED') return 'Auth';
  if (node.errorCode === 'NETWORK_MISMATCH') return 'Wrong net';
  if (node.state !== 'connected') return 'Offline';
  if (node.readOnly) return 'Explorer';
  if (node.blockHeight !== null) return `#${node.blockHeight.toLocaleString()}`;
  return 'Online';
}

/**
 * Slim clickable node status pill for the translucent app header.
 * Shows a status dot + concise node state (block height, Explorer, Syncing, Offline)
 * and opens Settings on click. In full builds, neatly integrates active mining telemetry.
 */
export function NodeStatusPill({ node, miner, onOpenSettings }: ConnectionBarProps) {
  const tone = getNodeTone(node);
  const label = getConciseStatusLabel(node);
  const displayLabel = node.readOnly
    ? node.label.replace(/\s*\(read-only\)\s*$/i, '')
    : node.label;
  const heightSuffix =
    node.state === 'connected' && node.blockHeight !== null
      ? ` · #${node.blockHeight.toLocaleString()}`
      : '';
  const tooltip = node.readOnly
    ? `${displayLabel}${heightSuffix} (${node.url}): Read-only Explorer bootstrap`
    : `${displayLabel}${heightSuffix} (${node.url}) · ${node.network}`;

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <button
        type="button"
        onClick={onOpenSettings}
        disabled={!onOpenSettings}
        title={tooltip}
        aria-label={`Node status: ${label}. Open node settings`}
        className="mill-pill-btn inline-flex h-6 min-w-0 max-w-[132px] items-center gap-1.5 rounded-full border px-2 font-mono text-[11px] font-medium leading-none cursor-pointer disabled:cursor-default"
      >
        <StatusDot tone={tone} pulse={node.state === 'connecting'} label={displayLabel} />
        <span className="truncate">{label}</span>
      </button>
      {__MILL_MINING__ ? <ConnectionBarMinerBadge miner={miner} /> : null}
    </div>
  );
}

/**
 * Compatibility alias retained for DesignBoard or external callers.
 */
export function ConnectionBar(props: ConnectionBarProps) {
  return <NodeStatusPill {...props} />;
}
