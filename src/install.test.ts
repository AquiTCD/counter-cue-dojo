import { expect, test } from 'vitest';
import { installMode, isIos } from './install';

const ipadDesktopUa = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15';

test('recognises iPhone and an iPad that calls itself a Mac', () => {
  expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe(true);
  expect(isIos(ipadDesktopUa, 5)).toBe(true);
  expect(isIos(ipadDesktopUa, 0)).toBe(false);
});

test('offers what the device can do, and nothing once installed', () => {
  expect(installMode({ installed: false, ios: false, canPrompt: true })).toBe('prompt');
  expect(installMode({ installed: false, ios: true, canPrompt: false })).toBe('iosGuide');
  expect(installMode({ installed: false, ios: false, canPrompt: false })).toBeNull();
  expect(installMode({ installed: true, ios: true, canPrompt: true })).toBeNull();
});
