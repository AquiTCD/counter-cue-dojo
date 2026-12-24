import type { Control } from '../input/gate';
import type { Rng } from './scheduler';

export type TaskKind = 'jump' | 'rush' | 'whiff';

export const taskLimits: Record<TaskKind, number> = { jump: 1400, rush: 1200, whiff: 2000 };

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

export function makeTask(now: number, rng: Rng): NeutralTask {
  const kinds: TaskKind[] = ['jump', 'rush', 'whiff'];
  return { kind: kinds[Math.floor(rng() * kinds.length)]!, shownAt: now, backed: false };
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
