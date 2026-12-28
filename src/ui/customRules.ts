import type { MatchConfig } from '../core/match';
import { timing } from '../core/match';
import { taskKinds } from '../core/neutral';
import { levelFor, presetFor, type CustomRules } from '../core/presets';
import { canDeal, slotsFor } from '../core/scheduler';
import { sf6 } from '../packs/sf6';
import type { CustomSettings, Settings } from '../storage';

const habitsOfLevel = (levelId: string): string[] => {
  const weights = sf6.levels.find((l) => l.id === levelId)?.habitWeights ?? {};
  return sf6.habits.map((h) => h.id).filter((id) => id in weights);
};

const levelRules = (levelId: string): CustomRules => ({
  roundMs: timing.round,
  habits: habitsOfLevel(levelId),
  taskKinds: [...taskKinds],
});

/** What the custom screen opens with: its own stored choices, or the normal setup's level until there are any. */
export const customOf = ({ custom, levelId }: Settings): CustomSettings =>
  custom ?? { levelId, ...presetFor(levelId), rules: null };

export const rulesOf = (custom: CustomSettings): CustomRules => custom.rules ?? levelRules(custom.levelId);

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && b.every((x) => a.includes(x));

/** Applies a change; rules matching the level are not stored, so they keep following it. */
export function withRules(custom: CustomSettings, patch: Partial<CustomRules>): CustomSettings {
  const next = { ...rulesOf(custom), ...patch };
  const base = levelRules(custom.levelId);
  const untouched =
    next.roundMs === base.roundMs && same(next.habits, base.habits) && same(next.taskKinds, base.taskKinds);
  return { ...custom, rules: untouched ? null : next };
}

/** Picking another base level starts over from its habits and tempo. */
export function withLevel(custom: CustomSettings, levelId: string): CustomSettings {
  if (levelId === custom.levelId) return custom;
  const next = { ...custom, levelId, tempo: presetFor(levelId).tempo };
  return custom.rules ? withRules(next, { habits: habitsOfLevel(levelId) }) : next;
}

/** A match started from the custom screen always carries its rules, so it is never recorded. */
export function customMatch(custom: CustomSettings, seed: number): MatchConfig {
  const { levelId, rounds, tempo } = custom;
  return { levelId, rounds, tempo, seed, custom: rulesOf(custom) };
}

/** Why the chosen set cannot be played, or null if it can. */
export function blockedReason(custom: CustomSettings): string | null {
  const rules = rulesOf(custom);
  if (rules.habits.length === 0) return '相手の癖を1つ以上選んでください';
  if (rules.taskKinds.length === 0) return '立ち回りを1つ以上選んでください';
  const level = levelFor(sf6, { levelId: custom.levelId, custom: rules });
  return canDeal(sf6, level, slotsFor(sf6, custom.rounds)) ? null : '1つの手で全部取れる組です。癖を足してください';
}
