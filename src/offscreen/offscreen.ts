import { MillEngine } from '../engine/engine-core';
import {
  MILL_ENGINE_PORT,
  type PortEnvelope,
  type PortErrorEnvelope,
  type PortEventEnvelope,
  type PortRequestEnvelope,
  type PortResponseEnvelope,
} from '../engine/protocol';
import { getRuntime } from '../lib/ext';

const engine = new MillEngine();
const activePorts = new Set<chrome.runtime.Port>();

function serializeError(err: unknown): { code: string; message: string } {
  if (err && typeof err === 'object') {
    const record = err as { code?: unknown; message?: unknown };
    return {
      code: typeof record.code === 'string' ? record.code : 'ENGINE_ERROR',
      message: typeof record.message === 'string' ? record.message : 'Unexpected engine error',
    };
  }
  return {
    code: 'ENGINE_ERROR',
    message: typeof err === 'string' ? err : 'Unexpected engine error',
  };
}

function attachPort(port: chrome.runtime.Port): void {
  if (port.name !== MILL_ENGINE_PORT) return;
  activePorts.add(port);

  port.onMessage.addListener((raw: unknown) => {
    const envelope = raw as PortEnvelope | undefined;
    if (!envelope || envelope.kind !== 'request') return;

    const req = envelope as PortRequestEnvelope;
    void engine
      .handle(req.request)
      .then((data) => {
        const response: PortResponseEnvelope = {
          kind: 'response',
          id: req.id,
          ok: true,
          data,
        };
        port.postMessage(response);
      })
      .catch((err: unknown) => {
        const errorResponse: PortErrorEnvelope = {
          kind: 'response',
          id: req.id,
          ok: false,
          error: serializeError(err),
        };
        port.postMessage(errorResponse);
      });
  });

  port.onDisconnect.addListener(() => {
    activePorts.delete(port);
  });
}

engine.subscribe((event) => {
  const payload: PortEventEnvelope = { kind: 'event', event };
  for (const port of activePorts) {
    try {
      port.postMessage(payload);
    } catch {
      activePorts.delete(port);
    }
  }
});

function connectToBackground(): void {
  const runtime = getRuntime();
  if (!runtime?.connect) return;

  try {
    const port = runtime.connect({ name: MILL_ENGINE_PORT });
    attachPort(port);
    port.onDisconnect.addListener(() => {
      // Re-establish point-to-point channel if the MV3 service worker restarts.
      globalThis.setTimeout(() => {
        if (activePorts.size === 0) {
          connectToBackground();
        }
      }, 250);
    });
  } catch {
    globalThis.setTimeout(() => {
      if (activePorts.size === 0) {
        connectToBackground();
      }
    }, 500);
  }
}

async function bootstrap(): Promise<void> {
  await engine.init();
  const runtime = getRuntime();
  runtime?.onConnect.addListener((port) => {
    if (port.name === MILL_ENGINE_PORT) {
      attachPort(port);
    }
  });
  connectToBackground();
}

void bootstrap();
