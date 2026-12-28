import { describe, expect, test } from 'vitest';
import { bestChoices, forecast, initialMix, percents, type Mix } from '../core/quiz';
import type { Level, OptionId } from '../core/types';
import { sf6 } from '../packs/sf6';
import { lesson, outlook, reasonSteps, type Cause, type Outlook } from './quizText';

const intro = sf6.levels[0]!;
const middle = sf6.levels[1]!;
const expert = sf6.levels[3]!;
const open = initialMix(intro);
const even: Mix = { guard: 0.5, delayTech: 0, mash: 0.5, reversal: 0 };

describe('where the odds on screen come from', () => {
  test('starts from the usual odds of the level', () => {
    expect(reasonSteps(sf6, open, null)).toEqual([
      '相手を転ばせた（起き攻め）',
      '相手はこのレベルのふだんの割合で動く',
      '期待値がいちばん高い★が丸い手',
    ]);
  });

  test('says what shrank and what grew after keeping an option up', () => {
    const after = forecast(sf6, intro, open, 'shimmy');
    expect(reasonSteps(sf6, after, { option: 'shimmy', before: open })).toEqual([
      'シミーを通し続けた',
      'それに負ける行動が合計43%→0%に減った',
      '代わりにガード・最速暴れが増えた',
    ]);
  });

  test('keeps what is left of a habit in the total', () => {
    const after = forecast(sf6, intro, open, 'throw');
    expect(reasonSteps(sf6, after, { option: 'throw', before: open })).toEqual([
      '投げを通し続けた',
      'それに負ける行動が合計57%→17%に減った',
      '代わりにファジー投げ抜けが増えた',
    ]);
  });
});

describe('the breakdown of an option', () => {
  test('gives the shares behind the recommended option and why it is solid', () => {
    expect(lesson(sf6, intro, open, 'shimmy')).toEqual({
      rows: [
        {
          label: '丸い手',
          option: 'シミー',
          best: true,
          value: '0.6',
          noWin: false,
          groups: [
            { grade: 'big', names: ['ファジー投げ抜け', '無敵暴れ'], share: 43 },
            { grade: 'loss', names: ['最速暴れ'], share: 29 },
          ],
        },
      ],
      reason: '勝ち43%・負け29%。平均0.6点でいちばん高いので、これを選んでおくと丸い',
    });
  });

  test('sets another option against the recommended one', () => {
    const { rows, reason } = lesson(sf6, intro, open, 'meaty');
    expect(rows.map((row) => [row.label, row.option, row.value])).toEqual([
      ['丸い手', 'シミー', '0.6'],
      ['選んだ手', '重ね打撃', '0.4'],
    ]);
    expect(rows[1]!.groups).toEqual([
      { grade: 'big', names: ['最速暴れ'], share: 29 },
      { grade: 'loss', names: ['無敵暴れ'], share: 15 },
    ]);
    expect(reason).toBe('重ね打撃は勝ち29%・負け15%、シミーは勝ち43%・負け29%。平均で0.2点低い');
  });

  test('names the selected one of a tie and mentions the others', () => {
    const thrown = lesson(sf6, intro, even, 'throw');
    expect(thrown.rows.map((row) => row.option)).toEqual(['投げ']);
    expect(thrown.reason).toContain('これを選んでおくと丸い（重ね打撃も同点）');
    const struck = lesson(sf6, intro, even, 'meaty');
    expect(struck.rows.map((row) => row.option)).toEqual(['重ね打撃']);
    expect(struck.reason).toContain('（投げも同点）');
    expect(lesson(sf6, intro, even, 'shimmy').reason).toContain('平均で1.5点低い。重ね打撃と投げは同点');
  });

  test('says when an option beats nothing', () => {
    const guard: Mix = { guard: 1, delayTech: 0, mash: 0, reversal: 0 };
    expect(lesson(sf6, intro, guard, 'meaty').rows[1]).toMatchObject({ noWin: true, groups: [] });
  });

  test('leaves out an action shown as 0%', () => {
    const mix: Mix = { guard: 0.996, delayTech: 0, mash: 0.004, reversal: 0 };
    expect(lesson(sf6, intro, mix, 'meaty').rows[1]).toMatchObject({ noWin: true, groups: [] });
    expect(lesson(sf6, intro, mix, 'throw').rows[0]!.groups).toEqual([{ grade: 'gain', names: ['ガード'], share: 100 }]);
  });

  test('lists big wins and wins apart', () => {
    const mix: Mix = { guard: 0, delayTech: 0, mash: 0, reversal: 0, fuzzyMash: 0.5, parry: 0.5 };
    expect(lesson(sf6, middle, mix, 'throw').rows[0]!.groups).toEqual([
      { grade: 'big', names: ['パリィ'], share: 50 },
      { grade: 'gain', names: ['ファジー暴れ'], share: 50 },
    ]);
  });

  test('adds up the same whole percentages the table shows, over four options and eight habits', () => {
    const { rows } = lesson(sf6, expert, initialMix(expert), 'meaty');
    expect(rows.map((row) => row.option)).toEqual(['シミー', '重ね打撃']);
    expect(rows[1]!.groups).toEqual([
      { grade: 'big', names: ['最速暴れ'], share: 8 },
      { grade: 'gain', names: ['最速ジャンプ'], share: 10 },
      { grade: 'loss', names: ['無敵暴れ', 'パリィ'], share: 29 },
    ]);
  });
});

describe('what keeping an option up leads to', () => {
  test('shows the habits the opponent leans to and the next recommendation', () => {
    expect(outlook(sf6, intro, open, 'throw')).toEqual({
      moves: true,
      after: forecast(sf6, intro, open, 'throw'),
      rises: [{ name: 'ファジー投げ抜け', before: 28, after: 68 }],
      best: 'シミー',
      value: expect.any(String),
    });
    expect(outlook(sf6, intro, open, 'shimmy')).toMatchObject({ best: '重ね打撃・投げ', value: '1.0' });
  });

  test('leaves out a habit that only shifts by rounding', () => {
    // Nobody the meaty beats turns to the fuzzy jump, though its rounded share goes from 4 to 5.
    const mix = forecast(sf6, expert, initialMix(expert), 'delayed');
    const next = outlook(sf6, expert, mix, 'meaty') as Outlook;
    expect(next.rises.map((rise) => rise.name)).toEqual(['ガード', 'パリィ', '無敵暴れ']);
  });

  test('stops when the option beats nobody', () => {
    const guard: Mix = { guard: 1, delayTech: 0, mash: 0, reversal: 0 };
    expect(outlook(sf6, intro, guard, 'meaty')).toEqual({ moves: false, beaten: 0 });
    // Beaten, but shown as 0%.
    const trace: Mix = { guard: 0.996, delayTech: 0, mash: 0.004, reversal: 0 };
    expect(outlook(sf6, intro, trace, 'meaty')).toEqual({ moves: false, beaten: 0 });
  });

  test('stops, saying what is still beaten, when no share visibly rises', () => {
    // The 1% of mash splits between guard and reversal, and neither gains a visible point.
    const mix: Mix = { guard: 0.01, delayTech: 0.835, mash: 0.008, reversal: 0.147 };
    expect(outlook(sf6, intro, mix, 'meaty')).toEqual({ moves: false, beaten: 1 });
  });
});

describe('the words hold however far the odds are stepped', () => {
  /** Checks everything said at one mix and returns where each option leads. */
  const check = (level: Level, mix: Mix, cause: Cause | null, at: string) => {
    const shown = percents(mix);
    const zero = sf6.habits.filter((habit) => shown[habit.id] === 0).map((habit) => habit.label);
    if (cause) {
      const [, down, up] = reasonSteps(sf6, mix, cause);
      const [, from, to] = down!.match(/合計(\d+)%→(\d+)%/)!.map(Number);
      expect(to, at).toBeLessThan(from!);
      expect(up, at).toMatch(/^代わりに.+が増えた$/);
    }
    // A recommendation is called solid, so it must be worth taking.
    const best = bestChoices(sf6, level, mix);
    expect(Number(lesson(sf6, level, mix, best[0]!).rows[0]!.value), at).toBeGreaterThan(0);

    return level.optionIds.map((option) => {
      const { rows } = lesson(sf6, level, mix, option);
      for (const group of rows.flatMap((row) => row.groups)) {
        expect(group.share, at).toBeGreaterThan(0);
        expect(group.names.filter((name) => zero.includes(name)), at).toEqual([]);
      }
      const next = outlook(sf6, level, mix, option);
      if (next.moves) {
        expect(next.rises.length, at).toBeGreaterThan(0);
        for (const rise of next.rises) expect(rise.after, at).toBeGreaterThan(rise.before);
      } else {
        // The screen says there is nothing to beat, or next to nothing.
        expect(next.beaten === 0, at).toBe(rows.at(-1)!.noWin);
        expect(next.beaten, at).toBeLessThanOrEqual(3);
      }
      return { option, next };
    });
  };

  test.each(sf6.levels)('$id', (level) => {
    /** Keeps one option up until its odds stop moving. */
    const keepUp = (start: Mix, option: OptionId, path: string) => {
      let mix = start;
      let cause: Cause | null = null;
      for (let step = 0; ; step += 1) {
        expect(step, `${path} never settles`).toBeLessThan(30);
        const { next } = check(level, mix, cause, `${path} x${step}`).find((lead) => lead.option === option)!;
        if (!next.moves) return;
        cause = { option, before: mix };
        mix = next.after;
      }
    };
    const visit = (mix: Mix, cause: Cause | null, path: string, depth: number) => {
      for (const { option, next } of check(level, mix, cause, path)) {
        keepUp(mix, option, `${path} > ${option}`);
        if (next.moves && depth < 3) visit(next.after, { option, before: mix }, `${path} > ${option}`, depth + 1);
      }
    };
    visit(initialMix(level), null, level.id, 0);
  });
});
