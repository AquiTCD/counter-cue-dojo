import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { Match, timing, type MatchConfig } from './match';
import { answerTask, makeTask } from './neutral';

const config: MatchConfig = { levelId: 'intro', rounds: 2, tempo: 'slow', seed: 42 };

/** Advances in 10ms steps until the predicate holds. */
function until(match: Match, from: number, done: () => boolean): number {
  let now = from;
  while (!done()) {
    now += 10;
    match.tick(now);
    if (now > 1_000_000) throw new Error('match stalled');
  }
  return now;
}

describe('match flow', () => {
  test('runs every round and ends', () => {
    const match = new Match(sf6, config, 0);
    until(match, 0, () => match.phase === 'matchResult');
    expect(match.round).toBe(2);
    expect(match.decisions.length).toBeGreaterThan(4);
    expect(match.decisions.every((d) => d.verdict === 'timeout')).toBe(true);
  });

  test('same seed and inputs give the same match', () => {
    const play = () => {
      const match = new Match(sf6, config, 0);
      until(match, 0, () => match.phase === 'matchResult');
      return match.decisions.map((d) => `${d.slotId}:${d.habitId}:${d.sinceLastMs}`);
    };
    expect(play()).toEqual(play());
  });

  test('presses during the cut-in and held buttons choose nothing', () => {
    const match = new Match(sf6, config, 0);
    let now = until(match, 0, () => match.phase === 'cutIn');
    match.press('throw', now);
    now = until(match, now, () => match.phase === 'decide');
    match.press('throw', now);
    expect(match.phase).toBe('decide');
    match.release('throw');
    match.press('throw', now);
    expect(match.lastDecision()?.option).toBe('throw');
  });

  test('choices open no sooner than 700ms after the last neutral task', () => {
    for (let seed = 0; seed < 100; seed++) {
      const match = new Match(sf6, { ...config, seed }, 0);
      let taskAt = -Infinity;
      let now = until(match, 0, () => {
        if (match.task) taskAt = match.task.shownAt;
        return match.phase === 'cutIn';
      });
      now = until(match, now, () => match.phase === 'decide');
      expect(now - taskAt).toBeGreaterThanOrEqual(timing.afterTask);
    }
  });

  test('a late strike is delayed only where the level has it', () => {
    for (const [levelId, expected] of [['intro', 'meaty'], ['middle', 'delayed']] as const) {
      const match = new Match(sf6, { ...config, levelId }, 0);
      const now = until(match, 0, () => match.phase === 'decide');
      match.press('light', now + timing.delayedFrom);
      expect(match.lastDecision()?.option).toBe(expected);
    }
  });

  test('a paused interrupt is dropped without being recorded', () => {
    const match = new Match(sf6, config, 0);
    let now = until(match, 0, () => match.phase === 'decide');
    match.interrupt(now);
    expect(match.decisions).toHaveLength(0);
    now = until(match, now, () => match.phase === 'decide');
    match.press('light', now);
    expect(match.lastDecision()?.appearance).toBe(1);
  });
});

describe('neutral tasks', () => {
  const task = (kind: 'jump' | 'rush' | 'whiff') => ({ ...makeTask(0, () => 0), kind });

  test('anti-air needs down held', () => {
    expect(answerTask(task('jump'), 'heavy', true)).toBe('hit');
    expect(answerTask(task('jump'), 'heavy', false)).toBe('miss');
  });

  test('whiff punish needs a step back first', () => {
    const whiff = task('whiff');
    expect(answerTask(whiff, 'back', false)).toBeNull();
    expect(answerTask(whiff, 'heavy', false)).toBe('hit');
    expect(answerTask(task('whiff'), 'heavy', false)).toBe('miss');
  });

  test('rush is stopped with light', () => {
    expect(answerTask(task('rush'), 'light', false)).toBe('hit');
  });
});
