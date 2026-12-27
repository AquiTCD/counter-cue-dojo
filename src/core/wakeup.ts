import type { Control } from '../input/gate';
import { cellOf, type Observed } from './judge';
import type { Level, OptionId, Pack, Slot } from './types';

/** A press this soon after a scout briefing opens is one carried over from the menu, so it must not skip it. */
export const briefingHoldMs = 400;

/** What each control chooses against a foe getting up. */
export const optionFor: Partial<Record<Control, OptionId>> = {
  light: 'meaty',
  heavy: 'delayed',
  throw: 'throw',
  back: 'shimmy',
};

/** The opening briefing: how the habit dealt to each slot answers one probe. */
export function scoutSlots(
  pack: Pack,
  level: Level,
  slots: readonly Slot[],
  habits: Readonly<Record<string, string>>,
): Record<string, Observed> {
  const option: OptionId = level.optionIds.includes('meaty') ? 'meaty' : level.optionIds[0]!;
  return Object.fromEntries(
    slots.map(({ id }) => {
      const habit = habits[id]!;
      return [id, { option, observation: cellOf(pack, habit, option).observation, scouted: true, habit }];
    }),
  );
}
