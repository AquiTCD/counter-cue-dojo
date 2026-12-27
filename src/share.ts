const siteUrl = 'https://counter-cue.solunita.net';

/** The one-line comment on a shared result, by read rate. Edit freely; one is picked at random. */
export const shareLines = {
  /** 80% and up */
  high: ['もう相手の手が見えてる。', '読み勝ち、気持ちいい！', 'この道場、卒業かも？'],
  /** 50-79% */
  middle: [
    '伸びしろ、まだ半分。',
    '半分は見えた。残り半分も見抜く。',
    '次の稽古で、もう一段いける。',
    'だんだん癖が見えてきた。',
    'あと一歩、読み切れそう。',
    '超えられる？',
  ],
  /** below 50% */
  low: ['伸びしろしかない。', '癖を見る目は、これから育つ。', '今日は観察の日。次は当てる。'],
};

export interface ShareResult {
  levelLabel: string;
  readRate: number | null;
  voided: boolean;
  official: boolean;
}

export interface Share {
  text: string;
  url: string;
}

/** The X post for a finished match, or null when there is nothing worth posting. */
export function buildShare(result: ShareResult, rng: () => number): Share | null {
  if (result.voided || result.readRate === null) return null;
  const percent = Math.round(result.readRate * 100);
  const lines = shareLines[percent >= 80 ? 'high' : percent >= 50 ? 'middle' : 'low'];
  const text = [
    '格ゲーの読み合いを鍛える カンキュー道場',
    `${result.levelLabel}稽古の結果${result.official ? '' : '（参考記録）'}`,
    `読み率${percent}%`,
    lines[Math.floor(rng() * lines.length)],
    '',
    siteUrl,
    '#カンキュー道場 #COUNTER_CUE_DOJO',
  ].join('\n');
  return { text, url: `https://x.com/intent/tweet?text=${encodeURIComponent(text)}` };
}
