/**
 * Mill NIP-07 / NIP-44 / NIP-04 content script bridge.
 *
 * Self-contained (zero runtime imports) so both Chrome MV3 and Firefox MV3
 * can load it cleanly at `document_start`.
 */
(() => {
  // Never inject or bridge window.nostr inside subframes (iframes).
  if (window !== window.top) {
    return;
  }
  if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') {
    return;
  }

  const CHANNEL = 'mill-nostr';
  const ALLOWED_METHODS = new Set([
    'getPublicKey',
    'getRelays',
    'signEvent',
    'nip44.encrypt',
    'nip44.decrypt',
    'nip04.encrypt',
    'nip04.decrypt',
  ]);

  // Firefox exposes the promise-based `browser` namespace, whose
  // runtime.sendMessage rejects a callback as its second argument. Chrome
  // exposes only `chrome`, which takes the callback.
  const promiseRuntime = (globalThis as { browser?: { runtime?: typeof chrome.runtime } }).browser
    ?.runtime;
  const extRuntime =
    promiseRuntime ??
    (globalThis as { chrome?: { runtime?: typeof chrome.runtime } }).chrome?.runtime;

  if (!extRuntime) return;

  // Inject the MAIN-world window.nostr provider script from web_accessible_resources.
  try {
    const script = document.createElement('script');
    script.src = extRuntime.getURL('nostr-page.js');
    script.async = false;
    script.onload = () => script.remove();
    script.onerror = () => script.remove();
    (document.head || document.documentElement)?.appendChild(script);
  } catch {
    // Ignore injection errors on restricted documents.
  }

  function sendToBackground(payload: unknown): Promise<{
    ok: boolean;
    result?: unknown;
    error?: string;
  }> {
    type BackgroundResponse = { ok: boolean; result?: unknown; error?: string };
    const toResponse = (response: unknown): BackgroundResponse =>
      response && typeof response === 'object' && 'ok' in response
        ? (response as BackgroundResponse)
        : { ok: false, error: 'Empty response from Mill background' };

    return new Promise((resolve) => {
      try {
        if (promiseRuntime) {
          (promiseRuntime.sendMessage(payload) as Promise<unknown>).then(
            (response) => resolve(toResponse(response)),
            (err: unknown) =>
              resolve({
                ok: false,
                error: err instanceof Error ? err.message : 'Extension request failed',
              }),
          );
          return;
        }
        extRuntime!.sendMessage(payload, (response: unknown) => {
          const lastErr = extRuntime!.lastError;
          if (lastErr) {
            resolve({ ok: false, error: lastErr.message || 'Extension background unavailable' });
            return;
          }
          resolve(toResponse(response));
        });
      } catch (err) {
        resolve({
          ok: false,
          error: err instanceof Error ? err.message : 'Failed to message Mill extension',
        });
      }
    });
  }

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data as
      | {
          channel?: string;
          direction?: string;
          id?: string;
          method?: string;
          params?: Record<string, unknown>;
        }
      | undefined;

    if (!data || data.channel !== CHANNEL || data.direction !== 'page-to-ext') return;
    if (typeof data.id !== 'string' || typeof data.method !== 'string') return;

    if (!ALLOWED_METHODS.has(data.method)) {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'ext-to-page',
          id: data.id,
          ok: false,
          error: `Unsupported window.nostr method: ${data.method}`,
        },
        window.location.origin,
      );
      return;
    }

    void sendToBackground({
      channel: 'mill-nostr-bg',
      id: data.id,
      method: data.method,
      params: data.params ?? {},
    }).then((response) => {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'ext-to-page',
          id: data.id,
          ok: response.ok,
          result: response.result,
          error: response.error,
        },
        window.location.origin,
      );
    });
  });
})();
