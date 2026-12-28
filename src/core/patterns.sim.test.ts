import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { adaptedHabit, advise, cellOf, judge, readRate, remember, soundAttempt, switchTargets, type Observed, type Verdict } from './judge';
import { verdictPoints } from './match';
import { dealHabits, mulberry32, pickSlot, slotsFor, type Rng } from './scheduler';
import { foreseenOption } from './testSupport';
import type { Level, OptionId } from './types';
import { scoutSlots } from './wakeup';

/** Wake-ups of a two-round match, without the neutral game between them. */
const wakeups = 22;

interface Turn {
  history: readonly Observed[];
  /** How many choices were made in this slot, and in the whole match. */
  inSlot: number;
  inMatch: number;
  rng: Rng;
}

/** Plays only the wake-ups of many matches, so that every fixed pattern can be tried. */
function play(level: Level, games: number, choose: (turn: Turn) => OptionId) {
  const rng = mulberry32(7);
  const decisions: { verdict: Verdict; informed: boolean; unmetForesight?: boolean }[] = [];
  for (let game = 0; game < games; game++) {
    const slots = slotsFor(sf6, 2);
    const habits = dealHabits(sf6, level, slots, rng);
    const scout = scoutSlots(sf6, level, slots, habits);
    const histories = Object.fromEntries(slots.map(({ id }) => [id, [scout[id]!]]));
    const shown: string[] = [];
    for (let inMatch = 0; inMatch < wakeups; inMatch++) {
      const { id } = pickSlot(slots, shown, rng);
      const history = histories[id]!;
      const option = choose({ history, inSlot: shown.filter((s) => s === id).length, inMatch, rng });
      shown.push(id);
      const habit = habits[id]!;
      const verdict = judge(sf6, level, history, habit, option);
      decisions.push({ verdict, informed: true, unmetForesight: soundAttempt(sf6, level, history, option, verdict) });
      histories[id] = remember(sf6, level, history, { option, observation: cellOf(sf6, habit, option).observation });
      habits[id] = adaptedHabit(sf6, level, habit, histories[id]!, rng);
    }
  }
  const score = decisions.reduce((sum, d) => sum + (verdictPoints[d.verdict] ?? 0), 0) / games;
  // How much leaving attempts out of the rate is worth.
  const lift = readRate(decisions)! - readRate(decisions.map((d) => ({ ...d, unmetForesight: false })))!;
  return { score, readRate: readRate(decisions)!, lift };
}

const byEvidence = (level: Level) => (turn: Turn) => {
  const advised = advise(sf6, level, turn.history);
  return advised[Math.floor(turn.rng() * advised.length)]!;
};
const byForesight = (level: Level) => (turn: Turn) => foreseenOption(level, turn.history) ?? byEvidence(level)(turn);

/** Every order of one to three options, repeated without looking at a reaction. */
function patternsOf(level: Level): OptionId[][] {
  const longer = (patterns: OptionId[][]) => patterns.flatMap((p) => level.optionIds.map((o) => [...p, o]));
  const one = longer([[]]);
  const two = longer(one);
  return [...one, ...two, ...longer(two)];
}

// Two or three seconds alone, longer on a busy machine.
describe.each(sf6.levels)('$id: reading beats any fixed pattern', { timeout: 60_000 }, (level) => {
  const evidence = play(level, 200, byEvidence(level));
  const foresight = play(level, 200, byForesight(level));

  test('no pattern played without looking comes near the player who follows the evidence', () => {
    const blind = patternsOf(level).flatMap((pattern) => [
      // In step within each slot, or over the whole match.
      { pattern, ...play(level, 30, ({ inSlot }) => pattern[inSlot % pattern.length]!) },
      { pattern, ...play(level, 30, ({ inMatch }) => pattern[inMatch % pattern.length]!) },
    ]);
    const top = (by: 'score' | 'readRate' | 'lift') => blind.reduce((best, b) => (b[by] > best[by] ? b : best));
    console.log(`[patterns] ${level.id}`, JSON.stringify({ evidence, foresight, score: top('score'), readRate: top('readRate'), lift: top('lift') }));
    expect(top('score').score, top('score').pattern.join()).toBeLessThan(evidence.score * 0.85);
    expect(top('readRate').readRate, top('readRate').pattern.join()).toBeLessThan(evidence.readRate - 0.25);
    expect(top('readRate').readRate).toBeLessThan(foresight.readRate - 0.2);
    // Leaving likely attempts out of the rate is no gift to a pattern.
    expect(top('lift').lift, top('lift').pattern.join()).toBeLessThan(0.03);
  });

  test('guessing at a switch after every win does not raise the read rate either', () => {
    const guess = play(level, 200, (turn) => {
      if (switchTargets(sf6, level, turn.history).length === 0) return byEvidence(level)(turn);
      const others = level.optionIds.filter((o) => o !== turn.history.at(-1)!.option);
      return others[Math.floor(turn.rng() * others.length)]!;
    });
    console.log(`[patterns] ${level.id} guessing`, JSON.stringify(guess));
    expect(guess.lift).toBeLessThan(0.03);
    expect(guess.readRate).toBeLessThan(foresight.readRate - 0.15);
    // The one who foresees with reason loses little by being wrong.
    expect(foresight.lift).toBeGreaterThanOrEqual(0);
  });

  test('foreseeing switches when they are likely scores above waiting for evidence', () => {
    const often = level.id === 'advanced' || level.id === 'expert';
    expect(foresight.score).toBeGreaterThan(evidence.score * (often ? 1.03 : 1));
  });
});
