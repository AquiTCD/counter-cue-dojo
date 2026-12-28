import type { DrillMode, DrillPresetId, DrillSummary } from './core/drill';
import type { MatchConfig } from './core/match';
import { taskKinds } from './core/neutral';
import type { CustomRules } from './core/presets';
import type { Tempo } from './core/scheduler';
import type { Summary } from './core/summary';
import type { Control } from './input/gate';
import { sf6 } from './packs/sf6';

export const schemaVersion = 1;
export const currentLayoutVersion = 2;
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

const legacyDefaultButtonLayout: ButtonLayout = { tl: 'light', tr: 'offense', bl: 'throw', br: 'heavy' };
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
  layoutVersion: number;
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
  layoutVersion: currentLayoutVersion,
  custom: null,
};

export type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Storage can be unavailable or hold stale data; the game must still start. */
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

function isSameLayout(a: ButtonLayout, b: ButtonLayout): boolean {
  return a.tl === b.tl && a.tr === b.tr && a.bl === b.bl && a.br === b.br;
}

const isKnownLevel = (value: unknown): boolean => sf6.levels.some((level) => level.id === value);

/** Every attack control in exactly one corner, or one of them could never be pressed. */
function isButtonLayout(value: unknown): boolean {
  if (!isObject(value)) return false;
  const layout = value as Fields;
  const assigned = Object.keys(defaultButtonLayout).map((position) => layout[position]);
  return Object.values(defaultButtonLayout).every((control) => assigned.includes(control));
}

const customRoundMs = [30_000, 60_000, 90_000, 180_000];

/** Drops unknown habits and task kinds; rules left unplayable are dropped as a whole. */
function cleanCustomRules(value: unknown): CustomRules | null {
  if (!isObject(value)) return null;
  const { roundMs, habits, taskKinds: kinds } = value as Fields;
  if (typeof roundMs !== 'number' || !customRoundMs.includes(roundMs)) return null;
  if (!Array.isArray(habits) || !Array.isArray(kinds)) return null;
  const knownHabits = sf6.habits.map((h) => h.id).filter((id) => habits.includes(id));
  const knownKinds = taskKinds.filter((kind) => kinds.includes(kind));
  return knownHabits.length > 0 && knownKinds.length > 0
    ? { roundMs, habits: knownHabits, taskKinds: knownKinds }
    : null;
}

function cleanCustom(value: unknown): CustomSettings | null {
  if (!isObject(value)) return null;
  const { levelId, rounds, tempo, rules } = value as unknown as CustomSettings;
  if (!isKnownLevel(levelId) || ![1, 2, 3].includes(rounds) || (tempo !== 'slow' && tempo !== 'fast')) return null;
  return { levelId, rounds, tempo, rules: cleanCustomRules(rules) };
}

export function loadSettings(store: Store): Settings {
  const saved = read<Partial<Settings>>(store, 'settings', {}, isObject);
  const merged: Settings = { ...defaultSettings, ...saved };
  if ((saved.layoutVersion ?? 1) < currentLayoutVersion) {
    if (!saved.buttonLayout || isSameLayout(saved.buttonLayout, legacyDefaultButtonLayout)) {
      merged.buttonLayout = { ...defaultButtonLayout };
    }
    merged.layoutVersion = currentLayoutVersion;
  }
  if (!isKnownLevel(merged.levelId)) merged.levelId = defaultSettings.levelId;
  if (merged.controlScheme !== 'lever' && merged.controlScheme !== 'stick') {
    merged.controlScheme = defaultSettings.controlScheme;
  }
  if (!isButtonLayout(merged.buttonLayout)) merged.buttonLayout = { ...defaultButtonLayout };
  merged.custom = cleanCustom(merged.custom);
  return merged;
}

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
  /** Accuracy over 10 reps moves twice as far per miss as over 20. Missing on early records. */
  reps?: number;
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
      : [c.kind, c.mode, c.preset, c.levelId, c.packVersion, c.cheatSheet, c.reps ?? null],
  );
}

type Fields = Record<string, unknown>;

const isNumberOrNull = (value: unknown): boolean => value === null || Number.isFinite(value);

function isCondition(value: unknown): value is HistoryCondition {
  if (!isObject(value)) return false;
  const c = value as Fields;
  if (typeof c.levelId !== 'string' || !Number.isFinite(c.packVersion)) return false;
  if (c.kind === 'match') {
    return (
      Number.isFinite(c.rounds) &&
      typeof c.tempo === 'string' &&
      typeof c.hints === 'boolean'
    );
  }
  return (
    c.kind === 'drill' && typeof c.mode === 'string' && typeof c.preset === 'string' && typeof c.cheatSheet === 'boolean'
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

/** Bests are split like the history. The older `bests` key, keyed without pack version or hints, is left unread. */
const bestsKey = 'bestsByCondition';

/** Saves the rate if it beats the condition's best, and returns the previous best. */
export function recordBest(store: Store, condition: MatchCondition, rate: number): number | null {
  const bests = read<Record<string, number>>(store, bestsKey, {}, isObject);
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
