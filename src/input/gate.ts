export type Control = 'back' | 'forward' | 'down' | 'up' | 'light' | 'heavy' | 'throw' | 'offense';

/**
 * Tracks which controls are held. After `invalidate`, a control that was already
 * down counts for nothing until it is released and pressed again.
 */
export class InputGate {
  private down = new Set<Control>();
  private live = new Set<Control>();

  /** Returns true only for a fresh press. */
  press(control: Control): boolean {
    if (this.down.has(control)) return false;
    this.down.add(control);
    this.live.add(control);
    return true;
  }

  release(control: Control): void {
    this.down.delete(control);
    this.live.delete(control);
  }

  held(control: Control): boolean {
    return this.live.has(control);
  }

  invalidate(): void {
    this.live.clear();
  }

  /** For when release events can no longer arrive, such as a hidden page. */
  reset(): void {
    this.down.clear();
    this.live.clear();
  }
}
