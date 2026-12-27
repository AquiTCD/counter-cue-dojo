import { useSyncExternalStore } from 'react';
import type { Control } from '../input/gate';
import type { AttackControl, ButtonLayout, ButtonPosition } from '../storage';

const moveKeys: Record<string, Control> = { w: 'up', a: 'back', s: 'down', d: 'forward' };
export const moveCaps: Partial<Record<Control, string>> = { up: 'W', back: 'A', down: 'S', forward: 'D' };

/** Keys follow screen position, so rearranging the pad rearranges the keyboard with it. */
const positionKeys: Record<ButtonPosition, string> = { tl: 'u', tr: 'i', bl: 'j', br: 'k' };

const attackKeys = (layout: ButtonLayout) =>
  (Object.entries(layout) as [ButtonPosition, AttackControl][]).map(
    ([position, control]) => [positionKeys[position], control] as const,
  );

export const keyMap = (layout: ButtonLayout): Record<string, Control> => ({
  ...moveKeys,
  ...Object.fromEntries(attackKeys(layout)),
});

export const attackCaps = (layout: ButtonLayout): Record<AttackControl, string> =>
  Object.fromEntries(attackKeys(layout).map(([key, control]) => [control, key.toUpperCase()])) as Record<
    AttackControl,
    string
  >;

// Key names show on a device with a mouse, and on any device once a key has actually been used.
const finePointer = '(hover: hover) and (pointer: fine)';
let keyUsed = false;
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (keyUsed || !(e.key.toLowerCase() in moveKeys || Object.values(positionKeys).includes(e.key.toLowerCase()))) return;
    keyUsed = true;
    listeners.forEach((listener) => listener());
  });
}

let pointerList: MediaQueryList | undefined;
/** One live list for the page: every pad button asks on every frame. */
const finePointerList = () => (pointerList ??= window.matchMedia(finePointer));

function subscribe(listener: () => void) {
  const list = finePointerList();
  listeners.add(listener);
  // A paused screen does not redraw, so a mouse plugged in then has to be announced.
  list.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    list.removeEventListener('change', listener);
  };
}

const showKeys = () => keyUsed || finePointerList().matches;

export const useShowKeys = (): boolean => useSyncExternalStore(subscribe, showKeys);
