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
  jump: 0x2de2ff,
  down: 0x6e3030,
  guard: 0x4ca8ff,
  reel: 0xff334b,
  attack: 0xffbe2e,
  rush: 0x2ee68a,
  windup: 0xff6b35,
  parry: 0x2de2ff,
  'jump-windup': 0x1e5c8a,
  'rush-windup': 0x1f6e49,
  'whiff-windup': 0x7a2a3f,
};

function hexColor(cssColor: string): number {
  return Number.parseInt(cssColor.replace('#', ''), 16);
}

/** Ground line aligned with the arena floor perspective. */
const fighterY = 332;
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
  const auraColor = view.auraColor ?? (facingLeft ? 0xff334b : 0x2de2ff);
  const hitFlash = view.hitFlash ?? 0;
  const punishable = view.punishable ?? false;

  return (
    <>
      {/* Grounded shadow anchored on the arena floor line. */}
      <pixiGraphics
        x={view.x + fighterCenterOffset}
        y={fighterY - 6}
        draw={(g) => {
          g.clear();
          g.ellipse(0, 0, 58 * view.shadowScale, 12 * view.shadowScale).fill({
            color: 0x05070c,
            alpha: 0.28 * view.shadowScale,
          });
          g.ellipse(0, 0, 42 * view.shadowScale, 6.5 * view.shadowScale).fill({
            color: 0x05070c,
            alpha: 0.48 * view.shadowScale,
          });
          // Subtle neon rim reflection under active player/foe stance
          g.ellipse(0, 0, 46 * view.shadowScale, 3 * view.shadowScale).fill({
            color: facingLeft ? 0xff334b : 0x2de2ff,
            alpha: 0.14 * view.shadowScale,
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
                tint={auraColor}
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
        {/* Pulsing punish opening reticle behind whiffed opponent. */}
        {punishable && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(now / 65) * 0.08;
              const r = 74 * pulse;
              g.circle(0, -fighterHeight * 0.48, r)
                .fill({ color: 0xffbe2e, alpha: 0.12 })
                .stroke({ color: 0xff334b, width: 3.5, alpha: 0.9 });
              g.circle(0, -fighterHeight * 0.48, r * 0.78).stroke({
                color: 0xffbe2e,
                width: 2.2,
                alpha: 0.85,
              });
              for (let k = 0; k < 4; k += 1) {
                const a = (k * Math.PI) / 2 + now / 450;
                g.moveTo(Math.cos(a) * (r - 12), -fighterHeight * 0.48 + Math.sin(a) * (r - 12))
                  .lineTo(Math.cos(a) * (r + 12), -fighterHeight * 0.48 + Math.sin(a) * (r + 12))
                  .stroke({ color: 0xfff5cc, width: 3, alpha: 0.95, cap: 'round' });
              }
            }}
          />
        )}

        {/* Kinetic neon aura ring (rush tell, heavy coil, counter, combo rush). */}
        {view.aura > 0.02 && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(now / 48) * 0.06;
              const r = fighterHeight * (0.4 + view.aura * 0.16) * pulse;
              g.ellipse(0, -fighterHeight * 0.49, r * 0.84, r)
                .fill({ color: auraColor, alpha: view.aura * 0.2 })
                .stroke({ color: auraColor, width: 4.5, alpha: view.aura * 0.92 });
              g.ellipse(0, -fighterHeight * 0.49, r * 0.64, r * 0.82).stroke({
                color: 0xfff6d6,
                width: 2.2,
                alpha: view.aura * 0.88,
              });
            }}
          />
        )}

        <pixiContainer scale={{ x: flip * view.scaleX, y: view.scaleY }} rotation={view.rotation}>
          {texture ? (
            <>
              <pixiSprite
                texture={texture}
                tint={lockRatio > 0 ? 0xff7080 : 0xffffff}
                anchor={{ x: 0.5, y: 0.94 }}
                width={fighterHeight}
                height={fighterHeight}
              />
              {/* Bright rim silhouette halo so dark fighters pop cleanly against the dark arena */}
              {hitFlash > 0.05 && (
                <pixiGraphics
                  draw={(g) => {
                    g.clear();
                    g.ellipse(0, -fighterHeight * 0.46, 56, fighterHeight * 0.48).fill({
                      color: 0xffffff,
                      alpha: hitFlash * 0.55,
                    });
                  }}
                />
              )}
            </>
          ) : (
            <PlaceholderBlock pose={view.pose} baseColor={baseColor} />
          )}
        </pixiContainer>

        {/* Unmistakable player whiff recovery lock bar directly above head. */}
        {lockRatio > 0 && (
          <pixiContainer x={0} y={-fighterHeight - 10}>
            <pixiGraphics
              draw={(g) => {
                g.clear();
                const w = 74;
                const h = 9;
                g.roundRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 3)
                  .fill({ color: 0x0b0e14, alpha: 0.95 })
                  .stroke({ color: 0xff334b, width: 1.8, alpha: 0.95 });
                g.roundRect(-w / 2, -h / 2, w, h, 2).fill({ color: 0x2c141a, alpha: 0.95 });
                g.roundRect(-w / 2, -h / 2, Math.max(2, w * lockRatio), h, 2).fill({
                  color: 0xff334b,
                  alpha: 1,
                });
                g.rect(-w / 2, -h / 2, Math.max(2, w * lockRatio), 2.5).fill({ color: 0xffd1d6, alpha: 0.85 });
                const drop = (1 - lockRatio) * 8;
                for (const side of [-1, 1]) {
                  g.moveTo(side * (w / 2 + 8), -4 + drop)
                    .lineTo(side * (w / 2 + 14), -10 + drop)
                    .stroke({ color: 0xffbe2e, width: 2.4, alpha: 0.85 * lockRatio, cap: 'round' });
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

/** Dramatic modern fighting-game arena lighting layered over `dojo.webp`. */
function ArenaAtmosphere({ now }: { now: number }) {
  const sway = Math.sin(now / 3200) * 18;
  return (
    <pixiContainer>
      {/* Cool slate-indigo atmospheric tint to unify arena & make dark fighters/neon VFX pop */}
      <pixiGraphics
        draw={(g) => {
          g.clear();
          g.rect(0, 0, 844, 390).fill({ color: 0x162235, alpha: 0.24 });
          // Overhead spotlight cone framing center stage
          g.moveTo(290 + sway * 0.4, 0)
            .lineTo(554 + sway * 0.4, 0)
            .lineTo(740 + sway * 0.6, 390)
            .lineTo(104 + sway * 0.6, 390)
            .closePath()
            .fill({ color: 0xdff6ff, alpha: 0.085 });
          // Left cyan rim beam
          g.moveTo(-20 + sway, 0)
            .lineTo(150 + sway, 0)
            .lineTo(310 + sway, 390)
            .lineTo(60 + sway, 390)
            .closePath()
            .fill({ color: 0x2de2ff, alpha: 0.07 });
          // Right crimson rim beam
          g.moveTo(690 - sway, 0)
            .lineTo(864 - sway, 0)
            .lineTo(784 - sway, 390)
            .lineTo(530 - sway, 390)
            .closePath()
            .fill({ color: 0xff334b, alpha: 0.065 });
          // Glossy arena floor band & center line glow
          g.rect(0, fighterY - 6, 844, 64).fill({ color: 0x0b0f18, alpha: 0.28 });
          g.rect(40, fighterY - 4, 764, 2).fill({ color: 0x2de2ff, alpha: 0.28 });
          g.rect(180, fighterY - 3, 484, 1).fill({ color: 0xffffff, alpha: 0.3 });
        }}
      />

      {/* Floating cyan & gold ember motes */}
      {moteSeeds.map((seed, i) => {
        const t = now / seed.speed + seed.phase;
        const y = 380 - (((now / seed.speed) * 105 + seed.phase * 42) % 340);
        const x = seed.x + Math.sin(t) * seed.drift;
        const alpha = 0.16 + 0.14 * (0.5 + 0.5 * Math.sin(t * 1.4));
        return (
          <pixiGraphics
            key={i}
            x={x}
            y={y}
            draw={(g) => {
              g.clear();
              g.circle(0, 0, seed.size).fill({
                color: i % 3 === 0 ? 0xffbe2e : i % 3 === 1 ? 0x2de2ff : 0xffffff,
                alpha,
              });
            }}
          />
        );
      })}
    </pixiContainer>
  );
}

const speedlineAngles = Array.from({ length: 32 }, (_, i) => (i / 32) * Math.PI * 2 + (i % 3) * 0.03);

function SpeedlinesLayer({ intensity, now }: { intensity: number; now: number }) {
  if (intensity <= 0.02) return null;
  const cx = 422;
  const cy = 205;
  const flicker = Math.floor(now / 40) % 2;
  return (
    <pixiGraphics
      draw={(g) => {
        g.clear();
        for (let i = 0; i < speedlineAngles.length; i += 1) {
          const angle = speedlineAngles[i]! + (flicker ? 0.045 : 0);
          const inner = 205 + ((i * 53 + flicker * 31) % 75);
          const outer = 540;
          const color = i % 4 === 0 ? 0xffbe2e : i % 4 === 1 ? 0x2de2ff : i % 4 === 2 ? 0xffffff : 0x0b0e14;
          const w = i % 4 === 0 ? 4 : 2 + (i % 3);
          g.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
            .lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer)
            .stroke({
              color,
              width: w,
              alpha: intensity * (color === 0x0b0e14 ? 0.45 : 0.72),
            });
        }
      }}
    />
  );
}

/** Explosive multi-layered arcade VFX driven by `stageView().vfx`. */
function StageVfxLayer({ vfx }: { vfx: StageVfx[] }) {
  if (vfx.length === 0) return null;
  return (
    <pixiContainer>
      {vfx.map((fx, i) => {
        if (fx.kind === 'screenSlash') {
          const alpha = Math.max(0, 1 - fx.progress * 0.95);
          const halfW = 540;
          const thickness = (1 - fx.progress * 0.78) * 34;
          const dy = Math.tan(fx.angle) * halfW;
          return (
            <pixiGraphics
              key={`sslash-${i}`}
              x={422}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                g.moveTo(-halfW, -dy)
                  .lineTo(halfW, dy)
                  .stroke({ color: fx.color, width: Math.max(2, thickness * 1.4), alpha: alpha * 0.5 });
                g.moveTo(-halfW, -dy)
                  .lineTo(halfW, dy)
                  .stroke({ color: 0xffffff, width: Math.max(1.5, thickness * 0.48), alpha: alpha * 0.95 });
              }}
            />
          );
        }
        if (fx.kind === 'ring') {
          const alpha = Math.max(0, 1 - fx.progress);
          const r = fx.radius * (0.28 + fx.progress * 0.92);
          return (
            <pixiGraphics
              key={`ring-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                g.circle(0, 0, r).stroke({
                  color: fx.color,
                  width: Math.max(1.5, 9 * (1 - fx.progress * 0.72)),
                  alpha: alpha * 0.9,
                });
                g.circle(0, 0, r * 0.76).stroke({
                  color: 0xffffff,
                  width: Math.max(1, 3 * (1 - fx.progress * 0.72)),
                  alpha: alpha * 0.65,
                });
              }}
            />
          );
        }
        if (fx.kind === 'slash') {
          const alpha = Math.max(0, 1 - fx.progress * 0.9);
          const sweep = fx.heavy ? 1.65 : 1.15;
          const start = fx.dir === 1 ? -1.15 : Math.PI - 0.5;
          const end = start + sweep * (0.45 + 0.55 * fx.progress);
          return (
            <pixiGraphics
              key={`slash-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                g.arc(0, 0, fx.radius + 2, start, end).stroke({
                  color: 0x0b0e14,
                  width: (fx.heavy ? 22 : 13) * (1 - fx.progress * 0.5),
                  alpha: alpha * 0.85,
                  cap: 'round',
                });
                g.arc(0, 0, fx.radius, start + 0.04, end).stroke({
                  color: fx.color,
                  width: (fx.heavy ? 13 : 7.5) * (1 - fx.progress * 0.45),
                  alpha,
                  cap: 'round',
                });
                g.arc(0, 0, fx.radius - 4, start + 0.12, end).stroke({
                  color: 0xffffff,
                  width: (fx.heavy ? 4.8 : 2.8) * (1 - fx.progress * 0.52),
                  alpha: alpha * 0.96,
                  cap: 'round',
                });
              }}
            />
          );
        }
        if (fx.kind === 'impact') {
          const alpha = Math.max(0, 1 - fx.progress);
          const outerR = (fx.big ? 68 : 40) * (0.32 + fx.progress * 0.95);
          const sparkStart = outerR * 0.48;
          const sparkEnd = outerR * 1.65;
          const rayCount = fx.big ? 12 : 8;
          const dropCount = fx.big ? 12 : 6;
          return (
            <pixiGraphics
              key={`impact-${i}`}
              x={fx.x + fighterCenterOffset}
              y={fighterY + fx.y}
              draw={(g) => {
                g.clear();
                if (fx.progress < 0.35) {
                  g.circle(0, 0, (fx.big ? 36 : 20) * (1 - fx.progress * 1.9)).fill({
                    color: 0xffffff,
                    alpha: (1 - fx.progress / 0.35) * 0.92,
                  });
                }
                g.circle(0, 0, outerR).stroke({
                  color: fx.color,
                  width: (fx.big ? 8 : 5) * (1 - fx.progress * 0.6),
                  alpha,
                });
                g.circle(0, 0, outerR * 0.66).stroke({
                  color: 0xffffff,
                  width: (fx.big ? 3.5 : 2) * (1 - fx.progress * 0.6),
                  alpha: alpha * 0.85,
                });
                for (let k = 0; k < rayCount; k += 1) {
                  const angle = (k * Math.PI * 2) / rayCount + 0.16;
                  const len = k % 2 === 0 ? sparkEnd : sparkEnd * 0.82;
                  g.moveTo(Math.cos(angle) * sparkStart, Math.sin(angle) * sparkStart)
                    .lineTo(Math.cos(angle) * len, Math.sin(angle) * len)
                    .stroke({
                      color: k % 3 === 0 ? 0xffffff : k % 3 === 1 ? fx.color : 0x0b0e14,
                      width: (fx.big ? 4.5 : 2.8) * (1 - fx.progress * 0.42),
                      alpha,
                      cap: 'round',
                    });
                }
                for (let k = 0; k < dropCount; k += 1) {
                  const a = k * 0.92 + 0.35;
                  const dist = outerR * (0.78 + (k % 4) * 0.28);
                  const r = (fx.big ? 4.6 : 3) * (1 - fx.progress * 0.58);
                  g.circle(Math.cos(a) * dist, Math.sin(a) * dist, Math.max(0.8, r)).fill({
                    color: k % 2 === 0 ? 0xffffff : fx.color,
                    alpha: alpha * 0.92,
                  });
                }
              }}
            />
          );
        }
        // dust clouds
        const alpha = Math.max(0, 0.54 * (1 - fx.progress));
        return (
          <pixiGraphics
            key={`dust-${i}`}
            x={fx.x + fighterCenterOffset}
            y={fighterY}
            draw={(g) => {
              g.clear();
              for (let k = 0; k < 4; k += 1) {
                const px = -fx.dir * (8 + k * 16) * fx.progress - fx.dir * k * 4;
                const py = -5 - (8 + k * 5) * fx.progress;
                const rx = 12 + (14 + k * 4) * fx.progress;
                const ry = 6 + (6 + k * 2) * fx.progress;
                g.ellipse(px, py, rx, ry).fill({
                  color: k === 3 ? 0x2de2ff : 0xdbe6f5,
                  alpha: k === 3 ? alpha * 0.26 : alpha,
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

const moteCount = 24;
const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
  x: 36 + ((i * 131) % 780),
  phase: i * 0.65,
  speed: 3400 + (i % 5) * 800,
  drift: 11 + (i % 4) * 6,
  size: 1.4 + (i % 3) * 0.75,
}));

function PixiScene({
  view,
  foeTextures,
  inkTextures,
  now,
  impact,
  shakeX,
  shakeY,
  flashAlpha,
  flashColor,
}: PixiSceneProps) {
  const pulse = 1 + impact * 0.075;
  return (
    <>
      <ArenaAtmosphere now={now} />
      {view.darkness > 0.01 && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, 844, 390).fill({ color: 0x070a12, alpha: view.darkness });
          }}
        />
      )}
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
  flashColor = 0xffbe2e,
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
