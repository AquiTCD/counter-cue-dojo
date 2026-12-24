/** ◎ ○ △ ✕ */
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

export interface Level {
  id: string;
  label: string;
  optionIds: OptionId[];
  /** Relative likelihood of each habit. Swappable later for opponent personas. */
  habitWeights: Record<string, number>;
}

/** Repeating `option` in one slot can push the opponent into another habit. */
export interface Adaptation {
  option: OptionId;
  from: string[];
  to: string;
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
