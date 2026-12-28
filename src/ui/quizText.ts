import { bestChoices, expectedValues, forecast, percents, rounded, type Mix } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Grade, Level, OptionId, Pack } from '../core/types';

export const optionLabel = (pack: Pack, id: OptionId) => pack.options.find((o) => o.id === id)!.label;
export const habitLabel = (pack: Pack, id: string) => pack.habits.find((h) => h.id === id)!.label;
export const valueText = (value: number) => rounded(value).toFixed(1);

/** The option kept up to reach the odds on screen, and the odds it was kept up against. */
export interface Cause {
  option: OptionId;
  before: Mix;
}

const beats = (grade: Grade) => grade === 'big' || grade === 'gain';
const listed: Grade[] = ['big', 'gain', 'loss'];

/** Whether a habit really moved: rounding the shares to add up to 100 can shift an untouched one by a point. */
export function moved(before: Mix, after: Mix, habit: string): boolean {
  return Math.abs(after[habit]! - before[habit]!) > 1e-9 && percents(before)[habit] !== percents(after)[habit];
}

/** The habits taking a visibly larger share than before, the largest rise first. */
function risen(before: Mix, after: Mix): string[] {
  const rise = (habit: string) => after[habit]! - before[habit]!;
  const [from, to] = [percents(before), percents(after)];
  // Rounding can show a habit that grew a little as a point lower, so both must agree.
  return Object.keys(after)
    .filter((habit) => rise(habit) > 1e-9 && to[habit]! > from[habit]!)
    .sort((x, y) => rise(y) - rise(x));
}

/** How much of the opponent an option beats, as shown, at the first odds and at the second. */
function beatenShares(pack: Pack, option: OptionId, before: Mix, after: Mix): [number, number] {
  const beaten = Object.keys(before).filter((habit) => beats(cellOf(pack, habit, option).grade));
  const sum = (shares: Record<string, number>) => beaten.reduce((total, habit) => total + shares[habit]!, 0);
  return [sum(percents(before)), sum(percents(after))];
}

/** Where the odds on screen come from and how to read them, as three short steps. */
export function reasonSteps(pack: Pack, mix: Mix, cause: Cause | null): string[] {
  if (!cause) return ['相手を転ばせた（起き攻め）', '相手はこのレベルのふだんの割合で動く', '期待値がいちばん高い★が丸い手'];
  const [from, to] = beatenShares(pack, cause.option, cause.before, mix);
  return [
    `${optionLabel(pack, cause.option)}を通し続けた`,
    `それに負ける行動が合計${from}%→${to}%に減った`,
    `代わりに${risen(cause.before, mix)
      .map((habit) => habitLabel(pack, habit))
      .join('・')}が増えた`,
  ];
}

/** The habits an option gets one result against, and how much of the opponent they make up. */
export interface Matchup {
  grade: Grade;
  names: string[];
  share: number;
}

export interface Breakdown {
  label: '丸い手' | '選んだ手';
  option: string;
  best: boolean;
  value: string;
  noWin: boolean;
  groups: Matchup[];
}

export interface Lesson {
  /** The recommended option, then the selected one when it is worth less. */
  rows: Breakdown[];
  /** Why the recommended option is the solid one, or what the selected one gives up. Names any tie for the best. */
  reason: string;
}

/** What the selected option beats and loses to at these odds, against the recommended one. */
export function lesson(pack: Pack, level: Level, mix: Mix, selected: OptionId): Lesson {
  const best = bestChoices(pack, level, mix);
  const values = expectedValues(pack, level, mix);
  const shares = percents(mix);
  // An action shown as 0% is no reason to pick anything.
  const habits = Object.keys(mix).filter((habit) => shares[habit]! > 0);
  const top = best.includes(selected) ? selected : best[0]!;
  const others = best.filter((option) => option !== top).map((option) => optionLabel(pack, option));

  const row = (label: Breakdown['label'], option: OptionId): Breakdown => {
    const groups = listed.flatMap((grade) => {
      const hit = habits.filter((habit) => cellOf(pack, habit, option).grade === grade);
      if (hit.length === 0) return [];
      const share = hit.reduce((sum, habit) => sum + shares[habit]!, 0);
      return [{ grade, names: hit.map((habit) => habitLabel(pack, habit)), share }];
    });
    return {
      label,
      option: optionLabel(pack, option),
      best: best.includes(option),
      value: valueText(values[option]!),
      noWin: !groups.some((group) => beats(group.grade)),
      groups,
    };
  };

  const shareOf = (r: Breakdown, wins: boolean) =>
    r.groups.filter((group) => beats(group.grade) === wins).reduce((sum, group) => sum + group.share, 0);
  const odds = (r: Breakdown) => `勝ち${shareOf(r, true)}%・負け${shareOf(r, false)}%`;

  const tie = others.length > 0 ? `（${others.join('・')}も同点）` : '';
  const solid = row('丸い手', top);
  if (selected === top) {
    return { rows: [solid], reason: `${odds(solid)}。平均${solid.value}点でいちばん高いので、これを選んでおくと丸い${tie}` };
  }
  const chosen = row('選んだ手', selected);
  // Taken between the numbers on screen, so the player can check it.
  const gap = valueText(rounded(values[top]!) - rounded(values[selected]!));
  return {
    rows: [solid, chosen],
    reason: `${chosen.option}は${odds(chosen)}、${solid.option}は${odds(solid)}。平均で${gap}点低い${tie && `。${solid.option}と${others.join('・')}は同点`}`,
  };
}

export interface Outlook {
  moves: true;
  after: Mix;
  /** The habits the opponent leans to, with their share before and after. */
  rises: { name: string; before: number; after: number }[];
  /** What is recommended against the new odds, and its value there. */
  best: string;
  value: string;
}

/** Keeping the option up changes nothing the player could see. */
export interface Standstill {
  moves: false;
  /** The share it still beats, as shown: 0, or too little to change the odds. */
  beaten: number;
}

/** What keeping an option up leads to. */
export function outlook(pack: Pack, level: Level, mix: Mix, option: OptionId): Outlook | Standstill {
  const after = forecast(pack, level, mix, option);
  const up = risen(mix, after);
  const [beaten, left] = beatenShares(pack, option, mix, after);
  if (up.length === 0 || left >= beaten) return { moves: false, beaten };
  const [from, to] = [percents(mix), percents(after)];
  const best = bestChoices(pack, level, after);
  return {
    moves: true,
    after,
    rises: up.map((habit) => ({ name: habitLabel(pack, habit), before: from[habit]!, after: to[habit]! })),
    best: best.map((id) => optionLabel(pack, id)).join('・'),
    value: valueText(expectedValues(pack, level, after)[best[0]!]!),
  };
}
