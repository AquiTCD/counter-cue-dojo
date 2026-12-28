import { expect, test } from 'vitest';
import type { DrillSummary } from './core/drill';
import type { Summary } from './core/summary';
import { sf6 } from './packs/sf6';
import {
  defaultSettings,
  deleteAllData,
  hasUnusableData,
  listConditions,
  loadHistory,
  loadSettings,
  matchCondition as toCondition,
  newRunId,
  recordBest,
  recordDrill,
  recordMatch,
  saveSettings,
  type DrillCondition,
  type MatchCondition,
  type Store,
} from './storage';

function memory(initial: Record<string, string> = {}): Store {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

test('settings survive a round trip and broken data falls back', () => {
  const store = memory();
  saveSettings(store, { ...defaultSettings, levelId: 'expert' });
  expect(loadSettings(store).levelId).toBe('expert');
  expect(loadSettings(memory({ 'ccd.v1.settings': '{oops' }))).toEqual(defaultSettings);
});

test('a storage that throws does not break the game', () => {
  const broken: Store = {
    getItem: () => {
      throw new Error('denied');
    },
    setItem: () => {
      throw new Error('quota');
    },
  };
  expect(loadSettings(broken)).toEqual(defaultSettings);
  expect(() => saveSettings(broken, defaultSettings)).not.toThrow();
});

const summary = (over: Partial<Summary> = {}): Summary => ({
  readRate: 0.5,
  neutralRate: 0.8,
  voided: false,
  interruptedTooOften: false,
  official: true,
  foresights: 0,
  score: 0,
  slots: [],
  ...over,
});

const match = (runId: string, over: Partial<Parameters<typeof recordMatch>[1]> = {}) => ({
  runId,
  playedAt: '2026-01-01T00:00:00.000Z',
  config: { levelId: 'intro', rounds: 2, tempo: 'slow' as const, seed: 1 },
  packVersion: sf6.version,
  hintsUsed: false,
  summary: summary(),
  ...over,
});

const drillSummary: DrillSummary = {
  mode: 'memory',
  levelId: 'middle',
  targetReps: 15,
  totalAttempts: 15,
  correctCount: 12,
  accuracy: 0.8,
  avgMs: 900,
  bestStreak: 5,
  habitStats: [],
};

const drill = (runId: string, over: Partial<Parameters<typeof recordDrill>[1]> = {}) => ({
  runId,
  playedAt: '2026-01-01T00:00:00.000Z',
  summary: drillSummary,
  packVersion: sf6.version,
  preset: 'standard' as const,
  cheatSheet: false,
  ...over,
});

const matchCondition: MatchCondition = {
  kind: 'match',
  levelId: 'intro',
  rounds: 2,
  tempo: 'slow',
  packVersion: sf6.version,
  hints: false,
};

const drillCondition: DrillCondition = {
  kind: 'drill',
  mode: 'memory',
  preset: 'standard',
  levelId: 'middle',
  packVersion: sf6.version,
  cheatSheet: false,
  reps: 15,
};

test('match history is kept per condition, hints included, in saved order', () => {
  const store = memory();
  recordMatch(store, match('a'));
  recordMatch(store, match('b', { hintsUsed: true }));
  recordMatch(store, match('d', { summary: summary({ readRate: 0.75 }) }));
  expect(loadHistory(store, matchCondition)).toEqual([
    { runId: 'a', playedAt: '2026-01-01T00:00:00.000Z', readRate: 0.5, neutralRate: 0.8 },
    { runId: 'd', playedAt: '2026-01-01T00:00:00.000Z', readRate: 0.75, neutralRate: 0.8 },
  ]);
  expect(loadHistory(store, { ...matchCondition, hints: true }).map((e) => e.runId)).toEqual(['b']);
  expect(listConditions(store)).toEqual([
    matchCondition,
    { ...matchCondition, hints: true },
  ]);
});

test('hints do not split records on levels where they have no effect', () => {
  const store = memory();
  const config = { levelId: 'middle', rounds: 2, tempo: 'slow' as const, seed: 1 };
  recordMatch(store, match('a', { config, hintsUsed: true }));
  recordMatch(store, match('b', { config, hintsUsed: false }));
  const condition: MatchCondition = { ...matchCondition, levelId: 'middle' };
  expect(listConditions(store)).toEqual([condition]);
  expect(loadHistory(store, condition).map((e) => e.runId)).toEqual(['a', 'b']);
});

test('unofficial matches and matches without a read rate are not saved', () => {
  const store = memory();
  recordMatch(store, match('a', { summary: summary({ readRate: null }) }));
  recordMatch(store, match('b', { summary: summary({ official: false }) }));
  expect(listConditions(store)).toEqual([]);
  expect(loadHistory(store, matchCondition)).toEqual([]);
});

test('drill history separates the cheat sheet and skips custom sets', () => {
  const store = memory();
  recordDrill(store, drill('a'));
  recordDrill(store, drill('b', { cheatSheet: true }));
  recordDrill(store, drill('c', { preset: null }));
  expect(loadHistory(store, drillCondition)).toEqual([
    { runId: 'a', playedAt: '2026-01-01T00:00:00.000Z', accuracy: 0.8, avgMs: 900 },
  ]);
  expect(loadHistory(store, { ...drillCondition, cheatSheet: true }).map((e) => e.runId)).toEqual(['b']);
  expect(listConditions(store)).toHaveLength(2);
});

test('the cheat sheet does not split reflex drills, which never show it', () => {
  const store = memory();
  const reflex = { ...drillSummary, mode: 'reflex' as const };
  recordDrill(store, drill('a', { summary: reflex, cheatSheet: true }));
  recordDrill(store, drill('b', { summary: reflex, cheatSheet: false }));
  expect(listConditions(store)).toEqual([{ ...drillCondition, mode: 'reflex' }]);
  expect(loadHistory(store, { ...drillCondition, mode: 'reflex' })).toHaveLength(2);
});

test('saving the same run again changes nothing, even under another condition', () => {
  const store = memory();
  recordMatch(store, match('a'));
  recordMatch(store, match('a'));
  recordMatch(store, match('a', { hintsUsed: true }));
  recordDrill(store, drill('z'));
  recordDrill(store, drill('z'));
  expect(loadHistory(store, matchCondition)).toHaveLength(1);
  expect(loadHistory(store, drillCondition)).toHaveLength(1);
  expect(listConditions(store)).toHaveLength(2);
});

test('each condition keeps only its latest 100 entries', () => {
  const store = memory();
  recordDrill(store, drill('other'));
  for (let i = 0; i < 101; i += 1) recordMatch(store, match(`r${i}`));
  const entries = loadHistory(store, matchCondition);
  expect(entries).toHaveLength(100);
  expect(entries[0]!.runId).toBe('r1');
  expect(entries[99]!.runId).toBe('r100');
  expect(loadHistory(store, drillCondition)).toHaveLength(1);
});

test('corrupted or foreign history values are ignored and can be saved over', () => {
  const good = { runId: 'ok', playedAt: 'x', readRate: 1, neutralRate: 1 };
  const values = [
    '{oops',
    'null',
    '42',
    '{"a":1}',
    '[null,1,"x",[],{}]',
    JSON.stringify([{ condition: { kind: 'nope' }, entries: [good] }]),
    JSON.stringify([{ condition: matchCondition, entries: 'x' }]),
    JSON.stringify([{ condition: matchCondition, entries: [null, { runId: 1 }, { ...good, readRate: 'high' }] }]),
  ];
  for (const value of values) {
    const store = memory({ 'ccd.v1.history': value });
    expect(listConditions(store)).toEqual([]);
    expect(loadHistory(store, matchCondition)).toEqual([]);
    recordMatch(store, match('new'));
    expect(loadHistory(store, matchCondition).map((e) => e.runId)).toEqual(['new']);
  }
  const mixed = memory({
    'ccd.v1.history': JSON.stringify([null, { condition: matchCondition, entries: [null, good] }]),
  });
  expect(loadHistory(mixed, matchCondition)).toEqual([good]);
});

test('the tutorial is unseen until it is saved', () => {
  expect(loadSettings(memory()).seenTutorial).toBe(false);
  const store = memory();
  saveSettings(store, { ...defaultSettings, seenTutorial: true });
  expect(loadSettings(store).seenTutorial).toBe(true);
});

test('the condition of a run just played is the one it was saved under', () => {
  const store = memory();
  const run = match('a', { hintsUsed: true });
  recordMatch(store, run);
  expect(listConditions(store)).toEqual([toCondition(run.config, run.packVersion, run.hintsUsed)]);
  // Hints only exist at the intro level.
  expect(toCondition({ levelId: 'middle', rounds: 1, tempo: 'fast' }, sf6.version, true).hints).toBe(false);
});

test('each run gets its own id', () => {
  expect(new Set(Array.from({ length: 100 }, newRunId)).size).toBe(100);
});

test('the best rate only goes up, split like the history', () => {
  const store = memory();
  expect(recordBest(store, matchCondition, 0.5)).toBeNull();
  expect(recordBest(store, matchCondition, 0.25)).toBe(0.5);
  expect(recordBest(store, matchCondition, 0.75)).toBe(0.5);
  expect(recordBest(store, matchCondition, 0.1)).toBe(0.75);
  expect(recordBest(store, { ...matchCondition, hints: true }, 0.1)).toBeNull();
  expect(recordBest(store, { ...matchCondition, rounds: 3 }, 0.1)).toBeNull();
});

test('saving a match reports whether it counts as a record', () => {
  const store = memory();
  expect(recordMatch(store, match('ok'))).toBe(true);
  expect(recordMatch(store, match('reference', { summary: summary({ official: false }) }))).toBe(false);
  expect(recordMatch(store, match('unread', { summary: summary({ readRate: null }) }))).toBe(false);
});

test('10 and 20 rep drills are separate series', () => {
  const store = memory();
  recordDrill(store, drill('a', { summary: { ...drillSummary, targetReps: 10 } }));
  recordDrill(store, drill('b', { summary: { ...drillSummary, targetReps: 20 } }));
  expect(listConditions(store).map((c) => (c.kind === 'drill' ? c.reps : null))).toEqual([10, 20]);
});

const customRules = { roundMs: 60_000, habits: ['guard', 'parry'], taskKinds: ['jump' as const] };

test('custom matches are never recorded', () => {
  const store = memory();
  const config = { levelId: 'intro', rounds: 2, tempo: 'slow' as const, seed: 1, custom: customRules };
  expect(recordMatch(store, match('a', { config }))).toBe(false);
  expect(listConditions(store)).toEqual([]);
});

test('deleting the data clears every key of the app, settings included, and nothing else', () => {
  const data = new Map(['ccd.v1.settings', 'ccd.v1.history', 'other', 'ccd.v1.bestsByCondition'].map((k) => [k, '1']));
  const store = {
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    removeItem: (key: string) => void data.delete(key),
  };
  expect(deleteAllData(store)).toBe(true);
  expect([...data.keys()]).toEqual(['other']);
});

test('a storage that refuses the deletion is reported', () => {
  const removeItem = () => {
    throw new Error('denied');
  };
  expect(deleteAllData({ length: 1, key: () => 'ccd.v1.settings', removeItem })).toBe(false);
});

test('the custom screen keeps its own choices, which leave the normal setup alone', () => {
  expect(loadSettings(memory()).custom).toBeNull();
  const store = memory();
  const custom = { levelId: 'expert', rounds: 3, tempo: 'fast' as const, rules: customRules };
  saveSettings(store, { ...defaultSettings, custom });
  expect(loadSettings(store)).toEqual({ ...defaultSettings, custom });
});

const savedSettings = (value: unknown) => memory({ 'ccd.v1.settings': JSON.stringify(value) });
const custom = { levelId: 'intro', rounds: 2, tempo: 'slow', rules: customRules };

test('nothing stored, everything the app writes, and an unreadable storage are no reason to delete', () => {
  expect(hasUnusableData(memory())).toBe(false);
  const store = memory();
  // An empty list is what the custom screen stores while the player is choosing.
  const choosing = { levelId: 'middle', rounds: 1, tempo: 'fast' as const, rules: { ...customRules, habits: [] } };
  saveSettings(store, { ...defaultSettings, custom: choosing });
  recordMatch(store, match('a'));
  recordBest(store, matchCondition, 0.5);
  recordDrill(store, drill('b'));
  expect(listConditions(store)).toHaveLength(2);
  expect(hasUnusableData(store)).toBe(false);
  expect(loadSettings(store).custom).toEqual(choosing);
  const denied = () => {
    throw new Error('denied');
  };
  expect(hasUnusableData({ getItem: denied, setItem: denied })).toBe(false);
});

test('settings with a value missing are completed from the defaults', () => {
  const store = savedSettings({ sound: false });
  expect(loadSettings(store)).toEqual({ ...defaultSettings, sound: false });
  expect(hasUnusableData(store)).toBe(false);
});

test.each([
  null,
  [],
  { levelId: 'nope' },
  { levelId: 3 },
  { sound: 'yes' },
  { seenHowTo: null },
  { controlScheme: 'pad' },
  { buttonLayout: null },
  { buttonLayout: 'x' },
  { buttonLayout: { tl: 'light' } },
  { buttonLayout: { tl: 'light', tr: 'light', bl: 'throw', br: 'offense' } },
  { buttonLayout: { tl: 'light', tr: 'heavy', bl: 'throw', br: 'jump' } },
  { custom: 5 },
  { custom: {} },
  { custom: { ...custom, rounds: 9 } },
  { custom: { ...custom, tempo: 'warp' } },
  { custom: { ...custom, levelId: 'nope' } },
  { custom: { ...custom, rules: { ...customRules, roundMs: 45_000 } } },
  { custom: { ...custom, rules: { ...customRules, habits: 'guard' } } },
  { custom: { ...custom, rules: { ...customRules, habits: ['x'] } } },
  { custom: { ...custom, rules: { ...customRules, taskKinds: ['fly'] } } },
])('bad settings (%j) are unusable, and load as the defaults', (value) => {
  expect(hasUnusableData(savedSettings(value))).toBe(true);
  expect(loadSettings(savedSettings(value))).toEqual(defaultSettings);
});

test('broken records, and those of another pack version, are unusable', () => {
  const entry = { runId: 'a', playedAt: 'x', readRate: 1, neutralRate: null };
  const history = (condition: unknown, entries: unknown = [entry]) =>
    memory({ 'ccd.v1.history': JSON.stringify([{ condition, entries }]) });
  expect(hasUnusableData(history(matchCondition))).toBe(false);
  const { reps: _, ...withoutReps } = drillCondition;
  for (const store of [
    history({ ...matchCondition, packVersion: sf6.version - 1 }),
    history({ ...matchCondition, levelId: 'nope' }),
    history({ ...drillCondition, preset: 'nope' }, []),
    history(withoutReps, []),
    history(matchCondition, [{ ...entry, readRate: 'high' }]),
    history(matchCondition, 'x'),
    memory({ 'ccd.v1.history': '{oops' }),
    memory({ 'ccd.v1.history': 'null' }),
    memory({ 'ccd.v1.bestsByCondition': '{"a":"high"}' }),
  ]) {
    expect(hasUnusableData(store)).toBe(true);
    expect(listConditions(store)).toEqual([]);
    expect(recordBest(store, matchCondition, 0.5)).toBeNull();
  }
});
