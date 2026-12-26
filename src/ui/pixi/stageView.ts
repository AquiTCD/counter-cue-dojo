import { timing, type Match } from '../../core/match';
import { heavyPokeStartupMs, heavyPokeWhiffLockMs, keiseiWhiffLockMs, taskLimits } from '../../core/neutral';
import { scenes, slotPoses, type Pose } from '../scenes';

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
  | { kind: 'ring'; x: number; y: number; radius: number; color: number; progress: number };

export interface StageFighterView {
  pose: StagePose;
  x: number;
  /** Vertical offset relative to the floor (negative = airborne). */
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  /** 0..1 aura intensity (used for rush tell flash, heavy coil, combo rush). */
  aura: number;
  /** Optional override hex color for aura/afterimage (defaults to theme role). */
  auraColor?: number;
  /** 0..1 white-hot impact flash when struck. */
  hitFlash?: number;
  /** True while opponent is wide open for a whiff punish. */
  punishable?: boolean;
  /** Normalized progress within the current motion (0..1). */
  progress: number;
  /** Ground shadow width/alpha scale (shrinks while airborne). */
  shadowScale: number;
  /** Remaining fraction (0..1) of a player whiff recovery lock, for an inline lock bar. */
  whiffLockRatio?: number;
  /** Trailing ghost silhouettes for high-speed dashes. */
  afterimages: FighterAfterimage[];
}

export interface StagePreview {
  slotId: string;
  kanji: string;
  color: string;
  /** 0 (just lit) to 1 (about to cut in), for a crossfade rather than a hard switch. */
  alpha: number;
}

export interface StageView {
  me: StageFighterView;
  foe: StageFighterView;
  preview: StagePreview | null;
  vfx: StageVfx[];
  /** 0..1 radial manga speedlines intensity for high-energy moments (cutIn, counter, read). */
  speedlines: number;
  /** 0..1 dramatic background dimming behind fighters/VFX during super/counter moments. */
  darkness: number;
  /** 0..1 white-hot flash intensity on the opponent on impact frames. */
  foeHitFlash: number;
  /** True while opponent whiff recovery window is live. */
  foePunishable: boolean;
}

/** Symmetric neutral spacing around the center of the stage. */
const centerX = 360;
const minHalfGap = 58;
const maxHalfGapExtra = 155;

const cyanColor = 0x2de2ff;
const crimsonColor = 0xff334b;
const goldColor = 0xffbe2e;
const emeraldColor = 0x2ee68a;
const guardBlue = 0x4ca8ff;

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

/**
 * Pure projection from `Match` state at time `now` to what the stage should show.
 * Deterministic and side-effect free.
 */
export function stageView(match: Match, now: number): StageView {
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted = slot !== null && (phase === 'cutIn' || phase === 'decide' || decision !== undefined);

  const halfGap = minHalfGap + (match.distance / 100) * maxHalfGapExtra;
  const baseMeX = centerX - halfGap;
  const baseFoeX = centerX + halfGap;

  let me: StageFighterView = defaultFighter('stand', baseMeX);
  let foe: StageFighterView = defaultFighter('stand', baseFoeX);
  const vfx: StageVfx[] = [];
  let speedlines = 0;
  let darkness = 0;
  let foeHitFlash = 0;
  let foePunishable = false;

  if (decision?.observation) {
    const [p1, p2] = scenes[decision.observation]!;
    me = defaultFighter(p1, decision.option === 'shimmy' ? 236 : 318);
    foe = defaultFighter(p2, 424);
    if (decision.verdict === 'read' && phase === 'result') {
      const p = clamp01((now - match.phaseStartedAt) / 700);
      speedlines = Math.max(0, 1 - p);
      darkness = 0.65 * (1 - p);
      foeHitFlash = p < 0.2 ? 1 - p / 0.2 : 0;
      vfx.push({
        kind: 'screenSlash',
        y: -115,
        angle: -0.14,
        color: goldColor,
        progress: p,
      });
      if (p < 0.8) {
        vfx.push({
          kind: 'ring',
          x: 372,
          y: -102,
          radius: 135,
          color: goldColor,
          progress: clamp01(p / 0.8),
        });
      }
      if (p < 0.72) {
        vfx.push({
          kind: 'impact',
          x: 372,
          y: -102,
          color: goldColor,
          progress: clamp01(p / 0.72),
          big: true,
        });
      }
    } else if (decision.verdict === 'safe' && phase === 'result') {
      const p = clamp01((now - match.phaseStartedAt) / 480);
      darkness = 0.22 * (1 - p);
      if (p < 0.7) {
        vfx.push({
          kind: 'ring',
          x: 372,
          y: -98,
          radius: 95,
          color: cyanColor,
          progress: clamp01(p / 0.7),
        });
      }
    }
  } else if (phase === 'cutIn' && slot) {
    // 2-hit hyper combo rush leading seamlessly into the `decide` standoff (me=300, foe=420).
    const p = clamp01((now - match.phaseStartedAt) / timing.cutIn);
    const targetFoePose = slotPoses[slot.id]!;

    if (p < 0.38) {
      const q = p / 0.38;
      const ease = easeOutCubic(q);
      const curMeX = baseMeX + (332 - baseMeX) * ease;
      const afterimages: FighterAfterimage[] = [];
      for (let i = 1; i <= 3; i += 1) {
        const lagQ = Math.max(0, q - i * 0.09);
        const lagX = baseMeX + (332 - baseMeX) * easeOutCubic(lagQ);
        if (Math.abs(curMeX - lagX) > 4) {
          afterimages.push({
            x: lagX,
            y: 0,
            alpha: Math.max(0, (0.46 - i * 0.1) * (1 - q * 0.3)),
            rotation: 0.15,
          });
        }
      }
      const hit1 = clamp01((q - 0.38) / 0.62);
      me = {
        ...defaultFighter(q > 0.42 ? 'attack' : 'stand', curMeX),
        scaleX: 1.07 - 0.04 * q,
        scaleY: 0.94 + 0.04 * q,
        rotation: 0.16,
        aura: 0.55 + 0.35 * q,
        auraColor: goldColor,
        progress: q,
        afterimages,
      };
      foe = {
        ...defaultFighter(hit1 > 0 ? 'reel' : 'stand', baseFoeX + (426 - baseFoeX) * ease * 0.6 + hit1 * 18),
        rotation: 0.16 * hit1,
        progress: q,
      };
      speedlines = 0.45 + 0.35 * q;
      darkness = 0.45;
      if (hit1 > 0 && hit1 < 0.42) foeHitFlash = 1 - hit1 / 0.42;
      if (q < 0.6) {
        vfx.push({ kind: 'dust', x: baseMeX, y: 0, dir: 1, progress: clamp01(q / 0.6) });
      }
      if (q >= 0.34) {
        const sp = clamp01((q - 0.34) / 0.66);
        vfx.push({
          kind: 'slash',
          x: curMeX + 26,
          y: -94,
          radius: 86,
          dir: 1,
          color: cyanColor,
          progress: sp,
        });
        vfx.push({
          kind: 'impact',
          x: (curMeX + foe.x) * 0.5 + 14,
          y: -96,
          color: goldColor,
          progress: sp,
        });
        vfx.push({
          kind: 'ring',
          x: (curMeX + foe.x) * 0.5 + 14,
          y: -96,
          radius: 82,
          color: cyanColor,
          progress: sp,
        });
      }
    } else if (p < 0.78) {
      const q = (p - 0.38) / 0.4;
      const ease = easeOutCubic(q);
      const curMeX = 332 + (318 - 332) * ease;
      const curFoeX = 438 + 26 * Math.sin(q * Math.PI * 0.55);
      me = {
        ...defaultFighter('attack', curMeX),
        y: -12 * Math.sin(q * Math.PI),
        scaleX: 1.09 - 0.06 * ease,
        scaleY: 0.96 + 0.04 * ease,
        rotation: 0.22 * (1 - q * 0.35),
        aura: 0.92 * (1 - q * 0.35),
        auraColor: crimsonColor,
        progress: q,
        shadowScale: 0.9,
      };
      foe = {
        ...defaultFighter(q > 0.55 ? targetFoePose : 'reel', curFoeX),
        y: targetFoePose === 'down' ? -18 * Math.sin(q * Math.PI) : 0,
        rotation: 0.28 * (1 - q * 0.5),
        progress: q,
        shadowScale: targetFoePose === 'down' ? 0.86 : 1,
      };
      speedlines = 0.95 * (1 - q * 0.22);
      darkness = 0.55;
      foeHitFlash = q < 0.36 ? 1 - q / 0.36 : 0;
      vfx.push({
        kind: 'screenSlash',
        y: -102,
        angle: -0.18,
        color: crimsonColor,
        progress: q,
      });
      vfx.push({
        kind: 'slash',
        x: curMeX + 30,
        y: -98,
        radius: 98,
        dir: 1,
        color: crimsonColor,
        progress: q,
        heavy: true,
      });
      if (q < 0.84) {
        vfx.push({
          kind: 'impact',
          x: (curMeX + curFoeX) * 0.5 + 16,
          y: -100,
          color: goldColor,
          progress: clamp01(q / 0.84),
          big: true,
        });
        vfx.push({
          kind: 'ring',
          x: (curMeX + curFoeX) * 0.5 + 16,
          y: -100,
          radius: 120,
          color: goldColor,
          progress: clamp01(q / 0.84),
        });
      }
      if (q < 0.65) {
        vfx.push({ kind: 'dust', x: curFoeX - 10, y: 0, dir: -1, progress: clamp01(q / 0.65) });
      }
    } else {
      const q = easeInOutQuad((p - 0.78) / 0.22);
      me = {
        ...defaultFighter('stand', 318 + (300 - 318) * q),
        scaleX: 1.03 - 0.03 * q,
        scaleY: 0.98 + 0.02 * q,
        rotation: 0.08 * (1 - q),
        aura: 0.4 * (1 - q),
        auraColor: goldColor,
        progress: q,
      };
      foe = {
        ...defaultFighter(targetFoePose, 456 + (420 - 456) * q),
        rotation: 0.1 * (1 - q),
        progress: q,
      };
      speedlines = 0.45 * (1 - q);
      darkness = 0.55 + (0.18 - 0.55) * q;
    }
  } else if (interrupted && slot) {
    me = defaultFighter('stand', 300);
    foe = defaultFighter(slotPoses[slot.id]!, 420);
    darkness = 0.18;
  } else if (phase === 'neutral') {
    const breath = Math.sin(now / 650);
    const action = match.playerAction;
    const startup = match.heavyPokeStartup;
    const lastKeisei = match.lastKeisei;
    const lastTask = match.lastTask;

    me = {
      ...defaultFighter('stand', baseMeX),
      scaleX: 1 - breath * 0.01,
      scaleY: 1 + breath * 0.015,
    };
    foe = {
      ...defaultFighter('stand', baseFoeX),
      scaleX: 1 + breath * 0.01,
      scaleY: 1 - breath * 0.015,
    };

    // --- Player responsive motion & VFX ---
    if (startup) {
      const q = clamp01((now - startup.startedAt) / heavyPokeStartupMs);
      me = {
        ...defaultFighter('stand', baseMeX - 18 * q),
        scaleX: 1 + 0.08 * q,
        scaleY: 1 - 0.11 * q,
        rotation: -0.22 * q,
        aura: 0.45 + 0.45 * q,
        auraColor: crimsonColor,
        progress: q,
      };
    } else if (action && action.kind === 'heavyHit' && now >= action.at && now - action.at < 340) {
      const p = clamp01((now - action.at) / 340);
      const lunge = 1 - p;
      me = {
        ...defaultFighter('attack', baseMeX + 38 * lunge),
        scaleX: 1 + 0.08 * lunge,
        scaleY: 1 - 0.04 * lunge,
        rotation: 0.16 * lunge,
        progress: p,
      };
      speedlines = Math.max(speedlines, 0.52 * (1 - p));
      darkness = Math.max(darkness, 0.24 * (1 - p));
      foeHitFlash = p < 0.34 ? 1 - p / 0.34 : 0;
      vfx.push({
        kind: 'slash',
        x: me.x + 26,
        y: -94,
        radius: 96,
        dir: 1,
        color: crimsonColor,
        progress: p,
        heavy: true,
      });
      if (p < 0.8) {
        vfx.push({
          kind: 'impact',
          x: (me.x + baseFoeX) * 0.5 + 16,
          y: -96,
          color: goldColor,
          progress: clamp01(p / 0.8),
          big: true,
        });
        vfx.push({
          kind: 'ring',
          x: (me.x + baseFoeX) * 0.5 + 16,
          y: -96,
          radius: 96,
          color: crimsonColor,
          progress: clamp01(p / 0.8),
        });
      }
    } else if (action && action.kind === 'heavyWhiff' && match.whiffLockedAt(now)) {
      const dur = match.whiffLockDuration || heavyPokeWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      const wobble = Math.sin(p * Math.PI * 6) * 0.04 * (1 - p);
      me = {
        ...defaultFighter('attack', baseMeX + 36 * (1 - p * 0.72)),
        scaleX: 1.07 - 0.07 * p,
        scaleY: 0.82 + 0.18 * p,
        rotation: 0.34 * (1 - p * 0.55) + wobble,
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 300) {
        vfx.push({
          kind: 'slash',
          x: me.x + 24,
          y: -96,
          radius: 94,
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
      const slide = p < 0.32 ? p / 0.32 : 1 - (p - 0.32) / 0.68;
      const wobble = Math.sin(p * Math.PI * 5) * 0.03 * (1 - p);
      me = {
        ...defaultFighter('attack', baseMeX + 24 * slide),
        scaleX: 1.05 - 0.05 * p,
        scaleY: 0.87 + 0.13 * p,
        rotation: (p < 0.32 ? 0.18 : 0.24 * (1 - (p - 0.32) * 0.55)) + wobble,
        progress: p,
        whiffLockRatio: clamp01(1 - p),
      };
      if (now - action.at < 210) {
        vfx.push({
          kind: 'slash',
          x: me.x + 24,
          y: -96,
          radius: 68,
          dir: 1,
          color: 0x5c6880,
          progress: clamp01((now - action.at) / 210),
        });
      }
      if (now - action.at < 360) {
        vfx.push({ kind: 'dust', x: baseMeX + 10, y: 0, dir: 1, progress: clamp01((now - action.at) / 360) });
      }
    } else if (action && action.kind === 'counter' && now >= action.at && now - action.at < 380) {
      const p = clamp01((now - action.at) / 380);
      const isAntiAir = action.taskKind === 'jump';
      const lunge = 1 - p;
      me = {
        ...defaultFighter('attack', baseMeX + (isAntiAir ? 24 : 34) * lunge),
        y: isAntiAir ? -18 * Math.sin(p * Math.PI) : 0,
        scaleX: 1 + 0.06 * lunge,
        scaleY: isAntiAir ? 1 + 0.08 * lunge : 1,
        rotation: isAntiAir ? -0.18 * lunge : 0.14 * lunge,
        aura: 0.65 * (1 - p),
        auraColor: cyanColor,
        progress: p,
        shadowScale: isAntiAir ? 0.86 : 1,
      };
      speedlines = Math.max(speedlines, 0.72 * (1 - p));
      darkness = Math.max(darkness, 0.35 * (1 - p));
      foeHitFlash = p < 0.3 ? 1 - p / 0.3 : 0;
      const impactX = (me.x + baseFoeX) * 0.5 + (isAntiAir ? 0 : 12);
      const impactY = isAntiAir ? -142 : -100;
      vfx.push({
        kind: 'screenSlash',
        y: impactY,
        angle: isAntiAir ? -0.45 : -0.12,
        color: cyanColor,
        progress: p,
      });
      vfx.push({
        kind: 'slash',
        x: me.x + (isAntiAir ? 24 : 30),
        y: isAntiAir ? -136 : -96,
        radius: isAntiAir ? 92 : 86,
        dir: 1,
        color: cyanColor,
        progress: p,
        heavy: true,
      });
      if (p < 0.78) {
        vfx.push({
          kind: 'impact',
          x: impactX,
          y: impactY,
          color: goldColor,
          progress: clamp01(p / 0.78),
          big: true,
        });
        vfx.push({
          kind: 'ring',
          x: impactX,
          y: impactY,
          radius: 108,
          color: cyanColor,
          progress: clamp01(p / 0.78),
        });
      }
    } else if (action && action.kind === 'poke' && now >= action.at && now - action.at < 260) {
      const p = clamp01((now - action.at) / 260);
      me = {
        ...defaultFighter('attack', baseMeX + 20 * (1 - p)),
        rotation: 0.08 * (1 - p),
        progress: p,
      };
      if (lastKeisei?.result === 'hit' && p < 0.38) {
        foeHitFlash = Math.max(foeHitFlash, 1 - p / 0.38);
      }
      if (p < 0.8) {
        vfx.push({
          kind: 'slash',
          x: me.x + 24,
          y: -96,
          radius: 68,
          dir: 1,
          color: cyanColor,
          progress: clamp01(p / 0.8),
        });
      }
    } else if (match.isCrouching) {
      me = {
        ...defaultFighter('stand', baseMeX),
        scaleX: 1.09,
        scaleY: 0.78,
      };
    } else if (match.moveDir !== 0) {
      me = {
        ...defaultFighter('stand', baseMeX),
        y: -Math.abs(Math.sin(now / 105)) * 6,
        rotation: match.moveDir === -1 ? 0.06 : -0.05,
      };
    }

    // --- Opponent motion, knockback reactions & VFX ---
    if (task) {
      const p = clamp01((now - task.shownAt) / taskLimits[task.kind]);
      if (task.kind === 'jump') {
        const arc = Math.sin(Math.PI * p);
        foe = {
          ...defaultFighter('jump', baseFoeX - p * 95),
          y: -arc * 122,
          scaleX: p < 0.12 || p > 0.88 ? 1.08 : 0.96,
          scaleY: p < 0.12 || p > 0.88 ? 0.9 : 1.06,
          rotation: -0.14 * Math.cos(Math.PI * p),
          progress: p,
          shadowScale: 1 - arc * 0.48,
        };
        if (p < 0.25) {
          vfx.push({ kind: 'dust', x: baseFoeX, y: 0, dir: -1, progress: clamp01(p / 0.25) });
        }
        if (p < 0.32) {
          vfx.push({ kind: 'ring', x: baseFoeX, y: -12, radius: 68, color: cyanColor, progress: clamp01(p / 0.32) });
        }
      } else if (task.kind === 'rush') {
        if (p < 0.26) {
          const q = p / 0.26;
          foe = {
            ...defaultFighter('rush-windup', baseFoeX + 12 * q),
            scaleX: 1 + 0.08 * q,
            scaleY: 1 - 0.1 * q,
            rotation: 0.08 * q,
            aura: 0.6 + 0.4 * Math.sin(q * Math.PI),
            auraColor: emeraldColor,
            progress: p,
          };
          vfx.push({ kind: 'ring', x: baseFoeX + 12 * q, y: -96, radius: 92, color: emeraldColor, progress: q });
        } else {
          const q = (p - 0.26) / 0.74;
          const ease = easeOutCubic(q);
          const curX = baseFoeX + 12 - ease * 135;
          const rot = -0.18 * (1 - q * 0.4);
          const afterimages: FighterAfterimage[] = [];
          for (let i = 1; i <= 3; i += 1) {
            const lagQ = Math.max(0, q - i * 0.075);
            const lagEase = easeOutCubic(lagQ);
            const lagX = baseFoeX + 12 - lagEase * 135;
            if (Math.abs(lagX - curX) > 4) {
              afterimages.push({
                x: lagX,
                y: 0,
                alpha: Math.max(0, (0.42 - i * 0.1) * (1 - q * 0.42)),
                rotation: rot,
              });
            }
          }
          foe = {
            ...defaultFighter('rush', curX),
            scaleX: 1.06 - 0.06 * q,
            scaleY: 0.95 + 0.05 * q,
            rotation: rot,
            aura: Math.max(0, 0.9 * (1 - q)),
            auraColor: emeraldColor,
            progress: p,
            afterimages,
          };
          if (p < 0.38) {
            vfx.push({
              kind: 'ring',
              x: baseFoeX + 12,
              y: -92,
              radius: 108,
              color: goldColor,
              progress: clamp01((p - 0.26) / 0.12),
            });
          }
          if (p < 0.55) {
            vfx.push({ kind: 'dust', x: baseFoeX + 12, y: 0, dir: -1, progress: clamp01((p - 0.26) / 0.29) });
          }
        }
      } else {
        // whiff live recovery: clearly punishable!
        foePunishable = true;
        const stagger = Math.sin(p * Math.PI * 5) * 0.025 * (1 - p);
        foe = {
          ...defaultFighter('windup', baseFoeX - 38 * (1 - p * 0.65)),
          scaleY: 0.92 + 0.08 * p,
          rotation: -0.2 * (1 - p * 0.7) + stagger,
          punishable: true,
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
        foe = {
          ...defaultFighter('whiff-windup', wp < 0.45 ? baseFoeX + 14 * (wp / 0.45) : baseFoeX + 14 - 52 * ((wp - 0.45) / 0.55)),
          rotation: wp < 0.45 ? 0.18 * (wp / 0.45) : 0.18 - 0.38 * ((wp - 0.45) / 0.55),
          progress: wp,
        };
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
    } else if (lastTask?.result === 'hit' && now >= lastTask.at && now - lastTask.at < 360) {
      const p = clamp01((now - lastTask.at) / 360);
      const ease = easeOutCubic(p);
      if (lastTask.kind === 'jump') {
        foe = {
          ...defaultFighter('down', baseFoeX + 42 * ease),
          y: -52 * (1 - p) * (1 - p),
          rotation: 0.28 * (1 - p * 0.5),
          shadowScale: 0.72 + 0.28 * p,
          progress: p,
        };
      } else {
        foe = {
          ...defaultFighter('reel', baseFoeX + 48 * ease),
          rotation: 0.24 * (1 - p * 0.6),
          progress: p,
        };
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
        foe = {
          ...defaultFighter('reel', baseFoeX + (heavy ? 42 : 22) * ease),
          rotation: 0.2 * (1 - p),
          progress: p,
        };
        if (!heavy && p < 0.78) {
          vfx.push({
            kind: 'impact',
            x: (me.x + foe.x) * 0.5 + 14,
            y: -96,
            color: goldColor,
            progress: clamp01(p / 0.78),
          });
        }
      } else {
        foe = {
          ...defaultFighter('guard', baseFoeX + (heavy ? 24 : 12) * ease),
          progress: p,
        };
        if (p < 0.78) {
          vfx.push({
            kind: 'impact',
            x: (me.x + foe.x) * 0.5 + 12,
            y: -96,
            color: guardBlue,
            progress: clamp01(p / 0.78),
            big: heavy,
          });
          vfx.push({
            kind: 'ring',
            x: (me.x + foe.x) * 0.5 + 12,
            y: -96,
            radius: heavy ? 86 : 62,
            color: guardBlue,
            progress: clamp01(p / 0.78),
          });
        }
      }
    } else if (match.foeMoveDir !== 0) {
      foe = {
        ...foe,
        y: -Math.abs(Math.sin(now / 105)) * 6,
        rotation: match.foeMoveDir === -1 ? -0.05 : 0.04,
      };
    }
  }

  // Copy foe flash flag onto fighter view too for convenience in FighterBody.
  if (foeHitFlash > 0) foe = { ...foe, hitFlash: foeHitFlash };

  const offenseSlot = match.offenseSlot;
  let preview: StagePreview | null = null;
  if (phase === 'neutral' && offenseSlot !== null && match.offenseWindowUntil !== null) {
    const openedAt = match.offenseWindowUntil - timing.offenseWindow;
    const alpha = Math.max(0, Math.min(1, (now - openedAt) / timing.offenseWindow));
    const slotObj = match.slots.find((s) => s.id === offenseSlot)!;
    preview = { slotId: offenseSlot, kanji: slotObj.kanji, color: slotObj.color, alpha };
  }

  return { me, foe, preview, vfx, speedlines, darkness, foeHitFlash, foePunishable };
}
