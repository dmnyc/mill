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
  if (!miner || miner.state !== 'mining') return null;
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] leading-none"
      style={{
        backgroundColor: 'var(--accent-soft)',
        borderColor: 'var(--accent-border)',
        color: 'var(--telemetry-fg)',
      }}
      title={`Mining · ${formatHashrate(miner.hashrateHps)}`}
    >
      <Cpu className="h-2.5 w-2.5" />
      <span>{formatHashrate(miner.hashrateHps)}</span>
    </span>
  );
}
