import type { Graphics } from 'pixi.js';

export type FighterStyle = 'martial' | 'ronin';

/**
 * Joint angles & root state for a 2D fighting-game martial-artist rig.
 * Local coordinates: feet on floor y = 0, facing right (+X), up is (-Y).
 * Standing head top sits around y = -194px.
 *
 * Angle convention: 0 = right (+X), +PI/2 = down (+Y), -PI/2 = up (-Y).
 */
export interface RigPose {
  hipX: number;
  hipY: number;
  torsoLean: number;
  headTilt: number;
  frontShoulder: number;
  frontElbow: number;
  backShoulder: number;
  backElbow: number;
  frontHip: number;
  frontKnee: number;
  backHip: number;
  backKnee: number;
  giFlare: number;
  ribbonDrag: number;
}

export interface RigKeyframe {
  t: number;
  pose: RigPose;
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface ComputedSkeleton {
  hip: Vec2;
  shoulderCenter: Vec2;
  neck: Vec2;
  head: Vec2;
  frontShoulder: Vec2;
  frontElbow: Vec2;
  frontHand: Vec2;
  backShoulder: Vec2;
  backElbow: Vec2;
  backHand: Vec2;
  frontHip: Vec2;
  frontKnee: Vec2;
  frontFoot: Vec2;
  backHip: Vec2;
  backKnee: Vec2;
  backFoot: Vec2;
}

const TORSO_LEN = 58;
const NECK_LEN = 12;
const HEAD_RADIUS = 14.5;
const UPPER_ARM = 33;
const FOREARM = 30;
const THIGH = 46;
const SHIN = 47;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

export function lerpRig(a: RigPose, b: RigPose, t: number): RigPose {
  const c = Math.max(0, Math.min(1, t));
  return {
    hipX: lerp(a.hipX, b.hipX, c),
    hipY: lerp(a.hipY, b.hipY, c),
    torsoLean: lerp(a.torsoLean, b.torsoLean, c),
    headTilt: lerp(a.headTilt, b.headTilt, c),
    frontShoulder: lerp(a.frontShoulder, b.frontShoulder, c),
    frontElbow: lerp(a.frontElbow, b.frontElbow, c),
    backShoulder: lerp(a.backShoulder, b.backShoulder, c),
    backElbow: lerp(a.backElbow, b.backElbow, c),
    frontHip: lerp(a.frontHip, b.frontHip, c),
    frontKnee: lerp(a.frontKnee, b.frontKnee, c),
    backHip: lerp(a.backHip, b.backHip, c),
    backKnee: lerp(a.backKnee, b.backKnee, c),
    giFlare: lerp(a.giFlare, b.giFlare, c),
    ribbonDrag: lerp(a.ribbonDrag, b.ribbonDrag, c),
  };
}

export function sampleRigTrack(track: readonly RigKeyframe[], p: number): RigPose {
  if (track.length === 0) return RIG_POSES.stand;
  const clamped = Math.max(0, Math.min(1, p));
  if (clamped <= track[0]!.t) return track[0]!.pose;
  for (let i = 1; i < track.length; i += 1) {
    const prev = track[i - 1]!;
    const curr = track[i]!;
    if (clamped <= curr.t) {
      const span = curr.t - prev.t;
      const localT = span <= 0 ? 1 : smoothstep((clamped - prev.t) / span);
      return lerpRig(prev.pose, curr.pose, localT);
    }
  }
  return track[track.length - 1]!.pose;
}

function stepFrom(origin: Vec2, angle: number, length: number): Vec2 {
  return {
    x: origin.x + Math.cos(angle) * length,
    y: origin.y + Math.sin(angle) * length,
  };
}

export function computeSkeleton(pose: RigPose): ComputedSkeleton {
  const hip: Vec2 = { x: pose.hipX, y: pose.hipY };
  const torsoAngle = -Math.PI / 2 + pose.torsoLean;
  const shoulderCenter = stepFrom(hip, torsoAngle, TORSO_LEN);
  const neck = stepFrom(shoulderCenter, torsoAngle, NECK_LEN);
  const head = stepFrom(neck, torsoAngle + pose.headTilt, HEAD_RADIUS * 0.68);

  const frontShoulder: Vec2 = { x: shoulderCenter.x + 8, y: shoulderCenter.y + 4 };
  const backShoulder: Vec2 = { x: shoulderCenter.x - 9, y: shoulderCenter.y + 6 };
  const frontElbow = stepFrom(frontShoulder, pose.frontShoulder, UPPER_ARM);
  const frontHand = stepFrom(frontElbow, pose.frontElbow, FOREARM);
  const backElbow = stepFrom(backShoulder, pose.backShoulder, UPPER_ARM);
  const backHand = stepFrom(backElbow, pose.backElbow, FOREARM);

  const frontHip: Vec2 = { x: hip.x + 9, y: hip.y + 4 };
  const backHip: Vec2 = { x: hip.x - 10, y: hip.y + 4 };
  const frontKnee = stepFrom(frontHip, pose.frontHip, THIGH);
  const frontFoot = stepFrom(frontKnee, pose.frontKnee, SHIN);
  const backKnee = stepFrom(backHip, pose.backHip, THIGH);
  const backFoot = stepFrom(backKnee, pose.backKnee, SHIN);

  return {
    hip,
    shoulderCenter,
    neck,
    head,
    frontShoulder,
    frontElbow,
    frontHand,
    backShoulder,
    backElbow,
    backHand,
    frontHip,
    frontKnee,
    frontFoot,
    backHip,
    backKnee,
    backFoot,
  };
}

export const RIG_POSES = {
  stand: {
    hipX: 0,
    hipY: -83,
    torsoLean: 0.14,
    headTilt: -0.08,
    frontShoulder: 0.72,
    frontElbow: -0.62,
    backShoulder: 0.35,
    backElbow: -0.96,
    frontHip: 1.04,
    frontKnee: 1.72,
    backHip: 2.02,
    backKnee: 1.62,
    giFlare: 0.38,
    ribbonDrag: 0.25,
  },
  walkA: {
    hipX: 2,
    hipY: -85,
    torsoLean: 0.18,
    headTilt: -0.1,
    frontShoulder: 0.82,
    frontElbow: -0.52,
    backShoulder: 0.28,
    backElbow: -0.88,
    frontHip: 0.88,
    frontKnee: 1.64,
    backHip: 2.18,
    backKnee: 1.48,
    giFlare: 0.45,
    ribbonDrag: 0.55,
  },
  walkB: {
    hipX: -2,
    hipY: -87,
    torsoLean: 0.12,
    headTilt: -0.06,
    frontShoulder: 0.54,
    frontElbow: -0.7,
    backShoulder: 0.48,
    backElbow: -0.95,
    frontHip: 1.38,
    frontKnee: 1.68,
    backHip: 1.74,
    backKnee: 1.56,
    giFlare: 0.4,
    ribbonDrag: 0.45,
  },
  crouch: {
    hipX: 0,
    hipY: -56,
    torsoLean: 0.28,
    headTilt: -0.18,
    frontShoulder: 0.58,
    frontElbow: -0.78,
    backShoulder: 0.85,
    backElbow: -0.88,
    frontHip: 0.58,
    frontKnee: 2.08,
    backHip: 2.48,
    backKnee: 1.98,
    giFlare: 0.78,
    ribbonDrag: 0.15,
  },
  lightJab: {
    hipX: 12,
    hipY: -83,
    torsoLean: 0.24,
    headTilt: -0.12,
    frontShoulder: -0.04,
    frontElbow: -0.02,
    backShoulder: 1.92,
    backElbow: -0.85,
    frontHip: 0.92,
    frontKnee: 1.7,
    backHip: 2.16,
    backKnee: 1.52,
    giFlare: 0.42,
    ribbonDrag: 0.75,
  },
  lightWhiff: {
    hipX: 18,
    hipY: -78,
    torsoLean: 0.34,
    headTilt: -0.05,
    frontShoulder: 0.14,
    frontElbow: 0.22,
    backShoulder: 2.15,
    backElbow: -0.5,
    frontHip: 0.82,
    frontKnee: 1.78,
    backHip: 2.28,
    backKnee: 1.48,
    giFlare: 0.5,
    ribbonDrag: 0.6,
  },
  heavyWindup: {
    hipX: -14,
    hipY: -74,
    torsoLean: -0.24,
    headTilt: 0.2,
    frontShoulder: 0.42,
    frontElbow: -0.35,
    backShoulder: 2.65,
    backElbow: 2.25,
    frontHip: 1.18,
    frontKnee: 1.72,
    backHip: 2.18,
    backKnee: 1.75,
    giFlare: 0.65,
    ribbonDrag: -0.5,
  },
  heavyStrike: {
    hipX: 18,
    hipY: -86,
    torsoLean: -0.22,
    headTilt: 0.14,
    frontShoulder: -0.18,
    frontElbow: 0.32,
    backShoulder: 2.45,
    backElbow: 2.85,
    frontHip: -0.16,
    frontKnee: -0.12,
    backHip: 1.62,
    backKnee: 1.54,
    giFlare: 0.85,
    ribbonDrag: 0.95,
  },
  heavyWhiff: {
    hipX: 26,
    hipY: -66,
    torsoLean: 0.52,
    headTilt: 0.08,
    frontShoulder: 0.32,
    frontElbow: 0.45,
    backShoulder: -0.25,
    backElbow: 0.08,
    frontHip: 0.72,
    frontKnee: 1.98,
    backHip: 2.46,
    backKnee: 1.6,
    giFlare: 0.8,
    ribbonDrag: 0.4,
  },
  antiAirUpper: {
    hipX: 10,
    hipY: -92,
    torsoLean: -0.12,
    headTilt: -0.22,
    frontShoulder: -1.32,
    frontElbow: -1.52,
    backShoulder: 1.85,
    backElbow: 1.25,
    frontHip: 0.42,
    frontKnee: 2.15,
    backHip: 1.68,
    backKnee: 1.52,
    giFlare: 0.7,
    ribbonDrag: 0.8,
  },
  comboHit2: {
    hipX: 16,
    hipY: -84,
    torsoLean: 0.32,
    headTilt: -0.16,
    frontShoulder: 2.35,
    frontElbow: 1.4,
    backShoulder: -0.14,
    backElbow: -0.06,
    frontHip: 0.86,
    frontKnee: 1.72,
    backHip: 2.24,
    backKnee: 1.54,
    giFlare: 0.65,
    ribbonDrag: 0.95,
  },
  comboSweep: {
    hipX: 18,
    hipY: -44,
    torsoLean: -0.28,
    headTilt: 0.16,
    frontShoulder: 1.95,
    frontElbow: 2.35,
    backShoulder: 1.42,
    backElbow: 1.58,
    frontHip: 0.12,
    frontKnee: 0.04,
    backHip: 2.55,
    backKnee: 1.85,
    giFlare: 0.95,
    ribbonDrag: 0.95,
  },
  comboPalm: {
    hipX: 20,
    hipY: -78,
    torsoLean: 0.36,
    headTilt: -0.2,
    frontShoulder: -0.05,
    frontElbow: 0.04,
    backShoulder: 0.08,
    backElbow: -0.02,
    frontHip: 0.8,
    frontKnee: 1.78,
    backHip: 2.32,
    backKnee: 1.46,
    giFlare: 0.65,
    ribbonDrag: 1.0,
  },
  jumpTakeoff: {
    hipX: 0,
    hipY: -88,
    torsoLean: 0.22,
    headTilt: -0.18,
    frontShoulder: -0.45,
    frontElbow: -1.1,
    backShoulder: 2.15,
    backElbow: 1.45,
    frontHip: 0.62,
    frontKnee: 2.2,
    backHip: 1.88,
    backKnee: 1.92,
    giFlare: 0.75,
    ribbonDrag: 0.65,
  },
  jumpKick: {
    hipX: 6,
    hipY: -92,
    torsoLean: -0.35,
    headTilt: 0.16,
    frontShoulder: 0.25,
    frontElbow: -0.65,
    backShoulder: 2.45,
    backElbow: 1.95,
    frontHip: 0.32,
    frontKnee: 0.36,
    backHip: 1.55,
    backKnee: 2.65,
    giFlare: 0.9,
    ribbonDrag: 0.95,
  },
  rushCoil: {
    hipX: -12,
    hipY: -64,
    torsoLean: 0.42,
    headTilt: -0.3,
    frontShoulder: 1.45,
    frontElbow: 0.65,
    backShoulder: 2.48,
    backElbow: 2.05,
    frontHip: 0.64,
    frontKnee: 2.05,
    backHip: 2.46,
    backKnee: 1.65,
    giFlare: 0.65,
    ribbonDrag: -0.25,
  },
  rushDash: {
    hipX: 14,
    hipY: -78,
    torsoLean: 0.56,
    headTilt: -0.36,
    frontShoulder: 0.28,
    frontElbow: -0.45,
    backShoulder: 2.75,
    backElbow: 2.45,
    frontHip: 0.65,
    frontKnee: 1.95,
    backHip: 2.52,
    backKnee: 1.62,
    giFlare: 0.9,
    ribbonDrag: 1.0,
  },
  foeWhiffSwing: {
    hipX: 14,
    hipY: -82,
    torsoLean: 0.38,
    headTilt: -0.1,
    frontShoulder: 0.18,
    frontElbow: 0.08,
    backShoulder: -0.75,
    backElbow: -0.45,
    frontHip: 0.85,
    frontKnee: 1.76,
    backHip: 2.28,
    backKnee: 1.5,
    giFlare: 0.78,
    ribbonDrag: 0.9,
  },
  foeWhiffStagger: {
    hipX: 16,
    hipY: -70,
    torsoLean: 0.44,
    headTilt: 0.18,
    frontShoulder: 0.78,
    frontElbow: 0.55,
    backShoulder: 1.85,
    backElbow: 1.25,
    frontHip: 0.84,
    frontKnee: 1.88,
    backHip: 2.34,
    backKnee: 1.58,
    giFlare: 0.7,
    ribbonDrag: 0.15,
  },
  guard: {
    hipX: -4,
    hipY: -80,
    torsoLean: 0.04,
    headTilt: 0.08,
    frontShoulder: 0.35,
    frontElbow: -1.18,
    backShoulder: 0.68,
    backElbow: -1.25,
    frontHip: 1.02,
    frontKnee: 1.78,
    backHip: 2.08,
    backKnee: 1.64,
    giFlare: 0.35,
    ribbonDrag: -0.2,
  },
  reel: {
    hipX: -12,
    hipY: -78,
    torsoLean: -0.34,
    headTilt: -0.32,
    frontShoulder: -0.32,
    frontElbow: -0.75,
    backShoulder: 2.65,
    backElbow: 2.15,
    frontHip: 1.12,
    frontKnee: 1.82,
    backHip: 2.15,
    backKnee: 1.62,
    giFlare: 0.55,
    ribbonDrag: -0.85,
  },
  // Relaxed flat supine knockdown lying cleanly along the floor line
  down: {
    hipX: 4,
    hipY: -12,
    torsoLean: -1.52,
    headTilt: 0.12,
    frontShoulder: 2.85,
    frontElbow: 3.05,
    backShoulder: 2.55,
    backElbow: 3.02,
    frontHip: -0.18,
    frontKnee: 0.22,
    backHip: -0.04,
    backKnee: 0.08,
    giFlare: 0.35,
    ribbonDrag: -0.2,
  },
  throwGrab: {
    hipX: 16,
    hipY: -80,
    torsoLean: 0.28,
    headTilt: -0.14,
    frontShoulder: -0.05,
    frontElbow: 0.1,
    backShoulder: 0.16,
    backElbow: -0.08,
    frontHip: 0.9,
    frontKnee: 1.74,
    backHip: 2.22,
    backKnee: 1.5,
    giFlare: 0.48,
    ribbonDrag: 0.7,
  },
  throwToss: {
    hipX: 14,
    hipY: -72,
    torsoLean: 0.62,
    headTilt: 0.08,
    frontShoulder: 0.58,
    frontElbow: 0.78,
    backShoulder: 0.72,
    backElbow: 0.92,
    frontHip: 0.76,
    frontKnee: 1.88,
    backHip: 2.38,
    backKnee: 1.48,
    giFlare: 0.72,
    ribbonDrag: 0.95,
  },
  throwWhiff: {
    hipX: 22,
    hipY: -74,
    torsoLean: 0.38,
    headTilt: 0.06,
    frontShoulder: 0.02,
    frontElbow: 0.14,
    backShoulder: 0.2,
    backElbow: 0.24,
    frontHip: 0.78,
    frontKnee: 1.86,
    backHip: 2.36,
    backKnee: 1.52,
    giFlare: 0.68,
    ribbonDrag: 0.5,
  },
  thrownAir: {
    hipX: 0,
    hipY: -76,
    torsoLean: -2.25,
    headTilt: -0.25,
    frontShoulder: -1.1,
    frontElbow: -0.45,
    backShoulder: 2.2,
    backElbow: 1.65,
    frontHip: -0.95,
    frontKnee: 0.12,
    backHip: -0.55,
    backKnee: 0.65,
    giFlare: 1.0,
    ribbonDrag: -0.95,
  },
  parryStance: {
    hipX: -2,
    hipY: -86,
    torsoLean: 0.02,
    headTilt: 0.04,
    frontShoulder: 0.18,
    frontElbow: -1.28,
    backShoulder: 0.38,
    backElbow: -1.06,
    frontHip: 1.06,
    frontKnee: 1.68,
    backHip: 2.02,
    backKnee: 1.64,
    giFlare: 0.45,
    ribbonDrag: 0.0,
  },
  parryDeflect: {
    hipX: 6,
    hipY: -84,
    torsoLean: 0.18,
    headTilt: -0.08,
    frontShoulder: -0.55,
    frontElbow: -1.05,
    backShoulder: 0.72,
    backElbow: 0.18,
    frontHip: 0.94,
    frontKnee: 1.72,
    backHip: 2.12,
    backKnee: 1.56,
    giFlare: 0.62,
    ribbonDrag: 0.7,
  },
  reversalRise: {
    hipX: 8,
    hipY: -94,
    torsoLean: -0.1,
    headTilt: -0.35,
    frontShoulder: -1.52,
    frontElbow: -1.56,
    backShoulder: 1.95,
    backElbow: 1.55,
    frontHip: 0.38,
    frontKnee: 2.28,
    backHip: 1.66,
    backKnee: 1.58,
    giFlare: 0.85,
    ribbonDrag: 0.95,
  },
  reversalFall: {
    hipX: 4,
    hipY: -54,
    torsoLean: 0.36,
    headTilt: 0.25,
    frontShoulder: 1.25,
    frontElbow: 1.45,
    backShoulder: 1.68,
    backElbow: 1.85,
    frontHip: 0.62,
    frontKnee: 2.18,
    backHip: 2.42,
    backKnee: 1.82,
    giFlare: 0.75,
    ribbonDrag: -0.1,
  },
} satisfies Record<string, RigPose>;

export type RigPoseName = keyof typeof RIG_POSES;

function fillTaperedLimb(g: Graphics, a: Vec2, b: Vec2, rA: number, rB: number, color: number, ox = 0, oy = 0): void {
  const ax = a.x + ox;
  const ay = a.y + oy;
  const bx = b.x + ox;
  const by = b.y + oy;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  g.poly([
    ax + nx * rA,
    ay + ny * rA,
    bx + nx * rB,
    by + ny * rB,
    bx - nx * rB,
    by - ny * rB,
    ax - nx * rA,
    ay - ny * rA,
  ]).fill({ color });
  g.circle(ax, ay, rA).fill({ color });
  g.circle(bx, by, rB).fill({ color });
}

function fillFoot(g: Graphics, ankle: Vec2, angle: number, color: number, ox = 0, oy = 0): void {
  const dir = Math.cos(angle) >= -0.35 ? 1 : -1;
  g.ellipse(ankle.x + ox + dir * 8, ankle.y + oy + 1, 13, 5.5).fill({ color });
}

function fillRibbon(
  g: Graphics,
  anchor: Vec2,
  drag: number,
  now: number,
  phase: number,
  len1: number,
  len2: number,
  width: number,
  color: number,
  ox = 0,
  oy = 0,
): void {
  const flutter = Math.sin(now / 110 + phase) * 8 + Math.sin(now / 67 + phase * 1.7) * 3;
  const mid: Vec2 = {
    x: anchor.x - (len1 * 0.82 + drag * 14),
    y: anchor.y + len1 * 0.32 + flutter * 0.45,
  };
  const tip: Vec2 = {
    x: mid.x - (len2 * 0.88 + drag * 18),
    y: mid.y + len2 * 0.25 + flutter,
  };
  fillTaperedLimb(g, anchor, mid, width, width * 0.72, color, ox, oy);
  fillTaperedLimb(g, mid, tip, width * 0.72, width * 0.28, color, ox, oy);
}

/**
 * Renders one silhouette layer of the costumed martial artist (zero strokes = zero seam bugs).
 * Called first with `rimColor` offset slightly forward/upward for a razor-sharp seamless exterior
 * rim light, then with obsidian `bodyColor` (and slightly lighter slate for back limbs).
 */
function paintSilhouettePass(
  g: Graphics,
  sk: ComputedSkeleton,
  pose: RigPose,
  style: FighterStyle,
  now: number,
  frontCol: number,
  backCol: number,
  ox: number,
  oy: number,
  pad: number,
  openHands: boolean,
): void {
  const isRonin = style === 'ronin';
  const drag = pose.ribbonDrag;

  // Torso vectors
  const tx = sk.shoulderCenter.x - sk.hip.x;
  const ty = sk.shoulderCenter.y - sk.hip.y;
  const tLen = Math.hypot(tx, ty) || 1;
  const perpX = -ty / tLen;
  const perpY = tx / tLen;

  // 1. Flowing headband / obi tails
  if (!isRonin) {
    fillRibbon(g, { x: sk.head.x - 10, y: sk.head.y - 4 }, drag, now, 0, 22, 24, 3.8 + pad * 0.4, frontCol, ox, oy);
    fillRibbon(g, { x: sk.head.x - 10, y: sk.head.y - 1 }, drag, now, 1.3, 18, 20, 2.8 + pad * 0.3, backCol, ox, oy);
  }
  fillRibbon(g, { x: sk.hip.x - 10, y: sk.hip.y - 1 }, drag, now, 2.1, 22, 23, 4.4 + pad * 0.4, frontCol, ox, oy);
  fillRibbon(g, { x: sk.hip.x - 8, y: sk.hip.y + 2 }, drag, now, 3.4, 15, 18, 3.2 + pad * 0.3, backCol, ox, oy);

  // 2. Back arm
  const sleeveR = (isRonin ? 13 : 10.5) + pad;
  const wristR = (isRonin ? 9.5 : 6.8) + pad * 0.8;
  fillTaperedLimb(g, sk.backShoulder, sk.backElbow, sleeveR, wristR + 2, backCol, ox, oy);
  fillTaperedLimb(g, sk.backElbow, sk.backHand, wristR + 2, wristR, backCol, ox, oy);
  g.circle(sk.backHand.x + ox, sk.backHand.y + oy, (openHands ? 8.8 : 8.2) + pad * 0.8).fill({ color: backCol });

  // 3. Back leg
  const thighR = (isRonin ? 19 : 14) + pad;
  const kneeR = (isRonin ? 17.5 : 11) + pad;
  const ankleR = (isRonin ? 11.5 : 7.2) + pad * 0.8;
  fillTaperedLimb(g, sk.backHip, sk.backKnee, thighR, kneeR, backCol, ox, oy);
  fillTaperedLimb(g, sk.backKnee, sk.backFoot, kneeR, ankleR, backCol, ox, oy);
  fillFoot(g, sk.backFoot, pose.backKnee, backCol, ox, oy);

  // 4. Sculpted V-tapered Gi / Haori torso + flared skirt / hakama
  const shW = (isRonin ? 24 : 23) + pad;
  const chestW = (isRonin ? 22 : 20) + pad;
  const waW = (isRonin ? 18 : 13.5) + pad;
  const flareW = (isRonin ? 32 : 23) + pose.giFlare * (isRonin ? 14 : 9) + pad;
  const chestCenter = {
    x: sk.hip.x + (tx / tLen) * 38 + ox,
    y: sk.hip.y + (ty / tLen) * 38 + oy,
  };
  const skirtDrop = isRonin ? 30 : 20;
  const skirtCenter = {
    x: sk.hip.x - (tx / tLen) * skirtDrop + ox,
    y: sk.hip.y - (ty / tLen) * skirtDrop + oy,
  };

  g.poly([
    sk.shoulderCenter.x + ox - perpX * shW,
    sk.shoulderCenter.y + oy - perpY * shW,
    sk.shoulderCenter.x + ox + perpX * shW,
    sk.shoulderCenter.y + oy + perpY * shW,
    chestCenter.x + perpX * chestW,
    chestCenter.y + perpY * chestW,
    sk.hip.x + ox + perpX * waW,
    sk.hip.y + oy + perpY * waW,
    skirtCenter.x + perpX * flareW,
    skirtCenter.y + perpY * flareW,
    skirtCenter.x - perpX * flareW,
    skirtCenter.y - perpY * flareW,
    sk.hip.x + ox - perpX * waW,
    sk.hip.y + oy - perpY * waW,
    chestCenter.x - perpX * chestW,
    chestCenter.y - perpY * chestW,
  ]).fill({ color: frontCol });

  // 5. Front leg
  fillTaperedLimb(g, sk.frontHip, sk.frontKnee, thighR + 1, kneeR + 0.5, frontCol, ox, oy);
  fillTaperedLimb(g, sk.frontKnee, sk.frontFoot, kneeR, ankleR, frontCol, ox, oy);
  fillFoot(g, sk.frontFoot, pose.frontKnee, frontCol, ox, oy);

  // 6. Neck, head & iconic hair silhouette
  fillTaperedLimb(g, sk.shoulderCenter, sk.neck, 9 + pad * 0.5, 6.8 + pad * 0.5, frontCol, ox, oy);
  g.circle(sk.head.x + ox, sk.head.y + oy, HEAD_RADIUS + pad).fill({ color: frontCol });

  if (isRonin) {
    // Samurai topknot + flowing ponytail
    const knotBase = { x: sk.head.x - 6 + ox, y: sk.head.y - 12 + oy };
    g.ellipse(knotBase.x, knotBase.y - 3, 7 + pad * 0.4, 5 + pad * 0.4).fill({ color: frontCol });
    fillRibbon(
      g,
      { x: sk.head.x - 9, y: sk.head.y - 15 },
      drag,
      now,
      0.8,
      16,
      16,
      4.5 + pad * 0.4,
      frontCol,
      ox,
      oy,
    );
    // Crisp forward jaw profile
    g.poly([
      sk.head.x + ox + 8,
      sk.head.y + oy - 4,
      sk.head.x + ox + 15 + pad * 0.5,
      sk.head.y + oy + 4,
      sk.head.x + ox + 6,
      sk.head.y + oy + 13,
    ]).fill({ color: frontCol });
  } else {
    // Dynamic spiky martial hair
    g.poly([
      sk.head.x + ox - 14,
      sk.head.y + oy - 5,
      sk.head.x + ox - 22,
      sk.head.y + oy - 14,
      sk.head.x + ox - 8,
      sk.head.y + oy - 15,
      sk.head.x + ox - 4,
      sk.head.y + oy - 24,
      sk.head.x + ox + 5,
      sk.head.y + oy - 14,
      sk.head.x + ox + 14,
      sk.head.y + oy - 18,
      sk.head.x + ox + 13,
      sk.head.y + oy - 7,
    ]).fill({ color: frontCol });
  }

  // 7. Front arm + solid wrapped fist (or splayed open grab fingers)
  fillTaperedLimb(g, sk.frontShoulder, sk.frontElbow, sleeveR + 1, wristR + 2.2, frontCol, ox, oy);
  fillTaperedLimb(g, sk.frontElbow, sk.frontHand, wristR + 2, wristR + 0.5, frontCol, ox, oy);
  if (openHands) {
    g.circle(sk.frontHand.x + ox, sk.frontHand.y + oy, 7.6 + pad * 0.6).fill({ color: frontCol });
    for (let f = -1; f <= 1; f += 1) {
      const fa = pose.frontElbow + f * 0.44;
      const tip: Vec2 = {
        x: sk.frontHand.x + Math.cos(fa) * 14,
        y: sk.frontHand.y + Math.sin(fa) * 14,
      };
      fillTaperedLimb(g, sk.frontHand, tip, 2.2 + pad * 0.4, 1.3 + pad * 0.3, frontCol, ox, oy);
    }
  } else {
    g.ellipse(sk.frontHand.x + ox, sk.frontHand.y + oy, 9.2 + pad * 0.7, 7.8 + pad * 0.7).fill({ color: frontCol });
  }
}

/**
 * Renders the costumed 2D martial-artist silhouette with seamless 2-pass exterior rim lighting.
 * Zero interior seam lines, zero stick-figure artifacts!
 */
export function drawFighterRig(
  g: Graphics,
  pose: RigPose,
  style: FighterStyle,
  now: number,
  opts: {
    rimColor: number;
    bodyColor?: number;
    flashAlpha?: number;
    openHands?: boolean;
  },
): void {
  const sk = computeSkeleton(pose);
  const body = opts.bodyColor ?? 0x0a0d14;
  const backBody = opts.bodyColor ?? 0x1a2233;
  const rim = opts.rimColor;
  const openHands = opts.openHands ?? false;

  // Pass 1: seamless exterior rim-light silhouette shifted toward the opponent & slightly upward
  paintSilhouettePass(g, sk, pose, style, now, rim, rim, 2.6, -1.3, 1.6, openHands);

  // Pass 2: crisp obsidian body silhouette on top (with subtly lighter back limbs for depth)
  paintSilhouettePass(g, sk, pose, style, now, body, backBody, 0, 0, 0, openHands);

  // Subtle signature costume accent (obi sash & headband line, strictly filled — never un-cleared strokes)
  if (opts.bodyColor === undefined) {
    const tx = sk.shoulderCenter.x - sk.hip.x;
    const ty = sk.shoulderCenter.y - sk.hip.y;
    const tLen = Math.hypot(tx, ty) || 1;
    const perpX = -ty / tLen;
    const perpY = tx / tLen;
    const waW = style === 'ronin' ? 17 : 13;
    fillTaperedLimb(
      g,
      { x: sk.hip.x - perpX * waW, y: sk.hip.y - perpY * waW },
      { x: sk.hip.x + perpX * waW, y: sk.hip.y + perpY * waW },
      2.6,
      2.6,
      rim,
    );
    if (style === 'martial') {
      fillTaperedLimb(
        g,
        { x: sk.head.x - 13, y: sk.head.y - 4 },
        { x: sk.head.x + 13, y: sk.head.y - 4 },
        2.1,
        2.1,
        rim,
      );
    }
  }

  // Pass 3: white-hot impact flash overlay when struck
  const flash = opts.flashAlpha ?? 0;
  if (flash > 0.05) {
    paintSilhouettePass(g, sk, pose, style, now, 0xffffff, 0xffffff, 0, 0, 0.5, openHands);
  }
}
