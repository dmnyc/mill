import type { WireMessage, WireTransport } from './wire';

/** Spawn the eCash host Worker and expose it as a wire transport. */
export function spawnEcashHostWorker(): { transport: WireTransport; terminate: () => void } {
  const worker = new Worker(new URL('./host.worker.ts', import.meta.url), { type: 'module' });
  const closeListeners = new Set<() => void>();
  let terminated = false;
  const terminate = () => {
    if (terminated) return;
    terminated = true;
    worker.terminate();
    for (const l of closeListeners) l();
  };
  worker.addEventListener('error', terminate);
  return {
    transport: {
      post: (message: WireMessage) => worker.postMessage(message),
      onMessage: (listener) => {
        worker.addEventListener('message', (event: MessageEvent<WireMessage>) => listener(event.data));
      },
      onClose: (listener) => {
        closeListeners.add(listener);
      },
    },
    terminate,
  };
}
