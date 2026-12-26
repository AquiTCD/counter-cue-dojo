export type Pose = 'stand' | 'jump' | 'down' | 'guard' | 'reel' | 'attack' | 'rush' | 'windup' | 'parry';

export const INK = '#1d1a16';
export const FOE = '#6e1c12';

/** Opponent pose when each situation comes up. */
export const slotPoses: Record<string, Pose> = { A: 'down', B: 'guard', C: 'reel' };

/** What is visible after a choice: [player, opponent]. Keyed by observation so hidden habits look alike. */
export const scenes: Record<string, [Pose, Pose]> = {
  blocked: ['attack', 'guard'],
  guarding: ['stand', 'guard'],
  thrown: ['attack', 'down'],
  teched: ['reel', 'reel'],
  techWhiff: ['stand', 'attack'],
  counterHit: ['attack', 'reel'],
  gotHit: ['reel', 'attack'],
  jabHit: ['guard', 'attack'],
  lateJab: ['stand', 'attack'],
  reversal: ['reel', 'jump'],
  reversalWhiff: ['stand', 'jump'],
  jumpCaught: ['attack', 'reel'],
  jumped: ['attack', 'jump'],
  jumpedAway: ['stand', 'jump'],
  throwJumped: ['attack', 'jump'],
  parried: ['reel', 'parry'],
  parryThrown: ['attack', 'down'],
  parryWhiff: ['stand', 'parry'],
};
