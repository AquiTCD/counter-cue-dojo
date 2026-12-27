import { Application, extend } from '@pixi/react';
import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { Component, useCallback, useEffect, useState, type ReactNode } from 'react';
import { Fighter } from '../Fighter';
import type { HitStopTarget } from '../feedback';
import { FOE, INK } from '../scenes';
import { toBasePose, type StageFighterView, type StagePose, type StageVfx, type StageView } from './stageView';

extend({ Container, Graphics, Sprite });

const foeTextureUrls: Record<string, string> = {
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
  attack: `${import.meta.env.BASE_URL}sprites/foe/attack.png`,
  parry: `${import.meta.env.BASE_URL}sprites/foe/parry.png`,
  reversal: `${import.meta.env.BASE_URL}sprites/foe/reversal.png`,
  'throw-whiff': `${import.meta.env.BASE_URL}sprites/foe/throw-whiff.png`,
  'walk-1': `${import.meta.env.BASE_URL}sprites/foe/walk-1.png`,
  'walk-2': `${import.meta.env.BASE_URL}sprites/foe/walk-2.png`,
};

const inkTextureUrls: Record<string, string> = {
  stand: `${import.meta.env.BASE_URL}sprites/ink/stand.png`,
  attack: `${import.meta.env.BASE_URL}sprites/ink/attack.png`,
  reel: `${import.meta.env.BASE_URL}sprites/ink/reel.png`,
  jump: `${import.meta.env.BASE_URL}sprites/ink/jump.png`,
  crouch: `${import.meta.env.BASE_URL}sprites/ink/crouch.png`,
  light: `${import.meta.env.BASE_URL}sprites/ink/light.png`,
  'heavy-windup': `${import.meta.env.BASE_URL}sprites/ink/heavy-windup.png`,
  heavy: `${import.meta.env.BASE_URL}sprites/ink/heavy.png`,
  antiair: `${import.meta.env.BASE_URL}sprites/ink/antiair.png`,
  sweep: `${import.meta.env.BASE_URL}sprites/ink/sweep.png`,
  throw: `${import.meta.env.BASE_URL}sprites/ink/throw.png`,
  whiff: `${import.meta.env.BASE_URL}sprites/ink/whiff.png`,
  'walk-1': `${import.meta.env.BASE_URL}sprites/ink/walk-1.png`,
  'walk-2': `${import.meta.env.BASE_URL}sprites/ink/walk-2.png`,
  guard: `${import.meta.env.BASE_URL}sprites/ink/guard.png`,
};

interface SpriteEntry {
  base: Texture;
  mask: Texture;
}

type SpriteMap = Partial<Record<StagePose, SpriteEntry>>;

const maskTextureCache = new Map<string, Promise<Texture>>();

/** Builds a pure-white silhouette mask from an ink PNG so rim outlines, colored afterimages, and hit flashes tint cleanly. */
function makeWhiteMaskTexture(url: string, fallback: Texture): Promise<Texture> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return Promise.resolve(fallback);
  const cached = maskTextureCache.get(url);
  if (cached) return cached;
  const pending = new Promise<Texture>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || 256;
        const h = img.naturalHeight || 256;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          maskTextureCache.delete(url);
          resolve(fallback);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        ctx.globalCompositeOperation = 'source-in';
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        resolve(Texture.from(canvas));
      } catch {
        maskTextureCache.delete(url);
        resolve(fallback);
      }
    };
    img.onerror = () => {
      maskTextureCache.delete(url);
      resolve(fallback);
    };
    img.src = url;
  });
  maskTextureCache.set(url, pending);
  return pending;
}

/** Null until every sprite is loaded. `onFail` must be stable: it runs at most once per set of URLs. */
function useSpriteTextures(urls: Record<string, string>, onFail: () => void): SpriteMap | null {
  const [sprites, setSprites] = useState<SpriteMap | null>(null);
  useEffect(() => {
    let cancelled = false;
    const entries = Object.entries(urls);
    Assets.load(entries.map(([, url]) => url))
      .then(async (loaded: Record<string, Texture>) => {
        const pairs = await Promise.all(
          entries.map(async ([pose, url]) => {
            const base = loaded[url];
            if (!base) throw new Error(`no texture for ${url}`);
            const mask = await makeWhiteMaskTexture(url, base);
            return [pose as StagePose, { base, mask }] as const;
          }),
        );
        if (cancelled) return;
        const map: SpriteMap = {};
        for (const [pose, entry] of pairs) map[pose] = entry;
        setSprites(map);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        console.error('Fighter sprites failed to load; falling back to the SVG fighters.', error);
        onFail();
      });
    return () => {
      cancelled = true;
    };
  }, [urls, onFail]);
  return sprites;
}

const defaultFighterY = 332;
const fighterHeight = 208;
const fighterCenterOffset = 62;

function FighterBody({
  view,
  sprites,
  facingLeft,
  now,
  floorY,
  unitScale,
  jitterX = 0,
}: {
  view: StageFighterView;
  sprites: SpriteMap;
  facingLeft?: boolean;
  now: number;
  floorY: number;
  unitScale: number;
  jitterX?: number;
}) {
  const lockRatio = view.whiffLockRatio ?? 0;
  const auraColor = view.auraColor ?? (facingLeft ? 0xd92b1e : 0x5ea8e6);
  const rimColor = lockRatio > 0 ? 0xff4036 : (view.rimColor ?? (facingLeft ? 0xe84b36 : 0xf2e4c4));
  const hitFlash = view.hitFlash ?? 0;
  const punishable = view.punishable ?? false;

  const entry = sprites[view.pose] ?? sprites.stand;
  const size = fighterHeight * unitScale;
  const rimOff = 2.2 * unitScale;
  const floorGlowAlpha = hitFlash > 0.1 ? Math.min(0.42, hitFlash * 0.42) : view.aura > 0.15 ? view.aura * 0.28 : 0;

  return (
    <>
      {/* Grounded contact + diffuse shadow anchored on the arena floor line. */}
      <pixiGraphics
        x={view.x + fighterCenterOffset + jitterX}
        y={floorY - 4}
        draw={(g) => {
          g.clear();
          if (floorGlowAlpha > 0.01) {
            g.ellipse(0, 2, 82 * unitScale, 13 * unitScale).fill({
              color: hitFlash > 0.1 ? 0xfff0c4 : auraColor,
              alpha: floorGlowAlpha,
            });
          }
          g.ellipse(0, 0, 56 * view.shadowScale * unitScale, 11 * view.shadowScale * unitScale).fill({
            color: 0x05070c,
            alpha: 0.34 * view.shadowScale,
          });
          g.ellipse(0, 0, 40 * view.shadowScale * unitScale, 6 * view.shadowScale * unitScale).fill({
            color: 0x05070c,
            alpha: 0.52 * view.shadowScale,
          });
          g.ellipse(0, 0, 44 * view.shadowScale * unitScale, 2.8 * view.shadowScale * unitScale).fill({
            color: rimColor,
            alpha: 0.22 * view.shadowScale,
          });
        }}
      />

      {/* Trailing tinted silhouette ghosts for high-speed dashes (rush / combo cut-in). */}
      {view.afterimages.map((ghost, i) => {
        const ghostEntry = sprites[ghost.pose] ?? entry;
        if (!ghostEntry) return null;
        return (
          <pixiContainer key={i} x={ghost.x + fighterCenterOffset} y={floorY + ghost.y * unitScale} alpha={ghost.alpha}>
            <pixiSprite
              texture={ghostEntry.mask}
              tint={auraColor}
              anchor={{ x: 0.5, y: 0.94 }}
              width={size}
              height={size}
              rotation={ghost.rotation}
            />
          </pixiContainer>
        );
      })}

      <pixiContainer x={view.x + fighterCenterOffset + jitterX} y={floorY + view.y * unitScale}>
        {/* Pulsing punish opening reticle behind whiffed/bait-punished opponent. */}
        {punishable && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(now / 65) * 0.08;
              const r = 74 * pulse * unitScale;
              const cy = -98 * unitScale;
              g.circle(0, cy, r)
                .fill({ color: 0xffbe2e, alpha: 0.14 })
                .stroke({ color: 0xd92b1e, width: 3.5, alpha: 0.92 });
              g.circle(0, cy, r * 0.78).stroke({ color: 0xffbe2e, width: 2.2, alpha: 0.88 });
              for (let k = 0; k < 4; k += 1) {
                const a = (k * Math.PI) / 2 + now / 450;
                g.moveTo(Math.cos(a) * (r - 12 * unitScale), cy + Math.sin(a) * (r - 12 * unitScale))
                  .lineTo(Math.cos(a) * (r + 12 * unitScale), cy + Math.sin(a) * (r + 12 * unitScale))
                  .stroke({ color: 0xfff5cc, width: 3, alpha: 0.95, cap: 'round' });
              }
            }}
          />
        )}

        {/* Kinetic ink-gold aura ring (rush tell, heavy coil, counter, parry, DP, combo rush). */}
        {view.aura > 0.02 && (
          <pixiGraphics
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(now / 48) * 0.06;
              const r = (84 + view.aura * 30) * pulse * unitScale;
              const cy = -96 * unitScale;
              g.ellipse(0, cy, r * 0.82, r)
                .fill({ color: auraColor, alpha: view.aura * 0.2 })
                .stroke({ color: auraColor, width: 4.5, alpha: view.aura * 0.92 });
              g.ellipse(0, cy, r * 0.62, r * 0.82).stroke({
                color: 0xfff6d6,
                width: 2.2,
                alpha: view.aura * 0.88,
              });
            }}
          />
        )}

        {/* Sumi-e sprite with crisp 4-way rim-light outline + exact silhouette hit flash. */}
        {entry && (
          <pixiContainer scale={{ x: view.scaleX, y: view.scaleY }} rotation={view.rotation}>
            <pixiSprite
              texture={entry.mask}
              tint={rimColor}
              anchor={{ x: 0.5, y: 0.94 }}
              x={-rimOff}
              y={-rimOff * 0.7}
              width={size}
              height={size}
              alpha={0.78}
            />
            <pixiSprite
              texture={entry.mask}
              tint={rimColor}
              anchor={{ x: 0.5, y: 0.94 }}
              x={rimOff}
              y={-rimOff * 0.7}
              width={size}
              height={size}
              alpha={0.72}
            />
            <pixiSprite
              texture={entry.mask}
              tint={rimColor}
              anchor={{ x: 0.5, y: 0.94 }}
              x={0}
              y={-rimOff}
              width={size}
              height={size}
              alpha={0.62}
            />
            <pixiSprite texture={entry.base} anchor={{ x: 0.5, y: 0.94 }} width={size} height={size} />
            {hitFlash > 0.04 && (
              <pixiSprite
                texture={entry.mask}
                tint={0xfff6dc}
                anchor={{ x: 0.5, y: 0.94 }}
                width={size}
                height={size}
                alpha={Math.min(0.92, hitFlash * 0.92)}
              />
            )}
          </pixiContainer>
        )}

        {/* Unmistakable player whiff recovery lock bar directly above head. */}
        {lockRatio > 0 && (
          <pixiContainer x={0} y={-200 * unitScale}>
            <pixiGraphics
              draw={(g) => {
                g.clear();
                const w = 74;
                const h = 9;
                g.roundRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4, 3)
                  .fill({ color: 0x0b0e14, alpha: 0.95 })
                  .stroke({ color: 0xd92b1e, width: 1.8, alpha: 0.95 });
                g.roundRect(-w / 2, -h / 2, w, h, 2).fill({ color: 0x2c141a, alpha: 0.95 });
                g.roundRect(-w / 2, -h / 2, Math.max(2, w * lockRatio), h, 2).fill({ color: 0xff4036, alpha: 1 });
                g.rect(-w / 2, -h / 2, Math.max(2, w * lockRatio), 2.5).fill({ color: 0xffd1d6, alpha: 0.85 });
                const drop = (1 - lockRatio) * 8;
                for (const side of [-1, 1]) {
                  g.moveTo(side * (w / 2 + 8), -4 + drop)
                    .lineTo(side * (w / 2 + 14), -10 + drop)
                    .stroke({ color: 0xf0be4c, width: 2.4, alpha: 0.85 * lockRatio, cap: 'round' });
                }
              }}
            />
          </pixiContainer>
        )}
      </pixiContainer>
    </>
  );
}

/** Warm twilight Samurai dojo atmosphere layered over `dojo.webp`. */
function ArenaAtmosphere({ now, width, height, floorY }: { now: number; width: number; height: number; floorY: number }) {
  const sway = Math.sin(now / 3600) * 16;
  return (
    <pixiContainer>
      <pixiGraphics
        draw={(g) => {
          g.clear();
          g.rect(0, 0, width, height).fill({ color: 0x17110b, alpha: 0.24 });
          g.moveTo(40 + sway, 0)
            .lineTo(250 + sway, 0)
            .lineTo(480 + sway, height)
            .lineTo(210 + sway, height)
            .closePath()
            .fill({ color: 0xffe7b3, alpha: 0.11 });
          g.moveTo(310 + sway * 0.5, 0)
            .lineTo(460 + sway * 0.5, 0)
            .lineTo(660 + sway * 0.5, height)
            .lineTo(470 + sway * 0.5, height)
            .closePath()
            .fill({ color: 0xfff1cc, alpha: 0.065 });
          g.moveTo(width - 130 - sway * 0.5, 0)
            .lineTo(width + 20 - sway * 0.5, 0)
            .lineTo(width - 40 - sway * 0.5, height)
            .lineTo(width - 260 - sway * 0.5, height)
            .closePath()
            .fill({ color: 0xd92b1e, alpha: 0.055 });
          g.rect(0, floorY - 5, width, Math.max(24, height - floorY + 8)).fill({ color: 0x120d08, alpha: 0.36 });
          g.rect(36, floorY - 3, width - 72, 2).fill({ color: 0xe8b84b, alpha: 0.32 });
          g.rect(width * 0.22, floorY - 2, width * 0.56, 1).fill({ color: 0xfff2cf, alpha: 0.32 });
        }}
      />

      {moteSeeds.map((seed, i) => {
        const t = now / seed.speed + seed.phase;
        const y = height - (((now / seed.speed) * 95 + seed.phase * 38) % (height - 20));
        const x = (seed.x / 844) * width + Math.sin(t) * seed.drift;
        const alpha = 0.16 + 0.15 * (0.5 + 0.5 * Math.sin(t * 1.4));
        return (
          <pixiGraphics
            key={i}
            x={x}
            y={y}
            draw={(g) => {
              g.clear();
              g.circle(0, 0, seed.size).fill({
                color: i % 3 === 0 ? 0xffd670 : i % 3 === 1 ? 0xfff3d6 : 0xff6842,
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

function SpeedlinesLayer({ intensity, now, width, height }: { intensity: number; now: number; width: number; height: number }) {
  if (intensity <= 0.02) return null;
  const cx = width * 0.5;
  const cy = height * 0.52;
  const flicker = Math.floor(now / 40) % 2;
  return (
    <pixiGraphics
      draw={(g) => {
        g.clear();
        for (let i = 0; i < speedlineAngles.length; i += 1) {
          const angle = speedlineAngles[i]! + (flicker ? 0.045 : 0);
          const inner = width * 0.24 + ((i * 53 + flicker * 31) % 75);
          const outer = width * 0.68;
          const color = i % 4 === 0 ? 0xf0be4c : i % 4 === 1 ? 0xd92b1e : i % 4 === 2 ? 0xfff4dc : 0x0e0a07;
          const w = i % 4 === 0 ? 4 : 2 + (i % 3);
          g.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner)
            .lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer)
            .stroke({ color, width: w, alpha: intensity * (color === 0x0e0a07 ? 0.55 : 0.72) });
        }
      }}
    />
  );
}

function drawHexagon(g: Graphics, r: number): void {
  const pts: number[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    pts.push(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.poly(pts);
}

/** Explosive multi-layered arcade VFX including thrust, shield/parry/shatter, grab/tech/whiff, and flamePillar. */
function StageVfxLayer({ vfx, floorY, unitScale, width }: { vfx: StageVfx[]; floorY: number; unitScale: number; width: number }) {
  if (vfx.length === 0) return null;
  return (
    <pixiContainer>
      {vfx.map((fx, i) => {
        if (fx.kind === 'screenSlash') {
          const alpha = Math.max(0, 1 - fx.progress * 0.95);
          const halfW = width * 0.68;
          const thickness = (1 - fx.progress * 0.78) * 32 * unitScale;
          const dy = Math.tan(fx.angle) * halfW;
          return (
            <pixiGraphics
              key={`sslash-${i}`}
              x={width * 0.5}
              y={floorY + fx.y * unitScale}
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
        if (fx.kind === 'thrust') {
          const alpha = Math.max(0, 1 - fx.progress * 0.92);
          const len = fx.length * (0.45 + fx.progress * 0.75) * unitScale;
          const h = (16 - fx.progress * 11) * unitScale;
          return (
            <pixiGraphics
              key={`thrust-${i}`}
              x={fx.x + fighterCenterOffset}
              y={floorY + fx.y * unitScale}
              draw={(g) => {
                g.clear();
                g.poly([0, -h * 0.45, fx.dir * len, 0, 0, h * 0.45]).fill({ color: fx.color, alpha: alpha * 0.85 });
                g.poly([fx.dir * len * 0.15, -h * 0.2, fx.dir * len * 1.08, 0, fx.dir * len * 0.15, h * 0.2]).fill({
                  color: 0xffffff,
                  alpha: alpha * 0.96,
                });
              }}
            />
          );
        }
        if (fx.kind === 'shield') {
          const alpha = Math.max(0, fx.style === 'shatter' ? 1 - fx.progress : 0.92 - fx.progress * 0.55);
          const r = fx.radius * unitScale * (fx.style === 'shatter' ? 0.8 + fx.progress * 0.4 : 0.78 + fx.progress * 0.32);
          return (
            <pixiContainer key={`shield-${i}`}>
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY - 2}
                draw={(g) => {
                  g.clear();
                  g.ellipse(0, 0, Math.max(24, r * 1.15), 11 * unitScale).fill({
                    color: fx.color,
                    alpha: alpha * 0.24,
                  });
                }}
              />
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY + fx.y * unitScale}
                draw={(g) => {
                  g.clear();
                  if (fx.style === 'shatter') {
                    for (let k = 0; k < 8; k += 1) {
                      const a = (k * Math.PI) / 4 + 0.2;
                      const dist = r * (0.35 + fx.progress * 1.15);
                      const sz = (14 - fx.progress * 8) * unitScale;
                      const sx = Math.cos(a) * dist;
                      const sy = Math.sin(a) * dist;
                      g.poly([
                        sx + Math.cos(a) * sz,
                        sy + Math.sin(a) * sz,
                        sx + Math.cos(a + 2.1) * sz * 0.6,
                        sy + Math.sin(a + 2.1) * sz * 0.6,
                        sx + Math.cos(a - 2.1) * sz * 0.6,
                        sy + Math.sin(a - 2.1) * sz * 0.6,
                      ])
                        .fill({ color: fx.color, alpha: alpha * 0.85 })
                        .stroke({ color: 0xffffff, width: 1.5, alpha });
                    }
                  } else {
                    drawHexagon(g, r);
                    g.fill({ color: fx.color, alpha: fx.style === 'parry' ? alpha * 0.24 : alpha * 0.18 }).stroke({
                      color: fx.color,
                      width: (fx.style === 'parry' ? 4.5 : 3.5) * unitScale,
                      alpha,
                    });
                    if (fx.style === 'parry') {
                      drawHexagon(g, r * 0.72);
                      g.stroke({ color: 0xffffff, width: 2.5 * unitScale, alpha: alpha * 0.92 });
                      g.circle(0, 0, r * 1.18).stroke({ color: fx.color, width: 2, alpha: alpha * 0.55 });
                    }
                  }
                }}
              />
            </pixiContainer>
          );
        }
        if (fx.kind === 'grab') {
          const alpha = Math.max(0, 1 - fx.progress * 0.9);
          const r = (fx.style === 'tech' ? 54 : 38) * (0.65 + fx.progress * 0.65) * unitScale;
          return (
            <pixiGraphics
              key={`grab-${i}`}
              x={fx.x + fighterCenterOffset}
              y={floorY + fx.y * unitScale}
              draw={(g) => {
                g.clear();
                if (fx.style === 'whiff') {
                  for (let k = 0; k < 4; k += 1) {
                    const start = k * (Math.PI / 2) + 0.22;
                    g.arc(0, 0, r, start, start + 0.72).stroke({
                      color: fx.color,
                      width: 4 * unitScale,
                      alpha,
                      cap: 'round',
                    });
                  }
                  const d = 14 * unitScale;
                  g.moveTo(-d, -d).lineTo(d, d).stroke({ color: 0xffbe2e, width: 3 * unitScale, alpha });
                  g.moveTo(d, -d).lineTo(-d, d).stroke({ color: 0xffbe2e, width: 3 * unitScale, alpha });
                } else if (fx.style === 'tech') {
                  g.circle(0, 0, r).stroke({ color: fx.color, width: 6 * unitScale, alpha });
                  for (let k = 0; k < 8; k += 1) {
                    const a = (k * Math.PI) / 4;
                    g.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3)
                      .lineTo(Math.cos(a) * r * 1.45, Math.sin(a) * r * 1.45)
                      .stroke({ color: k % 2 === 0 ? 0xffffff : fx.color, width: 3.8 * unitScale, alpha });
                  }
                } else {
                  g.circle(0, 0, r).fill({ color: fx.color, alpha: alpha * 0.2 }).stroke({
                    color: fx.color,
                    width: 4.5 * unitScale,
                    alpha,
                  });
                  g.circle(0, 0, r * 0.68).stroke({ color: 0xffffff, width: 2 * unitScale, alpha: alpha * 0.85 });
                }
              }}
            />
          );
        }
        if (fx.kind === 'flamePillar') {
          const alpha = Math.max(0, 1 - fx.progress * 0.92);
          const h = fx.height * (0.45 + fx.progress * 0.72) * unitScale;
          const w = (48 - fx.progress * 18) * unitScale;
          return (
            <pixiContainer key={`flame-${i}`}>
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY - 2}
                draw={(g) => {
                  g.clear();
                  g.ellipse(0, 0, Math.max(46, w * 2.2), 14 * unitScale).fill({
                    color: fx.color,
                    alpha: alpha * 0.34,
                  });
                }}
              />
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY + fx.y * unitScale}
                draw={(g) => {
                  g.clear();
                  g.poly([-w, 0, -w * 0.45, -h * 0.72, 0, -h, w * 0.45, -h * 0.72, w, 0]).fill({
                    color: fx.color,
                    alpha: alpha * 0.48,
                  });
                  g.poly([-w * 0.56, 0, -w * 0.22, -h * 0.78, 0, -h * 1.05, w * 0.22, -h * 0.78, w * 0.56, 0]).fill({
                    color: 0xffbe2e,
                    alpha: alpha * 0.65,
                  });
                  for (let s = 0; s < 3; s += 1) {
                    const yRing = -h * (0.2 + s * 0.28 + fx.progress * 0.14);
                    g.ellipse(0, yRing, w * (1.15 - s * 0.16), 9 * unitScale).stroke({
                      color: s === 2 ? 0xffffff : 0xffbe2e,
                      width: 3 * unitScale,
                      alpha: alpha * 0.85,
                    });
                  }
                }}
              />
            </pixiContainer>
          );
        }
        if (fx.kind === 'ring') {
          const alpha = Math.max(0, 1 - fx.progress);
          const r = fx.radius * (0.28 + fx.progress * 0.92) * unitScale;
          return (
            <pixiGraphics
              key={`ring-${i}`}
              x={fx.x + fighterCenterOffset}
              y={floorY + fx.y * unitScale}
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
              y={floorY + fx.y * unitScale}
              draw={(g) => {
                g.clear();
                g.arc(0, 0, (fx.radius + 2) * unitScale, start, end).stroke({
                  color: 0x0b0e14,
                  width: (fx.heavy ? 22 : 13) * (1 - fx.progress * 0.5) * unitScale,
                  alpha: alpha * 0.85,
                  cap: 'round',
                });
                g.arc(0, 0, fx.radius * unitScale, start + 0.04, end).stroke({
                  color: fx.color,
                  width: (fx.heavy ? 13 : 7.5) * (1 - fx.progress * 0.45) * unitScale,
                  alpha,
                  cap: 'round',
                });
                g.arc(0, 0, (fx.radius - 4) * unitScale, start + 0.12, end).stroke({
                  color: 0xffffff,
                  width: (fx.heavy ? 4.8 : 2.8) * (1 - fx.progress * 0.52) * unitScale,
                  alpha: alpha * 0.96,
                  cap: 'round',
                });
              }}
            />
          );
        }
        if (fx.kind === 'impact') {
          const alpha = Math.max(0, 1 - fx.progress);
          const outerR = (fx.big ? 68 : 40) * (0.32 + fx.progress * 0.95) * unitScale;
          const sparkStart = outerR * 0.48;
          const sparkEnd = outerR * 1.65;
          const rayCount = fx.big ? 12 : 8;
          const dropCount = fx.big ? 12 : 6;
          return (
            <pixiContainer key={`impact-${i}`}>
              {/* Floor light reflection cast by the impact explosion */}
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY - 2}
                draw={(g) => {
                  g.clear();
                  g.ellipse(0, 0, (fx.big ? 98 : 58) * unitScale, 13 * unitScale).fill({
                    color: fx.color,
                    alpha: alpha * (fx.big ? 0.34 : 0.22),
                  });
                }}
              />
              <pixiGraphics
                x={fx.x + fighterCenterOffset}
                y={floorY + fx.y * unitScale}
                draw={(g) => {
                  g.clear();
                  if (fx.progress < 0.35) {
                    g.circle(0, 0, (fx.big ? 36 : 20) * (1 - fx.progress * 1.9) * unitScale).fill({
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
                    const r = (fx.big ? 4.6 : 3) * (1 - fx.progress * 0.58) * unitScale;
                    g.circle(Math.cos(a) * dist, Math.sin(a) * dist, Math.max(0.8, r)).fill({
                      color: k % 2 === 0 ? 0xffffff : fx.color,
                      alpha: alpha * 0.92,
                    });
                  }
                  // Ballistic sumi-e ink splatter droplets & gold embers on big impacts.
                  if (fx.big) {
                    const t = fx.progress;
                    for (let k = 0; k < 10; k += 1) {
                      const ang = (k / 10) * Math.PI * 2 + 0.28;
                      const speed = (108 + (k % 3) * 44) * unitScale;
                      const vx = Math.cos(ang) * speed;
                      const vy = Math.sin(ang) * speed - 48 * unitScale;
                      const px = vx * t;
                      const py = vy * t + 165 * unitScale * t * t;
                      const isInk = k % 2 === 0;
                      const size = (isInk ? 5.2 - t * 2.2 : 3.6 - t * 1.6) * unitScale;
                      g.circle(px, py, Math.max(0.9, size)).fill({
                        color: isInk ? 0x0d0a08 : k % 4 === 1 ? fx.color : 0xffe8a3,
                        alpha: alpha * (isInk ? 0.9 : 0.96),
                      });
                    }
                  }
                }}
              />
            </pixiContainer>
          );
        }
        const alpha = Math.max(0, 0.54 * (1 - fx.progress));
        return (
          <pixiGraphics
            key={`dust-${i}`}
            x={fx.x + fighterCenterOffset}
            y={floorY}
            draw={(g) => {
              g.clear();
              for (let k = 0; k < 4; k += 1) {
                const px = (-fx.dir * (8 + k * 16) * fx.progress - fx.dir * k * 4) * unitScale;
                const py = (-5 - (8 + k * 5) * fx.progress) * unitScale;
                const rx = (12 + (14 + k * 4) * fx.progress) * unitScale;
                const ry = (6 + (6 + k * 2) * fx.progress) * unitScale;
                g.ellipse(px, py, rx, ry).fill({
                  color: k === 3 ? 0x2b2016 : 0xebe0c8,
                  alpha: k === 3 ? alpha * 0.36 : alpha,
                });
              }
            }}
          />
        );
      })}
    </pixiContainer>
  );
}

interface PixiSceneProps {
  view: StageView;
  inkSprites: SpriteMap;
  foeSprites: SpriteMap;
  now: number;
  realNow?: number;
  impact: number;
  shakeX: number;
  shakeY: number;
  flashAlpha: number;
  flashColor: number;
  hitStopTarget?: HitStopTarget | null;
  issenAlpha?: number;
  stageWidth: number;
  stageHeight: number;
  floorY: number;
  unitScale: number;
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
  inkSprites,
  foeSprites,
  now,
  realNow,
  impact,
  shakeX,
  shakeY,
  flashAlpha,
  flashColor,
  hitStopTarget = null,
  issenAlpha = 0,
  stageWidth,
  stageHeight,
  floorY,
  unitScale,
}: PixiSceneProps) {
  const effectiveRealNow = realNow ?? now;
  const jitter = (Math.floor(effectiveRealNow / 16) % 2 === 0 ? 1 : -1) * 5.5 * unitScale;
  const meJitterX = hitStopTarget === 'me' || hitStopTarget === 'both' ? jitter : 0;
  const foeJitterX = hitStopTarget === 'foe' || hitStopTarget === 'both' ? jitter : 0;
  const pulse = 1 + impact * 0.07;
  const cx = stageWidth * 0.5;
  const showIssenVeil = issenAlpha > 0.65;
  return (
    <>
      <ArenaAtmosphere now={effectiveRealNow} width={stageWidth} height={stageHeight} floorY={floorY} />
      {view.darkness > 0.01 && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, stageWidth, stageHeight).fill({ color: 0x0c0906, alpha: view.darkness });
          }}
        />
      )}
      <SpeedlinesLayer intensity={view.speedlines} now={effectiveRealNow} width={stageWidth} height={stageHeight} />
      {showIssenVeil && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, stageWidth, stageHeight).fill({ color: 0x060403, alpha: 0.62 });
          }}
        />
      )}
      <pixiContainer scale={pulse} pivot={{ x: cx, y: floorY }} x={cx + shakeX} y={floorY + shakeY}>
        {view.floorHint && (
          <pixiGraphics
            x={view.foe.x + fighterCenterOffset + foeJitterX}
            y={floorY - 3}
            draw={(g) => {
              g.clear();
              const pulse = 1 + Math.sin(effectiveRealNow / 130) * 0.08;
              const color = view.floorHint === 'down' ? 0xd92b1e : 0x4584c4;
              g.ellipse(0, 0, (view.floorHint === 'down' ? 92 : 70) * pulse * unitScale, 15 * unitScale)
                .fill({ color, alpha: view.floorHint === 'down' ? 0.24 : 0.16 })
                .stroke({ color: view.floorHint === 'down' ? 0xff7a59 : color, width: 2.5 * unitScale, alpha: 0.72 });
            }}
          />
        )}
        <FighterBody view={view.me} sprites={inkSprites} now={now} floorY={floorY} unitScale={unitScale} jitterX={meJitterX} />
        <FighterBody
          view={view.foe}
          sprites={foeSprites}
          facingLeft
          now={now}
          floorY={floorY}
          unitScale={unitScale}
          jitterX={foeJitterX}
        />
        <StageVfxLayer vfx={view.vfx} floorY={floorY} unitScale={unitScale} width={stageWidth} />
      </pixiContainer>
      {flashAlpha > 0.01 && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, stageWidth, stageHeight).fill({ color: flashColor, alpha: flashAlpha });
          }}
        />
      )}
      {showIssenVeil && (
        <pixiGraphics
          draw={(g) => {
            g.clear();
            g.rect(0, 0, stageWidth, stageHeight).fill({
              color: 0xfffdf2,
              alpha: Math.min(1, (issenAlpha - 0.65) * 1.4),
            });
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

/** How long the renderer may take to start. Loading sprites is not on this clock: a slow network is not a failure. */
const initWatchdogMs = 3000;

export function Stage({
  view,
  scale,
  now,
  realNow,
  impact = 0,
  shakeX = 0,
  shakeY = 0,
  flashAlpha = 0,
  flashColor = 0xffbe2e,
  hitStopTarget = null,
  issenAlpha = 0,
  stageWidth = 844,
  stageHeight = 390,
  floorY = defaultFighterY,
  fighterScale = 1,
}: {
  view: StageView;
  scale: number;
  now: number;
  realNow?: number;
  impact?: number;
  shakeX?: number;
  shakeY?: number;
  flashAlpha?: number;
  flashColor?: number;
  hitStopTarget?: HitStopTarget | null;
  issenAlpha?: number;
  stageWidth?: number;
  stageHeight?: number;
  floorY?: number;
  fighterScale?: number;
}) {
  const [initialized, setInitialized] = useState(false);
  const [failed, setFailed] = useState(false);
  const fail = useCallback(() => setFailed(true), []);
  const inkSprites = useSpriteTextures(inkTextureUrls, fail);
  const foeSprites = useSpriteTextures(foeTextureUrls, fail);
  const ready = initialized && inkSprites !== null && foeSprites !== null;
  const resolution = Math.min(window.devicePixelRatio * scale, 3);

  useEffect(() => {
    if (initialized || failed) return;
    const timer = window.setTimeout(fail, initWatchdogMs);
    return () => window.clearTimeout(timer);
  }, [initialized, failed, fail]);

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
          <PixiErrorBoundary onFail={fail}>
            <Application
              width={stageWidth}
              height={stageHeight}
              resolution={resolution}
              autoDensity
              backgroundAlpha={0}
              antialias
              onInit={() => setInitialized(true)}
            >
              {/* Nothing to draw until the sprites are in: a hidden scene would still render every frame. */}
              {inkSprites && foeSprites && (
                <PixiScene
                  view={view}
                  inkSprites={inkSprites}
                  foeSprites={foeSprites}
                  now={now}
                  realNow={realNow}
                  impact={impact}
                  shakeX={shakeX}
                  shakeY={shakeY}
                  flashAlpha={flashAlpha}
                  flashColor={flashColor}
                  hitStopTarget={hitStopTarget}
                  issenAlpha={issenAlpha}
                  stageWidth={stageWidth}
                  stageHeight={stageHeight}
                  floorY={floorY}
                  unitScale={fighterScale}
                />
              )}
            </Application>
          </PixiErrorBoundary>
        </div>
      )}
    </>
  );
}
