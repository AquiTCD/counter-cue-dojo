import { bestOptions, isRead, readRate } from './judge';
import type { Decision, Match } from './match';
import type { OptionId } from './types';

/** Below this neutral success rate a match does not count as a record. */
export const neutralFloor = 0.7;

export interface SlotSummary {
  slotId: string;
  /** Every habit the slot went through, oldest first. */
  habitIds: string[];
  best: OptionId[];
  decisions: Decision[];
  /** Appearance number of the first read, foreseen or not, or null if it never happened. */
  firstRead: number | null;
}

export interface Summary {
  readRate: number | null;
  neutralRate: number | null;
  voided: boolean;
  /** Lost too many exchanges to automatic interruptions to be a record. */
  interruptedTooOften: boolean;
  official: boolean;
  /** Switches foreseen and beaten. */
  foresights: number;
  score: number;
  slots: SlotSummary[];
}

export function summarize(match: Match): Summary {
  const tasks = match.neutralHits + match.neutralMisses;
  const neutralRate = tasks === 0 ? null : match.neutralHits / tasks;
  return {
    readRate: readRate(match.decisions),
    neutralRate,
    voided: match.voided,
    interruptedTooOften: match.interruptedTooOften,
    official: !match.voided && !match.interruptedTooOften && neutralRate !== null && neutralRate >= neutralFloor,
    foresights: match.decisions.filter((d) => d.verdict === 'foresee').length,
    score: match.score,
    slots: match.slots.map((slot) => {
      const habitId = match.habits[slot.id]!;
      const decisions = match.decisions.filter((d) => d.slotId === slot.id);
      return {
        slotId: slot.id,
        habitIds: [...decisions.map((d) => d.habitId), habitId].filter((id, i, all) => id !== all[i - 1]),
        best: bestOptions(match.pack, match.level, habitId),
        decisions,
        firstRead: decisions.find((d) => isRead(d.verdict))?.appearance ?? null,
      };
    }),
  };
}
