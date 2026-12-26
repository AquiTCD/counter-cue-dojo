import { describe, expect, it } from 'vitest';
import { computeSkeleton, lerpRig, RIG_POSES, sampleRigTrack } from './fighterRig';

describe('fighterRig', () => {
  it('computes finite, non-NaN joint positions for every key pose', () => {
    for (const pose of Object.values(RIG_POSES)) {
      const sk = computeSkeleton(pose);
      for (const joint of Object.values(sk)) {
        expect(Number.isFinite(joint.x)).toBe(true);
        expect(Number.isFinite(joint.y)).toBe(true);
      }
    }
  });

  it('keeps standing feet near floor line (y ~ 0)', () => {
    const sk = computeSkeleton(RIG_POSES.stand);
    expect(Math.abs(sk.frontFoot.y)).toBeLessThan(12);
    expect(Math.abs(sk.backFoot.y)).toBeLessThan(12);
  });

  it('lerpRig clamps out-of-range t and interpolates midpoint cleanly', () => {
    const low = lerpRig(RIG_POSES.stand, RIG_POSES.crouch, -1);
    const high = lerpRig(RIG_POSES.stand, RIG_POSES.crouch, 2);
    const mid = lerpRig(RIG_POSES.stand, RIG_POSES.crouch, 0.5);
    expect(low.hipY).toBe(RIG_POSES.stand.hipY);
    expect(high.hipY).toBe(RIG_POSES.crouch.hipY);
    expect(mid.hipY).toBeCloseTo((RIG_POSES.stand.hipY + RIG_POSES.crouch.hipY) / 2, 5);
  });

  it('sampleRigTrack smoothly moves across multi-keyframe sequences', () => {
    const track = [
      { t: 0, pose: RIG_POSES.stand },
      { t: 0.5, pose: RIG_POSES.lightJab },
      { t: 1, pose: RIG_POSES.stand },
    ];
    expect(sampleRigTrack(track, 0).hipX).toBe(RIG_POSES.stand.hipX);
    expect(sampleRigTrack(track, 0.5).hipX).toBe(RIG_POSES.lightJab.hipX);
    expect(sampleRigTrack(track, 1).hipX).toBe(RIG_POSES.stand.hipX);
  });

  it('produces distinctly different silhouettes for jab, heavy kick, throw whiff, parry, and DP', () => {
    const jab = computeSkeleton(RIG_POSES.lightJab);
    const heavy = computeSkeleton(RIG_POSES.heavyStrike);
    const whiff = computeSkeleton(RIG_POSES.throwWhiff);
    const parry = computeSkeleton(RIG_POSES.parryStance);
    const dp = computeSkeleton(RIG_POSES.reversalRise);

    // Light jab extends the lead fist forward horizontally
    expect(jab.frontHand.x).toBeGreaterThan(jab.shoulderCenter.x + 50);
    // Heavy strike lifts the front foot high into a kick
    expect(heavy.frontFoot.y).toBeLessThan(heavy.hip.y);
    // Throw whiff leans forward with both hands extended
    expect(whiff.frontHand.x).toBeGreaterThan(whiff.shoulderCenter.x + 40);
    expect(whiff.backHand.x).toBeGreaterThan(whiff.shoulderCenter.x + 30);
    // Parry keeps elbows tucked high near chest
    expect(parry.frontHand.y).toBeLessThan(parry.frontShoulder.y);
    // Reversal DP punches straight up skyward above head
    expect(dp.frontHand.y).toBeLessThan(dp.head.y - 30);
  });
});
