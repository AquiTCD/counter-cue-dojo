import type { Verdict } from '../../core/judge';
import { timing, type Match } from '../../core/match';
import { heavyPokeStartupMs, heavyPokeWhiffLockMs, keiseiWhiffLockMs, taskLimits } from '../../core/neutral';
import { scenes, slotPoses, type Pose } from '../scenes';
import { lerpRig, RIG_POSES, sampleRigTrack, type RigPose } from './fighterRig';

/** Poses a wind-up frame can show, on top of the base `Pose` set the SVG fallback understands. */
export type StagePose = Pose | 'jump-windup' | 'rush-windup' | 'whiff-windup';

/** Maps a wind-up-only pose down to its closest base `Pose`, for the no-Pixi SVG fallback. */
export function toBasePose(pose: StagePose): Pose {
  if (pose === 'jump-windup') return 'stand';
  if (pose === 'rush-windup') return 'stand';
  if (pose === 'whiff-windup') return 'stand';
  return pose;
}

export interface FighterAfterimage {
  x: number;
  y: number;
  alpha: number;
  rotation: number;
  rig: RigPose;
}

export type StageVfx =
  | {
      kind: 'slash';
      x: number;
      y: number;
      radius: number;
      dir: 1 | -1;
      color: number;
      progress: number;
      heavy?: boolean;
    }
  | { kind: 'impact'; x: number; y: number; color: number; progress: number; big?: boolean }
  | { kind: 'dust'; x: number; y: number; dir: 1 | -1; progress: number }
  | { kind: 'screenSlash'; y: number; angle: number; color: number; progress: number }
  | { kind: 'ring'; x: number; y: number; radius: number; color: number; progress: number }
  | { kind: 'thrust'; x: number; y: number; length: number; dir: 1 | -1; color: number; progress: number }
  | {
      kind: 'shield';
      x: number;
      y: number;
      radius: number;
      color: number;
      progress: number;
      style: 'guard' | 'parry' | 'shatter';
    }
  | { kind: 'grab'; x: number; y: number; color: number; progress: number; style: 'grab' | 'tech' | 'whiff' }
  | { kind: 'flamePillar'; x: number; y: number; height: number; color: number; progress: number };

export interface StageFighterView {
  pose: StagePose;
  rig: RigPose;
  x: number;
  /** Vertical offset relative to the floor (negative = airborne). */
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  /** Optional rim-light override for special states (parry, DP, rush). */
  rimColor?: number;
  /** Open splayed hands (for grabs and throw whiffs). */
  openHands?: boolean;
  /** 0..1 aura intensity (used for rush tell flash, heavy coil, combo rush). */
  aura: number;
  auraColor?: number;
  /** 0..1 white-hot impact flash when struck. */
  hitFlash?: number;
  /** True while opponent is wide open for a whiff punish. */
  punishable?: boolean;
  progress: number;
  shadowScale: number;
  /** Remaining fraction (0..1) of a player whiff recovery lock. */
  whiffLockRatio?: number;
  afterimages: FighterAfterimage[];
}

export interface StagePreview {
  slotId: string;
  kanji: string;
  color: string;
  alpha: number;
}

export interface StageView {
  me: StageFighterView;
  foe: StageFighterView;
  preview: StagePreview | null;
  vfx: StageVfx[];
  speedlines: number;
  darkness: number;
  meHitFlash: number;
  foeHitFlash: number;
  foePunishable: boolean;
}

const centerX = 360;
const minHalfGap = 58;
const maxHalfGapExtra = 155;

const cyanColor = 0x5ea8e6; // steel indigo blade glint
const crimsonColor = 0xd92b1e; // vermilion crimson
const goldColor = 0xf0be4c; // burnished gold leaf
const emeraldColor = 0x3ec982; // warm jade rush aura
const guardBlue = 0x4584c4; // samurai indigo guard
const parryIce = 0xd8f0ff; // forged steel-white parry flash
const grabPurple = 0xc94f8a; // deep plum-vermilion grapple

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function rigForBasePose(pose: StagePose): RigPose {
  switch (pose) {
    case 'jump':
      return RIG_POSES.jumpKick;
    case 'down':
      return RIG_POSES.down;
    case 'guard':
      return RIG_POSES.guard;
    case 'reel':
      return RIG_POSES.reel;
    case 'attack':
      return RIG_POSES.heavyStrike;
    case 'rush':
      return RIG_POSES.rushDash;
    case 'windup':
      return RIG_POSES.foeWhiffStagger;
    case 'parry':
      return RIG_POSES.parryStance;
    case 'jump-windup':
      return RIG_POSES.jumpTakeoff;
    case 'rush-windup':
      return RIG_POSES.rushCoil;
    case 'whiff-windup':
      return RIG_POSES.foeWhiffSwing;
    default:
      return RIG_POSES.stand;
  }
}

function walkCycleRig(now: number): RigPose {
  const phase = (Math.sin(now / 120) + 1) * 0.5;
  return lerpRig(RIG_POSES.walkA, RIG_POSES.walkB, phase);
}

function breathingStand(now: number, phaseOffset = 0): RigPose {
  const b = Math.sin(now / 520 + phaseOffset);
  return {
    ...RIG_POSES.stand,
    hipY: RIG_POSES.stand.hipY + b * 2.5,
    frontShoulder: RIG_POSES.stand.frontShoulder + b * 0.04,
    backShoulder: RIG_POSES.stand.backShoulder - b * 0.04,
    ribbonDrag: 0.22 + Math.sin(now / 700 + phaseOffset) * 0.14,
  };
}

function defaultFighter(pose: StagePose, x: number, rig?: RigPose): StageFighterView {
  return {
    pose,
    rig: rig ?? rigForBasePose(pose),
    x,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    aura: 0,
    progress: 0,
    shadowScale: 1,
    afterimages: [],
  };
}

interface ObservationResult {
  me: StageFighterView;
  foe: StageFighterView;
  vfx: StageVfx[];
  speedlines: number;
  darkness: number;
  meHitFlash: number;
  foeHitFlash: number;
  foePunishable: boolean;
}

/**
 * Pure projection for all 18 SF6-style observation outcomes (`p` in `0..1`).
 * Shared between live `stageView()` and `QuizScreen` live replay!
 */
export function projectObservation(
  observation: string,
  verdict: Verdict | null,
  pRaw: number,
  now: number,
): ObservationResult {
  const p = clamp01(pRaw);
  const [p1, p2] = scenes[observation] ?? ['stand', 'stand'];
  const vfx: StageVfx[] = [];
  let me = defaultFighter(p1, 310);
  let foe = defaultFighter(p2, 424);
  let speedlines = 0;
  let darkness = 0;
  let meHitFlash = 0;
  let foeHitFlash = 0;
  let foePunishable = false;

  switch (observation) {
    case 'blocked': {
      const strikeP = clamp01(p / 0.48);
      me = {
        ...defaultFighter('attack', 300 + 26 * Math.sin(strikeP * Math.PI)),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.stand },
            { t: 0.25, pose: RIG_POSES.heavyStrike },
            { t: 0.72, pose: RIG_POSES.heavyStrike },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
      };
      const kb = easeOutCubic(clamp01((p - 0.14) / 0.86));
      foe = {
        ...defaultFighter('guard', 420 + kb * 30),
        rig: RIG_POSES.guard,
        rimColor: guardBlue,
      };
      if (p >= 0.14 && p < 0.92) {
        vfx.push({
          kind: 'shield',
          x: 392,
          y: -96,
          radius: 56,
          color: guardBlue,
          progress: clamp01((p - 0.14) / 0.78),
          style: 'guard',
        });
      }
      break;
    }

    case 'guarding': {
      const step = easeOutCubic(clamp01(p / 0.45));
      me = {
        ...defaultFighter('stand', 300 - step * 68),
        rig: p < 0.42 ? walkCycleRig(now) : breathingStand(now),
      };
      foe = {
        ...defaultFighter('guard', 422),
        rig: RIG_POSES.guard,
        rimColor: guardBlue,
      };
      vfx.push({
        kind: 'shield',
        x: 400,
        y: -96,
        radius: 44,
        color: guardBlue,
        progress: Math.min(0.45, p * 0.6),
        style: 'guard',
      });
      break;
    }

    case 'thrown': {
      const grabEnd = 0.26;
      const tossEnd = 0.68;
      if (p < grabEnd) {
        const q = p / grabEnd;
        me = {
          ...defaultFighter('attack', 300 + q * 38),
          rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwGrab, easeOutCubic(q)),
          openHands: true,
        };
        foe = { ...defaultFighter('reel', 420 - q * 16), rig: RIG_POSES.guard };
        vfx.push({ kind: 'grab', x: 378, y: -96, color: grabPurple, progress: q, style: 'grab' });
      } else if (p < tossEnd) {
        const q = (p - grabEnd) / (tossEnd - grabEnd);
        me = {
          ...defaultFighter('attack', 338),
          rig: lerpRig(RIG_POSES.throwGrab, RIG_POSES.throwToss, easeOutCubic(q)),
          openHands: true,
        };
        const arc = Math.sin(q * Math.PI);
        foe = {
          ...defaultFighter('down', 404 + q * 72),
          y: -arc * 88,
          shadowScale: 1 - arc * 0.42,
          rig: lerpRig(RIG_POSES.thrownAir, RIG_POSES.down, q),
        };
        darkness = 0.24 * (1 - q);
        vfx.push({ kind: 'slash', x: 378, y: -110, radius: 92, dir: 1, color: grabPurple, progress: q, heavy: true });
      } else {
        const q = (p - tossEnd) / (1 - tossEnd);
        me = { ...defaultFighter('stand', 338 - q * 18), rig: lerpRig(RIG_POSES.throwToss, RIG_POSES.stand, q) };
        foe = { ...defaultFighter('down', 476), rig: RIG_POSES.down };
        vfx.push({ kind: 'ring', x: 476, y: -8, radius: 74, color: goldColor, progress: q });
        vfx.push({ kind: 'dust', x: 476, y: 0, dir: 1, progress: q });
      }
      break;
    }

    case 'teched': {
      if (p < 0.36) {
        const q = p / 0.36;
        me = { ...defaultFighter('attack', 300 + q * 32), rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwGrab, q), openHands: true };
        foe = { ...defaultFighter('attack', 420 - q * 32), rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwGrab, q), openHands: true };
        vfx.push({ kind: 'grab', x: 360, y: -96, color: cyanColor, progress: q, style: 'tech' });
      } else {
        const q = easeOutCubic((p - 0.36) / 0.64);
        me = { ...defaultFighter('reel', 332 - q * 54), rig: lerpRig(RIG_POSES.reel, RIG_POSES.stand, q * 0.5) };
        foe = { ...defaultFighter('reel', 388 + q * 54), rig: lerpRig(RIG_POSES.reel, RIG_POSES.stand, q * 0.5) };
        vfx.push({ kind: 'grab', x: 360, y: -96, color: goldColor, progress: 0.4 + q * 0.6, style: 'tech' });
        vfx.push({ kind: 'dust', x: 312, y: 0, dir: -1, progress: q });
        vfx.push({ kind: 'dust', x: 408, y: 0, dir: 1, progress: q });
      }
      break;
    }

    case 'techWhiff': {
      const shimmyEnd = 0.54;
      if (p < shimmyEnd) {
        const q = p / shimmyEnd;
        const step = easeOutCubic(q);
        me = {
          ...defaultFighter('stand', 300 - step * 68),
          rig: q < 0.7 ? walkCycleRig(now) : RIG_POSES.heavyWindup,
        };
        foe = {
          ...defaultFighter('attack', 420 - Math.sin(q * Math.PI * 0.6) * 34),
          rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwWhiff, easeOutCubic(q)),
          openHands: true,
          punishable: true,
          rimColor: goldColor,
        };
        foePunishable = true;
        vfx.push({ kind: 'grab', x: foe.x - 42, y: -92, color: crimsonColor, progress: q, style: 'whiff' });
      } else {
        const q = (p - shimmyEnd) / (1 - shimmyEnd);
        if (verdict === 'read') {
          me = {
            ...defaultFighter('attack', 232 + easeOutCubic(q) * 106),
            rig: lerpRig(RIG_POSES.heavyWindup, RIG_POSES.heavyStrike, easeOutCubic(Math.min(1, q * 1.4))),
            aura: 0.8 * (1 - q),
            auraColor: goldColor,
          };
          foe = {
            ...defaultFighter('reel', 386 + easeOutCubic(q) * 78),
            rig: RIG_POSES.reel,
            punishable: q < 0.35,
          };
          foeHitFlash = q < 0.28 ? 1 - q / 0.28 : 0;
          speedlines = 0.9 * (1 - q * 0.45);
          darkness = 0.52 * (1 - q * 0.5);
          vfx.push({ kind: 'screenSlash', y: -102, angle: -0.15, color: goldColor, progress: q });
          vfx.push({ kind: 'slash', x: me.x + 28, y: -96, radius: 98, dir: 1, color: goldColor, progress: q, heavy: true });
          vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5, y: -98, color: goldColor, progress: q, big: true });
        } else {
          me = { ...defaultFighter('stand', 232), rig: breathingStand(now) };
          foe = {
            ...defaultFighter('attack', 386),
            rig: RIG_POSES.throwWhiff,
            openHands: true,
            punishable: true,
          };
          foePunishable = true;
          vfx.push({ kind: 'grab', x: 344, y: -92, color: crimsonColor, progress: 0.65 + q * 0.35, style: 'whiff' });
        }
      }
      break;
    }

    case 'counterHit': {
      const hitP = easeOutCubic(clamp01(p / 0.35));
      me = {
        ...defaultFighter('attack', 300 + hitP * 36),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.heavyWindup },
            { t: 0.25, pose: RIG_POSES.heavyStrike },
            { t: 0.85, pose: RIG_POSES.heavyStrike },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
        aura: 0.72 * (1 - p),
        auraColor: goldColor,
      };
      foe = {
        ...defaultFighter('reel', 420 + easeOutCubic(clamp01((p - 0.1) / 0.9)) * 78),
        rig: RIG_POSES.reel,
      };
      foeHitFlash = p < 0.26 ? 1 - p / 0.26 : 0;
      speedlines = Math.max(speedlines, 0.85 * (1 - p * 0.6));
      darkness = 0.45 * (1 - p * 0.7);
      vfx.push({ kind: 'screenSlash', y: -102, angle: -0.14, color: goldColor, progress: p });
      vfx.push({ kind: 'slash', x: me.x + 28, y: -98, radius: 98, dir: 1, color: crimsonColor, progress: p, heavy: true });
      vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5 + 8, y: -100, color: goldColor, progress: p, big: true });
      break;
    }

    case 'gotHit':
    case 'jabHit': {
      const isDelayed = observation === 'gotHit';
      me = {
        ...defaultFighter('reel', 300 - easeOutCubic(p) * 58),
        rig: sampleRigTrack(
          [
            { t: 0, pose: isDelayed ? RIG_POSES.heavyWindup : RIG_POSES.stand },
            { t: 0.18, pose: RIG_POSES.reel },
            { t: 1, pose: RIG_POSES.reel },
          ],
          p,
        ),
      };
      foe = {
        ...defaultFighter('attack', 420 - Math.sin(clamp01(p * 1.4) * Math.PI * 0.5) * 44),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.stand },
            { t: 0.2, pose: RIG_POSES.lightJab },
            { t: 0.75, pose: RIG_POSES.lightJab },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
        rimColor: crimsonColor,
      };
      meHitFlash = p < 0.26 ? 1 - p / 0.26 : 0;
      darkness = 0.22 * (1 - p);
      vfx.push({ kind: 'thrust', x: foe.x - 30, y: -102, length: 92, dir: -1, color: crimsonColor, progress: p });
      if (p < 0.75) {
        vfx.push({ kind: 'impact', x: 350, y: -102, color: crimsonColor, progress: clamp01(p / 0.75) });
      }
      break;
    }

    case 'lateJab': {
      me = {
        ...defaultFighter('stand', 300 - easeOutCubic(clamp01(p / 0.4)) * 70),
        rig: p < 0.4 ? walkCycleRig(now) : breathingStand(now),
      };
      foe = {
        ...defaultFighter('attack', 420 - Math.sin(clamp01(p / 0.6) * Math.PI) * 18),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.stand },
            { t: 0.35, pose: RIG_POSES.lightJab },
            { t: 0.85, pose: RIG_POSES.lightWhiff },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
      };
      if (p > 0.2 && p < 0.78) {
        vfx.push({
          kind: 'thrust',
          x: foe.x - 28,
          y: -102,
          length: 76,
          dir: -1,
          color: crimsonColor,
          progress: clamp01((p - 0.2) / 0.58),
        });
      }
      break;
    }

    case 'reversal': {
      const rise = easeOutCubic(clamp01(p / 0.55));
      const arc = Math.sin(clamp01(p / 0.88) * Math.PI);
      foe = {
        ...defaultFighter('jump', 420 - rise * 48),
        y: -arc * 150,
        shadowScale: 1 - arc * 0.55,
        rig: p < 0.75 ? RIG_POSES.reversalRise : RIG_POSES.reversalFall,
        aura: 0.9 * (1 - p * 0.5),
        auraColor: 0xff6b1a,
        rimColor: 0xffbe2e,
      };
      me = {
        ...defaultFighter('reel', 300 - easeOutCubic(p) * 92),
        y: -Math.sin(clamp01(p / 0.85) * Math.PI) * 76,
        rig: RIG_POSES.reel,
      };
      meHitFlash = p < 0.28 ? 1 - p / 0.28 : 0;
      speedlines = 0.85 * (1 - p * 0.55);
      darkness = 0.5 * (1 - p * 0.6);
      vfx.push({ kind: 'flamePillar', x: foe.x, y: 0, height: 225, color: 0xff5a1a, progress: p });
      vfx.push({ kind: 'screenSlash', y: -120, angle: -0.58, color: crimsonColor, progress: p });
      if (p < 0.75) {
        vfx.push({ kind: 'impact', x: 356, y: -122, color: goldColor, progress: clamp01(p / 0.75), big: true });
      }
      break;
    }

    case 'reversalWhiff': {
      me = {
        ...defaultFighter('stand', 300 - easeOutCubic(clamp01(p / 0.32)) * 74),
        rig: p < 0.32 ? walkCycleRig(now) : RIG_POSES.guard,
        rimColor: cyanColor,
      };
      const arc = Math.sin(clamp01(p / 0.72) * Math.PI);
      const landed = p >= 0.72;
      foe = {
        ...defaultFighter('jump', 420 - Math.min(1, p / 0.72) * 18),
        y: -arc * 156,
        shadowScale: 1 - arc * 0.56,
        rig: landed ? RIG_POSES.reversalFall : RIG_POSES.reversalRise,
        aura: landed ? 0 : 0.85 * (1 - p * 0.6),
        auraColor: 0xff6b1a,
        rimColor: landed ? goldColor : 0xff5a1a,
        punishable: landed,
      };
      if (landed) foePunishable = true;
      vfx.push({ kind: 'flamePillar', x: foe.x, y: 0, height: 225, color: 0xff5a1a, progress: clamp01(p / 0.75) });
      if (verdict === 'read' && p > 0.3) {
        speedlines = 0.7 * (1 - (p - 0.3) / 0.7);
        darkness = 0.35 * (1 - (p - 0.3) / 0.7);
      }
      break;
    }

    case 'jumpCaught': {
      const arc = Math.sin(clamp01(p / 0.85) * Math.PI);
      me = {
        ...defaultFighter('attack', 300 + easeOutCubic(clamp01(p / 0.35)) * 34),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.crouch },
            { t: 0.25, pose: RIG_POSES.antiAirUpper },
            { t: 0.8, pose: RIG_POSES.antiAirUpper },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
        rimColor: cyanColor,
      };
      foe = {
        ...defaultFighter('reel', 420 + easeOutCubic(p) * 46),
        y: -36 - arc * 48,
        rig: RIG_POSES.reel,
        shadowScale: 0.72,
      };
      foeHitFlash = p < 0.26 ? 1 - p / 0.26 : 0;
      vfx.push({ kind: 'slash', x: me.x + 24, y: -136, radius: 90, dir: 1, color: cyanColor, progress: p, heavy: true });
      vfx.push({ kind: 'impact', x: 382, y: -140, color: goldColor, progress: p, big: true });
      break;
    }

    case 'jumped': {
      const arc = Math.sin(p * Math.PI);
      me = {
        ...defaultFighter('attack', 300 + Math.sin(p * Math.PI * 0.6) * 26),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.stand },
            { t: 0.35, pose: RIG_POSES.heavyStrike },
            { t: 0.85, pose: RIG_POSES.heavyWhiff },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
      };
      foe = {
        ...defaultFighter('jump', 420 - p * 86),
        y: -arc * 128,
        shadowScale: 1 - arc * 0.5,
        rig: p < 0.25 ? RIG_POSES.jumpTakeoff : RIG_POSES.jumpKick,
      };
      if (p < 0.52) vfx.push({ kind: 'ring', x: 420, y: -12, radius: 68, color: cyanColor, progress: p / 0.52 });
      if (p > 0.2 && p < 0.72) {
        vfx.push({ kind: 'slash', x: me.x + 26, y: -96, radius: 88, dir: 1, color: 0x5c6880, progress: clamp01((p - 0.2) / 0.52) });
      }
      break;
    }

    case 'jumpedAway': {
      const arc = Math.sin(p * Math.PI);
      me = {
        ...defaultFighter('stand', 300 - easeOutCubic(clamp01(p / 0.4)) * 62),
        rig: p < 0.4 ? walkCycleRig(now) : breathingStand(now),
      };
      foe = {
        ...defaultFighter('jump', 420 + p * 104),
        y: -arc * 116,
        shadowScale: 1 - arc * 0.45,
        rig: RIG_POSES.jumpTakeoff,
      };
      if (p < 0.55) {
        vfx.push({ kind: 'ring', x: 420, y: -10, radius: 62, color: cyanColor, progress: p / 0.55 });
        vfx.push({ kind: 'dust', x: 420, y: 0, dir: 1, progress: p / 0.55 });
      }
      break;
    }

    case 'throwJumped': {
      const arc = Math.sin(p * Math.PI);
      me = {
        ...defaultFighter('attack', 300 + easeOutCubic(clamp01(p / 0.4)) * 34),
        rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwWhiff, easeOutCubic(clamp01(p / 0.4))),
        openHands: true,
      };
      foe = {
        ...defaultFighter('jump', 420 - p * 44),
        y: -arc * 124,
        shadowScale: 1 - arc * 0.48,
        rig: RIG_POSES.jumpKick,
      };
      vfx.push({ kind: 'grab', x: 368, y: -92, color: crimsonColor, progress: p, style: 'whiff' });
      if (p < 0.32) vfx.push({ kind: 'ring', x: 420, y: -10, radius: 62, color: cyanColor, progress: p / 0.32 });
      break;
    }

    case 'parried': {
      me = {
        ...defaultFighter('reel', p < 0.25 ? 300 + p * 90 : 322 - easeOutCubic((p - 0.25) / 0.75) * 68),
        rig: sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.heavyStrike },
            { t: 0.28, pose: RIG_POSES.heavyStrike },
            { t: 0.42, pose: RIG_POSES.reel },
            { t: 1, pose: RIG_POSES.reel },
          ],
          p,
        ),
      };
      foe = {
        ...defaultFighter('parry', 420),
        rig: p < 0.35 ? RIG_POSES.parryStance : lerpRig(RIG_POSES.parryStance, RIG_POSES.parryDeflect, (p - 0.35) / 0.65),
        aura: 0.88 * (1 - p * 0.35),
        auraColor: parryIce,
        rimColor: parryIce,
      };
      meHitFlash = p >= 0.22 && p < 0.42 ? 1 - (p - 0.22) / 0.2 : 0;
      darkness = 0.28 * (1 - p * 0.5);
      vfx.push({ kind: 'shield', x: 382, y: -98, radius: 68, color: parryIce, progress: p, style: 'parry' });
      if (p >= 0.2) {
        vfx.push({ kind: 'ring', x: 382, y: -98, radius: 112, color: parryIce, progress: clamp01((p - 0.2) / 0.8) });
      }
      break;
    }

    case 'parryThrown': {
      const shatterAt = 0.3;
      if (p < shatterAt) {
        const q = p / shatterAt;
        me = {
          ...defaultFighter('attack', 300 + q * 46),
          rig: lerpRig(RIG_POSES.stand, RIG_POSES.throwGrab, easeOutCubic(q)),
          openHands: true,
        };
        foe = {
          ...defaultFighter('parry', 420),
          rig: RIG_POSES.parryStance,
          aura: 0.85,
          auraColor: parryIce,
          rimColor: parryIce,
        };
        vfx.push({ kind: 'shield', x: 392, y: -98, radius: 54, color: parryIce, progress: q * 0.4, style: 'parry' });
      } else {
        const q = (p - shatterAt) / (1 - shatterAt);
        me = {
          ...defaultFighter('attack', 346),
          rig: lerpRig(RIG_POSES.throwGrab, RIG_POSES.throwToss, easeOutCubic(clamp01(q * 1.4))),
          openHands: true,
        };
        const arc = Math.sin(clamp01(q / 0.68) * Math.PI);
        foe = {
          ...defaultFighter('down', 420 + easeOutCubic(q) * 76),
          y: -arc * 88,
          shadowScale: 1 - arc * 0.42,
          rig: lerpRig(RIG_POSES.thrownAir, RIG_POSES.down, clamp01(q * 1.3)),
        };
        foeHitFlash = q < 0.28 ? 1 - q / 0.28 : 0;
        speedlines = 0.82 * (1 - q * 0.55);
        darkness = 0.48 * (1 - q * 0.6);
        vfx.push({ kind: 'shield', x: 392, y: -98, radius: 84, color: parryIce, progress: q, style: 'shatter' });
        vfx.push({ kind: 'screenSlash', y: -102, angle: -0.14, color: goldColor, progress: q });
        vfx.push({ kind: 'impact', x: 404, y: -102, color: goldColor, progress: q, big: true });
      }
      break;
    }

    case 'parryWhiff': {
      me = {
        ...defaultFighter('stand', 300 - easeOutCubic(clamp01(p / 0.4)) * 66),
        rig: p < 0.4 ? walkCycleRig(now) : breathingStand(now),
      };
      const fizzled = p > 0.62;
      foe = {
        ...defaultFighter('parry', 420),
        rig: fizzled ? lerpRig(RIG_POSES.parryStance, RIG_POSES.foeWhiffStagger, (p - 0.62) / 0.38) : RIG_POSES.parryStance,
        aura: fizzled ? 0 : 0.78 * (1 - p * 0.4),
        auraColor: parryIce,
        rimColor: fizzled ? goldColor : parryIce,
        punishable: fizzled,
      };
      if (fizzled) foePunishable = true;
      vfx.push({
        kind: 'shield',
        x: 396,
        y: -98,
        radius: 52,
        color: fizzled ? 0x5c6880 : parryIce,
        progress: fizzled ? (p - 0.62) / 0.38 : p * 0.4,
        style: fizzled ? 'shatter' : 'parry',
      });
      break;
    }
  }

  // Amplify read verdict victory feel
  if (verdict === 'read') {
    speedlines = Math.max(speedlines, 0.9 * (1 - p * 0.75));
    darkness = Math.max(darkness, 0.55 * (1 - p * 0.75));
  } else if (verdict === 'safe') {
    darkness = Math.max(darkness, 0.16 * (1 - p));
  }

  if (meHitFlash > 0) me = { ...me, hitFlash: meHitFlash };
  if (foeHitFlash > 0) foe = { ...foe, hitFlash: foeHitFlash };

  return { me, foe, vfx, speedlines, darkness, meHitFlash, foeHitFlash, foePunishable };
}

/**
 * Pure projection for `QuizScreen`, reusing the exact same articulated rig and
 * 18-observation choreography as the live battle stage.
 */
export function quizStageView(
  slotId: string,
  observation: string | null,
  correct: boolean | null,
  elapsedMs: number,
  now = elapsedMs,
): StageView {
  if (observation !== null) {
    const p = clamp01(elapsedMs / 950);
    const res = projectObservation(observation, correct ? 'read' : 'miss', p, now);
    return { ...res, preview: null };
  }
  const foePose = slotPoses[slotId] ?? 'stand';
  return {
    me: defaultFighter('stand', 280, breathingStand(now)),
    foe: defaultFighter(foePose, 430, foePose === 'down' ? RIG_POSES.down : rigForBasePose(foePose)),
    preview: null,
    vfx: [],
    speedlines: 0,
    darkness: 0.12,
    meHitFlash: 0,
    foeHitFlash: 0,
    foePunishable: false,
  };
}

/**
 * Pure projection from `Match` state at time `now` to what the battle stage should show.
 */
export function stageView(match: Match, now: number): StageView {
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted = slot !== null && (phase === 'cutIn' || phase === 'decide' || decision !== undefined);

  const halfGap = minHalfGap + (match.distance / 100) * maxHalfGapExtra;
  const baseMeX = centerX - halfGap;
  const baseFoeX = centerX + halfGap;

  let me = defaultFighter('stand', baseMeX, breathingStand(now));
  let foe = defaultFighter('stand', baseFoeX, breathingStand(now, 1.8));
  let vfx: StageVfx[] = [];
  let speedlines = 0;
  let darkness = 0;
  let meHitFlash = 0;
  let foeHitFlash = 0;
  let foePunishable = false;

  if (decision?.observation) {
    const p = clamp01((now - match.phaseStartedAt) / (phase === 'result' ? timing.result : timing.result));
    const res = projectObservation(decision.observation, decision.verdict, phase === 'resume' ? 1 : p, now);
    me = res.me;
    foe = res.foe;
    vfx = res.vfx;
    speedlines = phase === 'result' ? res.speedlines : 0;
    darkness = phase === 'result' ? res.darkness : 0;
    meHitFlash = phase === 'result' ? res.meHitFlash : 0;
    foeHitFlash = phase === 'result' ? res.foeHitFlash : 0;
    foePunishable = res.foePunishable;
  } else if (phase === 'cutIn' && slot) {
    // 3-hit slot-branching combo movie (760ms) leading cleanly into `decide` standoff (me=300, foe=420).
    const p = clamp01((now - match.phaseStartedAt) / timing.cutIn);
    const targetFoePose = slotPoses[slot.id]!;

    if (p < 0.27) {
      // Hit 1: dash-in light jab
      const q = p / 0.27;
      const ease = easeOutCubic(q);
      const curMeX = baseMeX + (332 - baseMeX) * ease;
      const afterimages: FighterAfterimage[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const lagQ = Math.max(0, q - i * 0.1);
        const lagX = baseMeX + (332 - baseMeX) * easeOutCubic(lagQ);
        if (Math.abs(curMeX - lagX) > 4) {
          afterimages.push({
            x: lagX,
            y: 0,
            alpha: Math.max(0, (0.48 - i * 0.11) * (1 - q * 0.25)),
            rotation: 0.08,
            rig: RIG_POSES.rushDash,
          });
        }
      }
      me = {
        ...defaultFighter(q > 0.4 ? 'attack' : 'stand', curMeX, q > 0.4 ? RIG_POSES.lightJab : RIG_POSES.rushDash),
        aura: 0.55 + 0.3 * q,
        auraColor: cyanColor,
        afterimages,
      };
      foe = defaultFighter(q > 0.45 ? 'reel' : 'stand', baseFoeX + (424 - baseFoeX) * ease * 0.65);
      speedlines = 0.48;
      darkness = 0.44;
      if (q > 0.4) {
        const sp = clamp01((q - 0.4) / 0.6);
        foeHitFlash = sp < 0.45 ? 1 - sp / 0.45 : 0;
        vfx.push({ kind: 'thrust', x: curMeX + 26, y: -102, length: 96, dir: 1, color: cyanColor, progress: sp });
        vfx.push({ kind: 'impact', x: (curMeX + foe.x) * 0.5 + 12, y: -102, color: cyanColor, progress: sp });
      }
    } else if (p < 0.55) {
      // Hit 2: stepping heavy cross / mid hook
      const q = (p - 0.27) / 0.28;
      const curMeX = 332 + Math.sin(q * Math.PI * 0.6) * 14;
      me = {
        ...defaultFighter('attack', curMeX, lerpRig(RIG_POSES.lightJab, RIG_POSES.comboHit2, easeOutCubic(q))),
        aura: 0.72,
        auraColor: goldColor,
      };
      foe = defaultFighter('reel', 428 + easeOutCubic(q) * 18);
      speedlines = 0.72;
      darkness = 0.5;
      foeHitFlash = q < 0.38 ? 1 - q / 0.38 : 0;
      vfx.push({ kind: 'slash', x: curMeX + 28, y: -102, radius: 92, dir: 1, color: goldColor, progress: q, heavy: true });
      vfx.push({ kind: 'impact', x: (curMeX + foe.x) * 0.5 + 14, y: -102, color: goldColor, progress: q, big: true });
    } else if (p < 0.84) {
      // Hit 3: SLOT-BRANCHING FINISHER!
      const q = (p - 0.55) / 0.29;
      const ease = easeOutCubic(q);
      const curMeX = 342 - ease * 22;
      const finisherRig =
        slot.id === 'A'
          ? lerpRig(RIG_POSES.comboHit2, RIG_POSES.comboSweep, ease)
          : slot.id === 'B'
            ? lerpRig(RIG_POSES.comboHit2, RIG_POSES.comboPalm, ease)
            : lerpRig(RIG_POSES.comboHit2, RIG_POSES.heavyStrike, ease);
      me = {
        ...defaultFighter('attack', curMeX, finisherRig),
        aura: 0.92 * (1 - q * 0.35),
        auraColor: slot.id === 'A' ? crimsonColor : slot.id === 'B' ? guardBlue : goldColor,
      };
      const curFoeX = 446 + Math.sin(q * Math.PI * 0.55) * 26;
      foe = {
        ...defaultFighter(q > 0.5 ? targetFoePose : 'reel', curFoeX),
        y: slot.id === 'A' ? -24 * Math.sin(q * Math.PI) : 0,
        rig:
          slot.id === 'A'
            ? lerpRig(RIG_POSES.thrownAir, RIG_POSES.down, clamp01(q * 1.15))
            : slot.id === 'B'
              ? RIG_POSES.guard
              : RIG_POSES.reel,
        rimColor: slot.id === 'B' ? guardBlue : undefined,
      };
      speedlines = 0.96 * (1 - q * 0.2);
      darkness = 0.56;
      foeHitFlash = q < 0.34 ? 1 - q / 0.34 : 0;
      const fxColor = slot.id === 'A' ? crimsonColor : slot.id === 'B' ? guardBlue : goldColor;
      vfx.push({ kind: 'screenSlash', y: slot.id === 'A' ? -52 : -100, angle: slot.id === 'A' ? 0.08 : -0.16, color: fxColor, progress: q });
      if (slot.id === 'B') {
        vfx.push({ kind: 'shield', x: curFoeX - 28, y: -96, radius: 66, color: guardBlue, progress: q, style: 'guard' });
      } else {
        vfx.push({
          kind: 'slash',
          x: curMeX + 30,
          y: slot.id === 'A' ? -44 : -102,
          radius: 100,
          dir: 1,
          color: fxColor,
          progress: q,
          heavy: true,
        });
      }
      vfx.push({ kind: 'impact', x: (curMeX + curFoeX) * 0.5 + 14, y: slot.id === 'A' ? -44 : -102, color: goldColor, progress: q, big: true });
      vfx.push({ kind: 'dust', x: curFoeX - 10, y: 0, dir: -1, progress: q });
    } else {
      const q = easeInOutQuad((p - 0.84) / 0.16);
      me = {
        ...defaultFighter('stand', 320 + (300 - 320) * q, lerpRig(slot.id === 'A' ? RIG_POSES.comboSweep : slot.id === 'B' ? RIG_POSES.comboPalm : RIG_POSES.heavyStrike, RIG_POSES.stand, q)),
        aura: 0.35 * (1 - q),
        auraColor: goldColor,
      };
      foe = defaultFighter(targetFoePose, 462 + (420 - 462) * q);
      speedlines = 0.4 * (1 - q);
      darkness = 0.56 + (0.18 - 0.56) * q;
    }
  } else if (interrupted && slot) {
    me = defaultFighter('stand', 300, breathingStand(now));
    foe = defaultFighter(slotPoses[slot.id]!, 420);
    darkness = 0.18;
  } else if (phase === 'neutral') {
    const action = match.playerAction;
    const startup = match.heavyPokeStartup;
    const lastKeisei = match.lastKeisei;
    const lastTask = match.lastTask;

    // --- Player responsive articulated motions & VFX ---
    if (startup) {
      const q = clamp01((now - startup.startedAt) / heavyPokeStartupMs);
      me = {
        ...defaultFighter('stand', baseMeX - 16 * q, lerpRig(RIG_POSES.stand, RIG_POSES.heavyWindup, easeOutCubic(q))),
        aura: 0.45 + 0.48 * q,
        auraColor: crimsonColor,
        progress: q,
      };
      if (q > 0.35) vfx.push({ kind: 'dust', x: baseMeX - 10, y: 0, dir: -1, progress: (q - 0.35) / 0.65 });
    } else if (action && action.kind === 'heavyHit' && now >= action.at && now - action.at < 340) {
      const p = clamp01((now - action.at) / 340);
      me = {
        ...defaultFighter(
          'attack',
          baseMeX + 34 * (1 - p * 0.4),
          sampleRigTrack(
            [
              { t: 0, pose: RIG_POSES.heavyWindup },
              { t: 0.22, pose: RIG_POSES.heavyStrike },
              { t: 0.72, pose: RIG_POSES.heavyStrike },
              { t: 1, pose: RIG_POSES.stand },
            ],
            p,
          ),
        ),
        aura: 0.5 * (1 - p),
        auraColor: crimsonColor,
        progress: p,
      };
      speedlines = Math.max(speedlines, 0.55 * (1 - p));
      darkness = Math.max(darkness, 0.24 * (1 - p));
      foeHitFlash = p < 0.32 ? 1 - p / 0.32 : 0;
      vfx.push({ kind: 'slash', x: me.x + 28, y: -98, radius: 98, dir: 1, color: crimsonColor, progress: p, heavy: true });
      if (p < 0.8) {
        vfx.push({ kind: 'impact', x: (me.x + baseFoeX) * 0.5 + 16, y: -98, color: goldColor, progress: clamp01(p / 0.8), big: true });
        vfx.push({ kind: 'ring', x: (me.x + baseFoeX) * 0.5 + 16, y: -98, radius: 98, color: crimsonColor, progress: clamp01(p / 0.8) });
      }
    } else if (action && action.kind === 'heavyWhiff' && match.whiffLockedAt(now)) {
      const dur = match.whiffLockDuration || heavyPokeWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      me = {
        ...defaultFighter(
          'attack',
          baseMeX + 32 * (1 - p * 0.7),
          sampleRigTrack(
            [
              { t: 0, pose: RIG_POSES.heavyStrike },
              { t: 0.22, pose: RIG_POSES.heavyWhiff },
              { t: 0.85, pose: RIG_POSES.heavyWhiff },
              { t: 1, pose: RIG_POSES.stand },
            ],
            p,
          ),
        ),
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 300) {
        vfx.push({ kind: 'slash', x: me.x + 26, y: -98, radius: 94, dir: 1, color: 0x5c6880, progress: clamp01((now - action.at) / 300), heavy: true });
      }
      if (now - action.at < 420) {
        vfx.push({ kind: 'dust', x: baseMeX + 20, y: 0, dir: 1, progress: clamp01((now - action.at) / 420) });
      }
    } else if (match.whiffLockedAt(now) && action?.kind === 'pokeWhiff') {
      const dur = match.whiffLockDuration || keiseiWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      me = {
        ...defaultFighter(
          'attack',
          baseMeX + 20 * Math.sin(p * Math.PI * 0.8),
          sampleRigTrack(
            [
              { t: 0, pose: RIG_POSES.lightJab },
              { t: 0.25, pose: RIG_POSES.lightWhiff },
              { t: 0.8, pose: RIG_POSES.lightWhiff },
              { t: 1, pose: RIG_POSES.stand },
            ],
            p,
          ),
        ),
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 210) {
        vfx.push({ kind: 'thrust', x: me.x + 24, y: -102, length: 78, dir: 1, color: 0x6b7894, progress: clamp01((now - action.at) / 210) });
      }
      if (now - action.at < 360) {
        vfx.push({ kind: 'dust', x: baseMeX + 10, y: 0, dir: 1, progress: clamp01((now - action.at) / 360) });
      }
    } else if (action && action.kind === 'counter' && now >= action.at && now - action.at < 380) {
      const p = clamp01((now - action.at) / 380);
      const isAntiAir = action.taskKind === 'jump';
      const isRushStop = action.taskKind === 'rush';
      me = {
        ...defaultFighter(
          'attack',
          baseMeX + (isAntiAir ? 22 : 34) * (1 - p * 0.35),
          isAntiAir
            ? sampleRigTrack(
                [
                  { t: 0, pose: RIG_POSES.crouch },
                  { t: 0.22, pose: RIG_POSES.antiAirUpper },
                  { t: 0.8, pose: RIG_POSES.antiAirUpper },
                  { t: 1, pose: RIG_POSES.stand },
                ],
                p,
              )
            : isRushStop
              ? sampleRigTrack(
                  [
                    { t: 0, pose: RIG_POSES.stand },
                    { t: 0.18, pose: RIG_POSES.comboPalm },
                    { t: 0.78, pose: RIG_POSES.comboPalm },
                    { t: 1, pose: RIG_POSES.stand },
                  ],
                  p,
                )
              : sampleRigTrack(
                  [
                    { t: 0, pose: RIG_POSES.heavyWindup },
                    { t: 0.22, pose: RIG_POSES.heavyStrike },
                    { t: 0.8, pose: RIG_POSES.heavyStrike },
                    { t: 1, pose: RIG_POSES.stand },
                  ],
                  p,
                ),
        ),
        y: isAntiAir ? -28 * Math.sin(p * Math.PI) : 0,
        aura: 0.72 * (1 - p),
        auraColor: cyanColor,
        progress: p,
        shadowScale: isAntiAir ? 0.84 : 1,
      };
      speedlines = Math.max(speedlines, 0.78 * (1 - p));
      darkness = Math.max(darkness, 0.35 * (1 - p));
      foeHitFlash = p < 0.3 ? 1 - p / 0.3 : 0;
      const impactX = (me.x + baseFoeX) * 0.5 + (isAntiAir ? 0 : 12);
      const impactY = isAntiAir ? -144 : -100;
      vfx.push({ kind: 'screenSlash', y: impactY, angle: isAntiAir ? -0.45 : -0.12, color: cyanColor, progress: p });
      if (isAntiAir) {
        vfx.push({ kind: 'slash', x: me.x + 24, y: -136, radius: 92, dir: 1, color: cyanColor, progress: p, heavy: true });
      } else if (isRushStop) {
        vfx.push({ kind: 'thrust', x: me.x + 24, y: -102, length: 112, dir: 1, color: cyanColor, progress: p });
      } else {
        vfx.push({ kind: 'slash', x: me.x + 28, y: -96, radius: 94, dir: 1, color: goldColor, progress: p, heavy: true });
      }
      if (p < 0.78) {
        vfx.push({ kind: 'impact', x: impactX, y: impactY, color: goldColor, progress: clamp01(p / 0.78), big: true });
        vfx.push({ kind: 'ring', x: impactX, y: impactY, radius: 110, color: cyanColor, progress: clamp01(p / 0.78) });
      }
    } else if (action && action.kind === 'poke' && now >= action.at && now - action.at < 260) {
      const p = clamp01((now - action.at) / 260);
      me = defaultFighter(
        'attack',
        baseMeX + 18 * Math.sin(p * Math.PI),
        sampleRigTrack(
          [
            { t: 0, pose: RIG_POSES.stand },
            { t: 0.28, pose: RIG_POSES.lightJab },
            { t: 0.72, pose: RIG_POSES.lightJab },
            { t: 1, pose: RIG_POSES.stand },
          ],
          p,
        ),
      );
      if (lastKeisei?.result === 'hit' && p < 0.36) foeHitFlash = Math.max(foeHitFlash, 1 - p / 0.36);
      if (p < 0.8) {
        vfx.push({ kind: 'thrust', x: me.x + 24, y: -102, length: 88, dir: 1, color: cyanColor, progress: clamp01(p / 0.8) });
      }
    } else if (match.isCrouching) {
      me = defaultFighter('stand', baseMeX, RIG_POSES.crouch);
    } else if (match.moveDir !== 0) {
      me = defaultFighter('stand', baseMeX, walkCycleRig(now));
    }

    // --- Opponent articulated tasks, knockbacks & VFX ---
    if (task) {
      const p = clamp01((now - task.shownAt) / taskLimits[task.kind]);
      if (task.kind === 'jump') {
        const arc = Math.sin(Math.PI * p);
        foe = {
          ...defaultFighter('jump', baseFoeX - p * 95, p < 0.24 ? RIG_POSES.jumpTakeoff : RIG_POSES.jumpKick),
          y: -arc * 124,
          progress: p,
          shadowScale: 1 - arc * 0.48,
        };
        if (p < 0.25) vfx.push({ kind: 'dust', x: baseFoeX, y: 0, dir: -1, progress: clamp01(p / 0.25) });
        if (p < 0.32) vfx.push({ kind: 'ring', x: baseFoeX, y: -12, radius: 68, color: cyanColor, progress: clamp01(p / 0.32) });
      } else if (task.kind === 'rush') {
        if (p < 0.26) {
          const q = p / 0.26;
          foe = {
            ...defaultFighter('rush-windup', baseFoeX + 10 * q, lerpRig(RIG_POSES.stand, RIG_POSES.rushCoil, q)),
            aura: 0.65 + 0.35 * Math.sin(q * Math.PI),
            auraColor: emeraldColor,
            rimColor: emeraldColor,
            progress: p,
          };
          vfx.push({ kind: 'ring', x: baseFoeX + 10 * q, y: -92, radius: 92, color: emeraldColor, progress: q });
        } else {
          const q = (p - 0.26) / 0.74;
          const ease = easeOutCubic(q);
          const curX = baseFoeX + 10 - ease * 135;
          const afterimages: FighterAfterimage[] = [];
          for (let i = 1; i <= 3; i += 1) {
            const lagQ = Math.max(0, q - i * 0.075);
            const lagX = baseFoeX + 10 - easeOutCubic(lagQ) * 135;
            if (Math.abs(lagX - curX) > 4) {
              afterimages.push({
                x: lagX,
                y: 0,
                alpha: Math.max(0, (0.44 - i * 0.1) * (1 - q * 0.42)),
                rotation: 0,
                rig: RIG_POSES.rushDash,
              });
            }
          }
          foe = {
            ...defaultFighter('rush', curX, RIG_POSES.rushDash),
            aura: Math.max(0, 0.9 * (1 - q)),
            auraColor: emeraldColor,
            rimColor: emeraldColor,
            progress: p,
            afterimages,
          };
          if (p < 0.38) vfx.push({ kind: 'ring', x: baseFoeX + 10, y: -92, radius: 108, color: goldColor, progress: clamp01((p - 0.26) / 0.12) });
          if (p < 0.55) vfx.push({ kind: 'dust', x: baseFoeX + 10, y: 0, dir: -1, progress: clamp01((p - 0.26) / 0.29) });
        }
      } else {
        foePunishable = true;
        foe = {
          ...defaultFighter('windup', baseFoeX - 36 * (1 - p * 0.65), RIG_POSES.foeWhiffStagger),
          punishable: true,
          rimColor: goldColor,
          progress: p,
        };
        if (p < 0.22) {
          vfx.push({ kind: 'slash', x: foe.x - 24, y: -96, radius: 96, dir: -1, color: crimsonColor, progress: clamp01(0.45 + (p / 0.22) * 0.55), heavy: true });
        }
      }
    } else if (
      match.upcomingTask &&
      match.upcomingTask.windupMs > 0 &&
      now >= match.upcomingTask.at - match.upcomingTask.windupMs &&
      now < match.upcomingTask.at
    ) {
      const u = match.upcomingTask;
      const wp = clamp01((now - (u.at - u.windupMs)) / u.windupMs);
      if (u.kind === 'whiff') {
        foe = defaultFighter(
          'whiff-windup',
          wp < 0.45 ? baseFoeX + 14 * (wp / 0.45) : baseFoeX + 14 - 50 * ((wp - 0.45) / 0.55),
          wp < 0.45 ? lerpRig(RIG_POSES.stand, RIG_POSES.heavyWindup, wp / 0.45) : lerpRig(RIG_POSES.heavyWindup, RIG_POSES.foeWhiffSwing, (wp - 0.45) / 0.55),
        );
        if (wp >= 0.45) {
          vfx.push({ kind: 'slash', x: foe.x - 24, y: -96, radius: 96, dir: -1, color: crimsonColor, progress: clamp01(((wp - 0.45) / 0.55) * 0.45), heavy: true });
        }
      } else {
        foe = defaultFighter(`${u.kind}-windup` as StagePose, baseFoeX);
      }
    } else if (lastTask?.result === 'hit' && now >= lastTask.at && now - lastTask.at < 360) {
      const p = clamp01((now - lastTask.at) / 360);
      const ease = easeOutCubic(p);
      if (lastTask.kind === 'jump') {
        foe = {
          ...defaultFighter('down', baseFoeX + 42 * ease, lerpRig(RIG_POSES.reel, RIG_POSES.down, clamp01(p * 1.4))),
          y: -52 * (1 - p) * (1 - p),
          shadowScale: 0.72 + 0.28 * p,
          progress: p,
        };
      } else {
        foe = defaultFighter('reel', baseFoeX + 48 * ease, RIG_POSES.reel);
      }
    } else if (
      lastKeisei &&
      (lastKeisei.result === 'hit' || lastKeisei.result === 'guard') &&
      now >= lastKeisei.at &&
      now - lastKeisei.at < 320
    ) {
      const p = clamp01((now - lastKeisei.at) / 320);
      const ease = easeOutCubic(p);
      const heavy = lastKeisei.strength === 'heavy';
      if (lastKeisei.result === 'hit') {
        foe = defaultFighter('reel', baseFoeX + (heavy ? 44 : 22) * ease, RIG_POSES.reel);
        if (!heavy && p < 0.78) {
          vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5 + 14, y: -96, color: cyanColor, progress: clamp01(p / 0.78) });
        }
      } else {
        foe = { ...defaultFighter('guard', baseFoeX + (heavy ? 24 : 12) * ease, RIG_POSES.guard), rimColor: guardBlue };
        if (p < 0.78) {
          vfx.push({
            kind: 'shield',
            x: (me.x + foe.x) * 0.5 + 14,
            y: -96,
            radius: heavy ? 64 : 44,
            color: guardBlue,
            progress: clamp01(p / 0.78),
            style: 'guard',
          });
        }
      }
    } else if (match.foeMoveDir !== 0) {
      foe = defaultFighter('stand', baseFoeX, walkCycleRig(now));
    }
  }

  if (meHitFlash > 0) me = { ...me, hitFlash: meHitFlash };
  if (foeHitFlash > 0) foe = { ...foe, hitFlash: foeHitFlash };

  const offenseSlot = match.offenseSlot;
  let preview: StagePreview | null = null;
  if (phase === 'neutral' && offenseSlot !== null && match.offenseWindowUntil !== null) {
    const openedAt = match.offenseWindowUntil - timing.offenseWindow;
    const alpha = Math.max(0, Math.min(1, (now - openedAt) / timing.offenseWindow));
    const slotObj = match.slots.find((s) => s.id === offenseSlot)!;
    preview = { slotId: offenseSlot, kanji: slotObj.kanji, color: slotObj.color, alpha };
  }

  return { me, foe, preview, vfx, speedlines, darkness, meHitFlash, foeHitFlash, foePunishable };
}
