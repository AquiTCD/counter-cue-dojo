import { describe, expect, it, vi } from 'vitest';
import { allSounds, analyzeBuffer, play, setSoundEnabled, uiSound } from './audio';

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
      expect(() => play(s, { rate: 1.1, gain: 0.5, delaySec: 0.1 })).not.toThrow();
    }
    setSoundEnabled(true);
    expect(() => play('uiClick')).not.toThrow();
  });

  it('unlocks audio with the first menu sound, and that sound is heard', () => {
    const oscillator = () => ({
      frequency: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
      connect: (node: unknown) => node,
      start: vi.fn(),
      stop: vi.fn(),
    });
    const context = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {}),
      createOscillator: vi.fn(oscillator),
      createGain: () => ({ gain: oscillator().frequency, connect: (node: unknown) => node }),
    };
    vi.stubGlobal('AudioContext', function AudioContext() {
      return context;
    });
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    uiSound('uiClick');
    vi.unstubAllGlobals();
    expect(context.resume).toHaveBeenCalledOnce();
    expect(context.createOscillator).toHaveBeenCalledOnce();
  });
});
