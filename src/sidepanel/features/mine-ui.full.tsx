import { Cpu } from 'lucide-react';
import type { EngineStatusSnapshot, MinerStatusSnapshot } from '../../engine/protocol';
import { formatHashrate } from '../../lib/amount';
import { MineTab } from '../screens/MineTab';

export function MineTabView({
  status,
  onStatusChange,
}: {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
}) {
  return <MineTab status={status} onStatusChange={onStatusChange} />;
}

export function ConnectionBarMinerBadge({ miner }: { miner?: MinerStatusSnapshot }) {
  if (!miner) return null;
  const active = miner.state === 'mining';
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px]"
      style={{
        backgroundColor: active ? 'var(--accent-soft)' : 'var(--surface-soft)',
        borderColor: active ? 'var(--accent-border)' : 'var(--border-default)',
        color: active ? 'var(--telemetry-fg)' : 'var(--text-subtle)',
      }}
    >
      <Cpu className="h-3 w-3" />
      <span>{active ? formatHashrate(miner.hashrateHps) : 'Idle'}</span>
    </span>
  );
}
