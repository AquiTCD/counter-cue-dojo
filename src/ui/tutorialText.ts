import type { tutorialSteps, TutorialStep } from '../core/tutorial';
import type { Control } from '../input/gate';

type ActionStep = (typeof tutorialSteps)[number];

interface Lines {
  /** What to do. */
  task: string;
  /** Why, in one line. */
  why: string;
}

export const partNames = ['① 起き上がりの読み合い', '② 返してダウンを取る', '③ 自分から仕掛ける'] as const;

export const stepNames: Record<ActionStep, string> = {
  probe: '見る',
  exploit: '刺す',
  again: 'もう一度',
  shimmy: '読み替える',
  confirm: '確反',
  task: '対空',
  chase: '追う',
  rush: 'ラッシュ止め',
  rushChase: '追う',
  whiff: '差し返し',
  whiffChase: '追う',
  poke: '弱を振る',
  pokeChase: 'ガードなら固める',
  heavy: '強を振る',
  heavyChase: 'ヒットなら倒す',
};

export const stepLines: Record<ActionStep, Lines> = {
  probe: { task: '相手がダウンした！起き上がりに【打撃】を重ねる', why: '相手の癖はまだ分からない。最初の一手で情報を集める。' },
  exploit: { task: 'さっきは防がれた。今度は【投げ】', why: '投げならガードに勝ち、抜けられても損はない。' },
  again: { task: 'もう一度【投げ】。相手の反応を見る', why: '通った手を重ねて、相手が変えてくるかを確かめる。' },
  shimmy: { task: '抜けに来ると分かった。【◀ シミー】で下がる', why: '投げで勝つと、抜けに変えてくることがある。上の級ほど早い。投げなければ抜けは空振り。' },
  confirm: { task: '投げがスカった！【強】で確反', why: '隙には一番大きい強。ここまで決めてシミーの得点になる。' },
  task: { task: '飛んできた！【▼】を押したまま【強】', why: '飛びは斜め下の強で落とす。' },
  chase: { task: '落とした！【追】が光ったら押す', why: '返した直後の【追】は追撃。相手をダウンさせて読み合いに持ち込む。' },
  rush: { task: '突っ込んできた！【弱】で止める', why: '突進は、出が早い弱で触って止める。' },
  rushChase: { task: '止めた！ここでも【追】', why: '突進を止めたあとも追撃できる。' },
  whiff: { task: '大振りをスカした！【◀】で下がって【強】', why: '空振りの隙には一番大きい強。これが差し返し。' },
  whiffChase: { task: '差し返した！これも【追】', why: '立ち回りで返せたら、いつでも追撃。' },
  poke: { task: '相手が様子見。自分から【弱】を当てに行く', why: '弱でも強でも、ヒットかガードかは振るまで分からない。' },
  pokeChase: { task: '防がれた！それでも【追】', why: '固めて有利を取る。自分からの追撃はゲージを1本使う。' },
  heavy: { task: '少し遠い。今度は【強】を当てに行く', why: '強は出が遅いぶん、弱より遠くに届く。' },
  heavyChase: { task: '当たった！【追】', why: 'ヒットしたら追撃でダウンを取る。' },
};

/** Shown under the reaction, after the steps that stop to watch it. */
export const reviewLines: Partial<Record<ActionStep, string>> = {
  probe: 'ガードかファジー投げ抜けのどちらか。暴れではなさそう。損はしていない。',
  exploit: '根拠を使って勝てた。これで相手はガードしていたと分かる。',
  again: '投げを嫌がって抜けに来た。痛手はないが、相手は変わった。',
  confirm: '見る → 根拠で勝つ → 相手の次を読む。変化を見る前に当てれば【先読み】で最高得点。',
  chase: 'ダウンした相手には、前半で練習した読み合いを仕掛けられる。',
  rush: '突進を止めた。本番でもここで【追】が光る。',
  rushChase: 'ダウン！ここからまた起き上がりの読み合い。',
  whiff: '差し返し成功。これも【追】につながる。',
  whiffChase: '対空・ラッシュ止め・差し返し。どれも【追】でダウンまで取れる。',
  poke: '今回はガード。弱がヒットすることもある。どちらでも【追】が光る。',
  pokeChase: '有利を取った！相手は固まっていて、ここでも読み合いを仕掛けられる。',
  heavy: '今回はヒット。強がガードされることもある。どちらでも【追】が光る。',
  heavyChase: '弱でも強でも、ヒットならダウン、ガードなら有利。届かないと空振りの隙。',
};

/** The headline for a success that has no opponent choice to name. */
export const reviewTitles: Partial<Record<ActionStep, string>> = {
  chase: '追撃成功！',
  rush: 'ラッシュ止め！',
  rushChase: '追撃成功！',
  whiff: '差し返し！',
  whiffChase: '追撃成功！',
  poke: '今回はガード！',
  pokeChase: '有利！',
  heavy: '今回はヒット！',
  heavyChase: 'ダウン！',
};

const earlyShimmy = '抜けに来る根拠がまだない。投げならガードに勝ち、抜けられても損はない。';
const punishOnly = '投げスカりの確反は【強】だけ。ほかのボタンは確反ミスになる（中級からのパリィ空振りは【投】）。';

const hints: Record<ActionStep, Partial<Record<Control, string>> & { other: string }> = {
  rush: { heavy: '強は出が遅く間に合わない。【弱】', other: '突進には【弱】。' },
  whiff: { heavy: '先に【◀】で下がってから【強】', other: '差し返しは【◀】→【強】。' },
  task: { heavy: '立ったままでは届かない。【▼】を押したまま【強】', other: '飛びには【▼】＋【強】。' },
  chase: { other: '追撃は【追】。ほかの攻撃では起き攻めにならない。' },
  rushChase: { other: '追撃は【追】。' },
  whiffChase: { other: '追撃は【追】。' },
  poke: { other: 'まずは出の早い【弱】。' },
  pokeChase: { other: '防がれても【追】。' },
  heavy: { light: '弱は届かない距離。【強】', other: 'ここは【強】。' },
  heavyChase: { other: '追撃は【追】。' },
  probe: {
    back: 'シミーはファジー投げ抜けを誘う手。まだ投げていないので、まず打撃。',
    throw: '投げは反応を見てから。まず打撃で様子を見る。',
    other: '最初は【打撃】で反応を集める。',
  },
  exploit: {
    light: '打撃はまた防がれそう。今度は投げ。',
    back: earlyShimmy,
    other: 'ガードを崩すのは【投げ】。',
  },
  again: {
    light: 'ここはもう一度【投げ】。同じ手への反応を見る。',
    back: earlyShimmy,
    other: 'もう一度【投げ】。',
  },
  shimmy: {
    throw: 'もう一度投げると抜けられる。投げるふりで下がる。',
    light: '打撃はガードされるだけ。抜けを空振りさせたい。',
    other: '抜けを誘うのは【◀ シミー】。',
  },
  confirm: { other: punishOnly },
};

export const hintFor = (step: ActionStep, miss: Control): string => hints[step][miss] ?? hints[step].other;

/** Extra button classes per step. Execution steps light the input, as the intro match does; reads never do. */
export function padMarks(step: TutorialStep): Partial<Record<Control, string>> {
  switch (step) {
    case 'rush':
    case 'poke':
      return { light: 'hint' };
    case 'heavy':
      return { heavy: 'hint' };
    case 'whiff':
      return { back: 'hint', heavy: 'hint' };
    case 'task':
      return { down: 'hint', heavy: 'hint' };
    case 'chase':
    case 'rushChase':
    case 'whiffChase':
    case 'pokeChase':
    case 'heavyChase':
      return { offense: 'glow' };
    case 'probe':
    case 'exploit':
    case 'again':
    case 'shimmy':
      return { up: 'dim', down: 'dim', forward: 'dim', heavy: 'dim', offense: 'dim' };
    case 'confirm':
      return { heavy: 'hint glow', throw: 'dim', up: 'dim', down: 'dim', back: 'dim', forward: 'dim', light: 'dim', offense: 'dim' };
    default:
      return {};
  }
}
