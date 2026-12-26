/**
 * In-process eCash host for Node and tests: same wire protocol, no Worker.
 * Imports the SDK lazily so callers that never touch eCash don't load it.
 */
import type { EcashHostConnection, EcashHostConnector } from './host-client';
import type { EcashHostCoreOptions } from './host-core';
import { createMemoryTransportPair } from './wire';

export function createInProcessEcashHostConnector(
  options: EcashHostCoreOptions = {},
): EcashHostConnector {
  return async (): Promise<EcashHostConnection> => {
    const { EcashHostCore } = await import('./host-core');
    const [engineSide, hostSide] = createMemoryTransportPair();
    const host = new EcashHostCore(options);
    const hostChannel = host.attach(hostSide);
    return {
      transport: engineSide,
      dispose: () => {
        void host.handle('closeAll', undefined);
        hostChannel.close();
      },
    };
  };
}
