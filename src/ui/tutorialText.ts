import type { tutorialSteps, TutorialStep } from '../core/tutorial';
import type { Control } from '../input/gate';

type ActionStep = (typeof tutorialSteps)[number];

interface Lines {
  /** What to do. */
  task: string;
  /** Why, in one line. */
  why: string;
}

export const stepNames: Record<ActionStep, string> = {
  task: '返す',
  chase: '追う',
  probe: '見る',
  exploit: '刺す',
  shimmy: '読み替える',
  confirm: '確反',
};

export const stepLines: Record<ActionStep, Lines> = {
  task: { task: '飛んできた！【▼】を押したまま【強】', why: '飛びは斜め下の強で落とす。返せば攻めるチャンス。' },
  chase: { task: '落とした！【追】で追撃する', why: '課題を返した直後の追撃はゲージを使わず、起き攻めに持ち込める。' },
  probe: { task: '起き攻め。まず【打撃】を重ねて反応を見る', why: '相手の癖はまだ分からない。最初の一手で情報を集める。' },
  exploit: { task: 'さっきは固まった。今度は【投げ】で崩す', why: 'ガードには投げが通る。投げ抜けされても痛手はない。' },
  shimmy: { task: '次は抜けに来る。【◀ シミー】で下がる', why: '投げられた相手は投げ抜けを狙う。投げが来なければ空振りになる。' },
  confirm: { task: '投げがスカった！【強】で確反', why: '隙には一番大きい強。ここまで決めてシミーの得点になる。' },
};

/** Shown under the reaction, after the steps that stop to watch it. */
export const reviewLines: Partial<Record<ActionStep, string>> = {
  probe: '暴れずに固まった。損はしていない。この反応が次の根拠になる。',
  exploit: '根拠を使って勝てた。投げられた相手は、次は投げ抜けを狙ってくる。',
  confirm: '見る → 根拠で勝つ → 相手の次を読む。これが読み合いの回し方。',
};

const hints: Record<ActionStep, Partial<Record<Control, string>> & { other: string }> = {
  task: { heavy: '立ったままでは届かない。【▼】を押したまま【強】', other: '飛びには【▼】＋【強】。' },
  chase: { other: '追撃は【追】。ほかの攻撃では起き攻めにならない。' },
  probe: {
    back: 'シミーは投げ抜けを誘う手。まだ投げていないので、まず打撃。',
    throw: '投げは反応を見てから。まず打撃で様子を見る。',
    other: '最初は【打撃】で反応を集める。',
  },
  exploit: {
    light: '固まる相手に打撃はまた防がれる。崩すのは投げ。',
    back: 'まだ投げていないので、相手は抜けに来ない。先に投げ。',
    other: 'ガードを崩すのは【投げ】。',
  },
  shimmy: {
    throw: 'もう一度投げると抜けられる。投げるふりで下がる。',
    light: '打撃はガードされるだけ。抜けを空振りさせたい。',
    other: '抜けを誘うのは【◀ シミー】。',
  },
  confirm: { throw: 'スカりに投げは小さい。一番大きい【強】で。', other: '確反は【強】。時間制限はないので落ち着いて。' },
};

export const hintFor = (step: ActionStep, miss: Control): string => hints[step][miss] ?? hints[step].other;

/** Extra button classes per step. Execution steps light the input, as the intro match does; reads never do. */
export function padMarks(step: TutorialStep): Partial<Record<Control, string>> {
  switch (step) {
    case 'task':
      return { down: 'hint', heavy: 'hint' };
    case 'chase':
      return { offense: 'glow' };
    case 'probe':
    case 'exploit':
    case 'shimmy':
      return { up: 'dim', down: 'dim', forward: 'dim', heavy: 'dim', offense: 'dim' };
    case 'confirm':
      return { heavy: 'hint glow', throw: 'dim', up: 'dim', down: 'dim', back: 'dim', forward: 'dim', light: 'dim', offense: 'dim' };
    default:
      return {};
  }
}
