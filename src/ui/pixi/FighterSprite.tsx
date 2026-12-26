import { Application, extend } from '@pixi/react';
import { Assets, Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import { Component, useEffect, useState, type ReactNode } from 'react';
import { Fighter } from '../Fighter';
import { FOE, INK } from '../scenes';
import { toBasePose, type StageFighterView, type StageVfx, type StageView } from './stageView';

extend({ Container, Graphics, Sprite, Text });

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

const inkTextureUrls: Partial<Record<string, string>> = {
  stand: `${import.meta.env.BASE_URL}sprites/ink/stand.png`,
  attack: `${import.meta.env.BASE_URL}sprites/ink/attack.png`,
  reel: `${import.meta.env.BASE_URL}sprites/ink/reel.png`,
  jump: `${import.meta.env.BASE_URL}sprites/ink/jump.png`,
};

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

/** Ground line aligned with the dojo wooden floor perspective in `public/bg/dojo.webp`. */
const fighterY = 332;
/** Hero fighting-game fighter scale (52% of 390px, clearing the top cut-in banner and bottom floor bar). */
const fighterHeight = 204;
const fighterWidth = Math.round((fighterHeight * 56) / 130);
const fighterCenterOffset = 62;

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
  const flip = texture ? 1 : facingLeft ? -1 : 1;
  const lockRatio = view.whiffLockRatio ?? 0;

  return (
    <>
      {/* Grounded contact + diffuse shadow anchored on the wooden floor line. */}
      <pixiGraphics
        x={view.x + fighterCenterOffset}
        y={fighterY - 6}
        draw={(g) => {
          g.clear();
          g.ellipse(0, 0, 56 * view.shadowScale, 11 * view.shadowScale).fill({
            color: 0x1d1a16,
            alpha: 0.16 * view.shadowScale,
          });
          g.ellipse(0, 0, 40 * view.shadowScale, 6.5 * view.shadowScale).fill({
            color: 0x1d1a16,
            alpha: 0.36 * view.shadowScale,
          });
        }}
      />

      {/* Trailing ghost silhouettes for high-speed dashes (rush / cutIn combo). */}
      {view.afterimages.map((ghost, i) => (
        <pixiContainer key={i} x={ghost.x + fighterCenterOffset} y={fighterY + ghost.y} alpha={ghost.alpha}>
          <pixiContainer scale={{ x: flip * view.scaleX, y: view.scaleY }} rotation={ghost.rotation}>
            {texture ? (
              <pixiSprite
                texture={texture}
                tint={facingLeft ? 0xc92c1b : 0xf2b544}
                anchor={{ x: 0.5, y: 0.94 }}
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
        {/* Kinetic aura ring (rush tell, heavy poke coil, cut-in rush). */}
        {view.aura > 0.02 && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(now / 55) * 0.05;
              const r = fighterHeight * (0.4 + view.aura * 0.14) * pulse;
              g.ellipse(0, -fighterHeight * 0.5, r * 0.8, r)
                .fill({ color: 0xf2b544, alpha: view.aura * 0.22 })
                .stroke({ color: 0xc92c1b, width: 4, alpha: view.aura * 0.85 });
              g.ellipse(0, -fighterHeight * 0.5, r * 0.62, r * 0.82).stroke({
                color: 0xfff0b8,
                width: 2.2,
                alpha: view.aura * 0.9,
              });
            }}
          />
        )}

        <pixiContainer scale={{ x: flip * view.scaleX, y: view.scaleY }} rotation={view.rotation}>
          {texture ? (
            <pixiSprite
              texture={texture}
              tint={lockRatio > 0 ? 0xd99b91 : 0xffffff}
              anchor={{ x: 0.5, y: 0.94 }}
              width={fighterHeight}
              height={fighterHeight}
            />
          ) : (
            <PlaceholderBlock pose={view.pose} baseColor={baseColor} />
          )}
        </pixiContainer>

        {/* Unmistakable player whiff recovery lock bar + stagger ticks directly above head. */}
        {lockRatio > 0 && (
          <pixiContainer x={0} y={-fighterHeight - 10}>
            <pixiGraphics
              draw={(g) => {
                g.clear();
                const w = 68;
                const h = 8;
                g.roundRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 4)
                  .fill({ color: 0x16120d, alpha: 0.92 })
                  .stroke({ color: 0xc92c1b, width: 1.5, alpha: 0.9 });
                g.roundRect(-w / 2, -h / 2, w, h, 2).fill({ color: 0x3b2a26, alpha: 0.9 });
                g.roundRect(-w / 2, -h / 2, Math.max(2, w * lockRatio), h, 2).fill({
                  color: 0xe64532,
                  alpha: 1,
                });
                g.rect(-w / 2, -h / 2, Math.max(2, w * lockRatio), 2).fill({ color: 0xffbfa8, alpha: 0.65 });
                // Small stagger / sweat marks flanking the recovery bar.
                const drop = (1 - lockRatio) * 8;
                for (const side of [-1, 1]) {
                  g.moveTo(side * (w / 2 + 8), -4 + drop)
                    .lineTo(side * (w / 2 + 13), -9 + drop)
                    .stroke({ color: 0xc92c1b, width: 2.2, alpha: 0.75 * lockRatio, cap: 'round' });
                }
              }}
            />
          </pixiContainer>
        )}

        {!texture && (
          <pixiText
            text={view.pose}
            anchor={0.5}
            x={0}
            y={-fighterHeight - 14}
            style={{ fontSize: 11, fill: baseColor, fontFamily: 'sans-serif' }}
          />
        )}
      </pixiContainer>
    </>
  );
}

/** Atmospheric dojo lighting: warm shoji light shafts, grounded floor band, subtle dust motes. */
function DojoAtmosphere({ now }: { now: number }) {
  const sway = Math.sin(now / 3600) * 14;
  return (
    <pixiContainer>
      {/* Warm diagonal light shafts from the left shoji screens. */}
      <pixiGraphics
        draw={(g) => {
          g.clear();
          const a = 0.085 + Math.sin(now / 2600) * 0.015;
          g.moveTo(40 + sway, 0)
            .lineTo(220 + sway, 0)
            .lineTo(440 + sway, 390)
            .lineTo(200 + sway, 390)
            .closePath()
            .fill({ color: 0xfff3d1, alpha: a });
          g.moveTo(280 + sway * 0.6, 0)
            .lineTo(390 + sway * 0.6, 0)
            .lineTo(590 + sway * 0.6, 390)
            .lineTo(450 + sway * 0.6, 390)
            .closePath()
            .fill({ color: 0xffe8b8, alpha: a * 0.55 });
        }}
      />

      {/* Soft floor depth band anchored at fighterY (replaces the flat black CSS bar). */}
      <pixiGraphics
        draw={(g) => {
          g.clear();
          g.rect(0, fighterY - 6, 844, 68).fill({ color: 0x261c12, alpha: 0.16 });
          g.rect(60, fighterY - 4, 724, 3).fill({ color: 0x1d1a16, alpha: 0.22 });
          g.rect(120, fighterY - 3, 604, 1.5).fill({ color: 0xf6e6c4, alpha: 0.2 });
        }}
      />

      {/* Floating dojo dust motes. */}
      {moteSeeds.map((seed, i) => {
        const t = now / seed.speed + seed.phase;
        const y = 380 - (((now / seed.speed) * 90 + seed.phase * 40) % 340);
        const x = seed.x + Math.sin(t) * seed.drift;
        const alpha = 0.12 + 0.09 * (0.5 + 0.5 * Math.sin(t * 1.3));
        return (
          <pixiGraphics
            key={i}
            x={x}
            y={y}
            draw={(g) => {
              g.clear();
              g.circle(0, 0, seed.size).fill({ color: 0xfff3d4, alpha });
            }}
          />
        );
      })}
    </pixiContainer>
  );
}

/** Deterministic radial manga speedlines during combo rush, counter hits, and read verdicts. */
const speedlineAngles = Array.from({ length: 28 }, (_, i) => (i / 28) * Math.PI * 2 + (i % 3) * 0.035);

function SpeedlinesLayer({ intensity, now }: { intensity: number; now: number }) {
  if (intensity <= 0.02) return null;
  const cx = 422;
  const cy = 205;
  const flicker = Math.floor(now / 45) % 2;
  return (
    <pixiGraphics
      draw={(g) => {
        g.clear();
        for (let i = 0; i < speedlineAngles.length; i += 1) {
          const angle = speedlineAngles[i]! + (flicker ? 0.04 : 0);
          const inner = 215 + ((i * 53 + flicker * 29) % 75);
          const outer = 520;
          const isGold = i % 5 === 0;
          const w = isGold ? 3.5 : 2 + (i % 3);
          g.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
            .lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer)
            .stroke({
              color: isGold ? 0xf2b544 : 0x1d1a16,
              width: w,
              alpha: intensity * (isGold ? 0.65 : 0.42),
            });
        }
      }}
    />
  );
}

/** Multi-layered ink/crimson/gold brush VFX driven by `stageView().vfx`. */
function StageVfxLayer({ vfx }: { vfx: StageVfx[] }) {
  if (vfx.length === 0) return null;
  return (
    <pixiContainer>
      {vfx.map((fx, i) => {
        if (fx.kind === 'slash') {
          const alpha = Math.max(0, 1 - fx.progress * 0.9);
          const sweep = fx.heavy ? 1.55 : 1.1;
          const start = fx.dir === 1 ? -1.1 : Math.PI - 0.5;
          const end = start + sweep * (0.45 + 0.55 * fx.progress);
          return (
            <pixiGraphics
              key={`slash-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                // Outer ink stroke
                g.arc(0, 0, fx.radius, start, end).stroke({
                  color: 0x1d1a16,
                  width: (fx.heavy ? 18 : 11) * (1 - fx.progress * 0.52),
                  alpha: alpha * 0.88,
                  cap: 'round',
                });
                // Mid colored energy stroke
                g.arc(0, 0, fx.radius - 3, start + 0.06, end).stroke({
                  color: fx.color,
                  width: (fx.heavy ? 10 : 6) * (1 - fx.progress * 0.48),
                  alpha,
                  cap: 'round',
                });
                // Inner bright highlight edge
                g.arc(0, 0, fx.radius - 6, start + 0.14, end).stroke({
                  color: 0xfff3cc,
                  width: (fx.heavy ? 3.8 : 2.2) * (1 - fx.progress * 0.55),
                  alpha: alpha * 0.92,
                  cap: 'round',
                });
              }}
            />
          );
        }
        if (fx.kind === 'impact') {
          const alpha = Math.max(0, 1 - fx.progress);
          const outerR = (fx.big ? 62 : 36) * (0.35 + fx.progress * 0.9);
          const sparkStart = outerR * 0.55;
          const sparkEnd = outerR * 1.55;
          return (
            <pixiGraphics
              key={`impact-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                // Expanding core flash
                if (fx.progress < 0.35) {
                  g.circle(0, 0, (fx.big ? 28 : 16) * (1 - fx.progress * 2)).fill({
                    color: 0xfff7dc,
                    alpha: (1 - fx.progress / 0.35) * 0.85,
                  });
                }
                // Shockwave ring
                g.circle(0, 0, outerR).stroke({
                  color: fx.color,
                  width: (fx.big ? 7 : 4.5) * (1 - fx.progress * 0.6),
                  alpha,
                });
                // 8-point burst rays
                for (let k = 0; k < 8; k += 1) {
                  const angle = (k * Math.PI) / 4 + 0.18;
                  g.moveTo(Math.cos(angle) * sparkStart, Math.sin(angle) * sparkStart)
                    .lineTo(Math.cos(angle) * sparkEnd, Math.sin(angle) * sparkEnd)
                    .stroke({
                      color: k % 2 === 0 ? fx.color : 0x1d1a16,
                      width: (fx.big ? 4 : 2.6) * (1 - fx.progress * 0.4),
                      alpha,
                      cap: 'round',
                    });
                }
                // Deterministic ink splatter droplets
                for (let k = 0; k < (fx.big ? 6 : 3); k += 1) {
                  const a = k * 1.15 + 0.4;
                  const dist = outerR * (0.85 + (k % 3) * 0.32);
                  const r = (fx.big ? 4.2 : 2.8) * (1 - fx.progress * 0.6);
                  g.circle(Math.cos(a) * dist, Math.sin(a) * dist, Math.max(0.8, r)).fill({
                    color: k % 2 === 0 ? 0x1d1a16 : fx.color,
                    alpha: alpha * 0.9,
                  });
                }
              }}
            />
          );
        }
        // dust clouds
        const alpha = Math.max(0, 0.52 * (1 - fx.progress));
        return (
          <pixiGraphics
            key={`dust-${i}`}
            x={fx.x + fighterCenterOffset}
            y={fighterY}
            draw={(g) => {
              g.clear();
              for (let k = 0; k < 4; k += 1) {
                const px = -fx.dir * (8 + k * 15) * fx.progress - fx.dir * k * 4;
                const py = -5 - (7 + k * 5) * fx.progress;
                const rx = 11 + (13 + k * 4) * fx.progress;
                const ry = 6 + (6 + k * 2) * fx.progress;
                g.ellipse(px, py, rx, ry).fill({
                  color: k === 3 ? 0x3a2f22 : 0xf2e6cc,
                  alpha: k === 3 ? alpha * 0.35 : alpha,
                });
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
  impact: number;
  shakeX: number;
  shakeY: number;
  flashAlpha: number;
  flashColor: number;
}

const moteCount = 18;
const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
  x: 40 + ((i * 137) % 770),
  phase: i * 0.7,
  speed: 3800 + (i % 5) * 900,
  drift: 10 + (i % 4) * 6,
  size: 1.4 + (i % 3) * 0.7,
}));

function PixiScene({ view, foeTextures, inkTextures, now, impact, shakeX, shakeY, flashAlpha, flashColor }: PixiSceneProps) {
  const pulse = 1 + impact * 0.065;
  return (
    <>
      <DojoAtmosphere now={now} />
      <SpeedlinesLayer intensity={view.speedlines} now={now} />
      <pixiContainer scale={pulse} pivot={{ x: 422, y: fighterY }} x={422 + shakeX} y={fighterY + shakeY}>
        <FighterBody view={view.me} baseColor={INK} texture={inkTextures?.[view.me.pose]} now={now} />
        <FighterBody view={view.foe} baseColor={FOE} facingLeft texture={foeTextures?.[view.foe.pose]} now={now} />
        <StageVfxLayer vfx={view.vfx} />
      </pixiContainer>
      {flashAlpha > 0.01 && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, 844, 390).fill({ color: flashColor, alpha: flashAlpha });
          }}
        />
      )}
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

const initWatchdogMs = 3000;

export function Stage({
  view,
  scale,
  now,
  impact = 0,
  shakeX = 0,
  shakeY = 0,
  flashAlpha = 0,
  flashColor = 0xf2b544,
}: {
  view: StageView;
  scale: number;
  now: number;
  impact?: number;
  shakeX?: number;
  shakeY?: number;
  flashAlpha?: number;
  flashColor?: number;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const foeTextures = useTextures(foeTextureUrls);
  const inkTextures = useTextures(inkTextureUrls);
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
              <PixiScene
                view={view}
                foeTextures={foeTextures}
                inkTextures={inkTextures}
                now={now}
                impact={impact}
                shakeX={shakeX}
                shakeY={shakeY}
                flashAlpha={flashAlpha}
                flashColor={flashColor}
              />
            </Application>
          </PixiErrorBoundary>
        </div>
      )}
    </>
  );
}
