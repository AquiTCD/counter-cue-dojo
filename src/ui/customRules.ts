import type { MatchConfig } from '../core/match';
import { timing } from '../core/match';
import { taskKinds } from '../core/neutral';
import { levelFor, presetFor, type CustomRules } from '../core/presets';
import { canDeal, slotsFor } from '../core/scheduler';
import { sf6 } from '../packs/sf6';
import type { Settings } from '../storage';

const habitsOfLevel = (levelId: string): string[] => {
  const weights = sf6.levels.find((l) => l.id === levelId)?.habitWeights ?? {};
  return sf6.habits.map((h) => h.id).filter((id) => id in weights);
};

const levelRules = (levelId: string): CustomRules => ({
  roundMs: timing.round,
  habits: habitsOfLevel(levelId),
  taskKinds: [...taskKinds],
});

/** What the custom screen shows: the stored choices, or the selected level as it is. */
export const rulesOf = (settings: Settings): CustomRules => settings.customRules ?? levelRules(settings.levelId);

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && b.every((x) => a.includes(x));

/** Applies a change; rules matching the level are not stored, so they keep following it. */
export function withRules(settings: Settings, patch: Partial<CustomRules>): Settings {
  const next = { ...rulesOf(settings), ...patch };
  const base = levelRules(settings.levelId);
  const untouched =
    next.roundMs === base.roundMs && same(next.habits, base.habits) && same(next.taskKinds, base.taskKinds);
  return { ...settings, customRules: untouched ? null : next };
}

/** Picking another base level starts over from its habits and tempo. */
export function withLevel(settings: Settings, levelId: string): Settings {
  if (levelId === settings.levelId) return settings;
  const next = { ...settings, levelId, tempo: presetFor(levelId).tempo };
  return settings.customRules ? withRules(next, { habits: habitsOfLevel(levelId) }) : next;
}

/** A match started from the custom screen always carries its rules, so it is never recorded. */
export function customMatch(settings: Settings, seed: number): MatchConfig {
  const { levelId, rounds, tempo } = settings;
  return { levelId, rounds, tempo, seed, custom: rulesOf(settings) };
}

/** Why the chosen set cannot be played, or null if it can. */
export function blockedReason(settings: Settings): string | null {
  const rules = rulesOf(settings);
  if (rules.habits.length === 0) return '相手の癖を1つ以上選んでください';
  if (rules.taskKinds.length === 0) return '立ち回りを1つ以上選んでください';
  const level = levelFor(sf6, { levelId: settings.levelId, custom: rules });
  return canDeal(sf6, level, slotsFor(sf6, settings.rounds)) ? null : '1つの手で全部取れる組です。癖を足してください';
}
