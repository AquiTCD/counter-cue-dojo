import { expect, test } from 'vitest';
import { defaultButtonLayout } from '../storage';
import { attackCaps, keyMap } from './keyboard';

test('U I J K sit where the four attack buttons sit, and WASD moves', () => {
  expect(keyMap(defaultButtonLayout)).toEqual({
    w: 'up', a: 'back', s: 'down', d: 'forward',
    u: 'light', i: 'heavy', j: 'throw', k: 'offense',
  });
});

test('the keys follow a rearranged pad', () => {
  const layout = { tl: 'offense', tr: 'throw', bl: 'heavy', br: 'light' } as const;
  expect(keyMap(layout)).toMatchObject({ u: 'offense', i: 'throw', j: 'heavy', k: 'light' });
  expect(attackCaps(layout)).toEqual({ offense: 'U', throw: 'I', heavy: 'J', light: 'K' });
});
