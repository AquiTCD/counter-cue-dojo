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

export interface Pack {
  id: string;
  version: number;
  options: Option[];
  habits: Habit[];
  slots: Slot[];
  matrix: Record<string, Record<OptionId, Cell>>;
  levels: Level[];
}
