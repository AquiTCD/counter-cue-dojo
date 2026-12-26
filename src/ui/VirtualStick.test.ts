import { describe, expect, it } from 'vitest';
import { deadZone, snap } from './VirtualStick';

describe('snap', () => {
  it('reports no direction inside the dead zone', () => {
    expect(snap(0, 0)).toEqual([]);
    expect(snap(deadZone - 1, 0)).toEqual([]);
  });

  it('engages right at the dead zone edge', () => {
    expect(snap(deadZone, 0)).toEqual(['forward']);
  });

  it('snaps the 4 cardinal drags to their own direction', () => {
    expect(snap(50, 0)).toEqual(['forward']);
    expect(snap(0, 50)).toEqual(['down']);
    expect(snap(-50, 0)).toEqual(['back']);
    expect(snap(0, -50)).toEqual(['up']);
  });

  it('snaps diagonal drags to both directions (including diagonal crouch)', () => {
    expect(snap(50, 50)).toEqual(['down', 'forward']);
    expect(snap(-50, 50)).toEqual(['down', 'back']);
    expect(snap(-50, -50)).toEqual(['up', 'back']);
    expect(snap(50, -50)).toEqual(['up', 'forward']);
  });

  it('snaps drags near sector boundaries into the right sector', () => {
    // 22.5° separates forward (0°) from down+forward (45°).
    expect(snap(50, 15)).toEqual(['forward']);
    expect(snap(50, 25)).toEqual(['down', 'forward']);
    expect(snap(-50, 25)).toEqual(['down', 'back']);
  });
});
