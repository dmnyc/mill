import type { EngineStatusSnapshot, MinerStatusSnapshot } from '../../engine/protocol';

export function MineTabView(_props: {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
}) {
  return null;
}

export function ConnectionBarMinerBadge(_props: { miner?: MinerStatusSnapshot }) {
  return null;
}
