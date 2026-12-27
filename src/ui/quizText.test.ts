import { describe, expect, test } from 'vitest';
import { initialMix, Quiz, type Mix } from '../core/quiz';
import { sf6 } from '../packs/sf6';
import { choiceNote, reasonSteps, reasonText, takeaways } from './quizText';

test('lays out how the current odds came about, in the order it happened', () => {
  expect(reasonSteps(sf6, null)).toHaveLength(3);
  expect(reasonSteps(sf6, turnOf('throw', 'guard'))).toEqual([
    'あなた：投げ → 投げが決まった',
    '相手：まだガードのままかも',
    '次の相手：投げを抜けたい',
  ]);
  expect(reasonSteps(sf6, turnOf('meaty', 'guard'))[2]).toBe('次の相手：割合はそのまま');
  expect(reasonSteps(sf6, turnOf('meaty', 'reversal'))[2]).toBe('次の相手：無敵暴れを続けたい');
});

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

describe('what to take away from a choice', () => {
  test('says when to take the best option', () => {
    expect(takeaways(sf6, intro, initialMix(intro))).toEqual([{ when: '投げ抜け・無敵暴れ（計43%）', then: 'シミー' }]);
  });

  test('gives one pair to every option that ties for best', () => {
    const mix: Mix = { guard: 0.5, delayTech: 0, mash: 0.5, reversal: 0 };
    expect(takeaways(sf6, intro, mix)).toEqual([
      { when: '最速暴れ（50%）', then: '重ね打撃' },
      { when: 'ガード・最速暴れ（計100%）', then: '投げ' },
    ]);
  });

  test('joins options that answer the same situation', () => {
    const mix: Mix = { guard: 0, delayTech: 0.7, mash: 0.3, reversal: 0 };
    const advanced = sf6.levels[2]!;
    expect(takeaways(sf6, advanced, mix)).toEqual([{ when: '投げ抜け（70%）', then: '遅らせ打撃・シミー' }]);
  });

  test('keeps the note on the choice to one short line', () => {
    expect(choiceNote(sf6, intro, turnOf('meaty', 'guard'))).toBe('期待値0.6が一番。選んだ重ね打撃は0.4');
    expect(choiceNote(sf6, intro, turnOf('shimmy', 'guard'))).toBe('期待値0.6で一番の手。外れても続けて正解');
    expect(choiceNote(sf6, intro, turnOf('shimmy', 'delayTech'))).toBe('期待値0.6で一番の手。読みどおり');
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
