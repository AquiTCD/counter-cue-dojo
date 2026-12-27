import { commonBest } from './judge';
import type { Level, Pack, Slot } from './types';

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function weightedPick<T>(items: readonly T[], weight: (item: T) => number, rng: Rng): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let remaining = rng() * total;
  for (const item of items) {
    remaining -= weight(item);
    if (weight(item) > 0 && remaining <= 0) return item;
  }
  return [...items].reverse().find((item) => weight(item) > 0)!;
}

export function slotsFor(pack: Pack, rounds: number): Slot[] {
  return pack.slots.slice(0, Math.min(pack.slots.length, rounds === 1 ? 2 : 3));
}

/** Whether the level's habits can fill the slots so that no one option answers all of them. */
export function canDeal(pack: Pack, level: Level, slots: readonly Slot[]): boolean {
  const ids = Object.keys(level.habitWeights);
  const fill = (dealt: string[]): boolean =>
    dealt.length === slots.length
      ? commonBest(pack, level, dealt).length === 0
      : ids.some((id) => fill([...dealt, id]));
  return fill([]);
}

/** One habit per slot, never all answerable by the same option where the level allows that. */
export function dealHabits(pack: Pack, level: Level, slots: readonly Slot[], rng: Rng): Record<string, string> {
  const ids = Object.keys(level.habitWeights);
  const apart = canDeal(pack, level, slots);
  for (;;) {
    const dealt = slots.map(() => weightedPick(ids, (id) => level.habitWeights[id]!, rng));
    if (!apart || commonBest(pack, level, dealt).length === 0) {
      return Object.fromEntries(slots.map((slot, i) => [slot.id, dealt[i]!]));
    }
  }
}

/** Favours unseen slots, discourages repeats and forbids three in a row. */
export function pickSlot(slots: readonly Slot[], shown: readonly string[], rng: Rng): Slot {
  const last = shown[shown.length - 1];
  const tripled = last !== undefined && shown[shown.length - 2] === last;
  return weightedPick(
    slots,
    (slot) => {
      if (slot.id === last) return tripled ? 0 : 0.5;
      return shown.includes(slot.id) ? 1 : 2;
    },
    rng,
  );
}

export type Tempo = 'slow' | 'fast';

export const tempoRanges: Record<Tempo, [number, number]> = {
  slow: [3000, 15000],
  fast: [2000, 7000],
};

export function nextInterval(tempo: Tempo, rng: Rng): number {
  const [min, max] = tempoRanges[tempo];
  return min + rng() * (max - min);
}

export interface TaskGapConfig {
  /** The usual gap between neutral tasks, in ms. */
  readonly base: readonly [number, number];
  /** How often the gap is drawn from `long` instead of `base` (0-1): an occasional, longer wait. */
  readonly longChance: number;
  /** An occasional longer gap, so the rhythm isn't a steady metronome. */
  readonly long: readonly [number, number];
}

/** Replaces the old fixed taskGap: realistic neutral breathing room (3s-10s), tempo-dependent, wide variance. */
export const taskGapByTempo: Record<Tempo, TaskGapConfig> = {
  fast: { base: [2600, 5200], long: [5500, 8500], longChance: 0.2 },
  slow: { base: [3200, 6800], long: [7000, 10000], longChance: 0.25 },
};

export function nextTaskGap(rng: Rng, tempo: Tempo): number {
  const cfg = taskGapByTempo[tempo];
  const [min, max] = rng() < cfg.longChance ? cfg.long : cfg.base;
  return min + rng() * (max - min);
}
