import { useEffect, useRef, useState } from 'react';
import type { ButtonLayout } from '../storage';
import type { PadInput } from './AttackPad';
import type { JuiceBurst } from './feedback';
import { StageJuice, type JuiceStageProps } from './juice';
import { keyMap } from './keyboard';

const portraitQuery = '(orientation: portrait)';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

/** The longest step one frame may take, so a stalled tab does not jump ahead. */
const maxFrameMs = 100;

/** Read once per screen: switching it mid-match would jump the picture. */
export function useReducedMotion(): boolean {
  const [reduced] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  return reduced;
}

/** Always the function from the latest render, for listeners that outlive one. */
function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

/** Calls `onFrame` with the time since the last frame. `run` names one run: a new value starts the timing over. */
export function useGameLoop(onFrame: (delta: number) => void, run: unknown, active = true): void {
  const latest = useLatest(onFrame);
  useEffect(() => {
    if (!active) return;
    let last: number | null = null;
    const loop = (stamp: number) => {
      const delta = last === null ? 0 : Math.min(stamp - last, maxFrameMs);
      last = stamp;
      latest.current(delta);
      frame = requestAnimationFrame(loop);
    };
    let frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [latest, run, active]);
}

/** Sends the keyboard to the same place as the pad. */
export function usePadKeys(layout: ButtonLayout, input: Pick<PadInput, 'onPress' | 'onRelease'>, active = true): void {
  const latest = useLatest({ layout, input });
  useEffect(() => {
    if (!active) return;
    const controlOf = (e: KeyboardEvent) => keyMap(latest.current.layout)[e.key.toLowerCase()];
    const onKeyDown = (e: KeyboardEvent) => {
      const control = controlOf(e);
      if (control && !e.repeat) latest.current.input.onPress(control);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const control = controlOf(e);
      if (control) latest.current.input.onRelease(control);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [latest, active]);
}

/** Calls `onInterrupt` when play cannot go on: the page is hidden or loses focus, or the device is (or starts) upright. */
export function useInterruption(onInterrupt: () => void, run: unknown, active = true): void {
  const latest = useLatest(onInterrupt);
  useEffect(() => {
    if (!active) return;
    const portrait = window.matchMedia(portraitQuery);
    const onHidden = () => document.hidden && latest.current();
    const onPortrait = () => portrait.matches && latest.current();
    const onBlur = () => latest.current();
    onPortrait();
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('blur', onBlur);
    portrait.addEventListener('change', onPortrait);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('blur', onBlur);
      portrait.removeEventListener('change', onPortrait);
    };
  }, [latest, run, active]);
}

/** One screen's `StageJuice`, timed by its clock. */
export function useStageJuice(clock: { readonly current: number }): {
  addJuice: (burst: JuiceBurst) => void;
  decayJuice: (delta: number) => void;
  resetJuice: () => void;
  /** The time to draw the poses at. */
  visualNow: () => number;
  stageProps: (impact: number) => JuiceStageProps;
} {
  const reducedMotion = useReducedMotion();
  const [juice] = useState(() => new StageJuice(reducedMotion));
  return {
    addJuice: (burst) => juice.add(burst, clock.current),
    decayJuice: (delta) => juice.decay(delta),
    resetJuice: () => juice.reset(),
    visualNow: () => juice.visualNow(clock.current),
    stageProps: (impact) => juice.stageProps(clock.current, impact),
  };
}
