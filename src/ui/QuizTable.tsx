import { bestChoices, expectedValues, percents, type Mix } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Level, OptionId, Pack } from '../core/types';
import { habitLabel, moved, optionLabel, valueText, type Cause } from './quizText';
import { gradeMarks } from './text';

/** My options against the opponent's habits, with what each is worth. A row is the button for its breakdown. */
export function QuizTable({
  pack,
  level,
  mix,
  cause,
  selected,
  onSelect,
}: {
  pack: Pack;
  level: Level;
  mix: Mix;
  cause: Cause | null;
  selected: OptionId;
  onSelect: (option: OptionId) => void;
}) {
  const shares = percents(mix);
  const previous = cause && percents(cause.before);
  // A habit that just dropped to nothing stays, so the change can be read off the heading.
  const habits = Object.keys(mix).filter((habit) => mix[habit]! > 0 || (previous?.[habit] ?? 0) > 0);
  const values = expectedValues(pack, level, mix);
  const best = bestChoices(pack, level, mix);
  // Even columns, except that a long name (10px a character) takes the room it needs.
  const widths = habits.map((habit) => `minmax(${habitLabel(pack, habit).length * 10 + 4}px, 1fr)`);
  const columns = { gridTemplateColumns: `96px ${widths.join(' ')} 60px` };
  const gone = (habit: string) => (shares[habit] === 0 ? ' gone' : '');

  return (
    <div className="quiz-table">
      <div className="quiz-row quiz-row-head" style={columns}>
        <span>自分 ＼ 相手</span>
        {habits.map((habit) => (
          <span key={habit} className={gone(habit).trim() || undefined}>
            {habitLabel(pack, habit)}
            <b>
              {previous && moved(cause.before, mix, habit) && <small>{previous[habit]}→</small>}
              {shares[habit]}%
            </b>
          </span>
        ))}
        <span>期待値</span>
      </div>
      {level.optionIds.map((option) => (
        <button
          key={option}
          className={selected === option ? 'quiz-row chosen' : 'quiz-row'}
          style={columns}
          aria-pressed={selected === option}
          onClick={() => onSelect(option)}
        >
          <span className="quiz-option">{optionLabel(pack, option)}</span>
          {habits.map((habit) => {
            const { grade } = cellOf(pack, habit, option);
            return (
              <span key={habit} className={`quiz-cell ${grade}${gone(habit)}`}>
                {gradeMarks[grade]}
              </span>
            );
          })}
          <span className={best.includes(option) ? 'quiz-value best' : 'quiz-value'}>
            {best.includes(option) && '★'}
            {valueText(values[option]!)}
          </span>
        </button>
      ))}
    </div>
  );
}
