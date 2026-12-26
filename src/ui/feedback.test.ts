import { describe, expect, it } from 'vitest';
import { comboCutInSounds, observationFeedback, shimmyOutcomeFeedback, streakPitch } from './feedback';

const allObservations = [
  'blocked',
  'guarding',
  'thrown',
  'teched',
  'techWhiff',
  'counterHit',
  'gotHit',
  'jabHit',
  'lateJab',
  'reversal',
  'reversalWhiff',
  'jumpCaught',
  'jumped',
  'jumpedAway',
  'throwJumped',
  'parried',
  'parryThrown',
  'parryWhiff',
];

describe('feedback', () => {
  it('maps every SF6 observation to non-empty sound cues and bounded juice values', () => {
    for (const obs of allObservations) {
      const fb = observationFeedback(obs, 'safe');
      expect(fb.sounds.length).toBeGreaterThanOrEqual(1);
      expect(fb.juice.trauma).toBeGreaterThanOrEqual(0);
      expect(fb.juice.trauma).toBeLessThanOrEqual(1);
      expect(fb.juice.stopMs).toBeGreaterThanOrEqual(0);
      expect(fb.juice.stopMs).toBeLessThanOrEqual(150);
    }
  });

  it('upgrades decisive read verdicts with the read chime, Issen flash, and weighty hit-stop', () => {
    for (const obs of allObservations) {
      const fb = observationFeedback(obs, 'read');
      expect(fb.sounds.some((s) => s.sound === 'read')).toBe(true);
      expect(fb.juice.issen).toBe(true);
      expect(fb.juice.stopMs).toBeGreaterThanOrEqual(105);
    }
  });

  it('builds layered 3-hit combo sound schedules for slots A, B, and C', () => {
    for (const slotId of ['A', 'B', 'C']) {
      const cues = comboCutInSounds(slotId);
      expect(cues.length).toBeGreaterThanOrEqual(4);
      expect(cues.length).toBeLessThanOrEqual(5);
      expect(cues[0]!.sound).toBe('taiko');
    }
  });

  it('scales streakPitch upward smoothly and caps it', () => {
    expect(streakPitch(0)).toBe(1);
    expect(streakPitch(1)).toBe(1);
    expect(streakPitch(3)).toBeGreaterThan(streakPitch(2));
    expect(streakPitch(20)).toBe(streakPitch(7));
  });

  it('shimmyOutcomeFeedback never replays bait SFX after shimmyConfirm', () => {
    const revHit = shimmyOutcomeFeedback('reversalWhiff', true, 'read');
    expect(revHit.sounds.some((s) => s.sound === 'hit')).toBe(true);
    expect(revHit.sounds.some((s) => s.sound === 'read')).toBe(true);
    expect(revHit.sounds.some((s) => s.sound === 'reversal')).toBe(false);

    const parryHit = shimmyOutcomeFeedback('parryWhiff', true, 'read');
    expect(parryHit.sounds.some((s) => s.sound === 'shatter')).toBe(true);
    expect(parryHit.sounds.some((s) => s.sound === 'parry')).toBe(false);

    const techFail = shimmyOutcomeFeedback('techWhiff', false, 'miss');
    expect(techFail.sounds.map((s) => s.sound)).toEqual(['bad']);
    expect(techFail.sounds.some((s) => s.sound === 'whiffSwing')).toBe(false);
  });
});
