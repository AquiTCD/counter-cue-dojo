import { timing, type Match } from '../../core/match';
import type { TaskKind } from '../../core/neutral';
import { scenes, slotPoses, type Pose } from '../scenes';

/** Poses a wind-up frame can show, on top of the base `Pose` set the SVG fallback understands. */
export type StagePose = Pose | 'jump-windup' | 'rush-windup' | 'whiff-windup';

/** Maps a wind-up-only pose down to its closest base `Pose`, for the no-Pixi SVG fallback. */
export function toBasePose(pose: StagePose): Pose {
  if (pose === 'jump-windup') return 'stand';
  if (pose === 'rush-windup') return 'stand';
  if (pose === 'whiff-windup') return 'stand';
  return pose;
}

const taskLivePose: Record<TaskKind, { pose: StagePose; x: number }> = {
  jump: { pose: 'jump', x: 420 },
  rush: { pose: 'rush', x: 390 },
  whiff: { pose: 'windup', x: 450 },
};

const taskWindupPose: Record<TaskKind, StagePose> = {
  jump: 'jump-windup',
  rush: 'rush-windup',
  whiff: 'whiff-windup',
};

export interface StageFighterView {
  pose: StagePose;
  x: number;
}

export interface StagePreview {
  slotId: string;
  kanji: string;
  color: string;
  /** 0 (just lit) to 1 (about to cut in), for a crossfade rather than a hard switch. */
  alpha: number;
}

export interface StageView {
  me: StageFighterView;
  foe: StageFighterView;
  preview: StagePreview | null;
}

/** Nearest-distance (close) to farthest (far) x positions the foe eases between outside a task. */
const foeNearX = 300;
const foeFarX = 490;

/**
 * Pure projection from `Match` state at time `now` to what the stage should show. No side
 * effects, no randomness of its own: calling this twice with the same (match, now) always
 * gives the same result, so it's safe to call every frame and to unit-test directly.
 */
export function stageView(match: Match, now: number): StageView {
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted = slot !== null && (phase === 'cutIn' || phase === 'decide' || decision !== undefined);

  let me: StagePose = 'stand';
  let meX = 230;
  let foe: StagePose = 'stand';
  let foeX = foeFarX;

  if (decision?.observation) {
    const [p1, p2] = scenes[decision.observation]!;
    me = p1;
    foe = p2;
    meX = decision.option === 'shimmy' ? 240 : 320;
    foeX = 420;
  } else if (interrupted && slot) {
    foe = slotPoses[slot.id]!;
    meX = 300;
    foeX = 420;
  } else if (phase === 'neutral' && task) {
    foe = taskLivePose[task.kind].pose;
    foeX = taskLivePose[task.kind].x;
  } else if (phase === 'neutral' && !task && match.upcomingTask) {
    const u = match.upcomingTask;
    if (now >= u.at - u.windupMs && now < u.at) {
      foe = taskWindupPose[u.kind];
      foeX = taskLivePose[u.kind].x;
    } else {
      foe = 'stand';
      // distance: 0 = close, 100 = far, so x rises with it (foeNearX at 0, foeFarX at 100).
      foeX = foeNearX + (match.distance / 100) * (foeFarX - foeNearX);
    }
  }

  const offenseSlot = match.offenseSlot;
  let preview: StagePreview | null = null;
  if (phase === 'neutral' && offenseSlot !== null && match.offenseWindowUntil !== null) {
    const openedAt = match.offenseWindowUntil - timing.offenseWindow;
    const alpha = Math.max(0, Math.min(1, (now - openedAt) / timing.offenseWindow));
    const slotObj = match.slots.find((s) => s.id === offenseSlot)!;
    preview = { slotId: offenseSlot, kanji: slotObj.kanji, color: slotObj.color, alpha };
  }

  return { me: { pose: me, x: meX }, foe: { pose: foe, x: foeX }, preview };
}
