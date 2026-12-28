import { describe, expect, test } from 'vitest';
import { cellOf, streak, switchChance, switchTargets, type Verdict } from './judge';
import { Match, timing, type MatchConfig } from './match';
import type { TaskKind } from './neutral';
import type { OptionId } from './types';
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
 * Offense strategy is separate from reaction skill. 'evidence' picks among `match.slotAdvice`, i.e.
 * only what a player could deduce from the reactions seen so far. 'spam' always presses meaty and is
 * the negative control: read rate must not reward it. 'foresight' answers the switch before seeing it,
 * once its successes have made one likelier than not; otherwise it follows the evidence.
 * 'alternate' (throw, shimmy, throw, ... in each slot) and 'random' never look at a reaction.
 * 'evidence' has perfect memory, so it is an
 * upper bound that checks the game's advice and verdicts agree, not a measure of difficulty.
 */

interface ReactionProfile {
  meanMs: number;
  sdMs: number;
  floorMs: number;
  /** How often the tell is read wrong and the wrong button comes out (0-1). taskLimits
   *  (0.85-1.05s) is generous enough that raw reaction speed alone almost never causes a miss on its own — the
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

type Strategy = 'evidence' | 'foresight' | 'spam' | 'alternate' | 'random';

/** The option beating most of what the opponent may switch to, once a switch is likelier than not. */
function foreseenOption(match: Match, slotId: string): OptionId | null {
  const { level } = match;
  const history = match.slotHistory(slotId);
  const targets = switchTargets(sf6, level, history);
  if (targets.length === 0) return null;
  const last = history.at(-1)!.option;
  if (switchChance(level, streak(history, last)) < 0.5) return null;
  const beaten = (option: OptionId) =>
    targets.filter((h) => ['gain', 'big'].includes(cellOf(sf6, h, option).grade)).length;
  return level.optionIds.filter((o) => o !== last).sort((x, y) => beaten(y) - beaten(x))[0]!;
}

function runBot(
  levelId: string,
  tempo: Tempo,
  seed: number,
  profile: ReactionProfile,
  strategy: Strategy,
): {
  neutralHits: number;
  neutralMisses: number;
  readRate: number | null;
  neutralRate: number | null;
  score: number;
  verdicts: Verdict[];
} {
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
  const pickOption = (slotId: string): OptionId => {
    if (strategy === 'spam') return 'meaty';
    if (strategy === 'alternate') return match.decisions.filter((d) => d.slotId === slotId).length % 2 === 0 ? 'throw' : 'shimmy';
    if (strategy === 'random') return match.level.optionIds[Math.floor(botRng() * match.level.optionIds.length)]!;
    const foreseen = strategy === 'foresight' ? foreseenOption(match, slotId) : null;
    if (foreseen) return foreseen;
    const advised = match.slotAdvice(slotId);
    return advised[Math.floor(botRng() * advised.length)]!;
  };

  for (let i = 0; i < limit && match.phase !== 'matchResult'; i++) {
    now += step;
    match.begin(now);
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
      if (pendingDecideAt === null && match.slot) {
        const option = pickOption(match.slot.id);
        pendingDecideOption = option;
        const deliberation = 150 + botRng() * 250;
        pendingDecideAt = now + deliberation;
      }
      if (pendingDecideAt !== null && now >= pendingDecideAt) {
        const control =
          pendingDecideOption === 'throw'
            ? 'throw'
            : pendingDecideOption === 'shimmy'
              ? 'back'
              : pendingDecideOption === 'delayed'
                ? 'heavy'
                : 'light';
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
    score: match.score,
    verdicts: match.decisions.map((d) => d.verdict),
  };
}

function aggregate(levelId: string, tempo: Tempo, profile: ReactionProfile, seeds: number[], strategy: Strategy = 'evidence') {
  let neutralHits = 0;
  let neutralMisses = 0;
  let readSum = 0;
  let readCount = 0;
  let scoreSum = 0;
  const verdicts: Partial<Record<Verdict, number>> = {};
  for (const seed of seeds) {
    const r = runBot(levelId, tempo, seed, profile, strategy);
    neutralHits += r.neutralHits;
    neutralMisses += r.neutralMisses;
    scoreSum += r.score;
    for (const v of r.verdicts) verdicts[v] = (verdicts[v] ?? 0) + 1;
    if (r.readRate !== null) {
      readSum += r.readRate;
      readCount += 1;
    }
  }
  const neutralRate = neutralHits + neutralMisses === 0 ? null : neutralHits / (neutralHits + neutralMisses);
  const readRate = readCount === 0 ? null : readSum / readCount;
  return { neutralRate, readRate, neutralHits, neutralMisses, score: Math.round(scoreSum / seeds.length), verdicts };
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
        // 0.85-1.05s afterwards per taskLimits), so a trained bot should clear the large majority of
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

  test.each(levels)('%s: spamming meaty earns a far lower read rate than following the evidence', (levelId) => {
    const spam = aggregate(levelId, 'fast', reasonable, seeds, 'spam');
    const evidence = aggregate(levelId, 'fast', reasonable, seeds);
    console.log(`[balance] ${levelId} spam vs evidence:`, { spam: spam.readRate, evidence: evidence.readRate });
    expect(evidence.readRate!).toBeGreaterThan(0.9);
    expect(spam.readRate!).toBeLessThan(0.3);
  });

  test('expert is not noticeably easier to read than advanced for the same bot', () => {
    const advanced = aggregate('advanced', 'fast', reasonable, seeds);
    const expert = aggregate('expert', 'fast', reasonable, seeds);
    console.log('[balance] advanced vs expert readRate:', { advanced, expert });
    expect(advanced.readRate).not.toBeNull();
    expect(expert.readRate).not.toBeNull();
    expect(expert.readRate!).toBeLessThanOrEqual(advanced.readRate! + 0.05);
  });

  test.each(['intro', ...levels])('%s: foreseeing the switch pays where they switch often, and neither way loses to spam or blind play', (levelId) => {
    const by = (strategy: Strategy) => {
      const { score, readRate, verdicts } = aggregate(levelId, 'fast', reasonable, seeds, strategy);
      return { score, readRate, verdicts };
    };
    const scores = { spam: by('spam'), evidence: by('evidence'), foresight: by('foresight'), alternate: by('alternate'), random: by('random') };
    console.log(`[balance] ${levelId} score:`, JSON.stringify(scores));
    // At the lower levels switches are rare, and guessing at them comes out about even with waiting.
    const often = levelId === 'advanced' || levelId === 'expert';
    expect(scores.foresight.score).toBeGreaterThan(scores.evidence.score * (often ? 1 : 0.97));
    expect(scores.foresight.score).toBeGreaterThan(scores.alternate.score);
    expect(scores.evidence.score).toBeGreaterThan(scores.random.score * 1.2);
    expect(scores.evidence.readRate!).toBeGreaterThan(scores.alternate.readRate! + 0.2);
    expect(scores.evidence.score).toBeGreaterThan(scores.spam.score * 2);
    // The steady way keeps the better read rate: foresight can be wrong.
    expect(scores.evidence.readRate!).toBeGreaterThan(scores.foresight.readRate!);
  });
});
