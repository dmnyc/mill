(() => {
  if (window !== window.top) return;
  if (window.__millScrupleInstalled) return;
  Object.defineProperty(window, '__millScrupleInstalled', {
    value: true,
    enumerable: false,
    configurable: false,
  });

  const CHANNEL = 'mill-scruple';
  const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
  const pending = new Map();
  const listeners = new Map();
  let seq = 0;

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `mill-xsl-${crypto.randomUUID()}`;
    }
    seq += 1;
    return `mill-xsl-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 10)}`;
  }

  function emit(event, payload) {
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of set) {
      try {
        cb(payload);
      } catch {
        // Isolate page listener errors.
      }
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.direction !== 'ext-to-page') return;

    if (typeof data.pushEvent === 'string') {
      emit(data.pushEvent, data.payload);
      return;
    }

    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    clearTimeout(entry.timer);
    if (data.ok) {
      entry.resolve(data.result);
    } else {
      entry.reject(new Error(data.error || 'Mill Scruple request rejected'));
    }
  });

  function normalizeParams(value, depth = 0) {
    if (depth > 8) return value;
    if (typeof value === 'bigint') return value.toString();
    if (Array.isArray(value)) {
      return value.map((item) => normalizeParams(item, depth + 1));
    }
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) {
        out[k] = normalizeParams(v, depth + 1);
      }
      return out;
    }
    return value;
  }

  function request({ method, params = {} } = {}) {
    return new Promise((resolve, reject) => {
      if (typeof method !== 'string' || !method) {
        reject(new Error('Invalid window.scruple request method'));
        return;
      }
      let safeParams;
      try {
        safeParams = normalizeParams(params);
      } catch (err) {
        reject(err instanceof Error ? err : new Error('Invalid window.scruple request parameters'));
        return;
      }
      const id = makeId();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Mill Scruple request timed out'));
      }, REQUEST_TIMEOUT_MS);

      pending.set(id, { resolve, reject, timer });

      try {
        window.postMessage(
          {
            channel: CHANNEL,
            direction: 'page-to-ext',
            id,
            method,
            params: safeParams,
          },
          window.location.origin,
        );
      } catch (err) {
        pending.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('Failed to post window.scruple request'));
      }
    });
  }

  const provider = Object.freeze({
    isScruple: true,
    isMill: true,
    version: '0.1.0',
    request,
    connect() {
      return request({ method: 'scruple_connect' });
    },
    getAddress() {
      return request({ method: 'scruple_getAddress' });
    },
    getPublicKey() {
      return request({ method: 'scruple_getPublicKey' });
    },
    getNetwork() {
      return request({ method: 'scruple_getNetwork' });
    },
    getNodeInfo() {
      return request({ method: 'scruple_getNodeInfo' });
    },
    signMessage(message) {
      return request({ method: 'scruple_signMessage', params: { message } });
    },
    sendTransaction(txParams) {
      if (typeof txParams === 'string') {
        return request({ method: 'scruple_sendTransaction', params: { uri: txParams } });
      }
      if (!txParams || typeof txParams !== 'object') {
        return Promise.reject(new Error('sendTransaction requires a transaction object or scruple: URI'));
      }
      const normalized = { ...txParams };
      if (typeof normalized.amountGrains === 'bigint') {
        normalized.amountGrains = normalized.amountGrains.toString();
      }
      return request({ method: 'scruple_sendTransaction', params: normalized });
    },
    on(event, cb) {
      if (typeof event !== 'string' || typeof cb !== 'function') return;
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
    },
    off(event, cb) {
      listeners.get(event)?.delete(cb);
    },
  });

  try {
    Object.defineProperty(window, '__millScruple', {
      value: provider,
      enumerable: false,
      configurable: false,
    });
  } catch {
    // Ignore if page locked down window properties.
  }

  if (typeof window.scruple === 'undefined') {
    try {
      Object.defineProperty(window, 'scruple', {
        value: provider,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } catch {
      try {
        window.scruple = provider;
      } catch {
        // Ignore if page froze window.scruple.
      }
    }
  }

  window.dispatchEvent(new CustomEvent('scruple#initialized'));
})();
