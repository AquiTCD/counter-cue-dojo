import { describe, expect, test } from 'vitest';
import { sf6 } from '../packs/sf6';
import { advise, candidates, commonBest, type Observed } from './judge';
import { Quiz, recommend, setSize, type Explanation } from './quiz';
import type { OptionId } from './types';

const intro = sf6.levels[0]!;
const seeds = Array.from({ length: 200 }, (_, i) => i + 1);

type Choose = (quiz: Quiz, advised: OptionId[]) => OptionId;
const first: Choose = (_, advised) => advised[0]!;
const last: Choose = (_, advised) => advised[advised.length - 1]!;
const wrong: Choose = (quiz, advised) => quiz.level.optionIds.find((o) => !advised.includes(o))!;

/** Plays a whole set the way the screen does, including the opening demonstration of a new slot. */
function playSet(quiz: Quiz, choose: Choose): Explanation[] {
  const graded: Explanation[] = [];
  for (let step = 0; !quiz.done; step++) {
    if (step > 100) throw new Error('the set never ends');
    if (quiz.seen.length === 0) {
      quiz.answer('meaty', { scouted: true });
      quiz.next();
      continue;
    }
    const result = quiz.answer(choose(quiz, recommend(quiz.pack, quiz.level, quiz.seen)));
    graded.push(result);
    quiz.next();
  }
  return graded;
}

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
  test('does not grade or count a round with nothing to go on', () => {
    const quiz = new Quiz(sf6, 'intro', 3);
    const demo = quiz.answer('meaty');
    expect(quiz.answer('throw')).toBe(demo);
    expect(demo.informed).toBe(false);
    expect(demo.solved).toBe(false);
    expect(quiz.answered).toBe(0);
    expect(quiz.log).toEqual([]);
  });

  test('explains each answer with what had been seen before it', () => {
    const quiz = new Quiz(sf6, 'intro', 3);
    const demo = quiz.answer('meaty', { scouted: true });
    expect(demo.seen).toEqual([]);
    quiz.next();
    while (quiz.seen.length === 0) {
      quiz.answer('meaty', { scouted: true });
      quiz.next();
    }
    const before = [...quiz.seen];
    const result = quiz.answer('throw');
    expect(result.seen).toEqual(before);
    expect(result.slotId).toBe(quiz.slot.id);
    expect(result.candidates).toContain(result.habitId);
  });

  test('keeps the habit whatever the player answers', () => {
    for (const level of sf6.levels) {
      for (const seed of seeds.slice(0, 40)) {
        const graded = playSet(new Quiz(sf6, level.id, seed), wrong);
        expect(graded.some((r) => r.solved)).toBe(false);
        for (const slot of sf6.slots) {
          expect(new Set(graded.filter((r) => r.slotId === slot.id).map((r) => r.habitId)).size).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  test('moves to the next opponent only on a correct answer that beats every candidate', () => {
    for (const level of sf6.levels) {
      for (const seed of seeds) {
        for (const result of playSet(new Quiz(sf6, level.id, seed), last)) {
          const beatsAll = commonBest(sf6, level, result.candidates).includes(result.option);
          expect(result.solved).toBe(beatsAll);
        }
      }
    }
  });

  test('solves an opponent whose remaining habits cannot be told apart', () => {
    const results = seeds.flatMap((seed) => playSet(new Quiz(sf6, 'advanced', seed), first));
    expect(results.some((r) => r.solved && r.candidates.length > 1)).toBe(true);
  });

  test('forgets what was seen when the opponent changes', () => {
    const quiz = new Quiz(sf6, 'intro', 3);
    for (let step = 0; step < 50; step++) {
      const scouted = quiz.seen.length === 0;
      const result = quiz.answer(scouted ? 'meaty' : advise(sf6, intro, quiz.seen)[0]!, { scouted });
      quiz.next();
      if (result.solved) {
        expect(quiz.seen).toEqual([]);
        return;
      }
    }
    throw new Error('never solved');
  });

  test('never comes back to the same question and answer, for every level and habit', () => {
    for (const level of sf6.levels) {
      for (const habit of Object.keys(level.habitWeights)) {
        // Every history the screen can reach: the demonstration, then any choices, right or wrong.
        const walk = (history: Observed[]) => {
          const pool = candidates(sf6, level, history);
          const picks = recommend(sf6, level, history);
          expect(picks.length).toBeGreaterThan(0);
          const beatsAll = commonBest(sf6, level, pool);
          for (const option of level.optionIds) {
            if (history.some((seen) => seen.option === option)) continue;
            walk([...history, { option, observation: sf6.matrix[habit]![option].observation }]);
          }
          // Each recommended choice either ends the opponent or leaves fewer candidates.
          for (const option of picks) {
            if (beatsAll.includes(option)) continue;
            const after = [...history, { option, observation: sf6.matrix[habit]![option].observation }];
            expect(candidates(sf6, level, after).length, `${level.id} ${habit} [${pool}] ${option}`).toBeLessThan(
              pool.length,
            );
          }
        };
        walk([{ option: 'meaty', observation: sf6.matrix[habit]!.meaty.observation, scouted: true }]);
      }
    }
  });

  test('stops recommending a safe cover once it has nothing left to show', () => {
    const middle = sf6.levels[1]!;
    const history = [
      { option: 'meaty' as const, observation: 'blocked', scouted: true },
      { option: 'throw' as const, observation: 'thrown' },
    ];
    expect(candidates(sf6, middle, history)).toEqual(['guard', 'fuzzyMash']);
    expect(recommend(sf6, middle, history)).toEqual(['delayed']);
  });

  test('ends the set after ten graded questions', () => {
    const quiz = new Quiz(sf6, 'middle', 7);
    playSet(quiz, first);
    expect(setSize).toBe(10);
    expect(quiz.answered).toBe(10);
    const final = quiz.explanation!;
    const slot = quiz.slot;
    quiz.next();
    expect(quiz.explanation).toBe(final);
    expect(quiz.slot).toBe(slot);
    expect(quiz.answer('throw')).toBe(final);
    expect(quiz.answered).toBe(10);
  });

  test('logs every graded answer for the summary', () => {
    const quiz = new Quiz(sf6, 'expert', 11);
    let turn = 0;
    const graded = playSet(quiz, (q, advised) => (turn++ % 2 ? wrong(q, advised) : advised[0]!));
    expect(quiz.log).toEqual(graded);
    expect(quiz.log).toHaveLength(10);
    expect(quiz.correct).toBe(quiz.log.filter((r) => r.correct).length);
    expect(quiz.correct).toBeLessThan(10);
    for (const entry of quiz.log) {
      expect(entry.informed).toBe(true);
      expect(Object.keys(quiz.level.habitWeights)).toContain(entry.habitId);
      expect(sf6.slots.map((s) => s.id)).toContain(entry.slotId);
    }
  });
});
