import type { ShimmyPrompt } from '../core/match';
import type { Control } from '../input/gate';
import type { PadFace } from './AttackPad';

/** Joins the state classes that apply. */
export const classes = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');

interface ExchangeState {
  /** The choice is open: the buttons carry the names of the options. */
  deciding: boolean;
  /** The level has the delayed strike, which takes over the heavy button. */
  hasDelayed: boolean;
  /** The punish to enter, once a shimmy has drawn a whiff. */
  shimmyPrompt: ShimmyPrompt | null;
  /** Buttons to point out. Never one that answers an open choice: reading must not become a reflex. */
  hint?: (control: Control) => boolean;
  /** The chase button's own state; the drill has no chase. */
  chase?: { state: string | false; sub: string };
}

const optionless: readonly Control[] = ['up', 'down', 'forward', 'offense'];

/** What each button shows during an exchange, and in neutral when nothing is being decided. */
export function exchangeFaces({
  deciding,
  hasDelayed,
  shimmyPrompt,
  hint = () => false,
  chase = { state: false, sub: 'CHASE' },
}: ExchangeState): Record<Control, PadFace> {
  const punish = (control: Control) => shimmyPrompt?.requiredControl === control;
  const dim = (control: Control) =>
    deciding
      ? optionless.includes(control) || (control === 'heavy' && !hasDelayed)
      : shimmyPrompt !== null && !punish(control);
  const face = (control: Control, isOption: boolean, label: string, sub?: string): PadFace => ({
    label,
    sub: punish(control) ? '確反！' : sub,
    extra: classes(
      isOption && 'small-label',
      (hint(control) || punish(control)) && 'hint',
      punish(control) && 'glow',
      control === 'offense' && chase.state,
      dim(control) && 'dim',
    ),
  });
  const delaying = deciding && hasDelayed;
  return {
    back: face('back', deciding, deciding ? 'シミー' : '◀', deciding ? 'SHIMMY' : undefined),
    forward: face('forward', false, '▶'),
    up: face('up', false, '▲'),
    down: face('down', false, '▼'),
    heavy: face('heavy', delaying, delaying ? '遅らせ' : '強', delaying ? 'DELAY' : 'HP'),
    throw: face('throw', deciding, deciding ? '投げ' : '投', deciding ? 'THROW' : 'TH'),
    light: face(
      'light',
      deciding,
      deciding ? (hasDelayed ? '重ね' : '打撃') : '弱',
      deciding ? (hasDelayed ? 'MEATY' : 'STRIKE') : 'LP',
    ),
    offense: face('offense', false, '追', chase.sub),
  };
}
