import { drillPresets } from '../core/drill';
import { sf6 } from '../packs/sf6';
import { conditionKey, type HistoryCondition } from '../storage';

const levelLabel = (id: string) => sf6.levels.find((l) => l.id === id)?.label ?? id;

export function conditionLabel(c: HistoryCondition, packVersion: number): { title: string; detail: string } {
  let title: string;
  let detail: string[];
  if (c.kind === 'match') {
    title = `実戦・${levelLabel(c.levelId)}`;
    // Only older versions let length and tempo vary; now the level fixes them.
    detail = c.packVersion === packVersion ? [] : [`${c.rounds}本`, c.tempo === 'slow' ? 'ゆっくり' : '速い'];
    if (c.levelId === 'intro') detail.push(c.hints ? 'ヒントあり' : 'ヒントなし');
  } else {
    title = `${c.mode === 'reflex' ? '型打ち' : '記憶連戦'}・${levelLabel(c.levelId)}`;
    detail = [drillPresets[c.preset]?.label ?? c.preset];
    if (c.mode === 'memory') detail.push(c.cheatSheet ? 'カンペあり' : 'カンペなし');
    if (c.reps) detail.push(`${c.reps}本`);
  }
  if (c.packVersion !== packVersion) detail.push('旧版');
  return { title, detail: detail.join('・') };
}

export const newestFirst = <S extends { lastPlayedAt: string }>(series: S[]): S[] =>
  [...series].sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt));

/** The match the screen was opened from, and why it is not in the records, if it is not. */
export interface JustPlayed {
  condition: HistoryCondition;
  unsaved: 'unofficial' | 'noReadRate' | null;
}

/** What to say about that match, so older records are not taken for it. */
export function runNotices(
  run: JustPlayed | undefined,
  series: { condition: HistoryCondition }[],
  switched: boolean,
): string[] {
  if (!run) return [];
  const notices: string[] = [];
  if (run.unsaved) {
    const reason = run.unsaved === 'unofficial' ? '参考記録（または無効試合）の' : '読み率が出ていない';
    notices.push(`今回は${reason}ため、推移に含まれません。`);
  }
  const key = conditionKey(run.condition);
  if (!switched && series.length > 0 && !series.some((s) => conditionKey(s.condition) === key)) {
    notices.push('今回の条件はまだ記録がないため、別の条件を表示しています。');
  }
  return notices;
}

/** The preferred condition if it has records, otherwise the one played last. */
export function pickCondition(
  series: { condition: HistoryCondition; lastPlayedAt: string }[],
  preferred?: HistoryCondition,
): HistoryCondition | null {
  const wanted = preferred && series.find((s) => conditionKey(s.condition) === conditionKey(preferred));
  if (wanted) return wanted.condition;
  return newestFirst(series)[0]?.condition ?? null;
}

export const chartX = (index: number, count: number, left: number, right: number): number =>
  count <= 1 ? (left + right) / 2 : left + ((right - left) * index) / (count - 1);

export const chartY = (rate: number, top: number, bottom: number): number => bottom - (bottom - top) * rate;

/** Habits a slot went through, cut to what fits on one line of its card. */
export const habitTrail = (ids: string[]): string[] => (ids.length > 3 ? ['…', ...ids.slice(-3)] : ids);
