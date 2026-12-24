import { Application, extend } from '@pixi/react';
import { Container, Graphics } from 'pixi.js';

extend({ Container, Graphics });

/** Proves Pixi renders inside `.game` alongside the DOM overlays, nothing more. */
export function PixiSmoke() {
  return (
    <div className="pixi-stage">
      <Application width={844} height={390} backgroundAlpha={0} antialias>
        <pixiContainer>
          <pixiGraphics
            draw={(g) => {
              g.clear();
              g.rect(8, 8, 24, 24).fill({ color: 0x00ff88, alpha: 0.6 });
            }}
          />
        </pixiContainer>
      </Application>
    </div>
  );
}
