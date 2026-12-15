import { useEffect, useRef } from 'react';
import type { EntropySource } from '../lib/dice-entropy';
import { ScrupleSign } from '../sidepanel/components/ScrupleSign';
import { MillMark } from '../sidepanel/components/MillLogo';

/**
 * A CSS 3D die or coin that turns to show the result the user just entered. It has no
 * randomness of its own and can only show the value it is given: the tumble is a fixed
 * number of extra turns, so nothing on screen ever suggests the app chose the result.
 *
 * `count` is how many results have been entered; each new one adds turns so the shape
 * keeps tumbling forward instead of snapping back.
 */
export function RollStage({
  source,
  value,
  count,
}: {
  source: EntropySource;
  value: number | null;
  count: number;
}) {
  return (
    <div className="mill-roll-stage" aria-hidden="true">
      {source === 'dice' ? <Die value={value} count={count} /> : <Coin value={value} count={count} />}
    </div>
  );
}

/** Rotation that brings each face to the front. Opposite faces sum to 7. */
const FACE_ROTATION: Record<number, [number, number]> = {
  1: [0, 0],
  2: [0, -90],
  3: [-90, 0],
  4: [90, 0],
  5: [0, 90],
  6: [0, 180],
};

/** Which pips are filled on a 3×3 grid, row by row. */
const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
};

const FACE_PLACEMENT: Record<number, string> = {
  1: 'rotateY(0deg)',
  2: 'rotateY(90deg)',
  3: 'rotateX(90deg)',
  4: 'rotateX(-90deg)',
  5: 'rotateY(-90deg)',
  6: 'rotateY(180deg)',
};

function Die({ value, count }: { value: number | null; count: number }) {
  const [x, y] = value ? FACE_ROTATION[value]! : [0, 0];
  // Whole extra turns per roll (two on one axis, one on the other) leave the landing
  // face unchanged but make each entry tumble forward.
  const spinX = value ? count * 360 * 2 : 0;
  const spinY = value ? count * 360 : 0;
  return (
    <div className="mill-die-scene">
      <div
        className="mill-die"
        // The outer tilt keeps the landed face toward the viewer while showing two sides.
        style={{ transform: `rotateX(-16deg) rotateY(22deg) rotateX(${x + spinX}deg) rotateY(${y + spinY}deg)` }}
      >
        {[1, 2, 3, 4, 5, 6].map((face) => (
          <div key={face} className="mill-die-face" style={{ transform: `${FACE_PLACEMENT[face]} translateZ(var(--die-half))` }}>
            {Array.from({ length: 9 }, (_, i) => (
              <span key={i} className={PIPS[face]!.includes(i) ? 'mill-die-pip' : undefined} />
            ))}
          </div>
        ))}
      </div>
      <div className="mill-roll-shadow" />
    </div>
  );
}

/** Layers stacked through the coin's thickness; together they read as a solid, reeded edge. */
const COIN_EDGE_LAYERS = 14;
const COIN_THICKNESS = 12;

/** Bead ring inside the rim: evenly spaced round dots, leaving room at the bottom for the mint mark. */
const RIM_BEADS = 48;
const RIM_RADIUS = 59;
const RIM_GAP = 1; // beads left out on each side of the bottom one
const RIM_DOTS = Array.from({ length: RIM_BEADS }, (_, i) => i).flatMap((i) => {
  const fromBottom = Math.abs(i - RIM_BEADS / 2);
  if (fromBottom <= RIM_GAP) return [];
  const angle = (2 * Math.PI * i) / RIM_BEADS;
  return [{ cx: 75 + RIM_RADIUS * Math.sin(angle), cy: 75 - RIM_RADIUS * Math.cos(angle) }];
});

/** Beaded ring with the Mill sprout set into it as a mint mark, drawn in a 150-unit face. */
function CoinRim() {
  return (
    <>
      <svg className="mill-coin-beads" viewBox="0 0 150 150" aria-hidden="true" focusable="false">
        {RIM_DOTS.map(({ cx, cy }) => (
          <circle key={`${cx.toFixed(2)}-${cy.toFixed(2)}`} cx={cx} cy={cy} r={1.7} />
        ))}
      </svg>
      <svg className="mill-coin-mint" viewBox="0 0 150 150" aria-hidden="true" focusable="false">
        <MillMark className="" role="presentation" aria-label={undefined} x={66} y={114.9} width={18} height={22.1} />
      </svg>
    </>
  );
}

function Coin({ value, count }: { value: number | null; count: number }) {
  // Heads (℈ SCRUPLE) faces front at 0°, tails (1 ONE XSL) at 180°; three extra flips per toss.
  const face = value === 0 ? 180 : 0;
  const flips = value === null ? 0 : count * 360 * 3;
  const tossRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);

  // Toss up and settle on every new result. Web Animations, not a remount, so the coin
  // element persists and its flip transition actually runs.
  useEffect(() => {
    if (value === null || count === 0) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timing = { duration: 900, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' };
    tossRef.current?.animate(
      [
        { transform: 'translateY(0)' },
        { transform: 'translateY(-64px)', offset: 0.38 },
        { transform: 'translateY(0)', offset: 0.72 },
        { transform: 'translateY(-7px)', offset: 0.86 },
        { transform: 'translateY(0)' },
      ],
      timing,
    );
    shadowRef.current?.animate(
      [
        { transform: 'translateX(-50%) scale(1)', opacity: 1 },
        { transform: 'translateX(-50%) scale(0.55)', opacity: 0.45, offset: 0.38 },
        { transform: 'translateX(-50%) scale(1)', opacity: 1, offset: 0.72 },
        { transform: 'translateX(-50%) scale(0.9)', opacity: 0.9, offset: 0.86 },
        { transform: 'translateX(-50%) scale(1)', opacity: 1 },
      ],
      timing,
    );
  }, [count, value]);

  const half = COIN_THICKNESS / 2;
  return (
    <div className="mill-die-scene">
      <div ref={tossRef}>
        <div
          className="mill-coin"
          style={{ transform: `rotateX(18deg) rotateY(${face + flips}deg)` }}
        >
          {Array.from({ length: COIN_EDGE_LAYERS }, (_, i) => {
            const z = -half + 1 + (i * (COIN_THICKNESS - 2)) / (COIN_EDGE_LAYERS - 1);
            return <div key={i} className="mill-coin-edge" style={{ transform: `translateZ(${z}px)` }} />;
          })}
          <div className="mill-coin-face" style={{ transform: `translateZ(${half}px)` }}>
            <CoinRim />
            <div className="mill-coin-relief">
              <span className="mill-coin-emblem">
                <ScrupleSign className="mill-coin-symbol" />
              </span>
              <span>Scruple</span>
            </div>
          </div>
          <div
            className="mill-coin-face"
            style={{ transform: `rotateY(180deg) translateZ(${half}px)` }}
          >
            <CoinRim />
            <div className="mill-coin-relief">
              <span className="mill-coin-emblem">
                <span className="mill-coin-numeral">1</span>
              </span>
              <span>One XSL</span>
            </div>
          </div>
        </div>
      </div>
      <div ref={shadowRef} className="mill-roll-shadow" />
    </div>
  );
}
