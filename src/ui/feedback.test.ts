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

  it('upgrades decisive read verdicts with readSuccess, read chime, Issen flash, and weighty hit-stop', () => {
    for (const obs of allObservations) {
      const fb = observationFeedback(obs, 'read');
      expect(fb.sounds.some((s) => s.sound === 'read')).toBe(true);
      expect(fb.sounds.some((s) => s.sound === 'readSuccess')).toBe(true);
      expect(fb.juice.issen).toBe(true);
      expect(fb.juice.stopMs).toBeGreaterThanOrEqual(105);
    }
  });

  it('builds distinct sound schedules for antiairDash, sweepCombo, and guardString', () => {
    const dash = comboCutInSounds('antiairDash');
    expect(dash[0]!.sound).toBe('taiko');
    expect(dash.some((s) => s.sound === 'jumpWhoosh')).toBe(true);
    expect(dash.some((s) => s.sound === 'hit')).toBe(false);

    const sweep = comboCutInSounds('sweepCombo');
    expect(sweep[0]!.sound).toBe('taiko');
    expect(sweep.some((s) => s.sound === 'hit')).toBe(true);
    expect(sweep.some((s) => s.sound === 'throwSlam')).toBe(true);

    const guard = comboCutInSounds('guardString');
    expect(guard[0]!.sound).toBe('taiko');
    expect(guard.some((s) => s.sound === 'soft')).toBe(true);
    expect(guard.some((s) => s.sound === 'hit')).toBe(false);
  });

  it('uses guard SFX for jabHit and flags miss verdicts with readFail and safe verdicts with uiConfirm', () => {
    const jab = observationFeedback('jabHit', 'probe');
    expect(jab.sounds.some((s) => s.sound === 'soft')).toBe(true);
    expect(jab.sounds.some((s) => s.sound === 'damage')).toBe(false);

    const miss = observationFeedback('blocked', 'miss');
    expect(miss.sounds.some((s) => s.sound === 'readFail')).toBe(true);
    expect(miss.juice.flashColor).toBe(0xd92b1e);

    const safe = observationFeedback('blocked', 'safe');
    expect(safe.sounds.some((s) => s.sound === 'uiConfirm')).toBe(true);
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
    expect(techFail.sounds.map((s) => s.sound)).toEqual(['readFail']);
    expect(techFail.sounds.some((s) => s.sound === 'whiffSwing')).toBe(false);
  });
});
