import type { Control } from '../input/gate';
import { sf6 } from '../packs/sf6';
import type { Drill } from './drill';
import { candidates, cellOf, streak, switchChance, switchTargets, switchWeights, type Observed } from './judge';
import { Match, type MatchConfig } from './match';
import type { Level, OptionId } from './types';

/** Clears whatever neutral task is up with the one input that beats it. */
export function clearTask(match: Match, now: number): void {
  const task = match.task!;
  if (task.kind === 'jump') {
    match.press('down', now);
    match.press('heavy', now);
    match.release('heavy');
    match.release('down');
  } else if (task.kind === 'rush') {
    match.press('light', now);
    match.release('light');
  } else {
    match.press('back', now);
    match.release('back');
    match.press('heavy', now);
    match.release('heavy');
  }
}

/** Ticks the match once, then plays like a skilled player: beats any open task, takes any open offense window. */
export function autoplayStep(match: Match, now: number): void {
  match.begin(now);
  match.tick(now);
  if (match.phase === 'neutral' && match.task) clearTask(match, now);
  if (match.phase === 'neutral' && match.offenseWindowUntil !== null && now <= match.offenseWindowUntil) {
    match.press('offense', now);
    match.release('offense');
  }
  if (match.phase === 'shimmyConfirm' && match.shimmyPrompt) {
    const req = match.shimmyPrompt.requiredControl;
    match.press(req, now);
    match.release(req);
  }
}

/**
 * Runs `step` on a clock moving on from `from` until `done` holds, and returns the time reached.
 * Throws when that never happens, so a test can neither hang nor go on from the wrong state.
 */
export function advanceUntil(
  from: number,
  step: (now: number) => void,
  done: (now: number) => boolean,
  { stepMs = 10, limitMs = 1_000_000 } = {},
): number {
  let now = from;
  while (!done(now)) {
    now += stepMs;
    if (now - from > limitMs) throw new Error(`stalled: not reached within ${limitMs}ms of ${from}`);
    step(now);
  }
  return now;
}

/** Plays like a skilled player (`autoplayStep`) until `done` holds; choices are left to time out. */
export function autoplayUntil(match: Match, from: number, done: (now: number) => boolean): number {
  return advanceUntil(from, (now) => autoplayStep(match, now), done);
}

/** Lets time pass without any input until `done` holds. */
export function tickUntil(match: Match, from: number, done: (now: number) => boolean, limits?: { stepMs?: number; limitMs?: number }): number {
  return advanceUntil(from, (now) => match.tick(now), done, limits);
}

/** Beats every task on the way but never chases, until `done` holds. */
export function clearTasksUntil(match: Match, from: number, done: (now: number) => boolean, limits?: { stepMs?: number }): number {
  return advanceUntil(
    from,
    (now) => {
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
    },
    done,
    limits,
  );
}

/** A match past its briefing, in neutral at time 0. */
export function startMatch(config: MatchConfig): Match {
  const match = new Match(sf6, config, 0);
  match.begin(0);
  if (match.phase !== 'neutral') throw new Error(`expected neutral, got ${match.phase}`);
  return match;
}

/** Waits for the next task to go live. */
export const untilTask = (match: Match, from: number): number => tickUntil(match, from, () => match.task !== null);

/** Plays on to the next wake-up choice. */
export const untilDecide = (match: Match, from: number): number => autoplayUntil(match, from, () => match.phase === 'decide');

/** Beats tasks until one of them has opened the offense window. */
export const untilOffenseWindow = (match: Match, from: number): number =>
  clearTasksUntil(match, from, () => match.offenseWindowUntil !== null);

/** Beats tasks until a wind-up is on screen. Only a whiff has one. */
export const untilWindup = (match: Match, from: number): number =>
  clearTasksUntil(
    match,
    from,
    (now) => {
      const u = match.upcomingTask;
      return match.task === null && u !== null && u.windupMs > 0 && now >= u.at - u.windupMs;
    },
    { stepMs: 5 },
  );

/**
 * Walks until `placed` holds with both pokes ready and nothing about to show for two seconds,
 * so what follows cannot be cut across by a task.
 */
export function walkUntilReady(match: Match, from: number, control: 'forward' | 'back', placed: () => boolean): number {
  match.press(control, from);
  const now = advanceUntil(
    from,
    (at) => {
      match.tick(at);
      if (match.task) {
        clearTask(match, at);
        // Beating a whiff lets go of back.
        match.press(control, at);
      }
      match.offenseWindowUntil = null;
    },
    (at) => {
      const u = match.upcomingTask;
      const quiet = u !== null && u.at - u.windupMs - at > 2000;
      return placed() && quiet && match.canPokeNow(at) && match.canHeavyPokeNow(at);
    },
  );
  match.release(control);
  return now;
}

/** Answers every prompt of a drill with `answer`, confirms every shimmy, and plays to the end. */
export function playDrill(drill: Drill, from: number, answer: () => Control): void {
  let now = from;
  const tap = (control: Control) => {
    drill.press(control, now);
    drill.release(control);
  };
  for (let step = 0; drill.phase !== 'done'; step += 1) {
    if (step > 1000) throw new Error('drill stalled');
    if (drill.phase === 'prompt') {
      now += 320;
      tap(answer());
    } else if (drill.phase === 'shimmyConfirm') {
      now += 150;
      tap(drill.shimmyPrompt!.requiredControl);
    } else {
      now += drill.resultDurationMs() + 10;
      drill.tick(now);
    }
  }
}

/**
 * What a player who foresees switches takes: the option likelier than not to beat a switch nothing has
 * shown yet. Null when no option is, and waiting for evidence is the better choice.
 */
export function foreseenOption(level: Level, history: readonly Observed[]): OptionId | null {
  if (switchTargets(sf6, level, history).length === 0) return null;
  const last = history[history.length - 1]!.option;
  const beaten = candidates(sf6, level, history);
  const chanceOf = (option: OptionId) =>
    beaten.reduce((sum, habit) => {
      const weights = Object.entries(switchWeights(sf6, level, habit, last, streak(history, last)));
      const whole = weights.reduce((total, [, weight]) => total + weight, 0);
      const won = weights.filter(([to]) => ['gain', 'big'].includes(cellOf(sf6, to, option).grade));
      const share = won.reduce((total, [, weight]) => total + weight, 0) / whole;
      return sum + (switchChance(sf6, level, habit, history) * share) / beaten.length;
    }, 0);
  const best = level.optionIds.filter((o) => o !== last).sort((x, y) => chanceOf(y) - chanceOf(x))[0]!;
  return chanceOf(best) >= 0.5 ? best : null;
}
