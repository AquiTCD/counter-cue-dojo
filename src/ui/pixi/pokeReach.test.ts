import { describe, expect, it } from 'vitest';
import { heavyPokeReach, keiseiReach } from '../../core/neutral';
import { sf6 } from '../../packs/sf6';
import { Tutorial } from '../../core/tutorial';
import { tutorialStageInput } from '../tutorialStage';
import { stageView, type MatchStageInput } from './stageView';

/** How far each sprite's ink reaches from its centre, measured from the PNGs at the stage's 208px size. */
const tip = { light: 65, heavy: 83 };
const foeHalf = 63;

/** The gap between drawn fist and drawn body at the frame the poke extends furthest; <= 0 is contact. */
function air(kind: 'poke' | 'heavyHit' | 'pokeWhiff', distance: number): number {
  const input: MatchStageInput = {
    ...tutorialStageInput(new Tutorial(sf6), 0),
    distance,
    playerAction: { kind, at: 0 },
    whiffLockedAt: () => kind === 'pokeWhiff',
    whiffLockDuration: 550,
    whiffLockEndsAt: 550,
  };
  const reach = kind === 'heavyHit' ? tip.heavy : tip.light;
  return Math.min(
    ...[40, 80, 120, 160, 200].map((now) => {
      const { me, foe } = stageView(input, now);
      return foe.x - foeHalf - (me.x + reach);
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
    expect(air('heavyHit', heavyPokeReach + 6)).toBeGreaterThan(0);
  });
});
