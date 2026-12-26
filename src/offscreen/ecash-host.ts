/**
 * Chrome offscreen document that hosts the eCash wallet Worker.
 *
 * Chrome MV3 service workers cannot spawn Workers, so the background opens this
 * document (reason: WORKERS) and the document relays messages between a runtime port
 * and the Worker. When the background goes away the port disconnects, and the
 * document shuts the Worker down and closes itself so no wallet state outlives it.
 */
import { ECASH_HOST_PORT } from '../ecash/host-port';
import { spawnEcashHostWorker } from '../ecash/worker-transport';
import type { WireMessage } from '../ecash/wire';

const port = chrome.runtime.connect({ name: ECASH_HOST_PORT });
const { transport, terminate } = spawnEcashHostWorker();

transport.onMessage((message) => {
  try {
    port.postMessage(message);
  } catch {
    shutdown();
  }
});
transport.onClose?.(() => shutdown());
port.onMessage.addListener((message: WireMessage) => transport.post(message));
port.onDisconnect.addListener(() => shutdown());

let closed = false;
function shutdown(): void {
  if (closed) return;
  closed = true;
  terminate();
  try {
    port.disconnect();
  } catch {
    // Already disconnected.
  }
  window.close();
}
