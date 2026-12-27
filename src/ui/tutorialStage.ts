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

/** Past the blow's own animation, inside the chase window. */
const cutInLagMs = 500;

const pokeDistance = { poke: 20, heavy: 40 } as const;

const chased = { chase: 'jump', rushChase: 'rush', whiffChase: 'whiff', pokeChase: 'poke', heavyChase: 'heavy' } as const;
const isChase = (step: string): step is keyof typeof chased => step in chased;

const stillOpen = (now: number, enteredAt: number) => Math.max(now + 200, enteredAt + timing.offenseWindow);

/** What the match would remember of a blow that landed at `at`. */
function blown(from: (typeof chased)[keyof typeof chased], at: number): Partial<MatchStageInput> {
  if (from === 'poke' || from === 'heavy') {
    return {
      playerAction: { kind: from === 'poke' ? 'poke' : 'heavyHit', at },
      lastKeisei: { result: from === 'poke' ? 'guard' : 'hit', at, strength: from === 'poke' ? 'light' : 'heavy' },
    };
  }
  return { playerAction: { kind: 'counter', at, taskKind: from }, lastTask: { result: 'hit', at, kind: from } };
}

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
    // Never close enough to the window's end for the player to walk back.
    return { ...apart, ...blown(step, enteredAt), offenseWindowUntil: stillOpen(now, enteredAt) };
  }
  if (step === 'task') {
    return {
      ...input,
      task: { kind: 'jump', shownAt: now - taskLimits.jump * jumpHeldAt, backed: false },
      isCrouching: tutorial.gate.held('down'),
    };
  }
  if (step === 'poke' || step === 'heavy') {
    // The heavy is thrown from farther out, where the light would not reach.
    const apart = { ...input, distance: pokeDistance[step] };
    if (!reviewing) return apart;
    return { ...apart, ...blown(step, enteredAt), offenseSlot: slot.id, offenseWindowUntil: stillOpen(now, enteredAt) };
  }
  if (isChase(step)) {
    const from = chased[step];
    // The blow being followed up has long landed, so nothing replays on the way into this step.
    const landed = enteredAt - settledMs;
    const struck = { ...input, distance: from === 'jump' ? input.distance : from === 'poke' || from === 'heavy' ? pokeDistance[from] : 45 };
    // In the follow-up the blow is recent, so the cut-in sets off from where it left the player.
    const blow = blown(from, reviewing ? enteredAt - cutInLagMs : from === 'jump' ? enteredAt : landed);
    // Chasing plays the follow-up: a blocked poke is pressed on, anything that hit goes down.
    if (reviewing) {
      return {
        ...struck,
        ...blow,
        phase: 'cutIn',
        slot: from === 'poke' ? slots[1]! : slot,
        cutInKind: from === 'jump' ? 'antiairDash' : from === 'poke' ? 'guardString' : 'sweepCombo',
      };
    }
    return {
      ...struck,
      ...blow,
      offenseSlot: from === 'poke' ? slots[1]!.id : slot.id,
      // Stays open: there is no window to miss here.
      offenseWindowUntil: stillOpen(now, enteredAt),
    };
  }
  if (step === 'intro' || step === 'bridge' || step === 'bridge2' || step === 'done') return input;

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
