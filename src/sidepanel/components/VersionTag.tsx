import { useCallback, useEffect, useRef, useState } from 'react';
import { getExtensionTarget } from '../../lib/ext';
import { formatMillVersion } from '../../lib/version';
import { useToast } from './Toast';

const MILL_VERSION = typeof __MILL_VERSION__ !== 'undefined' ? __MILL_VERSION__ : '0.1.0';

/** Pause after the panel opens before fading in, how long it holds, and the shorter grace after hover or a copy. */
const DELAY_MS = 700;
const VISIBLE_MS = 5_000;
const LINGER_MS = 2_000;
/** Matches the opacity transition on .mill-version-tag. */
const FADE_OUT_MS = 600;

/**
 * Small version tag for the intro and lock screens. It shows briefly, then fades
 * out on its own. Hovering or focusing it holds it up; clicking copies the
 * version, build ID and build target (public build info only) for bug reports.
 */
export function VersionTag() {
  const { pushToast } = useToast();
  const [phase, setPhase] = useState<'waiting' | 'shown' | 'leaving' | 'gone'>('waiting');
  const timerRef = useRef<number | null>(null);
  const label = `Mill v${MILL_VERSION}`;
  const copyText = `${formatMillVersion(MILL_VERSION)} (${getExtensionTarget()})`;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleFade = useCallback(
    (ms: number) => {
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setPhase('leaving');
      }, ms);
    },
    [clearTimer],
  );

  // Wait out the panel's entrance and the mono font load (a late font swap
  // changes the tag's width and makes it jump sideways), then fade in.
  useEffect(() => {
    let canceled = false;
    const delay = new Promise((resolve) => window.setTimeout(resolve, DELAY_MS));
    const fonts = document.fonts?.load('10.5px "JetBrains Mono Variable"').catch(() => undefined);
    void Promise.all([delay, fonts]).then(() => {
      if (canceled) return;
      setPhase('shown');
      scheduleFade(VISIBLE_MS);
    });
    return () => {
      canceled = true;
      clearTimer();
    };
  }, [scheduleFade, clearTimer]);

  // Backstop: transitionend can be skipped (e.g. the panel is hidden mid-fade).
  useEffect(() => {
    if (phase !== 'leaving') return;
    const id = window.setTimeout(() => setPhase('gone'), FADE_OUT_MS + 200);
    return () => window.clearTimeout(id);
  }, [phase]);

  const hold = useCallback(() => {
    clearTimer();
    setPhase((p) => (p === 'leaving' ? 'shown' : p));
  }, [clearTimer]);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(copyText);
      pushToast('Version copied to clipboard', 'success');
    } catch {
      pushToast('Could not copy the version', 'danger');
    }
    scheduleFade(LINGER_MS);
  }

  if (phase === 'waiting' || phase === 'gone') return null;

  return (
    <button
      type="button"
      className="mill-version-tag absolute left-1/2 top-3 z-20"
      data-leaving={phase === 'leaving' ? 'true' : undefined}
      title={`${copyText}. Click to copy.`}
      aria-label={`${label}. Copy version`}
      onClick={() => void handleCopy()}
      onPointerEnter={hold}
      onPointerLeave={() => scheduleFade(LINGER_MS)}
      onFocus={hold}
      onBlur={() => scheduleFade(LINGER_MS)}
      onTransitionEnd={(e) => {
        if (e.propertyName === 'opacity' && phase === 'leaving') setPhase('gone');
      }}
    >
      {label}
    </button>
  );
}
