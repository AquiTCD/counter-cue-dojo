import { bestChoices, expectedValues, percents, rounded, type Mix, type Turn } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Level, OptionId, Pack } from '../core/types';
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

/** The same reason before a choice, as short steps in the order they happened. */
export function reasonSteps(pack: Pack, cause: Turn | null): string[] {
  if (!cause) return ['相手を転ばせた（起き攻め）', '相手はこのレベルのふだんの割合で動く', 'あなたの番：下の表から1つ押す'];
  const habit = habitLabel(pack, cause.habit);
  const done = `あなた：${optionLabel(pack, cause.option)} → ${observationLabels[cause.observation]}`;
  if (cause.grade === 'none') return [done, '相手：どちらも得をしていない', '次の相手：割合はそのまま'];
  if (cause.grade === 'loss') return [done, '相手：うまくいって味をしめた', `次の相手：${habit}を続けたい`];
  const felt = cause.grade === 'big' ? `痛かったので${habit}はもうしない` : `まだ${habit}のままかも`;
  return [done, `相手：${felt}`, `次の相手：${cause.counters.map((id) => wishes[id]).join('／')}`];
}

/** For each option worth taking at these odds, the habits it wins against: "when this, do that". */
export function takeaways(pack: Pack, level: Level, mix: Mix): { when: string; then: string }[] {
  const shares = percents(mix);
  const pairs = bestChoices(pack, level, mix).map((option) => {
    const wins = Object.keys(mix).filter((h) => {
      const { grade } = cellOf(pack, h, option);
      return shares[h]! > 0 && (grade === 'gain' || grade === 'big');
    });
    const total = wins.reduce((sum, h) => sum + shares[h]!, 0);
    const names = wins.map((h) => habitLabel(pack, h)).join('・');
    return {
      when: wins.length > 0 ? `${names}（${wins.length > 1 ? '計' : ''}${total}%）` : 'どの癖にも勝てないが損が小さい',
      then: optionLabel(pack, option),
    };
  });
  const byWhen = new Map<string, string[]>();
  for (const { when, then } of pairs) byWhen.set(when, [...(byWhen.get(when) ?? []), then]);
  return [...byWhen].map(([when, options]) => ({ when, then: options.join('・') }));
}

/** How the choice just made compares with the best one. */
export function choiceNote(pack: Pack, level: Level, turn: Turn): string {
  const best = bestChoices(pack, level, turn.before);
  const values = expectedValues(pack, level, turn.before);
  const top = valueText(values[best[0]!]!);
  if (!best.includes(turn.option)) {
    return `期待値${top}が一番。選んだ${optionLabel(pack, turn.option)}は${valueText(values[turn.option]!)}`;
  }
  const good = turn.grade === 'gain' || turn.grade === 'big';
  return `期待値${top}で一番の手。${good ? '読みどおり' : '外れても続けて正解'}`;
}
