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

  const extRuntime =
    (globalThis as { browser?: { runtime?: typeof chrome.runtime } }).browser?.runtime ??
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
    return new Promise((resolve) => {
      try {
        const maybePromise: unknown = extRuntime!.sendMessage(payload, (response: unknown) => {
          const lastErr = extRuntime!.lastError;
          if (lastErr) {
            resolve({ ok: false, error: lastErr.message || 'Extension background unavailable' });
            return;
          }
          if (response && typeof response === 'object' && 'ok' in response) {
            resolve(response as { ok: boolean; result?: unknown; error?: string });
          } else {
            resolve({ ok: false, error: 'Empty response from Mill background' });
          }
        });
        if (maybePromise && typeof (maybePromise as { then?: unknown }).then === 'function') {
          (maybePromise as Promise<unknown>)
            .then((response) => {
              if (response && typeof response === 'object' && 'ok' in response) {
                resolve(response as { ok: boolean; result?: unknown; error?: string });
              }
            })
            .catch((err: unknown) => {
              resolve({
                ok: false,
                error: err instanceof Error ? err.message : 'Extension request failed',
              });
            });
        }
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
