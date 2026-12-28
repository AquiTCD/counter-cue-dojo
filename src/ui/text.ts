import type { Verdict } from '../core/judge';
import type { DrillRecord } from '../core/drill';
import type { MissReason } from '../core/match';
import type { Grade, OptionId } from '../core/types';

export const gradeMarks: Record<Grade, string> = { big: '◎', gain: '○', none: '△', loss: '×' };

export const verdictLabels: Record<Verdict, string> = {
  foresee: '先読み！',
  read: '読み切り！',
  safe: '安全な選択',
  probe: '仕掛け',
  repeat: '単調',
  lucky: 'たまたま',
  miss: '見落とし',
  timeout: '時間切れ',
};

/** What the drill says about an answer, beside the mark of how the exchange went. */
export function drillBadge(record: Pick<DrillRecord, 'verdict' | 'grade' | 'correct' | 'shimmyFailed'>): string {
  if (record.shimmyFailed) return '確反ミス';
  if (record.verdict === 'timeout') return verdictLabels.timeout;
  if (record.verdict === 'safe' && record.grade === 'loss') return '判断は妥当・相手が変化';
  if (!record.correct) return '最適逃し';
  return record.verdict === 'foresee' ? verdictLabels.foresee : '正解！';
}

export const percent = (rate: number | null): string => (rate === null ? '―' : `${Math.round(rate * 100)}%`);

export const failureReasonLabels: Record<MissReason, string> = {
  late: '遅い',
  wrongButton: 'ボタン違い',
  early: '早すぎ',
  paused: '一時停止',
};

export const taskCorrectInputLabels: Record<'jump' | 'rush' | 'whiff', string> = {
  jump: '正しくは ▼+強',
  rush: '正しくは 弱',
  whiff: '正しくは ◀→強',
};

export interface RivalActionLabel {
  ja: string;
  short: string;
  tone: 'danger' | 'guard' | 'whiff' | 'parry';
}

const rivalActionLabels: Record<string, RivalActionLabel> = {
  blocked: { ja: '相手：ガード！', short: 'ガード', tone: 'guard' },
  guarding: { ja: '相手：ガード！', short: 'ガード', tone: 'guard' },
  thrown: { ja: '相手：投げられた！', short: '投げられた', tone: 'whiff' },
  teched: { ja: '相手：投げ抜け！', short: '投げ抜け', tone: 'guard' },
  techWhiff: { ja: '相手：投げスカり！', short: '投げスカり', tone: 'whiff' },
  counterHit: { ja: '相手：最速暴れ！', short: '最速暴れ', tone: 'whiff' },
  gotHit: { ja: '相手：最速暴れ打撃！', short: '最速暴れ', tone: 'danger' },
  jabHit: { ja: '相手：最速暴れ！', short: '最速暴れ', tone: 'danger' },
  lateJab: { ja: '相手：ファジー暴れ！', short: 'ファジー暴れ', tone: 'whiff' },
  reversal: { ja: '相手：無敵暴れ！', short: '無敵暴れ', tone: 'danger' },
  reversalWhiff: { ja: '相手：無敵をガード！', short: '無敵ガード', tone: 'whiff' },
  jumpCaught: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', tone: 'whiff' },
  jumped: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', tone: 'danger' },
  jumpedAway: { ja: '相手：バックジャンプ！', short: 'バックジャンプ', tone: 'danger' },
  throwJumped: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', tone: 'danger' },
  parried: { ja: '相手：ジャストパリィ！', short: 'パリィ', tone: 'parry' },
  parryThrown: { ja: '相手：パリィ空振り！', short: 'パリィ', tone: 'whiff' },
  parryWhiff: { ja: '相手：パリィ空振り！', short: 'パリィ空振り', tone: 'parry' },
};

/** A delayed strike counters either fuzzy action, and the hit does not tell which. */
const delayedCounterHit: RivalActionLabel = { ja: '相手：ファジー行動！', short: 'ファジー行動', tone: 'whiff' };

/** What the opponent was seen doing; undefined for an outcome without a caption. */
export function rivalAction(option: OptionId | null, observation: string): RivalActionLabel | undefined {
  if (option === 'delayed' && observation === 'counterHit') return delayedCounterHit;
  return rivalActionLabels[observation];
}
