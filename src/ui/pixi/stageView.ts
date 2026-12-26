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
  | { kind: 'dust'; x: number; y: number; dir: 1 | -1; progress: number };

export interface StageFighterView {
  pose: StagePose;
  x: number;
  /** Vertical offset relative to the floor (negative = airborne). */
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  /** 0..1 aura intensity (used for the rush tell flash and heavy startup coil). */
  aura: number;
  /** Normalized progress within the current motion (0..1). */
  progress: number;
  /** Ground shadow width/alpha scale (shrinks while airborne). */
  shadowScale: number;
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
}

/** Symmetric neutral spacing around the center of the stage. */
const centerX = 360;
const minHalfGap = 52;
const maxHalfGapExtra = 140;

const inkColor = 0x1d1a16;
const shuColor = 0xa92a19;
const goldColor = 0xe6a13a;
const guardBlue = 0x4b7cb8;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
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
 * Pure projection from `Match` state at time `now` to what the stage should show. No side
 * effects, no randomness of its own: calling this twice with the same (match, now) always
 * gives the same result, so it's safe to call every frame and to unit-test directly.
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

  if (decision?.observation) {
    const [p1, p2] = scenes[decision.observation]!;
    me = defaultFighter(p1, decision.option === 'shimmy' ? 240 : 320);
    foe = defaultFighter(p2, 420);
  } else if (interrupted && slot) {
    me = defaultFighter('stand', 300);
    foe = defaultFighter(slotPoses[slot.id]!, 420);
  } else if (phase === 'neutral') {
    const breath = Math.sin(now / 650);
    const action = match.playerAction;
    const startup = match.heavyPokeStartup;
    const lastKeisei = match.lastKeisei;
    const lastTask = match.lastTask;

    // Default living idle breathing.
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
      // Heavy poke wind-up coil: pulls back sharply with an amber/crimson aura.
      const q = clamp01((now - startup.startedAt) / heavyPokeStartupMs);
      me = {
        ...defaultFighter('stand', baseMeX - 18 * q),
        scaleX: 1 + 0.08 * q,
        scaleY: 1 - 0.1 * q,
        rotation: -0.22 * q,
        aura: 0.35 + 0.45 * q,
        progress: q,
      };
    } else if (action && action.kind === 'heavyHit' && now >= action.at && now - action.at < 320) {
      const p = clamp01((now - action.at) / 320);
      const lunge = 1 - p;
      me = {
        ...defaultFighter('attack', baseMeX + 42 * lunge),
        scaleX: 1 + 0.08 * lunge,
        scaleY: 1 - 0.04 * lunge,
        rotation: 0.16 * lunge,
        progress: p,
      };
      vfx.push({
        kind: 'slash',
        x: me.x + 28,
        y: -86,
        radius: 132,
        dir: 1,
        color: shuColor,
        progress: p,
        heavy: true,
      });
      if (p < 0.75) {
        vfx.push({
          kind: 'impact',
          x: (me.x + baseFoeX) * 0.5 + 18,
          y: -92,
          color: goldColor,
          progress: clamp01(p / 0.75),
          big: true,
        });
      }
    } else if (action && action.kind === 'heavyWhiff' && match.whiffLockedAt(now)) {
      const dur = match.whiffLockDuration || heavyPokeWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      me = {
        ...defaultFighter('attack', baseMeX + 38 * (1 - p * 0.7)),
        scaleX: 1.04 - 0.04 * p,
        scaleY: 0.88 + 0.12 * p,
        rotation: 0.26 * (1 - p * 0.65),
        progress: p,
      };
      if (now - action.at < 320) {
        vfx.push({
          kind: 'slash',
          x: me.x + 26,
          y: -82,
          radius: 126,
          dir: 1,
          color: inkColor,
          progress: clamp01((now - action.at) / 320),
          heavy: true,
        });
      }
      if (now - action.at < 380) {
        vfx.push({
          kind: 'dust',
          x: baseMeX + 18,
          y: 0,
          dir: 1,
          progress: clamp01((now - action.at) / 380),
        });
      }
    } else if (match.whiffLockedAt(now) && action?.kind === 'pokeWhiff') {
      const dur = match.whiffLockDuration || keiseiWhiffLockMs;
      const p = clamp01(1 - (match.whiffLockEndsAt - now) / dur);
      const slide = p < 0.35 ? p / 0.35 : 1 - (p - 0.35) / 0.65;
      me = {
        ...defaultFighter('attack', baseMeX + 24 * slide),
        scaleY: 0.93,
        rotation: p < 0.35 ? 0.12 : 0.16 * (1 - (p - 0.35) * 0.5),
        progress: p,
      };
      if (now - action.at < 200) {
        vfx.push({
          kind: 'slash',
          x: me.x + 24,
          y: -90,
          radius: 64,
          dir: 1,
          color: inkColor,
          progress: clamp01((now - action.at) / 200),
        });
      }
      if (now - action.at < 320) {
        vfx.push({
          kind: 'dust',
          x: baseMeX + 8,
          y: 0,
          dir: 1,
          progress: clamp01((now - action.at) / 320),
        });
      }
    } else if (action && action.kind === 'counter' && now >= action.at && now - action.at < 340) {
      const p = clamp01((now - action.at) / 340);
      const isAntiAir = action.taskKind === 'jump';
      const lunge = 1 - p;
      me = {
        ...defaultFighter('attack', baseMeX + (isAntiAir ? 22 : 34) * lunge),
        y: isAntiAir ? -14 * Math.sin(p * Math.PI) : 0,
        scaleX: 1 + 0.05 * lunge,
        scaleY: isAntiAir ? 1 + 0.07 * lunge : 1,
        rotation: isAntiAir ? -0.18 * lunge : 0.12 * lunge,
        progress: p,
        shadowScale: isAntiAir ? 0.88 : 1,
      };
      vfx.push({
        kind: 'slash',
        x: me.x + (isAntiAir ? 24 : 30),
        y: isAntiAir ? -128 : -88,
        radius: isAntiAir ? 96 : 86,
        dir: 1,
        color: shuColor,
        progress: p,
        heavy: true,
      });
      if (p < 0.72) {
        vfx.push({
          kind: 'impact',
          x: isAntiAir ? (me.x + baseFoeX) * 0.5 : (me.x + baseFoeX) * 0.5 + 10,
          y: isAntiAir ? -132 : -92,
          color: goldColor,
          progress: clamp01(p / 0.72),
          big: true,
        });
      }
    } else if (action && action.kind === 'poke' && now >= action.at && now - action.at < 260) {
      const p = clamp01((now - action.at) / 260);
      me = {
        ...defaultFighter('attack', baseMeX + 20 * (1 - p)),
        rotation: 0.08 * (1 - p),
        progress: p,
      };
      if (p < 0.78) {
        vfx.push({
          kind: 'slash',
          x: me.x + 24,
          y: -90,
          radius: 64,
          dir: 1,
          color: inkColor,
          progress: clamp01(p / 0.78),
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
        y: -Math.abs(Math.sin(now / 105)) * 5,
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
          y: -arc * 125,
          scaleX: p < 0.12 || p > 0.88 ? 1.08 : 0.96,
          scaleY: p < 0.12 || p > 0.88 ? 0.9 : 1.06,
          rotation: -0.14 * Math.cos(Math.PI * p),
          progress: p,
          shadowScale: 1 - arc * 0.48,
        };
        if (p < 0.25) {
          vfx.push({
            kind: 'dust',
            x: baseFoeX,
            y: 0,
            dir: -1,
            progress: clamp01(p / 0.25),
          });
        }
      } else if (task.kind === 'rush') {
        if (p < 0.26) {
          const q = p / 0.26;
          foe = {
            ...defaultFighter('rush-windup', baseFoeX + 12 * q),
            scaleX: 1 + 0.08 * q,
            scaleY: 1 - 0.1 * q,
            rotation: 0.08 * q,
            aura: 0.45 + 0.55 * Math.sin(q * Math.PI),
            progress: p,
          };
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
                alpha: Math.max(0, (0.34 - i * 0.09) * (1 - q * 0.45)),
                rotation: rot,
              });
            }
          }
          foe = {
            ...defaultFighter('rush', curX),
            scaleX: 1.06 - 0.06 * q,
            scaleY: 0.95 + 0.05 * q,
            rotation: rot,
            aura: Math.max(0, 0.8 * (1 - q)),
            progress: p,
            afterimages,
          };
          if (p < 0.55) {
            vfx.push({
              kind: 'dust',
              x: baseFoeX + 12,
              y: 0,
              dir: -1,
              progress: clamp01((p - 0.26) / 0.29),
            });
          }
        }
      } else {
        // whiff live recovery: stagger/panting wobble after the big missed swing.
        const stagger = Math.sin(p * Math.PI * 5) * 0.025 * (1 - p);
        foe = {
          ...defaultFighter('windup', baseFoeX - 38 * (1 - p * 0.65)),
          scaleY: 0.92 + 0.08 * p,
          rotation: -0.2 * (1 - p * 0.7) + stagger,
          progress: p,
        };
        if (p < 0.22) {
          vfx.push({
            kind: 'slash',
            x: foe.x - 24,
            y: -86,
            radius: 122,
            dir: -1,
            color: shuColor,
            progress: clamp01(0.45 + (p / 0.22) * 0.55),
            heavy: true,
          });
        }
      }
    } else if (match.upcomingTask && match.upcomingTask.windupMs > 0 && now >= match.upcomingTask.at - match.upcomingTask.windupMs && now < match.upcomingTask.at) {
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
            x: foe.x - 26,
            y: -86,
            radius: 122,
            dir: -1,
            color: shuColor,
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
          ...defaultFighter('down', baseFoeX + 40 * ease),
          y: -48 * (1 - p) * (1 - p),
          rotation: 0.28 * (1 - p * 0.5),
          shadowScale: 0.75 + 0.25 * p,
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
        if (!heavy && p < 0.75) {
          vfx.push({
            kind: 'impact',
            x: (me.x + foe.x) * 0.5 + 14,
            y: -90,
            color: goldColor,
            progress: clamp01(p / 0.75),
          });
        }
      } else {
        foe = {
          ...defaultFighter('guard', baseFoeX + (heavy ? 24 : 12) * ease),
          progress: p,
        };
        if (p < 0.75) {
          vfx.push({
            kind: 'impact',
            x: (me.x + foe.x) * 0.5 + 12,
            y: -90,
            color: guardBlue,
            progress: clamp01(p / 0.75),
            big: heavy,
          });
        }
      }
    } else if (match.foeMoveDir !== 0) {
      foe = {
        ...foe,
        y: -Math.abs(Math.sin(now / 105)) * 5,
        rotation: match.foeMoveDir === -1 ? -0.05 : 0.04,
      };
    }
  }

  const offenseSlot = match.offenseSlot;
  let preview: StagePreview | null = null;
  if (phase === 'neutral' && offenseSlot !== null && match.offenseWindowUntil !== null) {
    const openedAt = match.offenseWindowUntil - timing.offenseWindow;
    const alpha = Math.max(0, Math.min(1, (now - openedAt) / timing.offenseWindow));
    const slotObj = match.slots.find((s) => s.id === offenseSlot)!;
    preview = { slotId: offenseSlot, kanji: slotObj.kanji, color: slotObj.color, alpha };
  }

  return { me, foe, preview, vfx };
}
