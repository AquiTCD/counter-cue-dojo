import { describe, expect, it } from 'vitest';
import { timing } from '../../core/match';
import { heavyPokeReach, keiseiReach } from '../../core/neutral';
import { Tutorial } from '../../core/tutorial';
import { sf6 } from '../../packs/sf6';
import { tutorialStageInput } from '../tutorialStage';
import { stageView, type MatchStageInput } from './stageView';

/** How far each sprite's ink reaches from its centre, measured from the PNGs at the stage's 208px size. */
const tip = { light: 65, heavy: 83 };
/** The foe's ink at the height of each fist, guarding: narrower than its widest point. */
const foeAtFist = { light: 42, heavy: 38 };
/** The standing foe's half width at its widest: a whiff must stop short even of that. */
const foeHalf = 59;

type Kind = 'poke' | 'heavyHit' | 'pokeWhiff' | 'heavyWhiff';

function input(kind: Kind, distance: number): MatchStageInput {
  const hit = kind === 'poke' || kind === 'heavyHit';
  return {
    ...tutorialStageInput(new Tutorial(sf6), 0),
    distance,
    playerAction: { kind, at: 0 },
    offenseWindowUntil: hit ? timing.offenseWindow : null,
    whiffLockedAt: () => !hit,
    whiffLockDuration: 550,
    whiffLockEndsAt: 550,
  };
}

/** The gap between drawn fist and drawn body once the blow is fully out; <= 0 is contact. */
function air(kind: Kind, distance: number): number {
  const heavy = kind === 'heavyHit' || kind === 'heavyWhiff';
  const whiff = kind === 'pokeWhiff' || kind === 'heavyWhiff';
  const reach = heavy ? tip.heavy : tip.light;
  const body = whiff ? foeHalf : foeAtFist[heavy ? 'heavy' : 'light'];
  const view = input(kind, distance);
  return Math.min(
    ...[60, 100, 140, 180, 220].map((now) => {
      const { me } = stageView(view, now);
      const foeX = stageView({ ...view, playerAction: null }, now).foe.x;
      return foeX - body - (me.x + reach);
    }),
  );
}

describe('what a poke hits is what it is drawn to touch', () => {
  it('lands only where the drawn fist meets the body', () => {
    expect(air('poke', keiseiReach)).toBeLessThanOrEqual(0);
    expect(air('heavyHit', heavyPokeReach)).toBeLessThanOrEqual(0);
  });

  it('is drawn short of the body where it whiffs', () => {
    expect(air('pokeWhiff', keiseiReach + 6)).toBeGreaterThan(0);
    expect(air('heavyWhiff', heavyPokeReach + 6)).toBeGreaterThan(0);
  });

  it('does not walk into the opponent up close', () => {
    for (const kind of ['poke', 'heavyHit'] as const) {
      const { me, foe } = stageView(input(kind, 0), 100);
      expect(foe.x - me.x).toBeGreaterThanOrEqual(105);
    }
  });
});

describe('the step in is a movement, not a jump', () => {
  it('travels there, stays for the chase window and walks back without skipping', () => {
    for (const kind of ['poke', 'heavyHit'] as const) {
      const view = input(kind, kind === 'poke' ? keiseiReach : heavyPokeReach);
      const xs = Array.from({ length: 150 }, (_, i) => stageView(view, i * 10).me.x);
      const steps = xs.slice(1).map((x, i) => Math.abs(x - xs[i]!));
      expect(Math.max(...steps)).toBeLessThan(40);
      expect(xs[100]!).toBeGreaterThan(xs[0]!);
    }
  });

  it('starts the chase from where the blow left the player', () => {
    const view = input('poke', keiseiReach);
    const planted = stageView(view, 400).me.x;
    const cut = stageView(
      { ...view, phase: 'cutIn', phaseStartedAt: 400, slot: view.slots[0]!, cutInKind: 'sweepCombo' },
      400,
    );
    expect(Math.abs(cut.me.x - planted)).toBeLessThan(2);
  });
});
