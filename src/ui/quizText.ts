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
  fuzzyMash: '遅らせて暴れたい',
  reversal: '無敵技で切り返したい',
  fastJump: 'すぐ飛んで逃げたい',
  fuzzyJump: '様子を見て飛びたい',
  parry: 'パリィで受けたい',
};

export const optionLabel = (pack: Pack, id: OptionId) => pack.options.find((o) => o.id === id)!.label;
export const habitLabel = (pack: Pack, id: string) => pack.habits.find((h) => h.id === id)!.label;
export const valueText = (value: number) => rounded(value).toFixed(1);

/** Why the opponent's odds are what they are now, given the turn that produced them. */
export function reasonText(pack: Pack, cause: Turn | null): string {
  if (!cause) return '最初の起き攻め。相手はこのレベルのふだんの割合で動く';
  const seen = `さっき${observationLabels[cause.observation]}`;
  const habit = habitLabel(pack, cause.habit);
  if (cause.grade === 'none') return `${seen} → どちらも得をしていないので、相手の割合はそのまま`;
  if (cause.grade === 'loss') return `${seen} → うまくいったので、相手は${habit}を続けたい`;
  const wants = cause.counters.map((id) => wishes[id]).join('／');
  const rest = cause.grade === 'big' ? `痛かったので${habit}はもうしない` : `まだ${habit}のままかも`;
  return `${seen} → 相手は次、${wants}（${rest}）`;
}

/** Ties the odds the choice was made against to the options worth taking. */
export function adviceText(pack: Pack, level: Level, turn: Turn): string {
  const best = bestChoices(pack, level, turn.before);
  const values = expectedValues(pack, level, turn.before);
  const shares = percents(turn.before);
  const value = valueText(values[best[0]!]!);

  const matching = (option: OptionId, grades: Grade[]) =>
    Object.keys(turn.before).filter((h) => shares[h]! > 0 && grades.includes(cellOf(pack, h, option).grade));
  const listed = (habits: string[]) => {
    const total = habits.reduce((sum, h) => sum + shares[h]!, 0);
    return `${habits.map((h) => habitLabel(pack, h)).join('・')}（${habits.length > 1 ? '計' : ''}${total}%）`;
  };
  /** Which habits an option beats, strongest result first. */
  const beats = (option: OptionId) => {
    const parts = (['big', 'gain'] as const)
      .map((grade) => ({ grade, habits: matching(option, [grade]) }))
      .filter(({ habits }) => habits.length > 0)
      .map(({ grade, habits }) => `${listed(habits)}に${gradeMarks[grade]}`);
    return `${optionLabel(pack, option)}は${parts.join('と') || '勝てる相手なし'}`;
  };

  let odds: string;
  if (best.length > 1) {
    odds = `${best.map(beats).join('、')}。${best.length > 2 ? 'どれも' : 'どちらも'}期待値${value}`;
  } else {
    const top = best[0]!;
    const wins = matching(top, ['big', 'gain']);
    const name = optionLabel(pack, top);
    odds =
      wins.length > 0
        ? `${name}は${listed(wins)}に勝てて、期待値${value}で一番`
        : `${name}が期待値${value}で一番`;
  }

  const good = turn.grade === 'gain' || turn.grade === 'big';
  const habit = habitLabel(pack, turn.habit);
  if (best.includes(turn.option)) {
    if (good) return `${odds}。読みどおり${habit}に刺さった`;
    const still = best.length > 1 ? '一番の手' : 'この手が一番';
    return `${odds}。${habit}（${shares[turn.habit]}%）には${gradeMarks[turn.grade]}。それでも平均では${still}`;
  }
  const chosen = `${optionLabel(pack, turn.option)}は${valueText(values[turn.option]!)}`;
  return good ? `今回は通ったけれど、${chosen}。${odds}` : `${odds}。${chosen}`;
}
