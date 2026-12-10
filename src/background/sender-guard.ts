export interface NostrMessageSenderLike {
  frameId?: number;
  origin?: string;
  url?: string;
  tab?: {
    id?: number;
    windowId?: number;
    url?: string;
  };
}

function parseHttpOrigin(rawUrl: string | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Validate that an incoming `mill-nostr-bg` content-script message originates
 * from a top-level http/https document (frameId === 0) whose frame origin
 * matches its tab origin. Rejects iframes, sandboxed frames, and non-HTTP(S) schemes.
 */
export function validateNostrMessageSender(
  sender: NostrMessageSenderLike,
): { ok: true; origin: string } | { ok: false; error: string } {
  if (typeof sender.frameId === 'number' && sender.frameId !== 0) {
    return {
      ok: false,
      error: 'Mill Nostr requests are only allowed from the top-level page frame',
    };
  }

  const originFromHeader =
    typeof sender.origin === 'string' && /^https?:\/\//i.test(sender.origin)
      ? parseHttpOrigin(sender.origin)
      : null;
  const originFromUrl = parseHttpOrigin(sender.url);
  const originFromTab = parseHttpOrigin(sender.tab?.url);

  const origin = originFromHeader ?? originFromUrl ?? originFromTab;
  if (!origin) {
    return {
      ok: false,
      error: 'Mill Nostr requests are only allowed on http/https origins',
    };
  }

  if (originFromUrl && originFromTab && originFromUrl !== originFromTab) {
    return {
      ok: false,
      error: 'Mill Nostr request origin does not match the active tab origin',
    };
  }

  return { ok: true, origin };
}
