import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import type { Match } from '../core/match';
import type { Control } from '../input/gate';

type Direction = 'back' | 'forward' | 'up' | 'down';

/** The 4 cardinal directions for the stick ring marks. */
const directions: { control: Direction; angle: number }[] = [
  { control: 'forward', angle: 0 },
  { control: 'down', angle: 90 },
  { control: 'back', angle: 180 },
  { control: 'up', angle: 270 },
];

/** 8 equal 45° sectors so diagonal crouch (`down+back`, `down+forward`) works smoothly on touch. */
const sectors: { angle: number; controls: Direction[] }[] = [
  { angle: 0, controls: ['forward'] },
  { angle: 45, controls: ['down', 'forward'] },
  { angle: 90, controls: ['down'] },
  { angle: 135, controls: ['down', 'back'] },
  { angle: 180, controls: ['back'] },
  { angle: 225, controls: ['up', 'back'] },
  { angle: 270, controls: ['up'] },
  { angle: 315, controls: ['up', 'forward'] },
];

export const deadZone = 10; // px of drag before any direction engages, so a resting thumb stays neutral

/** Snaps a drag vector to one of 8 sectors (4 cardinals + 4 diagonals), or [] inside the dead zone.
 *  Exported for its own unit test — this is the one bit of real logic in an otherwise DOM-driven
 *  component. */
export function snap(dx: number, dy: number): Direction[] {
  const dist = Math.hypot(dx, dy);
  if (dist < deadZone) return [];
  const angle = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
  let best = sectors[0]!;
  let bestDelta = 360;
  for (const s of sectors) {
    const delta = Math.min(Math.abs(angle - s.angle), 360 - Math.abs(angle - s.angle));
    if (delta < bestDelta) {
      best = s;
      bestDelta = delta;
    }
  }
  return [...best.controls];
}

export function VirtualStick({
  match,
  clock,
  paused,
  dim,
}: {
  match: Pick<Match, 'gate' | 'press' | 'release'>;
  clock: { current: number };
  paused: { current: boolean };
  /** Directions to show as unavailable right now (e.g. up/down/forward during decide). */
  dim: readonly Control[];
}) {
  const base = useRef<HTMLDivElement>(null);
  const knob = useRef<HTMLDivElement>(null);
  const active = useRef<Set<Direction>>(new Set());
  const origin = useRef({ x: 0, y: 0 });

  const setKnob = (dx: number, dy: number) => {
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  const release = () => {
    for (const d of active.current) match.release(d);
    active.current.clear();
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
    const next = new Set(snap(dx, dy));
    for (const d of active.current) {
      if (!next.has(d)) {
        match.release(d);
        active.current.delete(d);
      }
    }
    for (const d of next) {
      if (!active.current.has(d)) {
        if (!paused.current) match.press(d, clock.current);
        active.current.add(d);
      }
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
