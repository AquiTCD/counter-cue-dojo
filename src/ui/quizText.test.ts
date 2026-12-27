import { describe, expect, test } from 'vitest';
import { initialMix, Quiz, type Mix } from '../core/quiz';
import { sf6 } from '../packs/sf6';
import { adviceText, reasonText } from './quizText';

const intro = sf6.levels[0]!;

/** A choice made against a fixed mix, landing on the given habit. */
function turnOf(option: 'meaty' | 'throw' | 'shimmy', habit: string, mix: Mix = initialMix(intro)) {
  const quiz = new Quiz(sf6, 'intro', 1);
  quiz.mix = mix;
  let below = 0;
  for (const [id, p] of Object.entries(mix)) {
    if (id === habit) return quiz.choose(option, () => below + p / 2);
    below += p;
  }
  throw new Error(habit);
}

describe('advice after a choice', () => {
  test('puts a best choice that missed down to the odds, not to chance', () => {
    const text = adviceText(sf6, intro, turnOf('shimmy', 'guard'));
    expect(text).toContain('ガード（28%）には△。それでも平均ではこの手が一番');
    expect(text).not.toContain('判断は正解');
    expect(text).not.toContain('たまたま');
    expect(adviceText(sf6, intro, turnOf('shimmy', 'mash'))).toContain('最速暴れ（29%）には×');
  });

  test('explains every option that ties for best', () => {
    const mix: Mix = { guard: 0.5, delayTech: 0, mash: 0.5, reversal: 0 };
    expect(adviceText(sf6, intro, turnOf('meaty', 'guard', mix))).toBe(
      '重ね打撃は最速暴れ（50%）に◎、投げはガード・最速暴れ（計100%）に○。どちらも期待値1.0。ガード（50%）には△。それでも平均では一番の手',
    );
  });

  test('points to the better option without grading the player', () => {
    const text = adviceText(sf6, intro, turnOf('meaty', 'guard'));
    expect(text).toContain('シミー');
    expect(text).toContain('0.4');
    expect(text).not.toContain('平均ではこの手が一番');
  });
});

describe('why the opponent is in this state', () => {
  test('follows from the last result', () => {
    expect(reasonText(sf6, null)).toContain('ふだん');
    expect(reasonText(sf6, turnOf('throw', 'guard'))).toBe('さっき投げが決まった → 相手は次、投げを抜けたい（まだガードのままかも）');
    expect(reasonText(sf6, turnOf('shimmy', 'delayTech'))).toContain('投げ抜けはもうしない');
    expect(reasonText(sf6, turnOf('meaty', 'reversal'))).toContain('無敵暴れを続けたい');
    expect(reasonText(sf6, turnOf('meaty', 'guard'))).toContain('そのまま');
  });
});
