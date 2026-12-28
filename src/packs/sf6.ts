import type { Adaptation, Cell, Grade, OptionId, Pack } from '../core/types';

const c = (grade: Grade, observation: string): Cell => ({ grade, observation });

const row = (meaty: Cell, delayed: Cell, throwCell: Cell, shimmy: Cell): Record<OptionId, Cell> => ({
  meaty,
  delayed,
  throw: throwCell,
  shimmy,
});

/**
 * Skilled opponents take a throw, as it ends cheap, and mostly keep guarding. The way out is a back jump,
 * which a throw cannot catch but a meaty strike can, so one shown lately holds them down. Teching is a last resort.
 */
const thrownWhenSkilled: Pick<Adaptation, 'needs' | 'worn' | 'reluctance'> = {
  needs: 'fastJump',
  worn: { after: 3, to: { delayTech: 1 } },
  reluctance: { factor: 0.55, wary: { option: 'meaty', within: 3, factor: 0.5 } },
};

export const sf6: Pack = {
  id: 'sf6-offense',
  version: 6,
  adaptations: [
    { option: 'throw', from: ['guard', 'mash', 'fuzzyMash', 'fuzzyJump'], to: { fastJump: 4 }, ...thrownWhenSkilled },
    { option: 'throw', from: ['parry'], to: { fastJump: 3, mash: 1 }, ...thrownWhenSkilled },
    { option: 'shimmy', from: ['delayTech', 'reversal', 'parry'], to: { guard: 2, fastJump: 1 }, needs: 'fastJump' },
    // Without a jump to get out with, a throw is teched and a shimmy is guarded or mashed.
    { option: 'throw', from: ['guard', 'mash', 'fuzzyMash', 'fuzzyJump'], to: { delayTech: 1 } },
    { option: 'throw', from: ['parry'], to: { delayTech: 1, mash: 1 } },
    { option: 'shimmy', from: ['delayTech', 'reversal', 'parry'], to: { guard: 1, mash: 1 } },
    { option: 'delayed', from: ['delayTech', 'fuzzyMash'], to: { mash: 1, reversal: 1, guard: 1 } },
    { option: 'delayed', from: ['fuzzyJump'], to: { guard: 1, parry: 1 } },
    { option: 'meaty', from: ['mash'], to: { guard: 1, reversal: 1, parry: 1 } },
    {
      option: 'meaty',
      from: ['fastJump'],
      to: { guard: 2, parry: 1 },
      // Custom practice can leave out both.
      otherwise: { delayTech: 1, fuzzyMash: 1, fuzzyJump: 1, reversal: 1 },
    },
  ],
  options: [
    { id: 'meaty', label: '重ね打撃' },
    { id: 'delayed', label: '遅らせ打撃' },
    { id: 'throw', label: '投げ' },
    { id: 'shimmy', label: 'シミー', requiresEvidence: true },
  ],
  habits: [
    { id: 'guard', label: 'ガード' },
    { id: 'delayTech', label: 'ファジー投げ抜け' },
    { id: 'mash', label: '最速暴れ' },
    { id: 'fuzzyMash', label: 'ファジー暴れ' },
    { id: 'reversal', label: '無敵暴れ' },
    { id: 'fastJump', label: '最速ジャンプ' },
    { id: 'fuzzyJump', label: 'ファジージャンプ' },
    { id: 'parry', label: 'パリィ' },
  ],
  slots: [
    { id: 'A', label: '起き攻め', kanji: '起', color: '#a92a19' },
    { id: 'B', label: 'ガードさせて有利', kanji: '守', color: '#1f4a7a' },
  ],
  matrix: {
    //            重ね打撃                  遅らせ打撃                    投げ                          シミー
    guard: row(c('none', 'blocked'), c('none', 'blocked'), c('gain', 'thrown'), c('none', 'guarding')),
    delayTech: row(c('none', 'blocked'), c('big', 'counterHit'), c('none', 'teched'), c('big', 'techWhiff')),
    mash: row(c('big', 'counterHit'), c('loss', 'gotHit'), c('gain', 'thrown'), c('loss', 'jabHit')),
    fuzzyMash: row(c('none', 'blocked'), c('big', 'counterHit'), c('gain', 'thrown'), c('none', 'lateJab')),
    reversal: row(c('loss', 'reversal'), c('loss', 'reversal'), c('loss', 'reversal'), c('big', 'reversalWhiff')),
    fastJump: row(c('gain', 'jumpCaught'), c('none', 'jumped'), c('loss', 'throwJumped'), c('none', 'jumpedAway')),
    fuzzyJump: row(c('none', 'blocked'), c('gain', 'jumpCaught'), c('gain', 'thrown'), c('none', 'jumpedAway')),
    parry: row(c('loss', 'parried'), c('none', 'parried'), c('big', 'parryThrown'), c('big', 'parryWhiff')),
  },
  levels: [
    {
      id: 'intro',
      label: '入門',
      optionIds: ['meaty', 'throw', 'shimmy'],
      habitWeights: { guard: 28, delayTech: 28, mash: 29, reversal: 15 },
      adaptProfile: { firstChance: 0.2, chancePerRepeat: 0.25 },
      assist: { showHistoryStrip: true, foeTextMode: 'immediate', coachMode: 'always' },
    },
    {
      id: 'middle',
      label: '中級',
      optionIds: ['meaty', 'delayed', 'throw', 'shimmy'],
      // Middle adds delayed strike and parry; jumps unlock at advanced.
      habitWeights: { guard: 18, delayTech: 19, mash: 19, fuzzyMash: 17, reversal: 12, parry: 15 },
      adaptProfile: { firstChance: 0.35, chancePerRepeat: 0.35 },
      assist: { showHistoryStrip: false, foeTextMode: 'immediate', coachMode: 'missOnly' },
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
      adaptProfile: { firstChance: 0.65, chancePerRepeat: 0.45 },
      assist: { showHistoryStrip: false, foeTextMode: 'delayed', coachMode: 'never' },
    },
    {
      id: 'expert',
      label: '達人',
      optionIds: ['meaty', 'delayed', 'throw', 'shimmy'],
      // Same 4 options as advanced, but harder habit weights, rapid adaptation, and tighter neutral limits.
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
      adaptProfile: { firstChance: 0.85, chancePerRepeat: 0.55 },
      taskLimitScale: 0.85,
      assist: { showHistoryStrip: false, foeTextMode: 'hidden', coachMode: 'never' },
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
  jabHit: '最速暴れをガードさせられた',
  lateJab: '遅れて小技を振ってきた',
  reversal: '無敵暴れを食らった',
  reversalWhiff: '無敵暴れをガードした',
  jumpCaught: '飛びを打撃で落とした',
  jumped: '飛ばれた',
  jumpedAway: '飛んで逃げられた',
  throwJumped: '投げを飛びでかわされた',
  parried: 'パリィされた',
  parryThrown: 'パリィを投げた',
  parryWhiff: 'パリィがスカった',
};
