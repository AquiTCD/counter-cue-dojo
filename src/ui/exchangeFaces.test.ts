import { describe, expect, it } from 'vitest';
import type { ShimmyPrompt } from '../core/match';
import type { Control } from '../input/gate';
import { exchangeFaces } from './exchangeFaces';

const idle = { deciding: false, hasDelayed: true, shimmyPrompt: null };
const prompt = (requiredControl: 'heavy' | 'throw'): ShimmyPrompt => ({
  observation: requiredControl === 'throw' ? 'parryWhiff' : 'techWhiff',
  requiredControl,
  startedAt: 0,
  deadlineAt: 1000,
});
const withClass = (faces: ReturnType<typeof exchangeFaces>, name: string) =>
  (Object.keys(faces) as Control[]).filter((c) => faces[c].extra!.split(' ').includes(name)).sort();

describe('exchangeFaces', () => {
  it('names the options while deciding and dims what is not one', () => {
    const faces = exchangeFaces({ ...idle, deciding: true });
    expect([faces.light, faces.heavy, faces.throw, faces.back].map((f) => f.label)).toEqual(['重ね', '遅らせ', '投げ', 'シミー']);
    expect(withClass(faces, 'dim')).toEqual(['down', 'forward', 'offense', 'up']);
  });

  it('dims heavy where the level has no delayed strike', () => {
    const faces = exchangeFaces({ ...idle, deciding: true, hasDelayed: false });
    expect(faces.light.label).toBe('打撃');
    expect(faces.heavy).toMatchObject({ label: '強', sub: 'HP' });
    expect(withClass(faces, 'dim')).toEqual(['down', 'forward', 'heavy', 'offense', 'up']);
  });

  it('lights no button while deciding', () => {
    for (const hasDelayed of [true, false]) {
      const faces = exchangeFaces({ ...idle, deciding: true, hasDelayed });
      expect(withClass(faces, 'hint')).toEqual([]);
      expect(withClass(faces, 'glow')).toEqual([]);
    }
  });

  it.each(['heavy', 'throw'] as const)('lights only the required punish: %s', (required) => {
    const faces = exchangeFaces({ ...idle, shimmyPrompt: prompt(required) });
    expect(withClass(faces, 'glow')).toEqual([required]);
    expect(faces[required].sub).toBe('確反！');
    expect(withClass(faces, 'dim')).toHaveLength(7);
    expect(withClass(faces, 'dim')).not.toContain(required);
  });

  it('shows hints and the chase state in neutral', () => {
    const faces = exchangeFaces({ ...idle, hint: (c) => c === 'down', chase: { state: 'glow', sub: '今！' } });
    expect(withClass(faces, 'hint')).toEqual(['down']);
    expect(faces.offense).toEqual({ label: '追', sub: '今！', extra: 'glow' });
  });
});
