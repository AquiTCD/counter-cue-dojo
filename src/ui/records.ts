import { drillPresets } from '../core/drill';
import { sf6 } from '../packs/sf6';
import { conditionKey, type HistoryCondition } from '../storage';

const levelLabel = (id: string) => sf6.levels.find((l) => l.id === id)?.label ?? id;

export function conditionLabel(c: HistoryCondition, packVersion: number): { title: string; detail: string } {
  let title: string;
  let detail: string[];
  if (c.kind === 'match') {
    title = `実戦・${levelLabel(c.levelId)}`;
    detail = [`${c.rounds}戦`, c.tempo === 'slow' ? '遅い' : '速い'];
    if (c.levelId === 'intro') detail.push(c.hints ? 'ヒントあり' : 'ヒントなし');
  } else {
    title = `${c.mode === 'reflex' ? '型打ち' : '記憶連戦'}・${levelLabel(c.levelId)}`;
    detail = [drillPresets[c.preset]?.label ?? c.preset];
    if (c.mode === 'memory') detail.push(c.cheatSheet ? 'カンペあり' : 'カンペなし');
  }
  if (c.packVersion !== packVersion) detail.push('旧版');
  return { title, detail: detail.join('・') };
}

/** The preferred condition if it has records, otherwise the one played last. */
export function pickCondition(
  series: { condition: HistoryCondition; lastPlayedAt: string }[],
  preferred?: HistoryCondition,
): HistoryCondition | null {
  const wanted = preferred && series.find((s) => conditionKey(s.condition) === conditionKey(preferred));
  if (wanted) return wanted.condition;
  const latest = [...series].sort((a, b) => b.lastPlayedAt.localeCompare(a.lastPlayedAt))[0];
  return latest?.condition ?? null;
}

export const chartX = (index: number, count: number, left: number, right: number): number =>
  count <= 1 ? (left + right) / 2 : left + ((right - left) * index) / (count - 1);

export const chartY = (rate: number, top: number, bottom: number): number => bottom - (bottom - top) * rate;

/** Habits a slot went through, cut to what fits on one line of its card. */
export const habitTrail = (ids: string[]): string[] => (ids.length > 3 ? ['…', ...ids.slice(-3)] : ids);
