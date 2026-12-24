import { bestOptions, readRate } from './judge';
import type { Decision, Match } from './match';
import type { OptionId } from './types';

/** Below this neutral success rate a match does not count as a record. */
export const neutralFloor = 0.7;

export interface SlotSummary {
  slotId: string;
  habitId: string;
  best: OptionId[];
  decisions: Decision[];
  /** Appearance number of the first read, or null if it never happened. */
  firstRead: number | null;
}

export interface Summary {
  readRate: number | null;
  neutralRate: number | null;
  official: boolean;
  slots: SlotSummary[];
}

export function summarize(match: Match): Summary {
  const tasks = match.neutralHits + match.neutralMisses;
  const neutralRate = tasks === 0 ? null : match.neutralHits / tasks;
  return {
    readRate: readRate(match.decisions),
    neutralRate,
    official: neutralRate !== null && neutralRate >= neutralFloor,
    slots: match.slots.map((slot) => {
      const habitId = match.habits[slot.id]!;
      const decisions = match.decisions.filter((d) => d.slotId === slot.id);
      return {
        slotId: slot.id,
        habitId,
        best: bestOptions(match.pack, match.level, habitId),
        decisions,
        firstRead: decisions.find((d) => d.verdict === 'read')?.appearance ?? null,
      };
    }),
  };
}
