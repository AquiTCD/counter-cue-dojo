import { describe, expect, test } from 'vitest';
import { initialMix, Quiz, type Mix } from '../core/quiz';
import type { Level, OptionId } from '../core/types';
import { sf6 } from '../packs/sf6';
import { comparison, nextText, reasonSteps } from './quizText';

const intro = sf6.levels[0]!;
const expert = sf6.levels[3]!;

/** A choice made against a fixed mix, landing on the given habit. */
function turnOf(option: OptionId, habit: string, mix?: Mix, level: Level = intro) {
  const quiz = new Quiz(sf6, level.id, 1);
  quiz.mix = mix ?? initialMix(level);
  let below = 0;
  for (const [id, p] of Object.entries(quiz.mix)) {
    if (id === habit) return quiz.choose(option, () => below + p / 2);
    below += p;
  }
  throw new Error(habit);
}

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

describe('the choice set against the best one', () => {
  test('puts the best option above the chosen one, with what each wins and loses against', () => {
    expect(comparison(sf6, intro, turnOf('meaty', 'guard'))).toEqual([
      {
        label: '一番得',
        option: 'シミー',
        best: true,
        value: '0.6',
        tie: null,
        noWin: false,
        groups: [
          { mark: '◎', names: ['ファジー投げ抜け', '無敵暴れ'], share: 43 },
          { mark: '×', names: ['最速暴れ'], share: 29 },
        ],
      },
      {
        label: '選んだ',
        option: '重ね打撃',
        best: false,
        value: '0.4',
        tie: null,
        noWin: false,
        groups: [
          { mark: '◎', names: ['最速暴れ'], share: 29 },
          { mark: '×', names: ['無敵暴れ'], share: 15 },
        ],
      },
    ]);
  });

  test('is one row when the chosen option is the best', () => {
    const rows = comparison(sf6, intro, turnOf('shimmy', 'guard'));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: '一番得', option: 'シミー', best: true, value: '0.6', tie: null });
  });

  test('names the chosen one of a tie and mentions the others', () => {
    const mix: Mix = { guard: 0.5, delayTech: 0, mash: 0.5, reversal: 0 };
    const rows = comparison(sf6, intro, turnOf('throw', 'guard', mix));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ option: '投げ', tie: '重ね打撃も同点' });
    expect(comparison(sf6, intro, turnOf('meaty', 'guard', mix))[0]).toMatchObject({
      option: '重ね打撃',
      tie: '投げも同点',
    });
  });

  test('keeps the tie note on the best row when the choice was neither', () => {
    const mix: Mix = { guard: 0.5, delayTech: 0, mash: 0.5, reversal: 0 };
    const rows = comparison(sf6, intro, turnOf('shimmy', 'guard', mix));
    expect(rows[0]).toMatchObject({ option: '重ね打撃', tie: '投げも同点' });
    expect(rows[1]).toMatchObject({ label: '選んだ', option: 'シミー', tie: null });
  });

  test('says when a choice beats nothing', () => {
    const mix: Mix = { guard: 1, delayTech: 0, mash: 0, reversal: 0 };
    expect(comparison(sf6, intro, turnOf('meaty', 'guard', mix))[1]).toMatchObject({ noWin: true, groups: [] });
  });

  test('lists big wins and wins apart', () => {
    const mix: Mix = { guard: 0, delayTech: 0, mash: 0, reversal: 0, fuzzyMash: 0.5, parry: 0.5 };
    const rows = comparison(sf6, sf6.levels[1]!, turnOf('throw', 'parry', mix, sf6.levels[1]!));
    expect(rows[0]).toMatchObject({
      option: '投げ',
      groups: [
        { mark: '◎', names: ['パリィ'], share: 50 },
        { mark: '○', names: ['ファジー暴れ'], share: 50 },
      ],
    });
  });

  test('adds up the same whole percentages the table shows, over four options and eight habits', () => {
    const rows = comparison(sf6, expert, turnOf('meaty', 'guard', undefined, expert));
    expect(rows.map((row) => row.option)).toEqual(['シミー', '重ね打撃']);
    expect(rows[1]!.groups).toEqual([
      { mark: '◎', names: ['最速暴れ'], share: 8 },
      { mark: '○', names: ['最速ジャンプ'], share: 10 },
      { mark: '×', names: ['無敵暴れ', 'パリィ'], share: 29 },
    ]);
  });
});

describe('what the opponent does next', () => {
  test('follows from the last result', () => {
    expect(nextText(sf6, turnOf('meaty', 'guard'))).toBe('割合はそのまま');
    expect(nextText(sf6, turnOf('throw', 'guard'))).toBe('投げを抜けたい（まだガードのままかも）');
    expect(nextText(sf6, turnOf('shimmy', 'delayTech'))).toContain('ファジー投げ抜けはもうしない');
    expect(nextText(sf6, turnOf('meaty', 'reversal'))).toBe('うまくいったので、無敵暴れを続けたい');
  });
});
