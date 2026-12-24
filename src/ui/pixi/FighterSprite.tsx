import { Application, extend } from '@pixi/react';
import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { Component, type ReactNode } from 'react';
import { Fighter } from '../Fighter';
import { FOE, INK } from '../scenes';
import { toBasePose, type StageView } from './stageView';

extend({ Container, Graphics, Sprite, Text });

// Real sprites generated so far (NanoBanana via the agy CLI, see .scratch/pixi-rework/sprite-spec.md
// for the rest of the plan). Only a few poses exist today; everything else still falls back to a
// tinted placeholder block below. These are 128x128 transparent PNGs, foe-only, facing left.
const foeTextureUrls: Partial<Record<string, string>> = {
  stand: '/sprites/foe/stand.png',
  'jump-windup': '/sprites/foe/jump-windup.png',
  'rush-windup': '/sprites/foe/rush-windup.png',
  'whiff-windup': '/sprites/foe/whiff-windup.png',
};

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
const fighterWidth = 56;
const fighterHeight = 130;

function FighterBody({
  view,
  baseColor,
  facingLeft,
  isFoe,
}: {
  view: { pose: string; x: number };
  baseColor: string;
  facingLeft?: boolean;
  isFoe?: boolean;
}) {
  const spriteUrl = isFoe ? foeTextureUrls[view.pose] : undefined;
  // Generated sprites were already drawn facing left, so they don't need the mirror flip
  // the placeholder block (drawn direction-less) uses to face the foe toward the player.
  const flip = spriteUrl ? 1 : facingLeft ? -1 : 1;
  return (
    <pixiContainer x={view.x} y={fighterY} scale={{ x: flip, y: 1 }}>
      {spriteUrl ? (
        <pixiSprite
          texture={Texture.from(spriteUrl)}
          anchor={{ x: 0.5, y: 1 }}
          width={fighterHeight}
          height={fighterHeight}
        />
      ) : (
        <PlaceholderBlock pose={view.pose} baseColor={baseColor} />
      )}
    </pixiContainer>
  );
}

function PlaceholderBlock({ pose, baseColor }: { pose: string; baseColor: string }) {
  const tint = poseColors[pose] ?? hexColor(baseColor);
  return (
    <>
      <pixiGraphics
        draw={(g) => {
          g.clear();
          g.roundRect(-fighterWidth / 2, -fighterHeight, fighterWidth, fighterHeight, 10).fill({ color: tint });
        }}
      />
      <pixiText
        text={pose}
        anchor={0.5}
        x={0}
        y={-fighterHeight - 12}
        style={{ fontSize: 11, fill: baseColor, fontFamily: 'sans-serif' }}
      />
    </>
  );
}

function PreviewBadge({ preview }: { preview: NonNullable<StageView['preview']> }) {
  return (
    <pixiContainer x={422} y={70} alpha={preview.alpha}>
      <pixiGraphics
        draw={(g) => {
          g.clear();
          g.circle(0, 0, 22).fill({ color: hexColor(preview.color), alpha: 0.85 });
        }}
      />
      <pixiText text={preview.kanji} anchor={0.5} style={{ fontSize: 20, fill: '#ffffff', fontFamily: 'sans-serif' }} />
    </pixiContainer>
  );
}

/** The Pixi-rendered battle stage: placeholder tinted blocks today, real sprite sheets later (Unit D2). */
function PixiStage({ view }: { view: StageView }) {
  return (
    <div className="pixi-stage">
      <Application width={844} height={390} backgroundAlpha={0} antialias>
        <pixiContainer>
          <FighterBody view={view.me} baseColor={INK} />
          <FighterBody view={view.foe} baseColor={FOE} facingLeft isFoe />
          {view.preview && <PreviewBadge preview={view.preview} />}
        </pixiContainer>
      </Application>
    </div>
  );
}

interface BoundaryProps {
  fallback: ReactNode;
  children: ReactNode;
}
interface BoundaryState {
  failed: boolean;
}

/** If Pixi fails to init (no WebGL, a reconciler mismatch, ...) this drops back to the SVG stage. */
class PixiErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error('Pixi stage failed to render; falling back to the SVG fighters.', error);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** The battle stage: Pixi when it works, the original SVG silhouettes if it doesn't. */
export function Stage({ view }: { view: StageView }) {
  return (
    <PixiErrorBoundary
      fallback={
        <>
          <Fighter pose={toBasePose(view.me.pose)} color={INK} x={view.me.x} />
          <Fighter pose={toBasePose(view.foe.pose)} color={FOE} x={view.foe.x} facingLeft />
        </>
      }
    >
      <PixiStage view={view} />
    </PixiErrorBoundary>
  );
}
