import type { Decision, MatchConfig } from './core/match';
import type { Tempo } from './core/scheduler';
import type { Control } from './input/gate';

export const schemaVersion = 1;
export const currentLayoutVersion = 2;
const prefix = `ccd.v${schemaVersion}.`;
const logLimit = 50;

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

export interface Settings {
  levelId: string;
  rounds: number;
  tempo: Tempo;
  sound: boolean;
  hints: boolean;
  seenHowTo: boolean;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  layoutVersion: number;
}

export const defaultSettings: Settings = {
  levelId: 'intro',
  rounds: 2,
  tempo: 'slow',
  sound: true,
  hints: true,
  seenHowTo: false,
  controlScheme: 'lever',
  buttonLayout: defaultButtonLayout,
  layoutVersion: currentLayoutVersion,
};

export interface MatchLog extends MatchConfig {
  packId: string;
  packVersion: number;
  playedAt: string;
  neutralHits: number;
  neutralMisses: number;
  voided: boolean;
  decisions: Decision[];
}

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

export function loadSettings(store: Store): Settings {
  const saved = read<Partial<Settings>>(store, 'settings', {}, isObject);
  const merged: Settings = { ...defaultSettings, ...saved };
  if ((saved.layoutVersion ?? 1) < currentLayoutVersion) {
    if (!saved.buttonLayout || isSameLayout(saved.buttonLayout, legacyDefaultButtonLayout)) {
      merged.buttonLayout = { ...defaultButtonLayout };
    }
    merged.layoutVersion = currentLayoutVersion;
  }
  return merged;
}

export const saveSettings = (store: Store, settings: Settings): void => write(store, 'settings', settings);

export const modeKey = (c: Pick<MatchConfig, 'levelId' | 'rounds' | 'tempo'>): string =>
  `${c.levelId}-${c.rounds}-${c.tempo}`;

export const loadBests = (store: Store): Record<string, number> => read(store, 'bests', {}, isObject);

/** Saves the rate if it beats the mode's best, and returns the previous best. */
export function recordBest(store: Store, mode: string, rate: number): number | null {
  const bests = loadBests(store);
  const previous = bests[mode] ?? null;
  if (previous === null || rate > previous) write(store, 'bests', { ...bests, [mode]: rate });
  return previous;
}

export const loadLogs = (store: Store): MatchLog[] => read(store, 'logs', [], Array.isArray);

export const appendLog = (store: Store, log: MatchLog): void =>
  write(store, 'logs', [...loadLogs(store), log].slice(-logLimit));
