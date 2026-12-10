(() => {
  if (window !== window.top) return;
  if (window.__millNostrInstalled) return;
  Object.defineProperty(window, '__millNostrInstalled', {
    value: true,
    enumerable: false,
    configurable: false,
  });

  const CHANNEL = 'mill-nostr';
  const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
  const pending = new Map();
  let seq = 0;

  function makeId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `mill-${crypto.randomUUID()}`;
    }
    seq += 1;
    return `mill-${Date.now()}-${seq}-${Math.random().toString(36).slice(2, 10)}`;
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.channel !== CHANNEL || data.direction !== 'ext-to-page') return;
    const entry = pending.get(data.id);
    if (!entry) return;
    pending.delete(data.id);
    clearTimeout(entry.timer);
    if (data.ok) {
      entry.resolve(data.result);
    } else {
      entry.reject(new Error(data.error || 'Mill Nostr request rejected'));
    }
  });

  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = makeId();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error('Mill Nostr request timed out'));
      }, REQUEST_TIMEOUT_MS);

      pending.set(id, { resolve, reject, timer });

      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'page-to-ext',
          id,
          method,
          params: params || {},
        },
        window.location.origin,
      );
    });
  }

  const provider = Object.freeze({
    getPublicKey() {
      return call('getPublicKey');
    },
    getRelays() {
      return call('getRelays');
    },
    signEvent(event) {
      return call('signEvent', { event });
    },
    nip44: Object.freeze({
      encrypt(pubkey, plaintext) {
        return call('nip44.encrypt', { peerPubkey: pubkey, text: plaintext });
      },
      decrypt(pubkey, ciphertext) {
        return call('nip44.decrypt', { peerPubkey: pubkey, text: ciphertext });
      },
    }),
    nip04: Object.freeze({
      encrypt(pubkey, plaintext) {
        return call('nip04.encrypt', { peerPubkey: pubkey, text: plaintext });
      },
      decrypt(pubkey, ciphertext) {
        return call('nip04.decrypt', { peerPubkey: pubkey, text: ciphertext });
      },
    }),
  });

  try {
    Object.defineProperty(window, '__millNostr', {
      value: provider,
      enumerable: false,
      configurable: false,
    });
  } catch {
    // Ignore if page locked down window properties.
  }

  if (typeof window.nostr === 'undefined') {
    try {
      Object.defineProperty(window, 'nostr', {
        value: provider,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    } catch {
      try {
        window.nostr = provider;
      } catch {
        // Ignore if page froze window.nostr.
      }
    }
  }
})();
