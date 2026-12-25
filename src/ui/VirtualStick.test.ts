import { describe, expect, it } from 'vitest';
import { deadZone, snap } from './VirtualStick';

describe('snap', () => {
  it('reports no direction inside the dead zone', () => {
    expect(snap(0, 0)).toBeNull();
    expect(snap(deadZone - 1, 0)).toBeNull();
  });

  it('engages right at the dead zone edge', () => {
    expect(snap(deadZone, 0)).toBe('forward');
  });

  it('snaps the 4 cardinal drags to their own direction', () => {
    expect(snap(50, 0)).toBe('forward');
    expect(snap(0, 50)).toBe('down');
    expect(snap(-50, 0)).toBe('back');
    expect(snap(0, -50)).toBe('up');
  });

  it('breaks an exact tie between two adjacent directions toward the first-listed one', () => {
    // 45 degrees is exactly equidistant between forward (0) and down (90); `directions` lists
    // forward first, and the scan only replaces the best match on a strictly smaller delta.
    expect(snap(50, 50)).toBe('forward');
  });

  it('snaps a drag just past the midpoint to the nearer direction', () => {
    expect(snap(50, 51)).toBe('down');
    expect(snap(51, 50)).toBe('forward');
  });
});
