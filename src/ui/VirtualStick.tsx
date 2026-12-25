import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { Match } from '../core/match';
import type { Control } from '../input/gate';

type Direction = 'back' | 'forward' | 'up' | 'down';

/** The 4 directions this drives, same Control set the lever (d-pad) buttons use. */
const directions: { control: Direction; angle: number }[] = [
  { control: 'forward', angle: 0 },
  { control: 'down', angle: 90 },
  { control: 'back', angle: 180 },
  { control: 'up', angle: 270 },
];

export const deadZone = 10; // px of drag before any direction engages, so a resting thumb stays neutral

/** Snaps a drag vector to the nearest of the 4 directions, or none inside the dead zone. Only
 * ever reports one direction at a time (no diagonals): this game's directions are mutually
 * exclusive poses (back/forward/up/down), not a combinable 8-way move set. Exported for its own
 * unit test — this is the one bit of real logic in an otherwise DOM-driven component. */
export function snap(dx: number, dy: number): Direction | null {
  const dist = Math.hypot(dx, dy);
  if (dist < deadZone) return null;
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  let best = directions[0]!;
  let bestDelta = 360;
  for (const d of directions) {
    const delta = Math.min(Math.abs(angle - d.angle), 360 - Math.abs(angle - d.angle));
    if (delta < bestDelta) {
      best = d;
      bestDelta = delta;
    }
  }
  return best.control;
}

export function VirtualStick({
  match,
  clock,
  paused,
  dim,
}: {
  match: Match;
  clock: { current: number };
  paused: { current: boolean };
  /** Directions to show as unavailable right now (e.g. up/down/forward during decide). */
  dim: readonly Control[];
}) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const active = useRef<Control | null>(null);
  const origin = useRef({ x: 0, y: 0 });

  const setKnob = (dx: number, dy: number) => {
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  const release = () => {
    if (active.current) match.release(active.current);
    active.current = null;
    setKnob(0, 0);
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    base.current?.setPointerCapture(e.pointerId);
    origin.current = { x: e.clientX, y: e.clientY };
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.buttons === 0 && e.pointerType !== 'touch') return;
    const rect = base.current!.getBoundingClientRect();
    const max = rect.width / 2;
    let dx = e.clientX - origin.current.x;
    let dy = e.clientY - origin.current.y;
    const dist = Math.hypot(dx, dy);
    if (dist > max) {
      dx = (dx / dist) * max;
      dy = (dy / dist) * max;
    }
    setKnob(dx, dy);
    const next = snap(dx, dy);
    if (next !== active.current) {
      if (active.current) match.release(active.current);
      if (next && !paused.current) match.press(next, clock.current);
      active.current = next;
    }
  };

  return (
    <div
      ref={base}
      className="stick-base"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
      role="group"
      aria-label="移動"
    >
      {directions.map((d) => (
        <span key={d.control} className={`stick-mark stick-mark-${d.control} ${dim.includes(d.control) ? 'dim' : ''}`}>
          {{ forward: '▶', down: '▼', back: '◀', up: '▲' }[d.control]}
        </span>
      ))}
      <div ref={knob} className="stick-knob" />
    </div>
  );
}
