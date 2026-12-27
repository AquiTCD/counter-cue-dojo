import type { Match } from './match';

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
 * Advances the match's clock in 10ms steps via `autoplayStep` until `done` holds. Stands
 * in for a skilled player so tests can reach `cutIn`/`decide` without the old free-running
 * timer that used to open a cut-in on its own.
 */
export function autoplayUntil(match: Match, from: number, done: () => boolean): number {
  let now = from;
  while (!done()) {
    now += 10;
    autoplayStep(match, now);
    if (now > 1_000_000) throw new Error('match stalled');
  }
  return now;
}
