import { timing } from '../core/match';
import { taskLimits } from '../core/neutral';
import type { Tutorial } from '../core/tutorial';
import type { MatchStageInput } from './pixi/stageView';

/** The jump is held on its way down, low enough to clear the guide card, so no clock is needed. */
const jumpHeldAt = 0.76;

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

  if (step === 'task') {
    return {
      ...input,
      task: { kind: 'jump', shownAt: now - taskLimits.jump * jumpHeldAt, backed: false },
      isCrouching: tutorial.gate.held('down'),
    };
  }
  if (step === 'chase') {
    return {
      ...input,
      playerAction: { kind: 'counter', at: enteredAt, taskKind: 'jump' },
      lastTask: { result: 'hit', at: enteredAt, kind: 'jump' },
      offenseSlot: slot.id,
      // Stays open: there is no window to miss here.
      offenseWindowUntil: Math.max(now + 1, enteredAt + timing.offenseWindow),
    };
  }
  if (step === 'intro' || step === 'done') return input;

  const fight = { ...input, slot, cutInKind: 'antiairDash' as const };
  if (reviewing) {
    const confirmed = step === 'confirm';
    const decision = {
      observation: reaction!.observation,
      verdict: step === 'probe' ? ('probe' as const) : ('read' as const),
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
