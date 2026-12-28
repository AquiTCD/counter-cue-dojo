import { drillPresets } from '../core/drill';
import { toleratedInterruptions } from '../core/match';
import { neutralFloor, type Summary } from '../core/summary';
import { sf6 } from '../packs/sf6';
import { conditionKey, type HistoryCondition } from '../storage';
import { percent } from './text';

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

/** What made a match a reference record when it was interrupted too often. */
export const interruptedLabel = `選択中の中断が${toleratedInterruptions + 1}回以上`;

/** What the result screen says about a match's standing. */
export function resultStatus(
  summary: Pick<Summary, 'voided' | 'interruptedTooOften' | 'official'>,
  previousBest: number | null,
): { kind: 'void' | 'official' | 'ref'; text: string } {
  if (summary.voided) return { kind: 'void', text: '無効試合' };
  if (summary.official) return { kind: 'official', text: `自己最高 ${percent(previousBest)}` };
  const reason = summary.interruptedTooOften ? interruptedLabel : `差し合い ${percent(neutralFloor)} 未満`;
  return { kind: 'ref', text: `参考記録 (${reason})` };
}

type UnsavedReason = 'unofficial' | 'interrupted' | 'noReadRate';

/** Why a match that is not in the records was left out. A pause by hand weighs more than interruptions. */
export function unsavedReason(summary: Pick<Summary, 'voided' | 'interruptedTooOften' | 'official'>): UnsavedReason {
  if (summary.official) return 'noReadRate';
  return summary.interruptedTooOften && !summary.voided ? 'interrupted' : 'unofficial';
}

const unsavedTexts: Record<UnsavedReason, string> = {
  unofficial: '参考記録（または無効試合）の',
  interrupted: `${interruptedLabel}あり参考記録になった`,
  noReadRate: '読み率が出ていない',
};

/** The match the screen was opened from, and why it is not in the records, if it is not. */
export interface JustPlayed {
  condition: HistoryCondition;
  unsaved: UnsavedReason | null;
}

/** What to say about that match, so older records are not taken for it. */
export function runNotices(
  run: JustPlayed | undefined,
  series: { condition: HistoryCondition }[],
  switched: boolean,
): string[] {
  if (!run) return [];
  const notices: string[] = [];
  if (run.unsaved) notices.push(`今回は${unsavedTexts[run.unsaved]}ため、推移に含まれません。`);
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
