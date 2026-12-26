import { expect, test } from 'vitest';
import { defaultSettings, loadSettings, recordBest, saveSettings, type Store } from './storage';

function memory(initial: Record<string, string> = {}): Store {
  const data = new Map(Object.entries(initial));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}

test('settings survive a round trip and broken data falls back', () => {
  const store = memory();
  saveSettings(store, { ...defaultSettings, rounds: 3 });
  expect(loadSettings(store).rounds).toBe(3);
  expect(loadSettings(memory({ 'ccd.v1.settings': '{oops' }))).toEqual(defaultSettings);
});

test('best rate only goes up, per mode', () => {
  const store = memory();
  expect(recordBest(store, 'intro-2-slow', 0.5)).toBeNull();
  expect(recordBest(store, 'intro-2-slow', 0.25)).toBe(0.5);
  expect(recordBest(store, 'intro-2-slow', 0.75)).toBe(0.5);
  expect(recordBest(store, 'intro-3-slow', 0.1)).toBeNull();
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

test('migrates legacy v1 default layout to v2 while preserving custom layouts', () => {
  const legacy = memory({
    'ccd.v1.settings': JSON.stringify({
      levelId: 'middle',
      buttonLayout: { tl: 'light', tr: 'offense', bl: 'throw', br: 'heavy' },
    }),
  });
  const upgraded = loadSettings(legacy);
  expect(upgraded.buttonLayout).toEqual({ tl: 'light', tr: 'heavy', bl: 'throw', br: 'offense' });
  expect(upgraded.layoutVersion).toBe(2);

  const customLayout = { tl: 'heavy', tr: 'light', bl: 'offense', br: 'throw' } as const;
  const custom = memory({
    'ccd.v1.settings': JSON.stringify({ buttonLayout: customLayout }),
  });
  expect(loadSettings(custom).buttonLayout).toEqual(customLayout);
});
