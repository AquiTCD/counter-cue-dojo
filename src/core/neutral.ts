import type { Control } from '../input/gate';
import { weightedPick, type Rng } from './scheduler';

export type TaskKind = 'jump' | 'rush' | 'whiff';

export const taskLimits: Record<TaskKind, number> = { jump: 1400, rush: 1200, whiff: 2000 };

/**
 * How long each kind's "wind-up" (the tell) lasts, in ms, before the task itself goes live.
 * Kept well under the shortest possible gap between tasks (taskGapByTempo's fastest base.min
 * is 450ms) so a wind-up never has to start before the previous task even finished.
 */
export const windupRanges: Record<TaskKind, readonly [number, number]> = {
  jump: [160, 300],
  rush: [120, 220],
  whiff: [180, 340],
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
export const keiseiCooldown = 600;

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

const taskKinds: TaskKind[] = ['jump', 'rush', 'whiff'];

export function pickTaskKind(rng: Rng, distance = 50): TaskKind {
  const weights = taskWeights(distance);
  return weightedPick(taskKinds, (kind) => weights[kind], rng);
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
