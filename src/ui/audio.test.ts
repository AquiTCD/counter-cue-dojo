import { describe, expect, it } from 'vitest';
import { allSounds, play, setSoundEnabled } from './audio';

describe('audio', () => {
  it('registers all 27 unique sound keys', () => {
    expect(allSounds).toHaveLength(27);
    expect(new Set(allSounds).size).toBe(27);
  });

  it('never throws when uninitialized or disabled', () => {
    setSoundEnabled(false);
    for (const s of allSounds) {
      expect(() => play(s, { rate: 1.1, gain: 0.5, delaySec: 0.1, maxDurationSec: 0.2 })).not.toThrow();
    }
    setSoundEnabled(true);
    expect(() => play('uiClick')).not.toThrow();
  });
});
