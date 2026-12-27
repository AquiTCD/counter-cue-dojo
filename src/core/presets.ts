import { drillPresets } from './drill';
import type { TaskKind } from './neutral';
import type { Tempo } from './scheduler';
import type { Level, OptionId, Pack } from './types';

/** A level's fixed match length and tempo, so records compare like with like. */
export function presetFor(levelId: string): { rounds: number; tempo: Tempo } {
  return { rounds: 2, tempo: levelId === 'advanced' || levelId === 'expert' ? 'fast' : 'slow' };
}

/** A free-form practice setup. Matches played with it are never recorded. */
export interface CustomRules {
  roundMs: number;
  habits: string[];
  taskKinds: TaskKind[];
}

const optionOrder: OptionId[] = ['meaty', 'delayed', 'throw', 'shimmy'];

/** The level a match is played on: the chosen one, reshaped by any custom rules. */
export function levelFor(pack: Pack, config: { levelId: string; custom?: CustomRules }): Level {
  const base = pack.levels.find((l) => l.id === config.levelId);
  if (!base) throw new Error(`unknown level: ${config.levelId}`);
  if (!config.custom) return base;

  const { habits } = config.custom;
  const chosen = pack.habits.map((h) => h.id).filter((id) => habits.includes(id));
  if (chosen.length === 0) return base;

  const expert = pack.levels.find((l) => l.id === 'expert');
  const habitWeights = Object.fromEntries(
    chosen.map((id) => [id, base.habitWeights[id] ?? expert?.habitWeights[id] ?? 15]),
  );
  // Outside the basic four, some habits cannot be beaten without the delayed strike.
  const needsDelayed = chosen.some((id) => !drillPresets.basic.habitIds.includes(id));
  const optionIds = needsDelayed
    ? optionOrder.filter((id) => id === 'delayed' || base.optionIds.includes(id))
    : base.optionIds;
  return { ...base, habitWeights, optionIds };
}
