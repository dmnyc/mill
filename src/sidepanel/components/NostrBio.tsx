import { ChevronDown, ChevronUp } from 'lucide-react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { NostrIdentitySummary, NostrProfileMetadata } from '../../engine/protocol';
import {
  extractMentionedPubkeys,
  formatProfileMentionLabel,
  parseNostrBio,
} from '../../nostr/bio';
import { walletClient } from '../wallet-client';

const COLLAPSED_LINES = 4;

// Session-scoped cache of resolved kind:0 profiles (null = looked up, not found)
const resolvedProfileCache = new Map<string, NostrProfileMetadata | null>();

export interface NostrBioProps {
  about: string;
  /** Local vault identities for instant offline mention resolution. */
  identities?: NostrIdentitySummary[];
  /** Extra relay hints (e.g. active identity's relays) for kind:0 mention lookups. */
  relayHints?: string[];
  /** Enable collapsible toggle for long bios (default true). */
  collapsible?: boolean;
  /** Optional line clamp class when `collapsible` is false (e.g. compact preview). */
  compactClampClass?: string;
}

export function NostrBio({
  about,
  identities = [],
  relayHints = [],
  collapsible = true,
  compactClampClass,
}: NostrBioProps) {
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const [resolvedVersion, setResolvedVersion] = useState(0);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const tokens = useMemo(() => parseNostrBio(about), [about]);
  const { pubkeys: mentionedPubkeys, relayHints: entityRelayHints } = useMemo(
    () => extractMentionedPubkeys(tokens),
    [tokens],
  );

  const localProfileMap = useMemo(() => {
    const map = new Map<string, NostrProfileMetadata>();
    for (const id of identities) {
      const pub = id.pubkey.toLowerCase();
      if (id.profile) {
        map.set(pub, id.profile);
      } else if (id.name) {
        map.set(pub, { displayName: id.name });
      }
    }
    return map;
  }, [identities]);

  const mentionKey = mentionedPubkeys.join(',');
  const relayHintKey = useMemo(
    () => Array.from(new Set([...relayHints, ...entityRelayHints])).sort().join(','),
    [relayHints, entityRelayHints],
  );

  // Reset collapse state when switching to a different bio text.
  useEffect(() => {
    setExpanded(false);
  }, [about]);

  // Resolve any uncached mentioned pubkeys in a single batched relay lookup.
  useEffect(() => {
    if (mentionedPubkeys.length === 0) return;

    const missing = mentionedPubkeys.filter(
      (pub) => !localProfileMap.has(pub) && !resolvedProfileCache.has(pub),
    );
    if (missing.length === 0) return;

    let cancelled = false;
    const hints = relayHintKey ? relayHintKey.split(',').filter(Boolean) : [];

    void walletClient
      .lookupNostrProfiles({ pubkeys: missing, relayHints: hints })
      .then((res) => {
        if (cancelled) return;
        for (const pub of missing) {
          resolvedProfileCache.set(pub, res.profiles[pub] ?? null);
        }
        setResolvedVersion((v) => v + 1);
      })
      .catch(() => {
        // Leave graceful shortened @npub1... fallback in place on network error.
      });

    return () => {
      cancelled = true;
    };
  }, [mentionKey, relayHintKey, localProfileMap, mentionedPubkeys]);

  const isClamped = collapsible && !expanded;

  // Measure whether the bio overflows 4 line boxes so short bios never show a toggle.
  useLayoutEffect(() => {
    if (!collapsible) {
      setIsOverflowing(false);
      return;
    }
    const el = contentRef.current;
    if (!el) return;

    const measure = () => {
      if (!expanded) {
        setIsOverflowing(el.scrollHeight > el.clientHeight + 1);
      } else {
        const computedLineHeight = Number.parseFloat(window.getComputedStyle(el).lineHeight);
        const lineHeight = Number.isFinite(computedLineHeight) ? computedLineHeight : 18;
        setIsOverflowing(el.scrollHeight > Math.ceil(lineHeight * COLLAPSED_LINES) + 2);
      }
    };
    measure();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [collapsible, expanded, about, resolvedVersion]);

  function resolveMentionProfile(pubkeyHex: string | null): NostrProfileMetadata | null {
    if (!pubkeyHex) return null;
    const local = localProfileMap.get(pubkeyHex);
    if (local) return local;
    return resolvedProfileCache.get(pubkeyHex) ?? null;
  }

  return (
    <div className="space-y-1">
      <div
        ref={contentRef}
        className={[
          'text-[11px] leading-[18px] whitespace-pre-line break-words [overflow-wrap:anywhere] select-text cursor-text',
          isClamped ? 'mill-bio-clamped' : '',
          !collapsible && compactClampClass ? compactClampClass : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{
          color: 'var(--text-secondary)',
        }}
      >
        {tokens.map((token, index) => {
          if (token.type === 'text') {
            return <Fragment key={index}>{token.value}</Fragment>;
          }

          if (token.type === 'url') {
            return (
              <a
                key={index}
                href={token.href}
                target="_blank"
                rel="noopener noreferrer"
                title={token.href}
                className="font-medium underline-offset-2 hover:underline"
                style={{ color: 'var(--accent-strong)' }}
              >
                {token.display}
              </a>
            );
          }

          if (token.type === 'nostr') {
            const profile = resolveMentionProfile(token.pubkeyHex);
            const label = formatProfileMentionLabel(profile, token.fallbackLabel);
            const tooltip = profile?.nip05
              ? `${label} (${profile.nip05})`
              : `${label} · ${token.entity}`;
            return (
              <a
                key={index}
                href={token.href}
                target="_blank"
                rel="noopener noreferrer"
                title={tooltip}
                className="inline-flex max-w-full items-center rounded-[var(--radius-chip)] px-1 py-px align-baseline font-medium underline-offset-2 hover:underline"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-strong)',
                }}
              >
                <span className="truncate">{label}</span>
              </a>
            );
          }

          return (
            <span
              key={index}
              className="font-medium"
              style={{ color: 'var(--telemetry-fg)' }}
            >
              {token.raw}
            </span>
          );
        })}
      </div>

      {collapsible && isOverflowing ? (
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium cursor-pointer transition-opacity hover:opacity-100 opacity-85"
          style={{ color: 'var(--accent-strong)' }}
        >
          <span>{expanded ? 'Show less' : 'Show more'}</span>
          {expanded ? (
            <ChevronUp className="h-3 w-3 shrink-0" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0" />
          )}
        </button>
      ) : null}
    </div>
  );
}
