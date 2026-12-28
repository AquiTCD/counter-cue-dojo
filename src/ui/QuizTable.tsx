import { bestChoices, expectedValues, percents, type Mix, type Turn } from '../core/quiz';
import { cellOf } from '../core/judge';
import type { Level, OptionId, Pack } from '../core/types';
import { habitLabel, optionLabel, valueText } from './quizText';
import { gradeMarks } from './text';

/** My options against the opponent's habits, with what each is worth. A row is the button to take it. */
export function QuizTable({
  pack,
  level,
  mix,
  turn,
  onChoose,
}: {
  pack: Pack;
  level: Level;
  mix: Mix;
  turn: Turn | null;
  onChoose: (option: OptionId) => void;
}) {
  const shares = percents(mix);
  const habits = Object.keys(mix).filter((habit) => mix[habit]! > 0);
  const values = expectedValues(pack, level, mix);
  const best = bestChoices(pack, level, mix);
  // Even columns, except that a long name (10px a character) takes the room it needs.
  const widths = habits.map((habit) => `minmax(${habitLabel(pack, habit).length * 10 + 4}px, 1fr)`);
  const columns = { gridTemplateColumns: `96px ${widths.join(' ')} 60px` };

  return (
    <div className={turn ? 'quiz-table answered' : 'quiz-table'}>
      <div className="quiz-row quiz-row-head" style={columns}>
        <span>自分 ＼ 相手</span>
        {habits.map((habit) => (
          <span key={habit} className={turn?.habit === habit ? 'picked' : undefined}>
            {habitLabel(pack, habit)}
            <b>{shares[habit]}%</b>
          </span>
        ))}
        <span>得点の目安</span>
      </div>
      {level.optionIds.map((option) => (
        <button
          key={option}
          className={turn?.option === option ? 'quiz-row chosen' : 'quiz-row'}
          style={columns}
          disabled={turn !== null}
          onClick={() => onChoose(option)}
        >
          <span className="quiz-option">{optionLabel(pack, option)}</span>
          {habits.map((habit) => {
            const { grade } = cellOf(pack, habit, option);
            const taken = turn?.option === option && turn.habit === habit;
            return (
              <span key={habit} className={taken ? `quiz-cell ${grade} taken` : `quiz-cell ${grade}`}>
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
