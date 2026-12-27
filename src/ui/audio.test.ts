import { describe, expect, it } from 'vitest';
import { allSounds, analyzeBuffer, play, setSoundEnabled } from './audio';

const clip = (data: number[]) =>
  ({ length: data.length, sampleRate: 10, numberOfChannels: 1, getChannelData: () => Float32Array.from(data) }) as unknown as AudioBuffer;

describe('audio', () => {
  it('registers all 26 unique sound keys', () => {
    expect(allSounds).toHaveLength(26);
    expect(new Set(allSounds).size).toBe(26);
  });

  it('drops a silent clip, so the synthesized sound plays instead', () => {
    expect(analyzeBuffer(clip([0, 0.001, 0]))).toBeNull();
    expect(analyzeBuffer(clip([0, 0.5, 0]))).toMatchObject({ offsetSec: 0.1 });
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
