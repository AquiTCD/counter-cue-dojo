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
  /** Probability of switching habit after being beaten once. */
  firstChance: number;
  /** Added for each further time the same habit is punished before it switches (capped, see `switchChance`). */
  chancePerRepeat: number;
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

/** Being beaten by an option can push the opponent into a habit that answers it. The first rule that holds counts. */
export interface Adaptation {
  option: OptionId;
  from: string[];
  /** Target habits by relative likelihood (filtered to habits present in the current level). */
  to: Record<string, number>;
  /** Targets for a set of habits that holds none of `to`, so the habit still has a way out. */
  otherwise?: Record<string, number>;
  /** The rule holds only on levels with this habit. */
  needs?: string;
  /** Further targets, only once the option has won this many times in a row. */
  worn?: { after: number; to: Record<string, number> };
  /** How a cheap defeat is put up with: factors on the level's switch chance. */
  reluctance?: {
    factor: number;
    /** A further factor while the player's last `within` choices in the slot include `option`. */
    wary: { option: OptionId; within: number; factor: number };
  };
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
