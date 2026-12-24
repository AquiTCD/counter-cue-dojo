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
