import type { Drill, DrillRecord } from '../../core/drill';
import type { Verdict } from '../../core/judge';
import { cutInMs, timing, type Decision, type Match } from '../../core/match';
import { heavyPokeStartupMs, heavyPokeWhiffLockMs, keiseiWhiffLockMs, taskLimits } from '../../core/neutral';
import type { Slot } from '../../core/types';
import { scenes, slotPoses, type Pose } from '../scenes';

/** Expanded pose set backed by matched sumi-e silhouette sprite PNGs. */
export type StagePose =
  | Pose
  | 'jump-windup'
  | 'rush-windup'
  | 'whiff-windup'
  | 'crouch'
  | 'light'
  | 'heavy-windup'
  | 'heavy'
  | 'antiair'
  | 'sweep'
  | 'throw'
  | 'whiff'
  | 'reversal'
  | 'throw-whiff'
  | 'walk-1'
  | 'walk-2';

/** Maps an expanded pose down to its closest base `Pose`, for the no-Pixi SVG fallback. */
export function toBasePose(pose: StagePose): Pose {
  if (
    pose === 'jump-windup' ||
    pose === 'rush-windup' ||
    pose === 'whiff-windup' ||
    pose === 'crouch' ||
    pose === 'heavy-windup' ||
    pose === 'walk-1' ||
    pose === 'walk-2'
  ) {
    return 'stand';
  }
  if (
    pose === 'light' ||
    pose === 'heavy' ||
    pose === 'antiair' ||
    pose === 'sweep' ||
    pose === 'throw' ||
    pose === 'whiff'
  ) {
    return 'attack';
  }
  if (pose === 'reversal') return 'jump';
  if (pose === 'throw-whiff') return 'windup';
  return pose;
}

export interface FighterAfterimage {
  x: number;
  y: number;
  alpha: number;
  rotation: number;
  pose: StagePose;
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
  x: number;
  /** Vertical offset relative to the floor (negative = airborne). */
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  /** Optional rim-light override for special states (parry, DP, rush). */
  rimColor?: number;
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
  floorHint?: 'down' | 'guard' | null;
}

const pixelPerDist = 2.68;
const minGapPx = 116;
const meBaseAnchorX = 236;
/** The furthest the foe is drawn. */
const foeMaxX = 620;

/*
 * Attacks step in, so that the drawn fist meets the drawn body exactly where the core says a poke
 * lands (`keiseiReach`, `heavyPokeReach`). Change these together: pokeReach.test.ts holds them.
 * `contact` is the gap at which fist and body touch; a blow that lands steps in no further than
 * that, and a whiff takes a shorter step so that it visibly falls short.
 */
const lightStep = { whiff: 56, max: 76, contact: 106 } as const;
const heavyStep = { whiff: 100, max: 124, contact: 120 } as const;
/** How much of the heavy step is already taken while it starts up. */
const heavyStartupShare = 0.7;
const counterContact = { jump: 105, rush: 106, whiff: 120 } as const;
/** How long each blow animates before only the held pose is left. */
const blowMs = { poke: 260, heavyHit: 340, counter: 380 } as const;
/** The walk back at the end of the chase window. */
const stepBackMs = 180;

type PlayerAction = NonNullable<Match['playerAction']>;

/** Steps in fast, stays planted while the blow is out, then steps back. */
function stepIn(p: number): number {
  return Math.min(1, p / 0.15, Math.max(0, 1 - (p - 0.75) / 0.25));
}

function stepTowards(step: { max: number; contact: number }, gap: number): number {
  return Math.max(0, Math.min(step.max, gap - step.contact));
}

/** How far a blow that landed steps in. A counter goes as far as it takes to touch the foe. */
function hitLunge(action: PlayerAction, gap: number): number {
  if (action.kind === 'poke') return stepTowards(lightStep, gap);
  if (action.kind === 'heavyHit') return stepTowards(heavyStep, gap);
  if (action.kind === 'counter') return Math.max(0, gap - counterContact[action.taskKind ?? 'whiff']);
  return 0;
}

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

function defaultFighter(pose: StagePose, x: number): StageFighterView {
  return {
    pose,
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

function breathingStand(x: number, now: number, phaseOffset = 0): StageFighterView {
  const b = Math.sin(now / 520 + phaseOffset);
  return {
    ...defaultFighter('stand', x),
    scaleX: 1 - b * 0.008,
    scaleY: 1 + b * 0.016,
  };
}

function walkStand(x: number, _dir: number, now: number, _facingLeft = false): StageFighterView {
  const step = Math.floor(now / 130) % 4;
  const pose: StagePose = step === 0 ? 'walk-1' : step === 2 ? 'walk-2' : 'stand';
  return defaultFighter(pose, x);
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
 * Shared between the live match and drill stages.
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
      const pose: StagePose = p < 0.14 ? 'heavy-windup' : p < 0.78 ? 'heavy' : 'stand';
      me = {
        ...defaultFighter(pose, 300 + 26 * Math.sin(strikeP * Math.PI)),
        rotation: pose === 'heavy' ? 0.04 : 0,
      };
      const kb = easeOutCubic(clamp01((p - 0.14) / 0.86));
      foe = {
        ...defaultFighter('guard', 420 + kb * 30),
        rimColor: guardBlue,
        rotation: p >= 0.14 && p < 0.42 ? 0.05 : 0,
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
      me = p < 0.42 ? walkStand(300 - step * 68, -1, now) : breathingStand(300 - step * 68, now);
      foe = {
        ...defaultFighter('guard', 422),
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
          ...defaultFighter('throw', 300 + q * 38),
          rotation: 0.05 * q,
        };
        foe = { ...defaultFighter('reel', 420 - q * 16), rotation: -0.05 * q };
        vfx.push({ kind: 'grab', x: 378, y: -96, color: grabPurple, progress: q, style: 'grab' });
      } else if (p < tossEnd) {
        const q = (p - grabEnd) / (tossEnd - grabEnd);
        me = {
          ...defaultFighter('throw', 338),
          rotation: -0.08 * Math.sin(q * Math.PI),
        };
        const arc = Math.sin(q * Math.PI);
        foe = {
          ...defaultFighter(q < 0.55 ? 'reel' : 'down', 404 + q * 72),
          y: -arc * 88,
          rotation: q * 0.65,
          shadowScale: 1 - arc * 0.42,
        };
        darkness = 0.24 * (1 - q);
        vfx.push({ kind: 'slash', x: 378, y: -110, radius: 92, dir: 1, color: grabPurple, progress: q, heavy: true });
      } else {
        const q = (p - tossEnd) / (1 - tossEnd);
        me = defaultFighter(q < 0.45 ? 'throw' : 'stand', 338 - q * 18);
        foe = defaultFighter('down', 476);
        vfx.push({ kind: 'ring', x: 476, y: -8, radius: 74, color: goldColor, progress: q });
        vfx.push({ kind: 'dust', x: 476, y: 0, dir: 1, progress: q });
      }
      break;
    }

    case 'teched': {
      if (p < 0.36) {
        const q = p / 0.36;
        me = defaultFighter('throw', 300 + q * 32);
        foe = defaultFighter('throw-whiff', 420 - q * 32);
        vfx.push({ kind: 'grab', x: 360, y: -96, color: cyanColor, progress: q, style: 'tech' });
      } else {
        const q = easeOutCubic((p - 0.36) / 0.64);
        me = defaultFighter(q < 0.68 ? 'reel' : 'stand', 332 - q * 54);
        foe = defaultFighter(q < 0.68 ? 'reel' : 'stand', 388 + q * 54);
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
        me =
          q < 0.7
            ? walkStand(300 - step * 68, -1, now)
            : { ...defaultFighter('heavy-windup', 232), aura: 0.4 * ((q - 0.7) / 0.3), auraColor: goldColor };
        foe = {
          ...defaultFighter('throw-whiff', 420 - Math.sin(q * Math.PI * 0.6) * 34),
          punishable: true,
          rimColor: goldColor,
        };
        foePunishable = true;
        vfx.push({ kind: 'grab', x: foe.x - 42, y: -92, color: crimsonColor, progress: q, style: 'whiff' });
      } else {
        const q = (p - shimmyEnd) / (1 - shimmyEnd);
        if (verdict === 'read') {
          me = {
            ...defaultFighter(q < 0.14 ? 'heavy-windup' : 'heavy', 232 + easeOutCubic(q) * 106),
            aura: 0.8 * (1 - q),
            auraColor: goldColor,
          };
          foe = {
            ...defaultFighter('reel', 386 + easeOutCubic(q) * 78),
            punishable: q < 0.35,
          };
          foeHitFlash = q < 0.28 ? 1 - q / 0.28 : 0;
          speedlines = 0.9 * (1 - q * 0.45);
          darkness = 0.52 * (1 - q * 0.5);
          vfx.push({ kind: 'screenSlash', y: -102, angle: -0.15, color: goldColor, progress: q });
          vfx.push({ kind: 'slash', x: me.x + 28, y: -96, radius: 98, dir: 1, color: goldColor, progress: q, heavy: true });
          vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5, y: -98, color: goldColor, progress: q, big: true });
        } else {
          me = breathingStand(232, now);
          foe = {
            ...defaultFighter('throw-whiff', 386),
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
        ...defaultFighter(p < 0.16 ? 'heavy-windup' : p < 0.88 ? 'heavy' : 'stand', 300 + hitP * 36),
        aura: 0.72 * (1 - p),
        auraColor: goldColor,
      };
      foe = defaultFighter('reel', 420 + easeOutCubic(clamp01((p - 0.1) / 0.9)) * 78);
      foeHitFlash = p < 0.26 ? 1 - p / 0.26 : 0;
      speedlines = Math.max(speedlines, 0.85 * (1 - p * 0.6));
      darkness = 0.45 * (1 - p * 0.7);
      vfx.push({ kind: 'screenSlash', y: -102, angle: -0.14, color: goldColor, progress: p });
      vfx.push({ kind: 'slash', x: me.x + 28, y: -98, radius: 98, dir: 1, color: crimsonColor, progress: p, heavy: true });
      vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5 + 8, y: -100, color: goldColor, progress: p, big: true });
      break;
    }

    case 'gotHit': {
      me = defaultFighter(p < 0.16 ? 'heavy-windup' : 'reel', 300 - easeOutCubic(p) * 58);
      foe = {
        ...defaultFighter(p < 0.12 ? 'stand' : p < 0.78 ? 'attack' : 'stand', 420 - Math.sin(clamp01(p * 1.4) * Math.PI * 0.5) * 44),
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

    case 'jabHit': {
      // Shimmy vs fast mash: player steps back into a crisp standing guard blocking the jab.
      const step = easeOutCubic(clamp01(p / 0.35));
      me = {
        ...defaultFighter('guard', 300 - step * 46),
        rimColor: guardBlue,
      };
      foe = {
        ...defaultFighter(p < 0.12 ? 'stand' : p < 0.78 ? 'attack' : 'stand', 420 - Math.sin(clamp01(p * 1.4) * Math.PI * 0.5) * 50),
        rimColor: crimsonColor,
      };
      meHitFlash = 0;
      vfx.push({ kind: 'thrust', x: foe.x - 30, y: -102, length: 84, dir: -1, color: crimsonColor, progress: p });
      vfx.push({
        kind: 'shield',
        x: me.x + 36,
        y: -96,
        radius: 52,
        color: guardBlue,
        progress: clamp01(p / 0.85),
        style: 'guard',
      });
      break;
    }

    case 'lateJab': {
      me = p < 0.4 ? walkStand(300 - easeOutCubic(clamp01(p / 0.4)) * 70, -1, now) : breathingStand(230, now);
      foe = {
        ...defaultFighter(p < 0.16 ? 'stand' : p < 0.65 ? 'attack' : 'windup', 420 - Math.sin(clamp01(p / 0.6) * Math.PI) * 18),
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
        ...defaultFighter('reversal', 420 - rise * 48),
        y: -arc * 144,
        rotation: p > 0.72 ? -0.14 : 0,
        shadowScale: 1 - arc * 0.55,
        aura: 0.9 * (1 - p * 0.5),
        auraColor: 0xff6b1a,
        rimColor: 0xffbe2e,
      };
      me = {
        ...defaultFighter('reel', 300 - easeOutCubic(p) * 92),
        y: -Math.sin(clamp01(p / 0.85) * Math.PI) * 76,
        rotation: -0.18 * Math.sin(p * Math.PI),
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
      // A step back does not clear a reversal: it lands on a standing guard, and the foe falls open.
      const step = easeOutCubic(clamp01(p / 0.3));
      me = { ...defaultFighter('guard', 300 - step * 46), rimColor: guardBlue };
      const arc = Math.sin(clamp01(p / 0.72) * Math.PI);
      const landed = p >= 0.72;
      foe = {
        ...defaultFighter(landed ? 'windup' : 'reversal', 420 - step * 62),
        y: -arc * 96,
        shadowScale: 1 - arc * 0.4,
        aura: landed ? 0 : 0.85 * (1 - p * 0.6),
        auraColor: 0xff6b1a,
        rimColor: landed ? goldColor : 0xff5a1a,
        punishable: landed,
      };
      if (landed) foePunishable = true;
      vfx.push({ kind: 'flamePillar', x: foe.x, y: 0, height: 225, color: 0xff5a1a, progress: clamp01(p / 0.75) });
      vfx.push({ kind: 'shield', x: me.x + 36, y: -96, radius: 58, color: guardBlue, progress: clamp01(p / 0.8), style: 'guard' });
      if (verdict === 'read' && p > 0.3) {
        speedlines = 0.7 * (1 - (p - 0.3) / 0.7);
        darkness = 0.35 * (1 - (p - 0.3) / 0.7);
      }
      break;
    }

    case 'jumpCaught': {
      // Grounded normal strike clipping the start of the opponent's jump liftoff (no Shoryuken).
      const hitAt = 0.16;
      const liftP = clamp01(p / hitAt);
      const reelP = clamp01((p - hitAt) / (1 - hitAt));
      me = {
        ...defaultFighter(p < 0.14 ? 'heavy-windup' : p < 0.84 ? 'heavy' : 'stand', 300 + easeOutCubic(clamp01(p / 0.32)) * 32),
        y: 0,
      };
      foe =
        p < hitAt
          ? {
              ...defaultFighter('jump-windup', 420),
              y: -12 * liftP,
              shadowScale: 1 - liftP * 0.1,
            }
          : {
              ...defaultFighter('reel', 420 + easeOutCubic(reelP) * 48),
              y: -14 - Math.sin(reelP * Math.PI) * 32,
              shadowScale: 0.84,
            };
      foeHitFlash = p >= hitAt && p < 0.38 ? 1 - (p - hitAt) / 0.22 : 0;
      if (p >= hitAt) {
        const sp = clamp01((p - hitAt) / 0.75);
        vfx.push({ kind: 'slash', x: me.x + 26, y: -102, radius: 88, dir: 1, color: cyanColor, progress: sp, heavy: true });
        vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5 + 8, y: -104, color: goldColor, progress: sp, big: true });
      }
      break;
    }

    case 'jumped': {
      const arc = Math.sin(p * Math.PI);
      me = defaultFighter(p < 0.16 ? 'stand' : p < 0.48 ? 'heavy' : p < 0.88 ? 'whiff' : 'stand', 300 + Math.sin(p * Math.PI * 0.6) * 26);
      foe = {
        ...defaultFighter(p < 0.2 ? 'jump-windup' : 'jump', 420 - p * 86),
        y: -arc * 128,
        shadowScale: 1 - arc * 0.5,
      };
      if (p < 0.52) vfx.push({ kind: 'ring', x: 420, y: -12, radius: 68, color: cyanColor, progress: p / 0.52 });
      if (p > 0.2 && p < 0.72) {
        vfx.push({ kind: 'slash', x: me.x + 26, y: -96, radius: 88, dir: 1, color: 0x5c6880, progress: clamp01((p - 0.2) / 0.52) });
      }
      break;
    }

    case 'jumpedAway': {
      const arc = Math.sin(p * Math.PI);
      me = p < 0.4 ? walkStand(300 - easeOutCubic(clamp01(p / 0.4)) * 62, -1, now) : breathingStand(238, now);
      foe = {
        ...defaultFighter(p < 0.2 ? 'jump-windup' : 'jump', 420 + p * 104),
        y: -arc * 116,
        rotation: 0.16,
        shadowScale: 1 - arc * 0.45,
      };
      if (p < 0.55) {
        vfx.push({ kind: 'ring', x: 420, y: -10, radius: 62, color: cyanColor, progress: p / 0.55 });
        vfx.push({ kind: 'dust', x: 420, y: 0, dir: 1, progress: p / 0.55 });
      }
      break;
    }

    case 'throwJumped': {
      const arc = Math.sin(p * Math.PI);
      me = defaultFighter(p < 0.28 ? 'throw' : 'whiff', 300 + easeOutCubic(clamp01(p / 0.4)) * 34);
      foe = {
        ...defaultFighter('jump', 420 - p * 44),
        y: -arc * 124,
        shadowScale: 1 - arc * 0.48,
      };
      vfx.push({ kind: 'grab', x: 368, y: -92, color: crimsonColor, progress: p, style: 'whiff' });
      if (p < 0.32) vfx.push({ kind: 'ring', x: 420, y: -10, radius: 62, color: cyanColor, progress: p / 0.32 });
      break;
    }

    case 'parried': {
      me = defaultFighter(
        p < 0.28 ? 'heavy' : 'reel',
        p < 0.25 ? 300 + p * 90 : 322 - easeOutCubic((p - 0.25) / 0.75) * 68,
      );
      foe = {
        ...defaultFighter('parry', 420),
        aura: 0.88 * (1 - p * 0.35),
        auraColor: parryIce,
        rimColor: parryIce,
        scaleX: p >= 0.35 ? 1.04 : 1,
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
        me = defaultFighter('throw', 300 + q * 46);
        foe = {
          ...defaultFighter('parry', 420),
          aura: 0.85,
          auraColor: parryIce,
          rimColor: parryIce,
        };
        vfx.push({ kind: 'shield', x: 392, y: -98, radius: 54, color: parryIce, progress: q * 0.4, style: 'parry' });
      } else {
        const q = (p - shatterAt) / (1 - shatterAt);
        me = {
          ...defaultFighter('throw', 346),
          rotation: -0.06 * Math.sin(q * Math.PI),
        };
        const arc = Math.sin(clamp01(q / 0.68) * Math.PI);
        foe = {
          ...defaultFighter(q < 0.5 ? 'reel' : 'down', 420 + easeOutCubic(q) * 76),
          y: -arc * 88,
          rotation: q < 0.55 ? q * 0.8 : 0,
          shadowScale: 1 - arc * 0.42,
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
      me = p < 0.4 ? walkStand(300 - easeOutCubic(clamp01(p / 0.4)) * 66, -1, now) : breathingStand(234, now);
      const fizzled = p > 0.62;
      foe = {
        ...defaultFighter(fizzled ? 'windup' : 'parry', 420),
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
 * Pure projection for the `result` phase immediately following `shimmyConfirm`,
 * where the bait animation (Shoryuken / throw-whiff / parry stance) ALREADY played.
 * Never replays the bait from `p = 0`.
 */
export function projectShimmyOutcome(
  observation: string,
  confirmed: boolean,
  verdict: Verdict | null,
  pRaw: number,
  now: number,
): ObservationResult {
  const p = clamp01(pRaw);
  const vfx: StageVfx[] = [];
  let me = breathingStand(232, now);
  let foe = defaultFighter('stand', 420);
  let speedlines = 0;
  let darkness = 0;
  let meHitFlash = 0;
  let foeHitFlash = 0;
  const foePunishable = false;

  if (confirmed) {
    if (observation === 'parryWhiff') {
      const grabEnd = 0.32;
      const tossEnd = 0.72;
      if (p < grabEnd) {
        const q = p / grabEnd;
        me = {
          ...defaultFighter('throw', 232 + easeOutCubic(q) * 114),
          aura: 0.78 * (1 - q * 0.4),
          auraColor: goldColor,
        };
        foe = { ...defaultFighter('reel', 420 - q * 16), rimColor: parryIce };
        foeHitFlash = q < 0.55 ? 1 - q / 0.55 : 0;
        speedlines = 0.9 * (1 - q * 0.25);
        darkness = 0.52;
        vfx.push({ kind: 'shield', x: 396, y: -98, radius: 74, color: parryIce, progress: q, style: 'shatter' });
        vfx.push({ kind: 'screenSlash', y: -102, angle: -0.14, color: goldColor, progress: q });
      } else if (p < tossEnd) {
        const q = (p - grabEnd) / (tossEnd - grabEnd);
        me = { ...defaultFighter('throw', 346), rotation: -0.08 * Math.sin(q * Math.PI) };
        const arc = Math.sin(q * Math.PI);
        foe = {
          ...defaultFighter(q < 0.55 ? 'reel' : 'down', 404 + q * 92),
          y: -arc * 88,
          rotation: q * 0.65,
          shadowScale: 1 - arc * 0.42,
        };
        speedlines = 0.6 * (1 - q * 0.5);
        darkness = 0.34 * (1 - q * 0.6);
        vfx.push({ kind: 'slash', x: 378, y: -110, radius: 96, dir: 1, color: grabPurple, progress: q, heavy: true });
      } else {
        const q = (p - tossEnd) / (1 - tossEnd);
        me = defaultFighter(q < 0.45 ? 'throw' : 'stand', 346 - q * 18);
        foe = defaultFighter('down', 496);
        vfx.push({ kind: 'ring', x: 496, y: -8, radius: 78, color: goldColor, progress: q });
        vfx.push({ kind: 'dust', x: 496, y: 0, dir: 1, progress: q });
      }
    } else {
      // techWhiff / reversalWhiff confirmed -> direct heavy punish into grounded reeling foe.
      const dash = easeOutCubic(p);
      // A blocked reversal left the foe close, so it is struck from there.
      const struckFrom = observation === 'reversalWhiff' ? blockedReversalX : 390;
      me = {
        ...defaultFighter(p < 0.14 ? 'heavy-windup' : 'heavy', 232 + dash * 106),
        aura: 0.8 * (1 - p),
        auraColor: goldColor,
      };
      foe = {
        ...defaultFighter('reel', struckFrom + dash * (468 - struckFrom)),
        y: 0,
        punishable: false,
      };
      foeHitFlash = p < 0.28 ? 1 - p / 0.28 : 0;
      speedlines = 0.92 * (1 - p * 0.45);
      darkness = 0.54 * (1 - p * 0.5);
      vfx.push({ kind: 'screenSlash', y: -102, angle: -0.15, color: goldColor, progress: p });
      vfx.push({ kind: 'slash', x: me.x + 28, y: -96, radius: 100, dir: 1, color: goldColor, progress: p, heavy: true });
      vfx.push({ kind: 'impact', x: (me.x + foe.x) * 0.5, y: -98, color: goldColor, progress: p, big: true });
      vfx.push({ kind: 'dust', x: foe.x - 8, y: 0, dir: 1, progress: p });
    }
  } else {
    // Shimmy confirm failed/missed: player whiffs or freezes back; foe recovers smoothly on the ground.
    me = p < 0.45 ? defaultFighter('whiff', 232) : breathingStand(232, now);
    const recoverPose: StagePose =
      observation === 'reversalWhiff' ? 'windup' : observation === 'parryWhiff' ? 'parry' : 'throw-whiff';
    foe = {
      ...defaultFighter(
        p < 0.35 ? recoverPose : 'stand',
        observation === 'reversalWhiff' ? blockedReversalX + (420 - blockedReversalX) * easeOutCubic(clamp01(p / 0.35)) : 420,
      ),
      y: 0,
      punishable: false,
    };
  }

  if (verdict === 'read' && confirmed) {
    speedlines = Math.max(speedlines, 0.9 * (1 - p * 0.75));
    darkness = Math.max(darkness, 0.55 * (1 - p * 0.75));
  }

  if (meHitFlash > 0) me = { ...me, hitFlash: meHitFlash };
  if (foeHitFlash > 0) foe = { ...foe, hitFlash: foeHitFlash };

  return { me, foe, vfx, speedlines, darkness, meHitFlash, foeHitFlash, foePunishable };
}

const reflexCueVisuals: Record<string, { pose: StagePose; rimColor: number; shield?: boolean }> = {
  guard: { pose: 'guard', rimColor: guardBlue, shield: true },
  parry: { pose: 'parry', rimColor: parryIce },
  reversal: { pose: 'reversal', rimColor: crimsonColor },
  delayTech: { pose: 'throw-whiff', rimColor: goldColor },
  mash: { pose: 'attack', rimColor: crimsonColor },
  fuzzyMash: { pose: 'attack', rimColor: goldColor },
  fastJump: { pose: 'jump-windup', rimColor: cyanColor },
  fuzzyJump: { pose: 'jump-windup', rimColor: goldColor },
};

/** The part of a `Drill` that `drillStageView` reads. */
export type DrillStageInput = Pick<
  Drill,
  'phase' | 'phaseStartedAt' | 'mode' | 'habitId' | 'shimmyPrompt' | 'resultDurationMs'
> & {
  slot: Pick<Slot, 'id'>;
  lastRecord: () => Pick<DrillRecord, 'observation' | 'verdict' | 'shimmyConfirmed' | 'shimmyFailed'> | undefined;
};

/**
 * Pure projection for `DrillScreen`, sharing the exact sumi-e choreography and bait VFX
 * as live matches so players build true visual + muscle memory on the fighting pad.
 */
export function drillStageView(drill: DrillStageInput, now: number): StageView {
  const { phase, slot } = drill;
  const record = phase === 'result' ? drill.lastRecord() : undefined;

  if (phase === 'result' && record?.observation) {
    const p = clamp01((now - drill.phaseStartedAt) / Math.max(950, drill.resultDurationMs()));
    const effectiveVerdict: Verdict = record.shimmyFailed ? 'miss' : record.verdict;
    const res =
      record.shimmyConfirmed || record.shimmyFailed
        ? projectShimmyOutcome(record.observation, Boolean(record.shimmyConfirmed), effectiveVerdict, p, now)
        : projectObservation(record.observation, effectiveVerdict, p, now);
    return { ...res, preview: null };
  }

  if (phase === 'shimmyConfirm' && drill.shimmyPrompt) {
    const p = clamp01((now - drill.shimmyPrompt.startedAt) / Math.max(1, drill.shimmyPrompt.deadlineAt - drill.shimmyPrompt.startedAt));
    const vfx: StageVfx[] = [];
    let me: StageFighterView = {
      ...defaultFighter('heavy-windup', 236),
      aura: 0.45 + 0.35 * Math.sin(p * Math.PI),
      auraColor: goldColor,
    };
    let foe: StageFighterView;
    if (drill.shimmyPrompt.observation === 'parryWhiff') {
      foe = { ...defaultFighter('parry', 420), punishable: true, rimColor: parryIce };
      vfx.push({ kind: 'shield', x: 392, y: -96, radius: 56, color: parryIce, progress: Math.min(0.6, p), style: 'parry' });
    } else if (drill.shimmyPrompt.observation === 'reversalWhiff') {
      const blocking = p < 0.55;
      const stepBack = easeOutCubic(Math.min(1, p * 2.4));
      me = blocking
        ? { ...defaultFighter('guard', 300 - stepBack * 68), rimColor: guardBlue }
        : { ...me, x: 232 };
      foe = {
        ...defaultFighter(blocking ? 'reversal' : 'windup', 420 - stepBack * (420 - blockedReversalX)),
        y: -Math.sin(Math.min(1, p / 0.55) * Math.PI) * 72,
        punishable: true,
        rimColor: goldColor,
      };
      vfx.push({ kind: 'flamePillar', x: foe.x, y: 0, height: 210, color: 0xff5a1a, progress: Math.min(0.8, p) });
      vfx.push({ kind: 'shield', x: me.x + 36, y: -96, radius: 58, color: guardBlue, progress: Math.min(1, p / 0.55), style: 'guard' });
    } else {
      foe = {
        ...defaultFighter('throw-whiff', 420 - Math.sin(Math.min(1, p * 1.6) * Math.PI * 0.5) * 34),
        punishable: true,
        rimColor: goldColor,
      };
      vfx.push({ kind: 'grab', x: foe.x - 42, y: -92, color: crimsonColor, progress: p, style: 'whiff' });
    }
    return {
      me,
      foe,
      preview: null,
      vfx,
      speedlines: 0.16,
      darkness: 0.24,
      meHitFlash: 0,
      foeHitFlash: 0,
      foePunishable: true,
    };
  }

  if (phase === 'prompt' && drill.mode === 'reflex') {
    const cue = reflexCueVisuals[drill.habitId] ?? { pose: 'stand', rimColor: goldColor };
    const vfx: StageVfx[] = [];
    const pulse = (now % 900) / 900;
    if (cue.shield) {
      vfx.push({ kind: 'shield', x: 398, y: -96, radius: 48, color: guardBlue, progress: pulse * 0.35, style: 'guard' });
    } else if (drill.habitId === 'reversal') {
      vfx.push({ kind: 'flamePillar', x: 420, y: 0, height: 150, color: 0xff5a1a, progress: 0.35 + pulse * 0.35 });
    } else if (drill.habitId === 'parry') {
      vfx.push({ kind: 'shield', x: 394, y: -96, radius: 52, color: parryIce, progress: 0.25 + pulse * 0.25, style: 'parry' });
    } else if (drill.habitId === 'delayTech') {
      vfx.push({ kind: 'grab', x: 386, y: -92, color: goldColor, progress: pulse, style: 'whiff' });
    } else if (drill.habitId === 'mash' || drill.habitId === 'fuzzyMash') {
      vfx.push({ kind: 'ring', x: 420, y: -98, radius: 64, color: cue.rimColor, progress: pulse });
    }
    return {
      me: breathingStand(300, now),
      foe: { ...defaultFighter(cue.pose, 420), rimColor: cue.rimColor, aura: 0.28, auraColor: cue.rimColor },
      preview: null,
      vfx,
      speedlines: 0,
      darkness: 0.16,
      meHitFlash: 0,
      foeHitFlash: 0,
      foePunishable: false,
    };
  }

  if (phase === 'ready') {
    // The next slot is not drawn yet, and the last one's stance would pass for it.
    return {
      me: breathingStand(300, now),
      foe: { ...defaultFighter('stand', 420), rimColor: goldColor },
      preview: null,
      vfx: [],
      speedlines: 0,
      darkness: 0.16,
      meHitFlash: 0,
      foeHitFlash: 0,
      foePunishable: false,
    };
  }

  const floorHint: 'down' | 'guard' = slot.id === 'A' ? 'down' : 'guard';
  const foePose = slotPoses[slot.id] ?? 'stand';
  const vfx: StageVfx[] = [];
  if (slot.id === 'B') {
    vfx.push({ kind: 'shield', x: 398, y: -96, radius: 48, color: guardBlue, progress: ((now % 900) / 900) * 0.35, style: 'guard' });
  }
  return {
    me: breathingStand(300, now),
    foe: { ...defaultFighter(foePose, 420), rimColor: slot.id === 'B' ? guardBlue : goldColor },
    preview: null,
    vfx,
    speedlines: 0,
    darkness: 0.16,
    meHitFlash: 0,
    foeHitFlash: 0,
    foePunishable: false,
    floorHint,
  };
}

/** The part of a `Match` that `stageView` reads. */
export type MatchStageInput = Pick<
  Match,
  | 'phase'
  | 'phaseStartedAt'
  | 'task'
  | 'cutInKind'
  | 'shimmyPrompt'
  | 'distance'
  | 'playerOffset'
  | 'moveDir'
  | 'foeMoveDir'
  | 'isCrouching'
  | 'playerAction'
  | 'heavyPokeStartup'
  | 'lastKeisei'
  | 'lastTask'
  | 'upcomingTask'
  | 'whiffLockedAt'
  | 'whiffLockDuration'
  | 'whiffLockEndsAt'
  | 'offenseSlot'
  | 'offenseWindowUntil'
> & {
  slot: Pick<Slot, 'id'> | null;
  slots: readonly Pick<Slot, 'id' | 'kanji' | 'color'>[];
  lastDecision: () => Pick<Decision, 'observation' | 'verdict' | 'shimmyConfirmed' | 'shimmyFailed'> | undefined;
};

/** Where the foe ends up after its reversal is blocked. */
const blockedReversalX = 358;

/** How far the blow has pushed the foe by `now`. A countered jump is knocked down on the spot instead. */
function knockback(
  action: NonNullable<MatchStageInput['playerAction']>,
  keisei: MatchStageInput['lastKeisei'],
  now: number,
): number {
  const ease = (ms: number) => easeOutCubic(clamp01((now - action.at) / ms));
  if (action.kind === 'counter') return action.taskKind === 'jump' ? 0 : 48 * ease(360);
  if ((action.kind !== 'poke' && action.kind !== 'heavyHit') || !keisei) return 0;
  const [light, heavy] = keisei.result === 'hit' ? [22, 44] : [12, 24];
  return (keisei.strength === 'heavy' ? heavy : light) * ease(320);
}

/**
 * Pure projection from `Match` state at time `now` to what the battle stage should show.
 */
export function stageView(match: MatchStageInput, now: number): StageView {
  const { phase, slot, task } = match;
  // A pause that drops an exchange also enters `resume`, without a slot: the last decision belongs to an earlier one.
  const decision = slot !== null && (phase === 'result' || phase === 'resume') ? match.lastDecision() : undefined;
  const interrupted =
    slot !== null && (phase === 'cutIn' || phase === 'decide' || phase === 'shimmyConfirm' || decision !== undefined);

  // Decoupled positioning: player stays planted unless player walks; opponent moves relative to player.
  // The gap is what reach is judged on, so at the right edge it is the player that gives way.
  const gap = minGapPx + Math.max(0, match.distance) * pixelPerDist;
  const standX = Math.max(128, Math.min(420, foeMaxX - gap, meBaseAnchorX - match.playerOffset * pixelPerDist));
  const baseFoeX = standX + gap;

  // A blow that opened the chase window stays planted until the window is about to close.
  const action = match.playerAction;
  const windowUntil = match.offenseWindowUntil;
  const chaseOpen = windowUntil !== null && now <= windowUntil;
  const lunge = action ? hitLunge(action, gap) : 0;
  const planted = (p: number) => (chaseOpen ? Math.min(1, p / 0.15) : stepIn(p));
  // The cut-in sets off from wherever the blow had left the player.
  let carried = 0;
  if (phase === 'cutIn' && action && match.phaseStartedAt - action.at < timing.offenseWindow) {
    carried = lunge * clamp01((action.at + timing.offenseWindow - match.phaseStartedAt) / stepBackMs);
  }
  const baseMeX = standX + carried;
  // Whatever the blow pushed away is still back there when the follow-up starts.
  const knockedBack =
    phase === 'cutIn' && action && match.phaseStartedAt - action.at < timing.offenseWindow
      ? knockback(action, match.lastKeisei, match.phaseStartedAt)
      : 0;

  let me = breathingStand(baseMeX, now);
  let foe = breathingStand(baseFoeX, now, 1.8);
  let vfx: StageVfx[] = [];
  let speedlines = 0;
  let darkness = 0;
  let meHitFlash = 0;
  let foeHitFlash = 0;
  let foePunishable = false;
  let floorHint: 'down' | 'guard' | null = null;

  if (decision?.observation) {
    const p = clamp01((now - match.phaseStartedAt) / timing.result);
    const effectiveVerdict = decision.shimmyFailed ? 'miss' : decision.verdict;
    const res =
      decision.shimmyConfirmed || decision.shimmyFailed
        ? projectShimmyOutcome(
            decision.observation,
            Boolean(decision.shimmyConfirmed),
            effectiveVerdict,
            phase === 'resume' ? 1 : p,
            now,
          )
        : projectObservation(decision.observation, effectiveVerdict, phase === 'resume' ? 1 : p, now);
    me = res.me;
    foe = res.foe;
    vfx = res.vfx;
    speedlines = phase === 'result' ? res.speedlines : 0;
    darkness = phase === 'result' ? res.darkness : 0;
    meHitFlash = phase === 'result' ? res.meHitFlash : 0;
    foeHitFlash = phase === 'result' ? res.foeHitFlash : 0;
    foePunishable = res.foePunishable;
  } else if (phase === 'shimmyConfirm' && match.shimmyPrompt) {
    const prompt = match.shimmyPrompt;
    const p = clamp01((now - prompt.startedAt) / Math.max(1, prompt.deadlineAt - prompt.startedAt));
    const stepBack = easeOutCubic(Math.min(1, p * 2.4));
    me = {
      ...defaultFighter(prompt.requiredControl === 'heavy' ? 'heavy-windup' : 'stand', 300 - stepBack * 68),
      aura: 0.45 + 0.25 * Math.sin(now / 70),
      auraColor: goldColor,
    };
    foePunishable = true;
    darkness = 0.24;
    if (prompt.observation === 'parryWhiff') {
      foe = { ...defaultFighter('parry', 420), punishable: true, aura: 0.65, auraColor: parryIce, rimColor: parryIce };
      vfx.push({ kind: 'shield', x: 396, y: -98, radius: 56, color: parryIce, progress: p * 0.55, style: 'parry' });
    } else if (prompt.observation === 'reversalWhiff') {
      const blocking = p < 0.55;
      if (blocking) me = { ...me, pose: 'guard', rimColor: guardBlue };
      const arc = Math.sin(Math.min(1, p / 0.55) * Math.PI);
      foe = {
        ...defaultFighter(blocking ? 'reversal' : 'windup', 420 - stepBack * (420 - blockedReversalX)),
        y: -arc * 72,
        shadowScale: 1 - arc * 0.3,
        punishable: true,
        rimColor: goldColor,
      };
      vfx.push({ kind: 'flamePillar', x: foe.x, y: 0, height: 210, color: 0xff5a1a, progress: Math.min(0.8, p) });
      vfx.push({ kind: 'shield', x: me.x + 36, y: -96, radius: 58, color: guardBlue, progress: Math.min(1, p / 0.55), style: 'guard' });
    } else {
      foe = {
        ...defaultFighter('throw-whiff', 420 - Math.sin(Math.min(1, p * 1.6) * Math.PI * 0.5) * 34),
        punishable: true,
        rimColor: goldColor,
      };
      vfx.push({ kind: 'grab', x: foe.x - 42, y: -92, color: crimsonColor, progress: p, style: 'whiff' });
    }
  } else if (phase === 'cutIn' && slot) {
    // 3 distinct cut-in transitions leading cleanly into `decide` standoff (me=300, foe=420):
    //  - antiairDash: dash in cleanly to a knocked-down foe (NO combo strikes)
    //  - sweepCombo: 3-hit combo finishing with low sweep knockdown into oki (slot A)
    //  - guardString: 3-hit blockstring into blue shield guard advantage (slot B)
    const kind = match.cutInKind ?? (slot.id === 'B' ? 'guardString' : 'sweepCombo');
    const p = clamp01((now - match.phaseStartedAt) / cutInMs(kind));
    const targetFoePose = slotPoses[slot.id]!;

    if (kind === 'antiairDash') {
      const dashP = clamp01(p / 0.74);
      const ease = easeOutCubic(dashP);
      const curMeX = baseMeX + (300 - baseMeX) * ease;
      const step = Math.floor((now - match.phaseStartedAt) / 90) % 2 === 0 ? 'walk-1' : 'walk-2';
      const afterimages: FighterAfterimage[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const lagQ = Math.max(0, dashP - i * 0.12);
        const lagX = baseMeX + (300 - baseMeX) * easeOutCubic(lagQ);
        if (Math.abs(curMeX - lagX) > 4) {
          afterimages.push({
            x: lagX,
            y: 0,
            alpha: Math.max(0, (0.42 - i * 0.1) * (1 - dashP * 0.2)),
            rotation: 0.08,
            pose: step,
          });
        }
      }
      me =
        p < 0.74
          ? {
              ...defaultFighter(step, curMeX),
              rotation: 0.08,
              aura: 0.45 * (1 - dashP * 0.4),
              auraColor: goldColor,
              afterimages,
            }
          : breathingStand(300, now);
      foe = defaultFighter('down', 420);
      speedlines = 0.45 * (1 - p);
      darkness = 0.22 * (1 - p * 0.4);
      if (p < 0.52) {
        vfx.push({ kind: 'dust', x: baseMeX - 6, y: 0, dir: -1, progress: clamp01(p / 0.52) });
      }
      if (p < 0.45) {
        vfx.push({ kind: 'ring', x: 420, y: -6, radius: 68, color: crimsonColor, progress: clamp01(p / 0.45) });
      }
    } else if (kind === 'guardString') {
      if (p < 0.27) {
        const q = p / 0.27;
        const ease = easeOutCubic(q);
        const curMeX = baseMeX + (332 - baseMeX) * ease;
        me = {
          ...defaultFighter(q > 0.4 ? 'light' : 'stand', curMeX),
          rotation: q <= 0.4 ? 0.08 : 0.02,
          aura: 0.42 + 0.2 * q,
          auraColor: guardBlue,
        };
        const fromX = baseFoeX + knockedBack;
        foe = { ...defaultFighter('guard', fromX + (424 - fromX) * ease * 0.65), rimColor: guardBlue };
        speedlines = 0.36;
        darkness = 0.32;
        if (q > 0.4) {
          const sp = clamp01((q - 0.4) / 0.6);
          vfx.push({ kind: 'shield', x: foe.x - 24, y: -96, radius: 48, color: guardBlue, progress: sp, style: 'guard' });
        }
      } else if (p < 0.55) {
        const q = (p - 0.27) / 0.28;
        const curMeX = 332 + Math.sin(q * Math.PI * 0.6) * 14;
        me = { ...defaultFighter('attack', curMeX), aura: 0.55, auraColor: guardBlue };
        foe = { ...defaultFighter('guard', 428 + easeOutCubic(q) * 14), rimColor: guardBlue };
        speedlines = 0.5;
        darkness = 0.38;
        vfx.push({ kind: 'shield', x: foe.x - 24, y: -96, radius: 58, color: guardBlue, progress: q, style: 'guard' });
        vfx.push({ kind: 'dust', x: foe.x + 8, y: 0, dir: 1, progress: q });
      } else if (p < 0.84) {
        const q = (p - 0.55) / 0.29;
        const curMeX = 342 - easeOutCubic(q) * 22;
        const curFoeX = 442 + Math.sin(q * Math.PI * 0.55) * 18;
        me = { ...defaultFighter('heavy', curMeX), aura: 0.72 * (1 - q * 0.35), auraColor: guardBlue };
        foe = { ...defaultFighter('guard', curFoeX), rimColor: guardBlue };
        speedlines = 0.66 * (1 - q * 0.25);
        darkness = 0.42;
        vfx.push({ kind: 'screenSlash', y: -98, angle: -0.12, color: guardBlue, progress: q });
        vfx.push({ kind: 'shield', x: curFoeX - 28, y: -96, radius: 74, color: guardBlue, progress: q, style: 'guard' });
        vfx.push({ kind: 'dust', x: curFoeX - 8, y: 0, dir: -1, progress: q });
      } else {
        const q = easeInOutQuad((p - 0.84) / 0.16);
        me = { ...defaultFighter('stand', 320 + (300 - 320) * q), aura: 0.25 * (1 - q), auraColor: guardBlue };
        foe = { ...defaultFighter('guard', 456 + (420 - 456) * q), rimColor: guardBlue };
        speedlines = 0.3 * (1 - q);
        darkness = 0.42 + (0.18 - 0.42) * q;
      }
    } else if (p < 0.142) {
      // sweepCombo Hit 1: dash-in light jab
      const q = p / 0.142;
      const ease = easeOutCubic(q);
      const curMeX = baseMeX + (218 - baseMeX) * ease;
      const afterimages: FighterAfterimage[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const lagQ = Math.max(0, q - i * 0.1);
        const lagX = baseMeX + (218 - baseMeX) * easeOutCubic(lagQ);
        if (Math.abs(curMeX - lagX) > 4) {
          afterimages.push({
            x: lagX,
            y: 0,
            alpha: Math.max(0, (0.48 - i * 0.11) * (1 - q * 0.25)),
            rotation: 0.08,
            pose: q > 0.4 ? 'light' : 'stand',
          });
        }
      }
      me = {
        ...defaultFighter(q > 0.4 ? 'light' : 'stand', curMeX),
        rotation: q <= 0.4 ? 0.08 : 0.02,
        aura: 0.55 + 0.3 * q,
        auraColor: cyanColor,
        afterimages,
      };
      const fromX = baseFoeX + knockedBack;
      foe = defaultFighter(q > 0.45 || knockedBack ? 'reel' : 'stand', fromX + (312 - fromX) * ease);
      speedlines = 0.48;
      darkness = 0.44;
      if (q > 0.4) {
        const sp = clamp01((q - 0.4) / 0.6);
        foeHitFlash = sp < 0.45 ? 1 - sp / 0.45 : 0;
        vfx.push({ kind: 'thrust', x: curMeX + 26, y: -102, length: 96, dir: 1, color: cyanColor, progress: sp });
        vfx.push({ kind: 'impact', x: (curMeX + foe.x) * 0.5 + 12, y: -102, color: cyanColor, progress: sp });
      }
    } else if (p < 0.25) {
      // sweepCombo Hit 2: stepping heavy cross / mid strike
      const q = (p - 0.142) / 0.108;
      const ease = easeOutCubic(q);
      const curMeX = 218 + 16 * ease;
      me = {
        ...defaultFighter('attack', curMeX),
        aura: 0.72,
        auraColor: goldColor,
      };
      foe = defaultFighter('reel', 312 + 16 * ease);
      speedlines = 0.72;
      darkness = 0.5;
      foeHitFlash = q < 0.38 ? 1 - q / 0.38 : 0;
      vfx.push({ kind: 'slash', x: curMeX + 28, y: -102, radius: 92, dir: 1, color: goldColor, progress: q, heavy: true });
      vfx.push({ kind: 'impact', x: (curMeX + foe.x) * 0.5 + 14, y: -102, color: goldColor, progress: q, big: true });
    } else if (p < 0.875) {
      // sweepCombo Hit 3: the sweep lifts the foe, who floats over, lands and settles
      const q = (p - 0.25) / 0.625;
      const curMeX = 234 + easeOutCubic(q) * 18;
      const struck = clamp01(q / 0.35);
      me = {
        ...defaultFighter('sweep', curMeX),
        aura: 0.92 * (1 - q * 0.35),
        auraColor: crimsonColor,
      };
      const landAt = 0.68;
      const flight = clamp01(q / landAt);
      const bounce = clamp01((q - landAt) / 0.18);
      const curFoeX = flight < 1 ? 328 + flight * 80 : 408 + easeOutCubic(bounce) * 12;
      const lift = flight < 1 ? -Math.sin(flight * Math.PI) * 124 : -Math.sin(bounce * Math.PI) * 22;
      const slamming = q >= landAt && q < landAt + 0.08;
      const lying = flight >= 0.86;
      foe = {
        ...defaultFighter(lying ? targetFoePose : 'reel', curFoeX),
        y: lift,
        rotation: lying ? 0 : flight * 1.05,
        scaleX: slamming ? 1.12 : 1,
        scaleY: slamming ? 0.86 : 1,
        shadowScale: Math.max(0.45, 1 + lift / 200),
      };
      if (q >= landAt) {
        const bp = clamp01((q - landAt) / (1 - landAt));
        vfx.push({ kind: 'ring', x: curFoeX, y: -6, radius: 98, color: crimsonColor, progress: bp });
        vfx.push({ kind: 'ring', x: curFoeX, y: -8, radius: 72, color: goldColor, progress: bp });
        vfx.push({ kind: 'dust', x: curFoeX + 18, y: 0, dir: 1, progress: bp });
        vfx.push({ kind: 'dust', x: curFoeX - 10, y: 0, dir: -1, progress: bp });
      }
      speedlines = 0.96 * (1 - q * 0.45);
      darkness = 0.56;
      foeHitFlash = q < 0.14 ? 1 - q / 0.14 : 0;
      if (struck < 1) {
        vfx.push({ kind: 'screenSlash', y: -44, angle: 0.06, color: crimsonColor, progress: struck });
        vfx.push({ kind: 'slash', x: curMeX + 30, y: -40, radius: 96, dir: 1, color: crimsonColor, progress: struck, heavy: true });
        vfx.push({ kind: 'impact', x: (curMeX + curFoeX) * 0.5 + 14, y: -44, color: goldColor, progress: struck, big: true });
      }
    } else {
      // Phase 4: P1 dashes forward into oki standoff while foe lies flat with pulsing DOWN ring
      const q = easeInOutQuad((p - 0.875) / 0.125);
      const curMeX = 252 + (300 - 252) * q;
      const step: StagePose = q < 0.78 ? (Math.floor((now - match.phaseStartedAt) / 70) % 2 === 0 ? 'walk-1' : 'walk-2') : 'stand';
      const afterimages: FighterAfterimage[] = [];
      for (let i = 1; i <= 2; i += 1) {
        const lagQ = Math.max(0, q - i * 0.22);
        const lagX = 252 + (300 - 252) * lagQ;
        if (Math.abs(curMeX - lagX) > 3) {
          afterimages.push({
            x: lagX,
            y: 0,
            alpha: Math.max(0, (0.36 - i * 0.12) * (1 - q)),
            rotation: 0.06,
            pose: step,
          });
        }
      }
      me = {
        ...defaultFighter(step, curMeX),
        rotation: q < 0.78 ? 0.06 : 0,
        aura: 0.35 * (1 - q),
        auraColor: goldColor,
        afterimages,
      };
      foe = defaultFighter(targetFoePose, 420);
      floorHint = targetFoePose === 'down' ? 'down' : 'guard';
      speedlines = 0.38 * (1 - q);
      darkness = 0.56 + (0.18 - 0.56) * q;
    }
  } else if (interrupted && slot) {
    me = breathingStand(300, now);
    floorHint = slot.id === 'A' ? 'down' : 'guard';
    if (slot.id === 'B') {
      foe = { ...defaultFighter(slotPoses[slot.id]!, 420), rimColor: guardBlue };
      vfx.push({ kind: 'shield', x: 398, y: -96, radius: 48, color: guardBlue, progress: (now % 900) / 900 * 0.35, style: 'guard' });
    } else {
      foe = { ...defaultFighter(slotPoses[slot.id]!, 420), rimColor: goldColor };
    }
    darkness = 0.18;
  } else if (phase === 'neutral') {
    const startup = match.heavyPokeStartup;
    const lastKeisei = match.lastKeisei;
    const lastTask = match.lastTask;

    // --- Player responsive sumi-e motions & VFX ---
    if (startup) {
      const q = clamp01((now - startup.startedAt) / heavyPokeStartupMs);
      me = {
        ...defaultFighter('heavy-windup', baseMeX + stepTowards(heavyStep, gap) * heavyStartupShare * easeOutCubic(q)),
        aura: 0.45 + 0.48 * q,
        auraColor: crimsonColor,
        progress: q,
      };
      if (q > 0.35) vfx.push({ kind: 'dust', x: baseMeX - 10, y: 0, dir: -1, progress: (q - 0.35) / 0.65 });
    } else if (action && action.kind === 'heavyHit' && now >= action.at && now - action.at < 340) {
      const p = clamp01((now - action.at) / 340);
      const step = chaseOpen || p < 0.75 ? Math.min(1, heavyStartupShare + p / 0.3) : stepIn(p);
      me = {
        // The wind-up already played during the startup, so the hit is out at once.
        ...defaultFighter(chaseOpen || p < 0.82 ? 'heavy' : 'stand', baseMeX + lunge * step),
        aura: 0.5 * (1 - p),
        auraColor: crimsonColor,
        progress: p,
      };
      speedlines = Math.max(speedlines, 0.55 * (1 - p));
      darkness = Math.max(darkness, 0.24 * (1 - p));
      foeHitFlash = p < 0.32 ? 1 - p / 0.32 : 0;
      vfx.push({ kind: 'slash', x: me.x + 28, y: -98, radius: 98, dir: 1, color: crimsonColor, progress: p, heavy: true });
      if (p < 0.8) {
        vfx.push({
          kind: 'impact',
          x: (me.x + baseFoeX) * 0.5 + 16,
          y: -98,
          color: goldColor,
          progress: clamp01(p / 0.8),
          big: true,
        });
        vfx.push({
          kind: 'ring',
          x: (me.x + baseFoeX) * 0.5 + 16,
          y: -98,
          radius: 98,
          color: crimsonColor,
          progress: clamp01(p / 0.8),
        });
      }
    } else if (action && action.kind === 'heavyWhiff' && match.whiffLockedAt(now)) {
      const dur = match.whiffLockDuration || heavyPokeWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      me = {
        // Already stepped in by the startup; recovery walks it back.
        ...defaultFighter(
          p < 0.2 ? 'heavy' : p < 0.9 ? 'whiff' : 'stand',
          baseMeX + Math.min(heavyStep.whiff, stepTowards(heavyStep, gap)) * Math.min(1, heavyStartupShare + p, 1.25 - p),
        ),
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 300) {
        vfx.push({
          kind: 'slash',
          x: me.x + 26,
          y: -98,
          // No wider than the fist: a whiff's trail must not touch the foe either.
          radius: 56,
          dir: 1,
          color: 0x5c6880,
          progress: clamp01((now - action.at) / 300),
          heavy: true,
        });
      }
      if (now - action.at < 420) {
        vfx.push({ kind: 'dust', x: baseMeX + 20, y: 0, dir: 1, progress: clamp01((now - action.at) / 420) });
      }
    } else if (match.whiffLockedAt(now) && action?.kind === 'pokeWhiff') {
      const dur = match.whiffLockDuration || keiseiWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      me = {
        ...defaultFighter(p < 0.26 ? 'light' : p < 0.85 ? 'whiff' : 'stand', baseMeX + Math.min(lightStep.whiff, stepTowards(lightStep, gap)) * stepIn(p)),
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 210) {
        vfx.push({
          kind: 'thrust',
          x: me.x + 24,
          y: -102,
          length: 40,
          dir: 1,
          color: 0x6b7894,
          progress: clamp01((now - action.at) / 210),
        });
      }
      if (now - action.at < 360) {
        vfx.push({ kind: 'dust', x: baseMeX + 10, y: 0, dir: 1, progress: clamp01((now - action.at) / 360) });
      }
    } else if (action && action.kind === 'counter' && now >= action.at && now - action.at < 380) {
      const p = clamp01((now - action.at) / 380);
      const isAntiAir = action.taskKind === 'jump';
      const isRushStop = action.taskKind === 'rush';
      const counterPose: StagePose = isAntiAir
        ? p < 0.14
          ? 'crouch'
          : chaseOpen || p < 0.86
            ? 'antiair'
            : 'stand'
        : isRushStop
          ? chaseOpen || p < 0.84
            ? 'light'
            : 'stand'
          : p < 0.14
            ? 'heavy-windup'
            : chaseOpen || p < 0.86
              ? 'heavy'
              : 'stand';
      me = {
        ...defaultFighter(counterPose, baseMeX + lunge * planted(p)),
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
      me = defaultFighter(chaseOpen || p < 0.8 ? 'light' : 'stand', baseMeX + lunge * planted(p));
      if (lastKeisei?.result === 'hit' && p < 0.36) foeHitFlash = Math.max(foeHitFlash, 1 - p / 0.36);
      if (p < 0.8) {
        vfx.push({
          kind: 'thrust',
          x: me.x + 24,
          y: -102,
          length: 88,
          dir: 1,
          color: cyanColor,
          progress: clamp01(p / 0.8),
        });
      }
    } else if (match.isCrouching) {
      me = defaultFighter('crouch', baseMeX);
    } else if (match.moveDir !== 0) {
      me = walkStand(baseMeX, match.moveDir, now);
    }

    // --- Opponent tasks, knockbacks & VFX ---
    if (task) {
      const p = clamp01((now - task.shownAt) / taskLimits[task.kind]);
      if (task.kind === 'jump') {
        const arc = Math.sin(Math.PI * p);
        foe = {
          ...defaultFighter(p < 0.24 ? 'jump-windup' : 'jump', baseFoeX - p * 95),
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
            ...defaultFighter('rush-windup', baseFoeX + 10 * q),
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
                pose: 'rush',
              });
            }
          }
          foe = {
            ...defaultFighter('rush', curX),
            aura: Math.max(0, 0.9 * (1 - q)),
            auraColor: emeraldColor,
            rimColor: emeraldColor,
            progress: p,
            afterimages,
          };
          if (p < 0.38) {
            vfx.push({
              kind: 'ring',
              x: baseFoeX + 10,
              y: -92,
              radius: 108,
              color: goldColor,
              progress: clamp01((p - 0.26) / 0.12),
            });
          }
          if (p < 0.55) {
            vfx.push({ kind: 'dust', x: baseFoeX + 10, y: 0, dir: -1, progress: clamp01((p - 0.26) / 0.29) });
          }
        }
      } else {
        foePunishable = true;
        foe = {
          ...defaultFighter('windup', baseFoeX - 36 * (1 - p * 0.65)),
          punishable: true,
          rimColor: goldColor,
          progress: p,
        };
        if (p < 0.22) {
          vfx.push({
            kind: 'slash',
            x: foe.x - 24,
            y: -96,
            radius: 96,
            dir: -1,
            color: crimsonColor,
            progress: clamp01(0.45 + (p / 0.22) * 0.55),
            heavy: true,
          });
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
        );
        if (wp >= 0.45) {
          vfx.push({
            kind: 'slash',
            x: foe.x - 24,
            y: -96,
            radius: 96,
            dir: -1,
            color: crimsonColor,
            progress: clamp01(((wp - 0.45) / 0.55) * 0.45),
            heavy: true,
          });
        }
      } else {
        foe = defaultFighter(`${u.kind}-windup` as StagePose, baseFoeX);
      }
    } else if (
      lastTask?.result === 'hit' &&
      now >= lastTask.at &&
      ((lastTask.kind === 'jump' && now - lastTask.at < 1050) || now - lastTask.at < 360)
    ) {
      const elapsed = now - lastTask.at;
      if (lastTask.kind === 'jump') {
        if (elapsed < 360) {
          const p = clamp01(elapsed / 360);
          const ease = easeOutCubic(p);
          foe = {
            ...defaultFighter('down', baseFoeX + 42 * ease),
            y: -52 * (1 - p) * (1 - p),
            shadowScale: 0.72 + 0.28 * p,
            progress: p,
          };
          if (elapsed >= 320) {
            const bp = clamp01((elapsed - 320) / 220);
            vfx.push({ kind: 'ring', x: baseFoeX + 42, y: -6, radius: 74, color: crimsonColor, progress: bp });
            vfx.push({ kind: 'dust', x: baseFoeX + 42, y: 0, dir: 1, progress: bp });
          }
        } else if (elapsed < 900) {
          foe = defaultFighter('down', baseFoeX + 42);
          if (elapsed < 540) {
            const bp = clamp01((elapsed - 320) / 220);
            vfx.push({ kind: 'ring', x: baseFoeX + 42, y: -6, radius: 74, color: crimsonColor, progress: bp });
            vfx.push({ kind: 'dust', x: baseFoeX + 42, y: 0, dir: 1, progress: bp });
          }
        } else {
          const gp = clamp01((elapsed - 900) / 150);
          foe = defaultFighter(gp < 0.7 ? 'windup' : 'stand', baseFoeX + 42 * (1 - gp));
        }
      } else {
        const p = clamp01(elapsed / 360);
        foe = defaultFighter('reel', baseFoeX + 48 * easeOutCubic(p));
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
        foe = defaultFighter('reel', baseFoeX + (heavy ? 44 : 22) * ease);
        if (!heavy && p < 0.78) {
          vfx.push({
            kind: 'impact',
            x: (me.x + foe.x) * 0.5 + 14,
            y: -96,
            color: cyanColor,
            progress: clamp01(p / 0.78),
          });
        }
      } else {
        foe = { ...defaultFighter('guard', baseFoeX + (heavy ? 24 : 12) * ease), rimColor: guardBlue };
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
      foe = walkStand(baseFoeX, match.foeMoveDir, now, true);
    }
  }

  if (phase === 'neutral' && windowUntil !== null && chaseOpen && action) {
    if (action.kind === 'counter' || action.kind === 'poke' || action.kind === 'heavyHit') {
      // Once the blow has played out, hold it where it landed, then walk back as the window closes.
      if (now - action.at >= blowMs[action.kind]) {
        const share = clamp01((windowUntil - now) / stepBackMs);
        const held: StagePose =
          action.kind === 'poke' || action.taskKind === 'rush'
            ? 'light'
            : action.taskKind === 'jump'
              ? 'antiair'
              : 'heavy';
        me = { ...defaultFighter(share < 1 ? 'stand' : held, baseMeX + lunge * share), aura: 0.42, auraColor: goldColor };
      }
      // A blow that pushed the foe away keeps it there instead of sliding home between poses.
      const pushedX = baseFoeX + knockback(action, match.lastKeisei, now);
      if (action.kind === 'counter') {
        const jumped = action.taskKind === 'jump';
        foe = defaultFighter(jumped ? 'down' : 'reel', jumped ? foe.x : pushedX);
      } else {
        foe = defaultFighter(match.lastKeisei?.result === 'guard' ? 'guard' : 'reel', pushedX);
      }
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

  return { me, foe, preview, vfx, speedlines, darkness, meHitFlash, foeHitFlash, foePunishable, floorHint };
}
