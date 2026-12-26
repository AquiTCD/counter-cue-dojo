import { Application, extend } from '@pixi/react';
import { Assets, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Fighter } from '../Fighter';
import { FOE, INK } from '../scenes';
import { toBasePose, type StageFighterView, type StageVfx, type StageView } from './stageView';

extend({ Container, Graphics, Sprite, Text });

// Real sprites generated so far (NanoBanana via the agy CLI, see .scratch/pixi-rework/sprite-spec.md
// for the rest of the plan). `parry` is still missing (generation hit a quota limit) and still
// falls back to a tinted placeholder block below. These are 128x128 transparent PNGs, facing left.
const foeTextureUrls: Partial<Record<string, string>> = {
  stand: `${import.meta.env.BASE_URL}sprites/foe/stand.png`,
  'jump-windup': `${import.meta.env.BASE_URL}sprites/foe/jump-windup.png`,
  'rush-windup': `${import.meta.env.BASE_URL}sprites/foe/rush-windup.png`,
  'whiff-windup': `${import.meta.env.BASE_URL}sprites/foe/whiff-windup.png`,
  jump: `${import.meta.env.BASE_URL}sprites/foe/jump.png`,
  rush: `${import.meta.env.BASE_URL}sprites/foe/rush.png`,
  windup: `${import.meta.env.BASE_URL}sprites/foe/windup.png`,
  down: `${import.meta.env.BASE_URL}sprites/foe/down.png`,
  guard: `${import.meta.env.BASE_URL}sprites/foe/guard.png`,
  reel: `${import.meta.env.BASE_URL}sprites/foe/reel.png`,
};

// The player only ever shows up as one of the few poses scenes.ts's observation map actually
// assigns them (stand plus whatever `scenes`'s first element uses) — a much smaller set than the
// foe's full task/windup roster. Drawn facing right (toward the foe), not a mirrored foe asset.
const inkTextureUrls: Partial<Record<string, string>> = {
  stand: `${import.meta.env.BASE_URL}sprites/ink/stand.png`,
  attack: `${import.meta.env.BASE_URL}sprites/ink/attack.png`,
  reel: `${import.meta.env.BASE_URL}sprites/ink/reel.png`,
  jump: `${import.meta.env.BASE_URL}sprites/ink/jump.png`,
};

/** Loads a fixed set of sprites once and keeps them keyed by pose; null until loaded, and a
 *  pose missing from `urls` (or one whose file 404s) just stays undefined in the result, so
 *  callers fall back to the tinted placeholder per-pose rather than for the whole fighter. */
function useTextures(urls: Partial<Record<string, string>>): Partial<Record<string, Texture>> | null {
  const [textures, setTextures] = useState<Partial<Record<string, Texture>> | null>(null);
  useEffect(() => {
    let cancelled = false;
    const entries = Object.entries(urls) as [string, string][];
    Assets.load(entries.map(([, url]) => url)).then((loaded: Record<string, Texture>) => {
      if (cancelled) return;
      const byPose: Partial<Record<string, Texture>> = {};
      for (const [pose, url] of entries) byPose[pose] = loaded[url];
      setTextures(byPose);
    });
    return () => {
      cancelled = true;
    };
  }, [urls]);
  return textures;
}

// Placeholder tints, one per pose, so each wind-up/live pose reads as visually distinct before
// real sprite sheets (Unit D2) land. Pixi-only poses get their own tint too.
const poseColors: Record<string, number> = {
  stand: 0x8a8a8a,
  jump: 0x3f6bd6,
  down: 0x6e3030,
  guard: 0x3f7a4a,
  reel: 0xaa4444,
  attack: 0xd98a2e,
  rush: 0xd9542e,
  windup: 0xaa3fae,
  parry: 0x2ea8aa,
  'jump-windup': 0x24467a,
  'rush-windup': 0x7a3321,
  'whiff-windup': 0x6a2a6d,
};

function hexColor(cssColor: string): number {
  return Number.parseInt(cssColor.replace('#', ''), 16);
}

const fighterY = 270;
// 185px tall on an 844x390 stage: fills the vertical gap between the HUD band (ends ~60px) and
// the floor line (y=270) at roughly its 65% scale, matching how much of the frame a market
// fighting-game sprite occupies instead of the ~33% the old 130px left as dead air above and
// below the fighters (ja: 市販格ゲーのキャラが画面縦の過半を占める比率に合わせた値、根拠なしの
// 130pxから拡大).
const fighterHeight = 185;
const fighterWidth = Math.round((fighterHeight * 56) / 130);
// Fighter.tsx's SVG is a 124px-wide box positioned by its left edge (`x` = CSS `left`). stageView's
// x values follow that convention, so Pixi's centre-anchored fighters need this offset to land on
// the same screen position as the SVG fallback: half of 124.
const fighterCenterOffset = 62;

/** A slow, small idle sway, only for `stand`: real poses should never carry an extra signal that
 *  could be mistaken for part of the tell, so every other pose holds dead still. */
function idleBobY(pose: string, now: number): number {
  return pose === 'stand' ? Math.sin(now / 900) * 2 : 0;
}

function FighterBody({
  view,
  baseColor,
  facingLeft,
  texture,
  now,
}: {
  view: StageFighterView;
  baseColor: string;
  facingLeft?: boolean;
  texture?: Texture;
  now: number;
}) {
  // Generated sprites were already drawn facing left, so they don't need the mirror flip
  // the placeholder block (drawn direction-less) uses to face the foe toward the player.
  // The flip is scoped to an inner container so the pose label (a sibling) never mirrors.
  const flip = texture ? 1 : facingLeft ? -1 : 1;
  const bodyColor = hexColor(baseColor);
  return (
    <>
      {/* Ground shadow stays anchored on the floor and shrinks as the fighter lifts airborne. */}
      <pixiGraphics
        x={view.x + fighterCenterOffset}
        y={fighterY - 4}
        draw={(g) => {
          g.clear();
          g.ellipse(0, 0, 44 * view.shadowScale, 8 * view.shadowScale).fill({
            color: 0x1d1a16,
            alpha: 0.28 * view.shadowScale,
          });
        }}
      />

      {/* Trailing ghost silhouettes for high-speed dashes (rush). */}
      {view.afterimages.map((ghost, i) => (
        <pixiContainer
          key={i}
          x={ghost.x + fighterCenterOffset}
          y={fighterY + ghost.y}
          alpha={ghost.alpha}
        >
          <pixiContainer scale={{ x: flip * view.scaleX, y: view.scaleY }} rotation={ghost.rotation}>
            {texture ? (
              <pixiSprite
                texture={texture}
                tint={bodyColor}
                anchor={{ x: 0.5, y: 1 }}
                width={fighterHeight}
                height={fighterHeight}
              />
            ) : (
              <PlaceholderBlock pose={view.pose} baseColor={baseColor} />
            )}
          </pixiContainer>
        </pixiContainer>
      ))}

      <pixiContainer x={view.x + fighterCenterOffset} y={fighterY + view.y + idleBobY(view.pose, now)}>
        {view.aura > 0.02 && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const r = fighterHeight * (0.42 + view.aura * 0.14);
              g.ellipse(0, -fighterHeight * 0.52, r * 0.78, r)
                .fill({ color: 0xe6a13a, alpha: view.aura * 0.24 })
                .stroke({ color: 0xc93b2b, width: 3.5, alpha: view.aura * 0.8 });
              g.ellipse(0, -fighterHeight * 0.52, r * 0.58, r * 0.78).stroke({
                color: 0xffe49e,
                width: 2,
                alpha: view.aura * 0.85,
              });
            }}
          />
        )}
        <pixiContainer scale={{ x: flip * view.scaleX, y: view.scaleY }} rotation={view.rotation}>
          {texture ? (
            <pixiSprite texture={texture} anchor={{ x: 0.5, y: 1 }} width={fighterHeight} height={fighterHeight} />
          ) : (
            <PlaceholderBlock pose={view.pose} baseColor={baseColor} />
          )}
        </pixiContainer>
        {!texture && (
          <pixiText
            text={view.pose}
            anchor={0.5}
            x={0}
            y={-fighterHeight - 12}
            style={{ fontSize: 11, fill: baseColor, fontFamily: 'sans-serif' }}
          />
        )}
      </pixiContainer>
    </>
  );
}

/** Purely declarative ink/crimson brush VFX layer driven by `stageView().vfx`. */
function StageVfxLayer({ vfx }: { vfx: StageVfx[] }) {
  if (vfx.length === 0) return null;
  return (
    <pixiContainer>
      {vfx.map((fx, i) => {
        if (fx.kind === 'slash') {
          const alpha = Math.max(0, 1 - fx.progress * 0.92);
          const sweep = fx.heavy ? 1.55 : 1.1;
          const start = fx.dir === 1 ? -1.15 : Math.PI - 0.45;
          const end = start + sweep * (0.45 + 0.55 * fx.progress);
          return (
            <pixiGraphics
              key={`slash-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                g.arc(0, 0, fx.radius, start, end).stroke({
                  color: 0x1d1a16,
                  width: (fx.heavy ? 14 : 9) * (1 - fx.progress * 0.55),
                  alpha: alpha * 0.85,
                  cap: 'round',
                });
                g.arc(0, 0, fx.radius - 4, start + 0.08, end).stroke({
                  color: fx.color,
                  width: (fx.heavy ? 7 : 4.5) * (1 - fx.progress * 0.5),
                  alpha,
                  cap: 'round',
                });
              }}
            />
          );
        }
        if (fx.kind === 'impact') {
          const alpha = Math.max(0, 1 - fx.progress);
          const outerR = (fx.big ? 58 : 34) * (0.35 + fx.progress * 0.85);
          const sparkStart = outerR * 0.65;
          const sparkEnd = outerR * 1.45;
          return (
            <pixiGraphics
              key={`impact-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                g.circle(0, 0, outerR).stroke({
                  color: fx.color,
                  width: (fx.big ? 6 : 4) * (1 - fx.progress * 0.6),
                  alpha,
                });
                for (let k = 0; k < 6; k += 1) {
                  const angle = (k * Math.PI) / 3 + 0.25;
                  g.moveTo(Math.cos(angle) * sparkStart, Math.sin(angle) * sparkStart)
                    .lineTo(Math.cos(angle) * sparkEnd, Math.sin(angle) * sparkEnd)
                    .stroke({ color: k % 2 === 0 ? fx.color : 0x1d1a16, width: fx.big ? 3.5 : 2.5, alpha });
                }
              }}
            />
          );
        }
        // dust
        const alpha = Math.max(0, 0.45 * (1 - fx.progress));
        return (
          <pixiGraphics
            key={`dust-${i}`}
            x={fx.x + fighterCenterOffset}
            y={fighterY}
            draw={(g) => {
              g.clear();
              for (let k = 0; k < 3; k += 1) {
                const px = -fx.dir * (10 + k * 16) * fx.progress - fx.dir * k * 4;
                const py = -4 - (6 + k * 5) * fx.progress;
                const rx = 10 + (12 + k * 4) * fx.progress;
                const ry = 6 + (6 + k * 2) * fx.progress;
                g.ellipse(px, py, rx, ry).fill({ color: 0xefe3c8, alpha });
              }
            }}
          />
        );
      })}
    </pixiContainer>
  );
}

function PlaceholderBlock({ pose, baseColor }: { pose: string; baseColor: string }) {
  const tint = poseColors[pose] ?? hexColor(baseColor);
  return (
    <pixiGraphics
      draw={(g) => {
        g.clear();
        g.roundRect(-fighterWidth / 2, -fighterHeight, fighterWidth, fighterHeight, 10).fill({ color: tint });
      }}
    />
  );
}

interface PixiSceneProps {
  view: StageView;
  foeTextures: Partial<Record<string, Texture>> | null;
  inkTextures: Partial<Record<string, Texture>> | null;
  now: number;
  /** 0 (nothing just happened) to 1 (right on top of a hit), eases back down to 0 on its own. */
  impact: number;
}

// Ambient motes, standing in for the dojo's window light without needing any background art:
// a fixed count, each with its own deterministic phase so the drift never repeats in lockstep.
// Pure function of `now`, same discipline as `idleBobY` above — and since reduced-motion already
// freezes `now` at the call site, the motes freeze with it for free.
const moteCount = 14;
const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
  x: 60 + ((i * 137) % 760),
  phase: i * 0.7,
  speed: 4000 + (i % 5) * 900,
  drift: 10 + (i % 4) * 6,
  size: 1.4 + (i % 3) * 0.6,
}));

function AmbientMotes({ now }: { now: number }) {
  return (
    <pixiContainer>
      {moteSeeds.map((seed, i) => {
        const t = now / seed.speed + seed.phase;
        const y = 380 - (((now / seed.speed) * 90 + seed.phase * 40) % 340);
        const x = seed.x + Math.sin(t) * seed.drift;
        const alpha = 0.08 + 0.06 * (0.5 + 0.5 * Math.sin(t * 1.3));
        return (
          <pixiGraphics
            key={i}
            x={x}
            y={y}
            draw={(g) => {
              g.clear();
              g.circle(0, 0, seed.size).fill({ color: 0xf6efdd, alpha });
            }}
          />
        );
      })}
    </pixiContainer>
  );
}

/** The actual Pixi scene graph, rendered once `onInit` has fired on the Application around it. */
function PixiScene({ view, foeTextures, inkTextures, now, impact }: PixiSceneProps) {
  // A small, brief uniform "breath" on a hit lands, so a read registers on the stage itself and
  // not only in the DOM overlay's flash/shake, which never reached the Pixi-rendered fighters.
  const pulse = 1 + impact * 0.08;
  return (
    <>
      <AmbientMotes now={now} />
      <pixiContainer scale={pulse} pivot={{ x: 422, y: fighterY }} x={422} y={fighterY}>
        <FighterBody view={view.me} baseColor={INK} texture={inkTextures?.[view.me.pose]} now={now} />
        <FighterBody view={view.foe} baseColor={FOE} facingLeft texture={foeTextures?.[view.foe.pose]} now={now} />
        <StageVfxLayer vfx={view.vfx} />
      </pixiContainer>
    </>
  );
}

interface BoundaryProps {
  onFail: () => void;
  children: ReactNode;
}
interface BoundaryState {
  failed: boolean;
}

/** Catches a render-time error thrown by our own Pixi components and reports it up to `Stage`. */
class PixiErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('Pixi scene failed to render; falling back to the SVG fighters.', error);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** How long to wait for Pixi's `onInit` before giving up on it (no WebGL, a stuck reconciler, ...). */
const initWatchdogMs = 3000;

/**
 * The battle stage. Pixi renders underneath once it's ready; the SVG fighters stay on top until
 * then (and stay forever if Pixi never reports ready, or a component inside it throws), so there
 * is no blank gap during Pixi's async startup and no silent failure if it can't start at all.
 */
export function Stage({
  view,
  scale,
  now,
  impact = 0,
}: {
  view: StageView;
  scale: number;
  now: number;
  impact?: number;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const foeTextures = useTextures(foeTextureUrls);
  const inkTextures = useTextures(inkTextureUrls);
  // The canvas is a fixed 844x390 buffer stretched by a CSS scale (App.tsx); resolution needs to
  // account for both that scale and the device's own pixel ratio, or it looks soft on phones.
  const resolution = Math.min(window.devicePixelRatio * scale, 3);

  useEffect(() => {
    if (ready || failed) return;
    const timer = window.setTimeout(() => setFailed(true), initWatchdogMs);
    return () => window.clearTimeout(timer);
  }, [ready, failed]);

  const showSvg = failed || !ready;

  return (
    <>
      {showSvg && (
        <>
          <Fighter pose={toBasePose(view.me.pose)} color={INK} x={view.me.x} />
          <Fighter pose={toBasePose(view.foe.pose)} color={FOE} x={view.foe.x} facingLeft />
        </>
      )}
      {!failed && (
        <div className="pixi-stage" style={{ opacity: ready ? 1 : 0 }}>
          <PixiErrorBoundary onFail={() => setFailed(true)}>
            <Application
              width={844}
              height={390}
              resolution={resolution}
              autoDensity
              backgroundAlpha={0}
              antialias
              onInit={() => setReady(true)}
            >
              <PixiScene view={view} foeTextures={foeTextures} inkTextures={inkTextures} now={now} impact={impact} />
            </Application>
          </PixiErrorBoundary>
        </div>
      )}
    </>
  );
}
