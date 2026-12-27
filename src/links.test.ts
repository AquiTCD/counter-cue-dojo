import { expect, test } from 'vitest';
import { prLink } from './links';

test('an affiliate link needs both a URL and a connection', () => {
  expect(prLink('https://example.com/', true)).toBe('https://example.com/');
  expect(prLink('https://example.com/', false)).toBeNull();
  expect(prLink('', true)).toBeNull();
});
