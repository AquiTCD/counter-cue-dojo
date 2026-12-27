import type { HitStopTarget, JuiceBurst } from './feedback';

const restFlashColor = 0xffbe2e;

/** What the stage draws on top of the poses. */
export interface JuiceStageProps {
  now: number;
  realNow: number;
  impact: number;
  shakeX: number;
  shakeY: number;
  flashAlpha: number;
  flashColor: number;
  hitStopTarget: HitStopTarget | null;
  issenAlpha: number;
}

/**
 * Trauma² camera shake, hit-stop, flash and Issen veil. Visual only: a hit-stop never blocks the
 * game clock or player input. With `still` (reduced motion) nothing is added and nothing moves.
 */
export class StageJuice {
  private trauma = 0;
  private stopUntil = 0;
  private frozenAt: number | null = null;
  private stopTarget: HitStopTarget = 'foe';
  private issen = 0;
  private flash = { alpha: 0, color: restFlashColor };

  constructor(private readonly still: boolean) {}

  add(burst: JuiceBurst, now: number): void {
    if (this.still) return;
    this.trauma = Math.min(1, this.trauma + burst.trauma);
    if (burst.stopMs > 0) {
      const until = now + burst.stopMs;
      if (until >= this.stopUntil) {
        this.stopUntil = until;
        this.frozenAt = now;
        this.stopTarget = burst.stopTarget;
      }
    }
    if (burst.flashColor !== undefined && (burst.flashAlpha ?? 0) > this.flash.alpha) {
      this.flash = { alpha: burst.flashAlpha ?? 0, color: burst.flashColor };
    }
    if (burst.issen) this.issen = 1;
  }

  decay(delta: number): void {
    this.trauma = Math.max(0, this.trauma - delta * 0.0024);
    this.flash.alpha = Math.max(0, this.flash.alpha - delta * 0.002);
    this.issen = Math.max(0, this.issen - delta * 0.0055);
  }

  reset(): void {
    this.trauma = 0;
    this.stopUntil = 0;
    this.frozenAt = null;
    this.issen = 0;
    this.flash = { alpha: 0, color: restFlashColor };
  }

  private stopped(now: number): boolean {
    return !this.still && now < this.stopUntil && this.frozenAt !== null;
  }

  /** The time the poses are drawn at: held during a hit-stop. */
  visualNow(now: number): number {
    return this.stopped(now) ? this.frozenAt! : now;
  }

  stageProps(now: number, impact: number): JuiceStageProps {
    const t2 = this.trauma * this.trauma;
    return {
      now: this.still ? 0 : this.visualNow(now),
      realNow: this.still ? 0 : now,
      impact: this.still ? 0 : impact,
      // Smooth multi-frequency shake.
      shakeX: t2 * (Math.sin(now * 0.072) * 12 + Math.sin(now * 0.121) * 5),
      shakeY: t2 * (Math.cos(now * 0.089) * 8 + Math.sin(now * 0.149) * 4),
      flashAlpha: this.flash.alpha,
      flashColor: this.flash.color,
      hitStopTarget: this.stopped(now) ? this.stopTarget : null,
      issenAlpha: this.issen,
    };
  }
}
