import { bestChoices, expectedValues, percents, rounded, type Turn } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Grade, Level, OptionId, Pack } from '../core/types';
import { observationLabels } from '../packs/sf6';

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

/** Ties the odds the choice was made against to the option worth taking. */
export function adviceText(pack: Pack, level: Level, turn: Turn): string {
  const best = bestChoices(pack, level, turn.before);
  const values = expectedValues(pack, level, turn.before);
  const shares = percents(turn.before);
  const top = best[0]!;
  const names = best.map((id) => optionLabel(pack, id)).join('・');

  const matching = (grades: Grade[]) =>
    Object.keys(turn.before).filter((h) => shares[h]! > 0 && grades.includes(cellOf(pack, h, top).grade));
  const wins = matching(['gain', 'big']);
  const winShare = wins.reduce((sum, h) => sum + shares[h]!, 0);
  let odds = `${names}が期待値${valueText(values[top]!)}で一番`;
  if (best.length === 1 && wins.length > 0) {
    odds = `${names}は${wins.map((h) => habitLabel(pack, h)).join('・')}（計${winShare}%）に勝てて、期待値${valueText(values[top]!)}で一番`;
  }

  const good = turn.grade === 'gain' || turn.grade === 'big';
  const habit = habitLabel(pack, turn.habit);
  if (best.includes(turn.option)) {
    return good
      ? `${odds}。読みどおり${habit}に刺さった`
      : `${odds}。判断は正解で、相手がたまたま${habit}（${shares[turn.habit]}%）だった`;
  }
  const chosen = `${optionLabel(pack, turn.option)}は${valueText(values[turn.option]!)}`;
  return good ? `今回は通ったけれど、${chosen}。${odds}` : `${odds}。${chosen}`;
}
