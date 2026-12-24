import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { advise } from './judge';
import { Quiz } from './quiz';

const intro = sf6.levels[0]!;

describe('advise', () => {
  test('accepts anything before anything is seen', () => {
    expect(advise(sf6, intro, [])).toEqual(intro.optionIds);
  });

  test('gives the answer once the habit is known', () => {
    expect(advise(sf6, intro, [{ option: 'throw', observation: 'teched' }])).toEqual(['shimmy']);
  });

  test('suggests the safe cover while two habits remain', () => {
    // Guard or mash: neither a meaty strike nor a throw can lose.
    expect(advise(sf6, intro, [{ option: 'throw', observation: 'thrown' }])).toEqual(['meaty', 'throw']);
    expect(advise(sf6, intro, [{ option: 'meaty', observation: 'blocked' }])).toEqual(['throw']);
  });
});

describe('quiz', () => {
  test('waits for next and only counts informed answers', () => {
    const quiz = new Quiz(sf6, 'intro', 3);
    const first = quiz.answer('meaty');
    expect(quiz.answer('throw')).toBe(first);
    expect(quiz.answered).toBe(0);
    for (let i = 0; i < 20; i++) {
      quiz.next();
      expect(quiz.explanation).toBeNull();
      const best = quiz.seen.length > 0 ? advise(sf6, intro, quiz.seen)[0]! : 'meaty';
      quiz.answer(best);
    }
    expect(quiz.answered).toBeGreaterThan(10);
    expect(quiz.correct).toBe(quiz.answered);
  });
});
