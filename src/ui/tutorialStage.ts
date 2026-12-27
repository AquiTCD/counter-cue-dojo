import { timing } from '../core/match';
import { taskLimits } from '../core/neutral';
import type { Tutorial } from '../core/tutorial';
import { stageView, type MatchStageInput, type StageView } from './pixi/stageView';

/** The jump is held on its way down, low enough to clear the guide card, so no clock is needed. */
const jumpHeldAt = 0.76;
/** The rush and the big miss are held halfway. */
const taskHeldAt = 0.5;

/** Reduced motion shows one settled frame per step: every time-based pose has played out by then. */
const settledMs = 2000;

export function tutorialView(tutorial: Tutorial, now: number, reducedMotion: boolean): StageView {
  const at = reducedMotion ? tutorial.enteredAt + settledMs : now;
  return stageView(tutorialStageInput(tutorial, at), at);
}

/** Presents the tutorial to the match stage as the moment of a real match it is teaching. */
export function tutorialStageInput(tutorial: Tutorial, now: number): MatchStageInput {
  const { step, reviewing, enteredAt, reaction } = tutorial;
  const slots = tutorial.pack.slots;
  const slot = slots[0]!;
  const input: MatchStageInput = {
    phase: 'neutral',
    phaseStartedAt: enteredAt,
    task: null,
    cutInKind: null,
    shimmyPrompt: null,
    distance: 20,
    playerOffset: 0,
    moveDir: 0,
    foeMoveDir: 0,
    isCrouching: false,
    playerAction: null,
    heavyPokeStartup: null,
    lastKeisei: null,
    lastTask: null,
    upcomingTask: null,
    whiffLockedAt: () => false,
    whiffLockDuration: 0,
    whiffLockEndsAt: -Infinity,
    offenseSlot: null,
    offenseWindowUntil: null,
    slot: null,
    slots,
    lastDecision: () => undefined,
  };

  if (step === 'rush' || step === 'whiff') {
    // Farther out than the rest, so the step into the counter shows.
    const apart = { ...input, distance: 45 };
    if (!reviewing) {
      return { ...apart, task: { kind: step, shownAt: now - taskLimits[step] * taskHeldAt, backed: false } };
    }
    return {
      ...apart,
      playerAction: { kind: 'counter', at: enteredAt, taskKind: step },
      lastTask: { result: 'hit', at: enteredAt, kind: step },
      // Never close enough to its end for the player to walk back.
      offenseWindowUntil: Math.max(now + 200, enteredAt + timing.offenseWindow),
    };
  }
  if (step === 'task') {
    return {
      ...input,
      task: { kind: 'jump', shownAt: now - taskLimits.jump * jumpHeldAt, backed: false },
      isCrouching: tutorial.gate.held('down'),
    };
  }
  if (step === 'chase' || step === 'rushChase' || step === 'whiffChase') {
    const kind = step === 'chase' ? 'jump' : step === 'rushChase' ? 'rush' : 'whiff';
    // Chasing plays the follow-up, which ends with the foe on the floor.
    if (reviewing) return { ...input, phase: 'cutIn', slot, cutInKind: kind === 'jump' ? 'antiairDash' : 'sweepCombo' };
    return {
      ...input,
      distance: kind === 'jump' ? input.distance : 45,
      playerAction: { kind: 'counter', at: enteredAt, taskKind: kind },
      lastTask: { result: 'hit', at: enteredAt, kind },
      offenseSlot: slot.id,
      // Stays open: there is no window to miss here.
      offenseWindowUntil: Math.max(now + 200, enteredAt + timing.offenseWindow),
    };
  }
  if (step === 'intro' || step === 'bridge' || step === 'done') return input;

  const fight = { ...input, slot, cutInKind: 'antiairDash' as const };
  if (reviewing) {
    const confirmed = step === 'confirm';
    const decision = {
      observation: reaction!.observation,
      // Being teched is what the second throw was for finding out, not a win.
      verdict: step === 'probe' || step === 'again' ? ('probe' as const) : ('read' as const),
      ...(confirmed ? { shimmyConfirmed: true } : {}),
    };
    return { ...fight, phase: 'result', lastDecision: () => decision };
  }
  if (step === 'confirm') {
    return {
      ...fight,
      phase: 'shimmyConfirm',
      shimmyPrompt: {
        observation: 'techWhiff',
        requiredControl: 'heavy',
        startedAt: enteredAt,
        deadlineAt: enteredAt + timing.introShimmyConfirm,
      },
    };
  }
  return { ...fight, phase: tutorial.cutting(now) ? 'cutIn' : 'decide' };
}
