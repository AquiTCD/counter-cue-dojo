import type { Verdict } from '../core/judge';
import type { MissReason } from '../core/match';
import type { Grade } from '../core/types';

export const gradeMarks: Record<Grade, string> = { big: '◎', gain: '○', none: '△', loss: '×' };

export const verdictLabels: Record<Verdict, string> = {
  read: '読み切り！',
  safe: '安全な選択',
  probe: '仕掛け',
  repeat: '単調',
  lucky: 'たまたま',
  miss: '見落とし',
  timeout: '時間切れ',
};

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
  en: string;
  tone: 'danger' | 'guard' | 'whiff' | 'parry';
}

export const rivalActionLabels: Record<string, RivalActionLabel> = {
  blocked: { ja: '相手：ガード！', short: 'ガード', en: 'GUARD', tone: 'guard' },
  guarding: { ja: '相手：ガード！', short: 'ガード', en: 'GUARD', tone: 'guard' },
  thrown: { ja: '相手：ガード！', short: 'ガード', en: 'GUARD BROKEN', tone: 'whiff' },
  teched: { ja: '相手：投げ抜け！', short: '投げ抜け', en: 'TECH', tone: 'guard' },
  techWhiff: { ja: '相手：投げスカり！', short: '投げスカり', en: 'THROW WHIFF', tone: 'whiff' },
  counterHit: { ja: '相手：最速暴れ！', short: '最速暴れ', en: 'MASH COUNTERED', tone: 'whiff' },
  gotHit: { ja: '相手：最速暴れ打撃！', short: '最速暴れ', en: 'MASH HIT', tone: 'danger' },
  jabHit: { ja: '相手：最速暴れ！', short: '最速暴れ', en: 'MASH BLOCKED', tone: 'danger' },
  lateJab: { ja: '相手：遅らせ暴れ！', short: '遅らせ暴れ', en: 'DELAYED MASH', tone: 'whiff' },
  reversal: { ja: '相手：無敵暴れ！', short: '無敵暴れ', en: 'REVERSAL', tone: 'danger' },
  reversalWhiff: { ja: '相手：無敵をガード！', short: '無敵ガード', en: 'DP BLOCKED', tone: 'whiff' },
  jumpCaught: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', en: 'JUMP ESCAPE', tone: 'whiff' },
  jumped: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', en: 'JUMP ESCAPE', tone: 'danger' },
  jumpedAway: { ja: '相手：バックジャンプ！', short: 'バックジャンプ', en: 'JUMP AWAY', tone: 'danger' },
  throwJumped: { ja: '相手：ジャンプ逃げ！', short: 'ジャンプ逃げ', en: 'JUMP ESCAPE', tone: 'danger' },
  parried: { ja: '相手：ジャストパリィ！', short: 'パリィ', en: 'JUST PARRY', tone: 'parry' },
  parryThrown: { ja: '相手：パリィ空振り！', short: 'パリィ', en: 'PARRY BREAK', tone: 'whiff' },
  parryWhiff: { ja: '相手：パリィ空振り！', short: 'パリィ空振り', en: 'PARRY WHIFF', tone: 'parry' },
};
