/** ◎ ○ △ × */
export type Grade = 'big' | 'gain' | 'none' | 'loss';

export type OptionId = 'meaty' | 'delayed' | 'throw' | 'shimmy';

export interface Cell {
  grade: Grade;
  /** What is visible on screen. Habits sharing a value cannot be told apart. */
  observation: string;
}

export interface Option {
  id: OptionId;
  label: string;
  /** Only rewarded once observations justify it against every candidate. */
  requiresEvidence?: boolean;
}

export interface Habit {
  id: string;
  label: string;
}

export interface Slot {
  id: string;
  label: string;
  kanji: string;
  color: string;
}

export interface AdaptProfile {
  /** Probability of switching habit after the 1st painful big punish. */
  bigFirstChance: number;
  /** Probability of switching habit after the 2nd+ painful big punish. */
  bigRepeatChance: number;
  /** Chance increment per consecutive streak (>1) for 'repeat' rules (capped at 0.85). */
  repeatChancePerStreak: number;
}

/** Difficulty-tiered UI scaffolding controlling cheat-sheets, foe action labels, and coaching. */
export interface AssistProfile {
  /** Show the previous observation log strip during `decide` / memory drill prompts. */
  showHistoryStrip: boolean;
  /** When to show the opponent's action text on resolution (`delayed` reveals after 500ms). */
  foeTextMode: 'immediate' | 'delayed' | 'hidden';
  /** When to display the optimal-counter coach line after a decision. */
  coachMode: 'always' | 'missOnly' | 'never';
}

export const defaultAssist: AssistProfile = {
  showHistoryStrip: true,
  foeTextMode: 'immediate',
  coachMode: 'always',
};

export function assistFor(level: Level): AssistProfile {
  return level.assist ?? defaultAssist;
}

export interface Level {
  id: string;
  label: string;
  optionIds: OptionId[];
  /** Relative likelihood of each habit. Swappable later for opponent personas. */
  habitWeights: Record<string, number>;
  adaptProfile: AdaptProfile;
  /** Multiplier applied to neutral task reaction limits (< 1 = tighter). */
  taskLimitScale?: number;
  /** Optional UI assist scaffolding; defaults to full assists for backwards compatibility. */
  assist?: AssistProfile;
}

/** Eating a big punish or seeing an option repeated can push the opponent into another habit. */
export interface Adaptation {
  option: OptionId;
  from: string[];
  /** Candidate target habits (filtered to habits present in the current level). */
  to: string[];
  /** 'big': triggered by eating a painful big punish/counter; 'repeat': triggered by repeated options. */
  trigger: 'big' | 'repeat';
}

export interface Pack {
  id: string;
  version: number;
  adaptations: Adaptation[];
  options: Option[];
  habits: Habit[];
  slots: Slot[];
  matrix: Record<string, Record<OptionId, Cell>>;
  levels: Level[];
}
