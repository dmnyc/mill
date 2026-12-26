/**
 * Starts the eCash wallet host for the current browser.
 *
 * - Chrome: open an offscreen document (reason WORKERS) that spawns the host Worker,
 *   then talk to it over a runtime port the document connects back on.
 * - Firefox: the background page spawns the host Worker directly.
 */
import type { EcashHostConnection, EcashHostConnector } from '../ecash/host-client';
import { ECASH_HOST_PORT, ECASH_OFFSCREEN_PATH } from '../ecash/host-port';
import type { WireMessage, WireTransport } from '../ecash/wire';
import { spawnEcashHostWorker } from '../ecash/worker-transport';
import { getExtensionUrl, getRuntime } from '../lib/ext';

const CONNECT_TIMEOUT_MS = 15_000;

let waitingForPort: ((port: chrome.runtime.Port) => void) | null = null;

/**
 * Route an incoming runtime port to the launcher. Returns true when the port was the
 * eCash host's (accepted or rejected), false when it belongs to someone else.
 */
export function handleEcashHostPort(port: chrome.runtime.Port): boolean {
  if (port.name !== ECASH_HOST_PORT) return false;
  const runtime = getRuntime();
  const expectedUrl = getExtensionUrl(ECASH_OFFSCREEN_PATH);
  const sender = port.sender;
  const fromOffscreen =
    !!sender &&
    !sender.tab &&
    (!runtime?.id || sender.id === runtime.id) &&
    typeof sender.url === 'string' &&
    sender.url.split(/[?#]/)[0] === expectedUrl;
  if (!fromOffscreen || !waitingForPort) {
    port.disconnect();
    return true;
  }
  const resolve = waitingForPort;
  waitingForPort = null;
  resolve(port);
  return true;
}

function portTransport(port: chrome.runtime.Port): WireTransport {
  return {
    post: (message: WireMessage) => port.postMessage(message),
    onMessage: (listener) => port.onMessage.addListener((m: WireMessage) => listener(m)),
    onClose: (listener) => port.onDisconnect.addListener(() => listener()),
  };
}

async function hasOffscreenDocument(): Promise<boolean> {
  const runtime = chrome.runtime as typeof chrome.runtime & {
    getContexts?: (filter: { contextTypes: string[]; documentUrls: string[] }) => Promise<unknown[]>;
  };
  if (!runtime.getContexts) return false;
  const contexts = await runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [getExtensionUrl(ECASH_OFFSCREEN_PATH)],
  });
  return contexts.length > 0;
}

async function closeOffscreenDocument(): Promise<void> {
  try {
    if (await hasOffscreenDocument()) await chrome.offscreen.closeDocument();
  } catch {
    // Already closed.
  }
}

async function connectChromeOffscreen(): Promise<EcashHostConnection> {
  // A stale document from a previous background instance holds no usable state.
  await closeOffscreenDocument();
  const portPromise = new Promise<chrome.runtime.Port>((resolve, reject) => {
    const timer = setTimeout(() => {
      waitingForPort = null;
      reject(new Error('eCash host did not start'));
    }, CONNECT_TIMEOUT_MS);
    waitingForPort = (port) => {
      clearTimeout(timer);
      resolve(port);
    };
  });
  await chrome.offscreen.createDocument({
    url: ECASH_OFFSCREEN_PATH,
    reasons: [chrome.offscreen.Reason.WORKERS],
    justification: 'Runs eCash zero-knowledge proofs in a Worker so the wallet stays responsive.',
  });
  const port = await portPromise;
  return {
    transport: portTransport(port),
    dispose: async () => {
      try {
        port.disconnect();
      } catch {
        // Already gone.
      }
      await closeOffscreenDocument();
    },
  };
}

async function connectFirefoxWorker(): Promise<EcashHostConnection> {
  const { transport, terminate } = spawnEcashHostWorker();
  return { transport, dispose: terminate };
}

export const browserEcashHostConnector: EcashHostConnector = () =>
  __MILL_TARGET__ === 'firefox' ? connectFirefoxWorker() : connectChromeOffscreen();
