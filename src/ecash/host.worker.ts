/// <reference lib="webworker" />
/**
 * Dedicated Worker that runs the eCash wallet host, so STARK proving never blocks the
 * extension's background context. Spawned by the Chrome offscreen document or, on
 * Firefox, directly by the background page.
 */
import sdkWasmUrl from '@scruple/sdk/wasm?url';
import { EcashHostCore } from './host-core';
import type { WireMessage, WireTransport } from './wire';

declare const self: DedicatedWorkerGlobalScope;

const transport: WireTransport = {
  post: (message) => self.postMessage(message),
  onMessage: (listener) => {
    self.addEventListener('message', (event: MessageEvent<WireMessage>) => listener(event.data));
  },
};

new EcashHostCore({ wasmSource: sdkWasmUrl }).attach(transport);
