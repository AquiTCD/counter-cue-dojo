import { bestChoices, expectedValues, percents, rounded, type Turn } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Grade, Level, OptionId, Pack } from '../core/types';
import { observationLabels } from '../packs/sf6';
import { gradeMarks } from './text';

/** What an opponent holding each habit is trying to do. */
const wishes: Record<string, string> = {
  guard: 'ガードで固まりたい',
  delayTech: '投げを抜けたい',
  mash: '暴れて割り込みたい',
  fuzzyMash: 'ファジーで暴れたい',
  reversal: '無敵技で切り返したい',
  fastJump: 'すぐ飛んで逃げたい',
  fuzzyJump: '様子を見て飛びたい',
  parry: 'パリィで受けたい',
};

export const optionLabel = (pack: Pack, id: OptionId) => pack.options.find((o) => o.id === id)!.label;
export const habitLabel = (pack: Pack, id: string) => pack.habits.find((h) => h.id === id)!.label;
export const valueText = (value: number) => rounded(value).toFixed(1);

/** Why the opponent's odds are what they are before a choice, as short steps in the order they happened. */
export function reasonSteps(pack: Pack, cause: Turn | null): string[] {
  if (!cause) return ['相手を転ばせた（起き攻め）', '相手はこのレベルのふだんの割合で動く', 'あなたの番：下の表から1つ押す'];
  const habit = habitLabel(pack, cause.habit);
  const done = `あなた：${optionLabel(pack, cause.option)} → ${observationLabels[cause.observation]}`;
  if (cause.grade === 'none') return [done, '相手：どちらも得をしていない', '次の相手：割合はそのまま'];
  if (cause.grade === 'loss') return [done, '相手：うまくいって味をしめた', `次の相手：${habit}を続けたい`];
  const felt = cause.grade === 'big' ? `痛かったので${habit}はもうしない` : `まだ${habit}のままかも`;
  return [done, `相手：${felt}`, `次の相手：${cause.counters.map((id) => wishes[id]).join('／')}`];
}

/** What the opponent switches to after the turn just played. */
export function nextText(pack: Pack, turn: Turn): string {
  if (turn.grade === 'none') return '割合はそのまま';
  const habit = habitLabel(pack, turn.habit);
  if (turn.grade === 'loss') return `うまくいったので、${habit}を続けたい`;
  const wants = turn.counters.map((id) => wishes[id]).join('／');
  const rest = turn.grade === 'big' ? `痛かったので${habit}はもうしない` : `まだ${habit}のままかも`;
  return `${wants}（${rest}）`;
}

/** The habits an option gets one result against, and how much of the opponent they make up. */
export interface Matchup {
  mark: string;
  names: string[];
  share: number;
}

export interface Comparison {
  label: '一番得' | '選んだ';
  option: string;
  best: boolean;
  value: string;
  /** The other options worth as much as the best one. */
  tie: string | null;
  noWin: boolean;
  groups: Matchup[];
}

const listed: Grade[] = ['big', 'gain', 'loss'];

/** The choice just made set against the best one at the odds it was made on; one row when they agree. */
export function comparison(pack: Pack, level: Level, turn: Turn): Comparison[] {
  const best = bestChoices(pack, level, turn.before);
  const values = expectedValues(pack, level, turn.before);
  const shares = percents(turn.before);
  const habits = Object.keys(turn.before).filter((habit) => turn.before[habit]! > 0);
  const top = best.includes(turn.option) ? turn.option : best[0]!;
  const others = best.filter((option) => option !== top).map((option) => optionLabel(pack, option));

  const row = (label: Comparison['label'], option: OptionId): Comparison => {
    const groups = listed.flatMap((grade) => {
      const hit = habits.filter((habit) => cellOf(pack, habit, option).grade === grade);
      if (hit.length === 0) return [];
      const share = hit.reduce((sum, habit) => sum + shares[habit]!, 0);
      return [{ mark: gradeMarks[grade], names: hit.map((habit) => habitLabel(pack, habit)), share }];
    });
    return {
      label,
      option: optionLabel(pack, option),
      best: best.includes(option),
      value: valueText(values[option]!),
      tie: option === top && others.length > 0 ? `${others.join('・')}も同点` : null,
      noWin: !habits.some((habit) => ['big', 'gain'].includes(cellOf(pack, habit, option).grade)),
      groups,
    };
  };

  const rows = [row('一番得', top)];
  if (turn.option !== top) rows.push(row('選んだ', turn.option));
  return rows;
}
