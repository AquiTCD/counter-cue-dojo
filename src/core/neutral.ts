import type { Control } from '../input/gate';
import { weightedPick, type Rng } from './scheduler';

export type TaskKind = 'jump' | 'rush' | 'whiff';

export const taskLimits: Record<TaskKind, number> = { jump: 950, rush: 850, whiff: 1050 };

/**
 * How long each kind's "wind-up" (the tell) lasts, in ms, before the task itself goes live.
 * - `jump`: jumps straight into airtime with no pre-jump wind-up; read from the parabolic arc.
 * - `rush`: aura flash is live and answerable immediately with `light` (no early-miss window).
 * - `whiff`: swing-and-whiff anticipation before the punish window opens; pressing early misses.
 */
export const windupRanges: Record<TaskKind, readonly [number, number]> = {
  jump: [0, 0],
  rush: [0, 0],
  whiff: [260, 420],
};

export function drawWindupMs(kind: TaskKind, rng: Rng): number {
  const [min, max] = windupRanges[kind];
  return min + rng() * (max - min);
}

export interface NeutralTask {
  kind: TaskKind;
  shownAt: number;
  backed: boolean;
}

export type TaskResult = 'hit' | 'miss' | null;

/** How long after a task ends, or after the last keisei, before another keisei can fire. */
export const keiseiCooldownAfterTask = 150;
export const keiseiCooldown = 1000;
/** Max distance (0 = close, 100 = far) at which a light poke reaches the opponent. */
export const keiseiReach = 24;
/** Recovery lock (ms) when a light poke whiffs from beyond `keiseiReach`. */
export const keiseiWhiffLockMs = 550;

/** Heavy neutral poke: slow startup, reaches a little farther, heavy whiff commitment. */
export const heavyPokeReach = 47;
export const heavyPokeStartupMs = 280;
export const heavyPokeWhiffLockMs = 950;
export const heavyPokeHitRecoveryMs = 160;
export const heavyPokeCooldown = 1800;

/**
 * Whether a fresh `light` press away from any shown task should count as a keisei poke.
 * Keeps a just-expired task's input, and a mashed light, from spamming the offense flow.
 */
export function canKeisei(now: number, taskActive: boolean, lastTaskEndedAt: number, lastKeiseiAt: number): boolean {
  if (taskActive) return false;
  if (now - lastTaskEndedAt < keiseiCooldownAfterTask) return false;
  if (now - lastKeiseiAt < keiseiCooldown) return false;
  return true;
}

export interface TaskWeights {
  jump: number;
  rush: number;
  whiff: number;
}

/**
 * How likely each neutral task kind is, given the opponent's current distance (0 = close,
 * 100 = far). jump/rush (both close-range reactions) favor short distance; whiff (a read on a
 * big swing) favors long distance. Every kind keeps a floor weight so no distance makes a kind
 * impossible to see, which would let a player stop reading for it entirely.
 */
export function taskWeights(distance: number): TaskWeights {
  const d = Math.max(0, Math.min(100, distance));
  const close = 1 - d / 100;
  const far = d / 100;
  const floor = 0.12;
  return {
    jump: floor + close * 0.6,
    rush: floor + close * 0.6,
    whiff: floor + far * 0.9,
  };
}

export const taskKinds: readonly TaskKind[] = ['jump', 'rush', 'whiff'];

/** `allowed` narrows the kinds that can come up; an empty or unknown-only list means all of them. */
export function pickTaskKind(rng: Rng, distance = 50, allowed?: readonly TaskKind[]): TaskKind {
  const weights = taskWeights(distance);
  const narrowed = taskKinds.filter((kind) => allowed?.includes(kind));
  return weightedPick(narrowed.length > 0 ? narrowed : taskKinds, (kind) => weights[kind], rng);
}

export function makeTask(now: number, rng: Rng, distance = 50): NeutralTask {
  return { kind: pickTaskKind(rng, distance), shownAt: now, backed: false };
}

/** Feeds one fresh press to the task. Movement alone never fails a task. */
export function answerTask(task: NeutralTask, control: Control, downHeld: boolean, backHeld = false): TaskResult {
  if (control === 'back') {
    task.backed = true;
    return null;
  }
  if (control === 'forward' || control === 'down' || control === 'up') return null;
  if (task.kind === 'jump') return control === 'heavy' && downHeld ? 'hit' : 'miss';
  if (task.kind === 'rush') return control === 'light' ? 'hit' : 'miss';
  return control === 'heavy' && (task.backed || backHeld) ? 'hit' : 'miss';
}
