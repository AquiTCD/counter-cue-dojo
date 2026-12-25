import type { Cell, Grade, OptionId, Pack } from '../core/types';

const c = (grade: Grade, observation: string): Cell => ({ grade, observation });

const row = (meaty: Cell, delayed: Cell, throwCell: Cell, shimmy: Cell): Record<OptionId, Cell> => ({
  meaty,
  delayed,
  throw: throwCell,
  shimmy,
});

export const sf6: Pack = {
  id: 'sf6-offense',
  version: 2,
  adaptations: [{ option: 'throw', from: ['guard', 'mash'], to: 'delayTech' }],
  options: [
    { id: 'meaty', label: '重ね打撃' },
    { id: 'delayed', label: '遅らせ打撃' },
    { id: 'throw', label: '投げ' },
    { id: 'shimmy', label: 'シミー', requiresEvidence: true },
  ],
  habits: [
    { id: 'guard', label: 'ガード' },
    { id: 'delayTech', label: '遅らせグラップ' },
    { id: 'mash', label: '最速暴れ' },
    { id: 'fuzzyMash', label: 'ファジー打撃' },
    { id: 'reversal', label: '無敵技' },
    { id: 'fastJump', label: '最速ジャンプ' },
    { id: 'fuzzyJump', label: 'ファジージャンプ' },
    { id: 'parry', label: 'パリィ' },
  ],
  slots: [
    { id: 'A', label: '起き攻め', kanji: '起', color: '#a92a19' },
    { id: 'B', label: 'ガードさせて有利', kanji: '守', color: '#1f4a7a' },
    { id: 'C', label: 'ヒットさせて有利', kanji: '当', color: '#2f6b3a' },
  ],
  matrix: {
    //            重ね打撃                  遅らせ打撃                    投げ                          シミー
    guard: row(c('none', 'blocked'), c('none', 'blocked'), c('gain', 'thrown'), c('none', 'guarding')),
    delayTech: row(c('none', 'blocked'), c('big', 'counterHit'), c('none', 'teched'), c('big', 'techWhiff')),
    mash: row(c('big', 'counterHit'), c('loss', 'gotHit'), c('gain', 'thrown'), c('loss', 'jabHit')),
    fuzzyMash: row(c('none', 'blocked'), c('big', 'counterHit'), c('gain', 'thrown'), c('none', 'lateJab')),
    reversal: row(c('loss', 'reversal'), c('loss', 'reversal'), c('loss', 'reversal'), c('big', 'reversalWhiff')),
    fastJump: row(c('gain', 'jumpCaught'), c('none', 'jumped'), c('loss', 'throwJumped'), c('none', 'jumpedAway')),
    fuzzyJump: row(c('none', 'blocked'), c('gain', 'jumpCaught'), c('loss', 'throwJumped'), c('none', 'jumpedAway')),
    parry: row(c('loss', 'parried'), c('none', 'parried'), c('big', 'parryThrown'), c('gain', 'parryWhiff')),
  },
  levels: [
    {
      id: 'intro',
      label: '入門',
      optionIds: ['meaty', 'throw', 'shimmy'],
      habitWeights: { guard: 28, delayTech: 28, mash: 29, reversal: 15 },
    },
    {
      id: 'middle',
      label: '中級',
      optionIds: ['meaty', 'delayed', 'throw', 'shimmy'],
      habitWeights: { guard: 22, delayTech: 22, mash: 23, fuzzyMash: 20, reversal: 13 },
    },
    {
      id: 'advanced',
      label: '上級',
      optionIds: ['meaty', 'delayed', 'throw', 'shimmy'],
      habitWeights: {
        guard: 14,
        delayTech: 14,
        mash: 14,
        fuzzyMash: 13,
        reversal: 9,
        fastJump: 12,
        fuzzyJump: 12,
        parry: 12,
      },
    },
    {
      id: 'expert',
      label: '達人',
      optionIds: ['meaty', 'delayed', 'throw', 'shimmy'],
      // Same 4 options as advanced, but the habit mix itself is the harder opponent: light on the
      // easy reads (guard/mash), heavy on the ones that punish a flat answer (parry/fuzzy*/reversal).
      habitWeights: {
        guard: 9,
        delayTech: 13,
        mash: 8,
        fuzzyMash: 16,
        reversal: 13,
        fastJump: 10,
        fuzzyJump: 15,
        parry: 16,
      },
    },
  ],
};

export const observationLabels: Record<string, string> = {
  blocked: 'ガードされた',
  guarding: '相手は固まっている',
  thrown: '投げが決まった',
  teched: '投げ抜けされた',
  techWhiff: '相手の投げ抜けがスカった',
  counterHit: '打撃がカウンターヒット',
  gotHit: '暴れに潰された',
  jabHit: '小技を刺された',
  lateJab: '遅れて小技を振ってきた',
  reversal: '無敵技を食らった',
  reversalWhiff: '無敵技がスカった',
  jumpCaught: '飛びを打撃で落とした',
  jumped: '飛ばれた',
  jumpedAway: '飛んで逃げられた',
  throwJumped: '投げを飛びでかわされた',
  parried: 'パリィされた',
  parryThrown: 'パリィを投げた',
  parryWhiff: 'パリィがスカった',
};
