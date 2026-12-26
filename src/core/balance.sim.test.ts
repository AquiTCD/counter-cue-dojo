import { describe, expect, test } from 'vitest';
import { Match, timing, type MatchConfig } from './match';
import type { TaskKind } from './neutral';
import type { OptionId, Grade } from './types';
import { sf6 } from '../packs/sf6';
import { summarize } from './summary';
import { mulberry32, type Rng, type Tempo } from './scheduler';

/**
 * Self-play telemetry, not a hand-wavy "feels fine": drives real Match instances with a scripted
 * bot whose reaction delay and decision strategy are explicit, numeric, and documented, then
 * reports the resulting neutralRate/readRate per level so a difficulty change is judged against
 * real data instead of a guess (game-craft's "target, not vibe").
 *
 * Two bot skill profiles:
 *  - reasonable: a trained-but-not-perfect player. Reaction delay after a wind-up starts is drawn
 *    from a normal distribution (mean 220ms, sd 50ms, floored at 120ms — faster than raw simple
 *    visual reaction time, on the premise that a wind-up is an anticipated, familiar shape rather
 *    than a cold stimulus).
 *  - casual: mean 340ms, sd 90ms, floored at 180ms — someone who hasn't trained the read yet.
 * Both use the same "remembers what worked" offense strategy: default to the safe 'meaty' option
 * until a slot has at least one recorded outcome, then re-use whichever option scored best so far
 * for that slot (ties broken toward the option tried least, to keep exploring).
 */

interface ReactionProfile {
  meanMs: number;
  sdMs: number;
  floorMs: number;
  /** How often the tell is read wrong and the wrong button comes out (0-1). taskLimits (1.2-2s)
   *  is generous enough that raw reaction speed alone almost never causes a miss on its own — the
   *  actual skill this minigame tests is converting the tell to the right button, not speed. */
  wrongButtonRate: number;
}

const reasonable: ReactionProfile = { meanMs: 220, sdMs: 50, floorMs: 120, wrongButtonRate: 0.02 };
const casual: ReactionProfile = { meanMs: 340, sdMs: 90, floorMs: 180, wrongButtonRate: 0.3 };

function gaussian(rng: Rng): number {
  // Box-Muller; rng() is uniform (0,1).
  const u = Math.max(rng(), 1e-9);
  const v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function reactionDelay(rng: Rng, profile: ReactionProfile): number {
  return Math.max(profile.floorMs, profile.meanMs + gaussian(rng) * profile.sdMs);
}

const gradeScore: Record<Grade, number> = { big: 2, gain: 1, none: 0, loss: -1 };

function runBot(
  levelId: string,
  tempo: Tempo,
  seed: number,
  profile: ReactionProfile,
): { neutralHits: number; neutralMisses: number; readRate: number | null; neutralRate: number | null } {
  const config: MatchConfig = { levelId, rounds: 2, tempo, seed };
  const match = new Match(sf6, config, 0);
  const botRng = mulberry32(seed ^ 0x9e3779b9);

  let now = 0;
  const step = 20;
  const limit = 400_000; // generous hard stop so a bug can never hang the suite

  let pendingTaskPressAt: number | null = null;
  let pendingTaskKind: TaskKind | null = null;
  let pendingOffensePressAt: number | null = null;
  let pendingOffenseWindowUntil: number | null = null;
  let pendingDecideAt: number | null = null;
  let pendingDecideOption: OptionId | null = null;
  let pendingShimmyAt: number | null = null;
  const history: Record<string, { option: OptionId; score: number }[]> = {};

  const bestOptionFor = (slotId: string): OptionId => {
    const tried = history[slotId];
    if (!tried || tried.length === 0) return 'meaty';
    const byOption = new Map<OptionId, { sum: number; n: number }>();
    for (const { option, score } of tried) {
      const acc = byOption.get(option) ?? { sum: 0, n: 0 };
      acc.sum += score;
      acc.n += 1;
      byOption.set(option, acc);
    }
    let best: OptionId = tried[0]!.option;
    let bestAvg = -Infinity;
    let bestN = Infinity;
    for (const [option, { sum, n }] of byOption) {
      const avg = sum / n;
      if (avg > bestAvg || (avg === bestAvg && n < bestN)) {
        best = option;
        bestAvg = avg;
        bestN = n;
      }
    }
    return best;
  };

  for (let i = 0; i < limit && match.phase !== 'matchResult'; i++) {
    now += step;
    match.tick(now);

    if (match.phase === 'neutral' && match.task) {
      if (pendingTaskKind !== match.task.kind || pendingTaskPressAt === null) {
        pendingTaskKind = match.task.kind;
        pendingTaskPressAt = match.task.shownAt + reactionDelay(botRng, profile);
      }
      if (now >= pendingTaskPressAt) {
        // A misread tell: convert it to a plausible wrong button instead of the right one, rather
        // than picking the right one anyway — otherwise this never actually exercises a miss.
        const misread = botRng() < profile.wrongButtonRate;
        const kind = misread
          ? (['jump', 'rush', 'whiff'] as const).filter((k) => k !== pendingTaskKind)[
              Math.floor(botRng() * 2)
            ]!
          : pendingTaskKind;
        if (kind === 'jump') {
          match.press('down', now);
          match.press('heavy', now);
          match.release('heavy');
          match.release('down');
        } else if (kind === 'rush') {
          match.press('light', now);
          match.release('light');
        } else {
          match.press('back', now);
          match.press('heavy', now);
          match.release('heavy');
          match.release('back');
        }
        pendingTaskPressAt = null;
        pendingTaskKind = null;
      }
    } else {
      pendingTaskPressAt = null;
      pendingTaskKind = null;
    }

    // Winning a neutral exchange only lights the offense button; nothing claims it automatically
    // (press('offense', ...) is required), same as a real player has to actually press it.
    if (match.phase === 'neutral' && match.offenseWindowUntil !== null) {
      if (pendingOffenseWindowUntil !== match.offenseWindowUntil) {
        pendingOffenseWindowUntil = match.offenseWindowUntil;
        const openedAt = match.offenseWindowUntil - timing.offenseWindow;
        pendingOffensePressAt = openedAt + reactionDelay(botRng, profile);
      }
      if (pendingOffensePressAt !== null && now >= pendingOffensePressAt && now <= match.offenseWindowUntil) {
        match.press('offense', now);
        match.release('offense');
        pendingOffensePressAt = null;
      }
    } else {
      pendingOffenseWindowUntil = null;
      pendingOffensePressAt = null;
    }

    if (match.phase === 'decide') {
      // Scheduled only once we're actually in 'decide' (not 'cutIn'), so delayedFrom's 900ms is
      // measured from the same phaseStartedAt press() itself checks it against.
      if (pendingDecideAt === null && match.slot) {
        const option = bestOptionFor(match.slot.id);
        pendingDecideOption = option;
        const deliberation = 150 + botRng() * 250;
        pendingDecideAt =
          option === 'delayed' ? match.phaseStartedAt + timing.delayedFrom + deliberation : now + deliberation;
      }
      if (pendingDecideAt !== null && now >= pendingDecideAt) {
        const control = pendingDecideOption === 'throw' ? 'throw' : pendingDecideOption === 'shimmy' ? 'back' : 'light';
        match.press(control, now);
        match.release(control);
      }
    } else if (match.phase === 'shimmyConfirm' && match.shimmyPrompt) {
      if (pendingShimmyAt === null) {
        pendingShimmyAt = match.shimmyPrompt.startedAt + reactionDelay(botRng, profile);
      }
      if (now >= pendingShimmyAt) {
        const req = match.shimmyPrompt.requiredControl;
        const pick = botRng() < profile.wrongButtonRate ? (req === 'heavy' ? 'throw' : 'heavy') : req;
        match.press(pick, now);
        match.release(pick);
        pendingShimmyAt = null;
      }
    } else {
      if (pendingDecideAt !== null) {
        const decision = match.decisions.at(-1);
        if (decision && pendingDecideOption) {
          const bucket = (history[decision.slotId] ??= []);
          bucket.push({ option: pendingDecideOption, score: gradeScore[decision.grade ?? 'none'] });
        }
      }
      pendingDecideAt = null;
      pendingDecideOption = null;
      pendingShimmyAt = null;
    }
  }

  expect(match.phase).toBe('matchResult'); // the hard stop above would otherwise hide a stall
  const summary = summarize(match);
  return {
    neutralHits: match.neutralHits,
    neutralMisses: match.neutralMisses,
    readRate: summary.readRate,
    neutralRate: summary.neutralRate,
  };
}

function aggregate(levelId: string, tempo: Tempo, profile: ReactionProfile, seeds: number[]) {
  let neutralHits = 0;
  let neutralMisses = 0;
  let readSum = 0;
  let readCount = 0;
  for (const seed of seeds) {
    const r = runBot(levelId, tempo, seed, profile);
    neutralHits += r.neutralHits;
    neutralMisses += r.neutralMisses;
    if (r.readRate !== null) {
      readSum += r.readRate;
      readCount += 1;
    }
  }
  const neutralRate = neutralHits + neutralMisses === 0 ? null : neutralHits / (neutralHits + neutralMisses);
  const readRate = readCount === 0 ? null : readSum / readCount;
  return { neutralRate, readRate, neutralHits, neutralMisses };
}

describe('difficulty balance (self-play telemetry, not vibes)', () => {
  const seeds = Array.from({ length: 24 }, (_, i) => i + 1);
  const levels = ['middle', 'advanced', 'expert'];
  const tempos: Tempo[] = ['slow', 'fast'];

  for (const levelId of levels) {
    for (const tempo of tempos) {
      test(`${levelId}/${tempo}: a reasonably-trained bot clears the neutral loop at a sane rate`, () => {
        const r = aggregate(levelId, tempo, reasonable, seeds);
        console.log(`[balance] ${levelId}/${tempo} reasonable:`, r);
        // The wind-up is a tell, not the whole reaction budget (the live task stays answerable for
        // 1.2-2s afterwards per taskLimits), so a trained bot should clear the large majority of
        // neutral tasks regardless of level or tempo: level/tempo should only reshape *what* shows
        // up and *when*, never make the basic reaction check itself unfair.
        expect(r.neutralRate).not.toBeNull();
        expect(r.neutralRate!).toBeGreaterThan(0.75);
      });
    }
  }

  test('a casual (untrained) bot clears meaningfully fewer neutral tasks than a reasonable one', () => {
    // Sanity check on the bot model itself: if slower reactions don't cost anything, the
    // reaction-delay distributions above aren't actually exercising the timing window.
    const slow = aggregate('middle', 'fast', casual, seeds);
    const fast = aggregate('middle', 'fast', reasonable, seeds);
    console.log('[balance] middle/fast casual vs reasonable:', { slow, fast });
    expect(slow.neutralRate!).toBeLessThan(fast.neutralRate!);
  });

  test('expert is harder to read than advanced for the same bot (more erratic habit mix works)', () => {
    const advanced = aggregate('advanced', 'fast', reasonable, seeds);
    const expert = aggregate('expert', 'fast', reasonable, seeds);
    console.log('[balance] advanced vs expert readRate:', { advanced, expert });
    expect(advanced.readRate).not.toBeNull();
    expect(expert.readRate).not.toBeNull();
    // Expert should not be *easier* to read than advanced for the same learning strategy.
    expect(expert.readRate!).toBeLessThanOrEqual(advanced.readRate! + 0.05);
  });
});
