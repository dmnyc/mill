import type { MinerMode, MinerStatusSnapshot } from './protocol';

export interface MinerFeatureController {
  getSnapshot(): MinerStatusSnapshot;
  configure(payload: { mode?: MinerMode; threads?: number }): MinerStatusSnapshot;
}

function getDefaultMaxThreads(): number {
  const hc = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4;
  return Math.max(1, Math.min(32, Number.isFinite(hc) && hc > 0 ? hc : 4));
}

function isSharedArrayBufferAvailable(): boolean {
  return typeof SharedArrayBuffer !== 'undefined' && Boolean(globalThis.crossOriginIsolated);
}

export function createMinerFeature(version: string): MinerFeatureController {
  const maxThreads = getDefaultMaxThreads();
  let mode: MinerMode = 'pool';
  let threads = Math.max(1, Math.floor(maxThreads / 2));

  function getSnapshot(): MinerStatusSnapshot {
    return {
      state: 'idle',
      mode,
      threads,
      maxThreads,
      hashrateHps: 0,
      acceptedShares: 0,
      rejectedShares: 0,
      sharedArrayBufferAvailable: isSharedArrayBufferAvailable(),
      userAgent: `mill/${version}`,
      wasmReady: false,
    };
  }

  function configure(payload: { mode?: MinerMode; threads?: number }): MinerStatusSnapshot {
    if (payload.mode) {
      mode = payload.mode;
    }
    if (typeof payload.threads === 'number' && Number.isFinite(payload.threads)) {
      threads = Math.max(1, Math.min(maxThreads, Math.round(payload.threads)));
    }
    return getSnapshot();
  }

  return {
    getSnapshot,
    configure,
  };
}
