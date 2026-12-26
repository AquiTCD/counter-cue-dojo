import type { Verdict } from '../core/judge';
import type { Grade } from '../core/types';

export const gradeMarks: Record<Grade, string> = { big: '◎', gain: '○', none: '△', loss: '✕' };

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

export const failureReasonLabels: Record<'late' | 'wrongButton' | 'early', string> = {
  late: '遅い',
  wrongButton: 'ボタン違い',
  early: '早すぎ',
};

export const taskCorrectInputLabels: Record<'jump' | 'rush' | 'whiff', string> = {
  jump: '正しくは ▼+強',
  rush: '正しくは 弱',
  whiff: '正しくは ◀→強',
};

export interface RivalActionLabel {
  ja: string;
  en: string;
  tone: 'danger' | 'guard' | 'whiff' | 'parry';
}

export const rivalActionLabels: Record<string, RivalActionLabel> = {
  blocked: { ja: 'ガード', en: 'GUARD', tone: 'guard' },
  guarding: { ja: 'ガード継続', en: 'GUARD', tone: 'guard' },
  thrown: { ja: 'ガード崩れ！', en: 'THROWN', tone: 'whiff' },
  teched: { ja: '投げ抜け！', en: 'TECH', tone: 'guard' },
  techWhiff: { ja: '投げスカり！', en: 'THROW WHIFF', tone: 'whiff' },
  counterHit: { ja: '暴れ潰し！', en: 'COUNTER', tone: 'whiff' },
  gotHit: { ja: '暴れ打撃！', en: 'MASH HIT', tone: 'danger' },
  jabHit: { ja: '暴れ打撃！', en: 'MASH HIT', tone: 'danger' },
  lateJab: { ja: '遅らせ暴れ', en: 'DELAYED MASH', tone: 'whiff' },
  reversal: { ja: '無敵暴れ！', en: 'REVERSAL', tone: 'danger' },
  reversalWhiff: { ja: '無敵スカり！', en: 'DP WHIFF', tone: 'whiff' },
  jumpCaught: { ja: 'ジャンプ逃げ！', en: 'JUMP ESCAPE', tone: 'whiff' },
  jumped: { ja: 'ジャンプ逃げ！', en: 'JUMP ESCAPE', tone: 'danger' },
  jumpedAway: { ja: 'バックジャンプ', en: 'JUMP AWAY', tone: 'danger' },
  throwJumped: { ja: 'ジャンプ逃げ！', en: 'JUMP ESCAPE', tone: 'danger' },
  parried: { ja: 'ジャストパリィ！', en: 'JUST PARRY', tone: 'parry' },
  parryThrown: { ja: 'パリィ空振り！', en: 'PARRY BREAK', tone: 'whiff' },
  parryWhiff: { ja: 'パリィ空振り！', en: 'PARRY WHIFF', tone: 'parry' },
};
