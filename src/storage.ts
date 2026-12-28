import { drillPresets, type DrillMode, type DrillPresetId, type DrillSummary } from './core/drill';
import type { MatchConfig } from './core/match';
import { taskKinds } from './core/neutral';
import type { CustomRules } from './core/presets';
import type { Tempo } from './core/scheduler';
import type { Summary } from './core/summary';
import type { Control } from './input/gate';
import { sf6 } from './packs/sf6';

export const schemaVersion = 1;
const prefix = `ccd.v${schemaVersion}.`;
const historyLimit = 100;

/** 'lever': discrete direction buttons (a leverless/Hitbox-style control, what this game has
 *  always had). 'stick': a draggable virtual stick in the same spot, quantized to the same
 *  8-way discrete directions underneath — both drive the exact same Control set. */
export type ControlScheme = 'lever' | 'stick';

/** The four attack-side controls, each assigned to one grid corner (`ButtonPosition`). */
export type AttackControl = Extract<Control, 'light' | 'heavy' | 'throw' | 'offense'>;
export type ButtonPosition = 'tl' | 'tr' | 'bl' | 'br';
export type ButtonLayout = Record<ButtonPosition, AttackControl>;

export const defaultButtonLayout: ButtonLayout = { tl: 'light', tr: 'heavy', bl: 'throw', br: 'offense' };

/** The custom screen's own choices, apart from the normal setup's. */
export interface CustomSettings {
  levelId: string;
  rounds: number;
  tempo: Tempo;
  /** Null follows the base level. */
  rules: CustomRules | null;
}

export interface Settings {
  levelId: string;
  sound: boolean;
  hints: boolean;
  seenHowTo: boolean;
  /** Set by finishing or skipping the tutorial, so it is offered only once. */
  seenTutorial: boolean;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  /** Null until something is chosen on the custom screen. */
  custom: CustomSettings | null;
}

export const defaultSettings: Settings = {
  levelId: 'intro',
  sound: true,
  hints: true,
  seenHowTo: false,
  seenTutorial: false,
  controlScheme: 'lever',
  buttonLayout: defaultButtonLayout,
  custom: null,
};

export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Storage can be unavailable or hold bad data; the game must still start. */
function read<T>(store: Store, key: string, fallback: T, valid: (value: unknown) => boolean): T {
  try {
    const raw = store.getItem(prefix + key);
    if (raw === null) return fallback;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(store: Store, key: string, value: unknown): void {
  try {
    store.setItem(prefix + key, JSON.stringify(value));
  } catch {
    // Private mode or a full quota: keep playing without saving.
  }
}

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);

const isKnownLevel = (value: unknown): boolean => sf6.levels.some((level) => level.id === value);

/** Every attack control in exactly one corner, or one of them could never be pressed. */
function isButtonLayout(value: unknown): boolean {
  if (!isObject(value)) return false;
  const layout = value as Fields;
  const assigned = Object.keys(defaultButtonLayout).map((position) => layout[position]);
  return Object.values(defaultButtonLayout).every((control) => assigned.includes(control));
}

const customRoundMs = [30_000, 60_000, 90_000, 180_000];

const isTempo = (value: unknown): boolean => value === 'slow' || value === 'fast';

const isListOf = (value: unknown, known: readonly string[]): boolean =>
  Array.isArray(value) && value.every((item) => known.includes(item));

/** Empty lists are valid: the custom screen stores them while the player is choosing. */
function isCustomRules(value: unknown): boolean {
  if (!isObject(value)) return false;
  const { roundMs, habits, taskKinds: kinds } = value as Fields;
  return (
    customRoundMs.includes(roundMs as number) &&
    isListOf(habits, sf6.habits.map((h) => h.id)) &&
    isListOf(kinds, taskKinds)
  );
}

function isCustomSettings(value: unknown): boolean {
  if (!isObject(value)) return false;
  const { levelId, rounds, tempo, rules } = value as Fields;
  return (
    isKnownLevel(levelId) &&
    [1, 2, 3].includes(rounds as number) &&
    isTempo(tempo) &&
    (rules === null || isCustomRules(rules))
  );
}

const flags = ['sound', 'hints', 'seenHowTo', 'seenTutorial'] as const;

/** A missing value takes its default; a wrong one makes the settings unusable. */
function isSettings(value: unknown): boolean {
  if (!isObject(value)) return false;
  const s = { ...defaultSettings, ...(value as Partial<Settings>) };
  return (
    isKnownLevel(s.levelId) &&
    flags.every((flag) => typeof s[flag] === 'boolean') &&
    (s.controlScheme === 'lever' || s.controlScheme === 'stick') &&
    isButtonLayout(s.buttonLayout) &&
    (s.custom === null || isCustomSettings(s.custom))
  );
}

export const loadSettings = (store: Store): Settings => ({
  ...defaultSettings,
  ...read<Partial<Settings>>(store, 'settings', {}, isSettings),
});

export const saveSettings = (store: Store, settings: Settings): void => write(store, 'settings', settings);

/** Runs are only comparable within one condition, so each has its own series. */
export interface MatchCondition {
  kind: 'match';
  levelId: string;
  rounds: number;
  tempo: Tempo;
  packVersion: number;
  hints: boolean;
}

export interface DrillCondition {
  kind: 'drill';
  mode: DrillMode;
  preset: DrillPresetId;
  levelId: string;
  packVersion: number;
  cheatSheet: boolean;
  /** Accuracy over 10 reps moves twice as far per miss as over 20. */
  reps: number;
}

export type HistoryCondition = MatchCondition | DrillCondition;

interface Run {
  /** Unique per run; saving the same one again is ignored. */
  runId: string;
  playedAt: string;
}

export interface MatchEntry extends Run {
  readRate: number;
  neutralRate: number | null;
}

export interface DrillEntry extends Run {
  accuracy: number;
  avgMs: number | null;
}

export type HistoryEntry<C extends HistoryCondition = HistoryCondition> = C extends MatchCondition
  ? MatchEntry
  : DrillEntry;

interface Series {
  condition: HistoryCondition;
  entries: (MatchEntry | DrillEntry)[];
}

export function conditionKey(c: HistoryCondition): string {
  return JSON.stringify(
    c.kind === 'match'
      ? [c.kind, c.levelId, c.rounds, c.tempo, c.packVersion, c.hints]
      : [c.kind, c.mode, c.preset, c.levelId, c.packVersion, c.cheatSheet, c.reps],
  );
}

type Fields = Record<string, unknown>;

const isNumberOrNull = (value: unknown): boolean => value === null || Number.isFinite(value);

/** Records of another pack version were played on other rules, so they cannot be used either. */
function isCondition(value: unknown): value is HistoryCondition {
  if (!isObject(value)) return false;
  const c = value as Fields;
  // An earlier pack's records are still readable: they are kept, apart from the current ones.
  if (!isKnownLevel(c.levelId) || !Number.isFinite(c.packVersion)) return false;
  if (c.kind === 'match') return Number.isFinite(c.rounds) && isTempo(c.tempo) && typeof c.hints === 'boolean';
  return (
    c.kind === 'drill' &&
    (c.mode === 'reflex' || c.mode === 'memory') &&
    Object.hasOwn(drillPresets, String(c.preset)) &&
    typeof c.cheatSheet === 'boolean' &&
    Number.isFinite(c.reps)
  );
}

function isEntry(value: unknown, kind: HistoryCondition['kind']): boolean {
  if (!isObject(value)) return false;
  const e = value as Fields;
  if (typeof e.runId !== 'string' || typeof e.playedAt !== 'string') return false;
  return kind === 'match'
    ? Number.isFinite(e.readRate) && isNumberOrNull(e.neutralRate)
    : Number.isFinite(e.accuracy) && isNumberOrNull(e.avgMs);
}

/** Drops whatever is not a well-formed series or entry, so one bad value does not hide the rest. */
function loadSeries(store: Store): Series[] {
  return read<unknown[]>(store, 'history', [], Array.isArray).flatMap((item) => {
    if (!isObject(item)) return [];
    const { condition, entries } = item as Fields;
    if (!isCondition(condition) || !Array.isArray(entries)) return [];
    const valid = entries.filter((e) => isEntry(e, condition.kind)) as Series['entries'];
    return valid.length > 0 ? [{ condition, entries: valid }] : [];
  });
}

function addEntry(store: Store, condition: HistoryCondition, entry: MatchEntry | DrillEntry): void {
  const all = loadSeries(store);
  if (all.some((s) => s.entries.some((e) => e.runId === entry.runId))) return;
  const key = conditionKey(condition);
  let series = all.find((s) => conditionKey(s.condition) === key);
  if (!series) {
    series = { condition, entries: [] };
    all.push(series);
  }
  series.entries = [...series.entries, entry].slice(-historyLimit);
  write(store, 'history', all);
}

export const newRunId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** The series a match belongs to. */
export function matchCondition(
  config: Pick<MatchConfig, 'levelId' | 'rounds' | 'tempo'>,
  packVersion: number,
  hintsUsed: boolean,
): MatchCondition {
  const { levelId, rounds, tempo } = config;
  // Only the intro level shows hints, so elsewhere the toggle must not split the series.
  return { kind: 'match', levelId, rounds, tempo, packVersion, hints: levelId === 'intro' && hintsUsed };
}

/** Bests are split like the history. */
const bestsKey = 'bestsByCondition';

const isBests = (value: unknown): boolean => isObject(value) && Object.values(value as Fields).every(Number.isFinite);

/** Saves the rate if it beats the condition's best, and returns the previous best. */
export function recordBest(store: Store, condition: MatchCondition, rate: number): number | null {
  const bests = read<Record<string, number>>(store, bestsKey, {}, isBests);
  const key = conditionKey(condition);
  const previous = bests[key] ?? null;
  if (previous === null || rate > previous) write(store, bestsKey, { ...bests, [key]: rate });
  return previous;
}

/** Adds an official match with a read rate, and says whether it was one; anything else is not a record. */
export function recordMatch(
  store: Store,
  run: Run & { config: MatchConfig; packVersion: number; hintsUsed: boolean; summary: Summary },
): boolean {
  const { readRate, neutralRate, official } = run.summary;
  if (run.config.custom || !official || readRate === null) return false;
  addEntry(
    store,
    matchCondition(run.config, run.packVersion, run.hintsUsed),
    { runId: run.runId, playedAt: run.playedAt, readRate, neutralRate },
  );
  return true;
}

/** Adds a finished drill. `preset` is null for a custom set, which is not saved. */
export function recordDrill(
  store: Store,
  run: Run & { summary: DrillSummary; packVersion: number; preset: DrillPresetId | null; cheatSheet: boolean },
): void {
  if (run.preset === null) return;
  const { mode, levelId, accuracy, avgMs, targetReps } = run.summary;
  addEntry(
    store,
    // Only memory drills show the cheat sheet, whatever the toggle was left at.
    {
      kind: 'drill',
      mode,
      preset: run.preset,
      levelId,
      packVersion: run.packVersion,
      cheatSheet: mode === 'memory' && run.cheatSheet,
      reps: targetReps,
    },
    { runId: run.runId, playedAt: run.playedAt, accuracy, avgMs },
  );
}

/** Conditions that have at least one entry, in the order they were first saved. */
export const listConditions = (store: Store): HistoryCondition[] => loadSeries(store).map((s) => s.condition);

/** One condition's entries, oldest first. */
export function loadHistory<C extends HistoryCondition>(store: Store, condition: C): HistoryEntry<C>[] {
  const key = conditionKey(condition);
  const series = loadSeries(store).find((s) => conditionKey(s.condition) === key);
  return (series?.entries ?? []) as HistoryEntry<C>[];
}

const isHistory = (value: unknown): boolean =>
  Array.isArray(value) &&
  value.every((item) => {
    if (!isObject(item)) return false;
    const { condition, entries } = item as Fields;
    return isCondition(condition) && Array.isArray(entries) && entries.every((e) => isEntry(e, condition.kind));
  });

/** Whether something is stored that the app cannot use as it is. Nothing stored, or no storage at all, is fine. */
export function hasUnusableData(store: Store): boolean {
  const checks: [string, (value: unknown) => boolean][] = [
    ['settings', isSettings],
    ['history', isHistory],
    [bestsKey, isBests],
  ];
  return checks.some(([key, valid]) => {
    let raw: string | null;
    try {
      raw = store.getItem(prefix + key);
    } catch {
      return false;
    }
    if (raw === null) return false;
    try {
      return !valid(JSON.parse(raw));
    } catch {
      return true;
    }
  });
}

/** Deletes everything the app has stored, settings included. Says whether storage allowed it. */
export function deleteAllData(store: Pick<Storage, 'length' | 'key' | 'removeItem'>): boolean {
  try {
    const keys = Array.from({ length: store.length }, (_, i) => store.key(i));
    for (const key of keys) if (key?.startsWith('ccd.')) store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
