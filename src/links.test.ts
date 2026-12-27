import { expect, test } from 'vitest';
import { affiliateLabel, affiliateLeads, affiliateUrl, pickLead, prLink } from './links';

test('an affiliate link needs both a URL and a connection', () => {
  expect(prLink('https://example.com/', true)).toBe('https://example.com/');
  expect(prLink('https://example.com/', false)).toBeNull();
  expect(prLink('', true)).toBeNull();
});

test('the shop link goes through Rakuten and says where it leads', () => {
  expect(new URL(affiliateUrl).host).toBe('hb.afl.rakuten.co.jp');
  expect(affiliateLabel).toContain('楽天市場店');
});

test('every lead-in can be drawn', () => {
  expect(affiliateLeads.map((_, i) => pickLead(() => i / affiliateLeads.length))).toEqual([...affiliateLeads]);
});
