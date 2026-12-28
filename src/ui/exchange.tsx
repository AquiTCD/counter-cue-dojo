import type { Observed } from '../core/judge';
import type { OptionId, Slot } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { rivalAction } from './text';

export const optionLabel = (id: OptionId): string => sf6.options.find((o) => o.id === id)?.label ?? id;
export const habitLabel = (id: string): string => sf6.habits.find((h) => h.id === id)?.label ?? id;

interface ScoutRowsProps {
  slots: readonly Slot[];
  /** What the briefing says about each slot, by slot id. */
  scout: Readonly<Record<string, Observed>>;
}

/** The foe's habit in each slot, for the briefing. */
export function ScoutRows({ slots, scout }: ScoutRowsProps) {
  return (
    <div className="scout-rows">
      {slots.map((s) => {
        const habit = scout[s.id]?.habit;
        return (
          <div key={s.id} className="scout-row">
            <span className="seal small scout-seal" style={{ background: s.color }}>
              {s.kanji}
            </span>
            <span className="scout-slot">{s.label}</span>
            <strong className="scout-habit">{habit && habitLabel(habit)}</strong>
          </div>
        );
      })}
    </div>
  );
}

/** What was last learned about this slot. */
export function LearningStrip({ last, className = '' }: { last: Observed | undefined; className?: string }) {
  return (
    <div className={`learning-strip ${className}`.trim()} role="status">
      {!last ? (
        <span>初見：まずは反応を見よう</span>
      ) : last.habit ? (
        // Still only what the briefing said: nothing has been tried yet.
        <span>相手の癖：{habitLabel(last.habit)}</span>
      ) : (
        <span>
          前回：{optionLabel(last.option)} → {rivalAction(last.option, last.observation)?.short ?? observationLabels[last.observation]}
        </span>
      )}
    </div>
  );
}

interface MatchupCardProps {
  option: OptionId | null;
  observation: string | null;
  /** Stands in for the foe's action while the player should read it off the motion. */
  mask?: string;
}

/** Your choice against the foe's action. */
export function MatchupCard({ option, observation, mask }: MatchupCardProps) {
  const rival = observation === null ? undefined : rivalAction(option, observation);
  const foeAction = rival?.short ?? (observation === null ? '―' : observationLabels[observation]);
  return (
    <div className="matchup-card">
      <div className="matchup-side me">
        <span className="matchup-eyebrow">己</span>
        <strong className="matchup-move">{option ? optionLabel(option) : '時間切れ'}</strong>
      </div>
      <span className="matchup-x" aria-hidden="true">
        ×
      </span>
      <div className={`matchup-side foe tone-${rival?.tone ?? 'guard'}`}>
        <span className="matchup-eyebrow">敵</span>
        <strong className={mask === undefined ? 'matchup-move' : 'matchup-move masked'}>{mask ?? foeAction}</strong>
      </div>
    </div>
  );
}
