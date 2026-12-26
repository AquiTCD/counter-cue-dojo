import { useEffect, useRef, useState } from 'react';
import { cellOf } from '../core/judge';
import { Quiz } from '../core/quiz';
import type { OptionId } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { play, unlockAudio } from './audio';
import { Stage } from './pixi/FighterSprite';
import { quizStageView } from './pixi/stageView';
import { gradeMarks } from './text';

const optionLabel = (id: OptionId) => sf6.options.find((o) => o.id === id)!.label;
const habitLabel = (id: string) => sf6.habits.find((h) => h.id === id)!.label;

export function QuizScreen({ levelId, onQuit }: { levelId: string; onQuit: () => void }) {
  const [quiz] = useState(() => new Quiz(sf6, levelId, Date.now() >>> 0));
  const [hint, setHint] = useState(false);
  const [, setVersion] = useState(0);
  const answeredAt = useRef(0);
  const clockRef = useRef(0);
  const refresh = () => setVersion((v) => v + 1);
  const { slot, explanation, level } = quiz;

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const loop = (stamp: number) => {
      clockRef.current = stamp - start;
      setVersion((v) => v + 1);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  const answer = (option: OptionId) => {
    unlockAudio();
    const res = quiz.answer(option);
    answeredAt.current = clockRef.current;
    play(res.correct ? 'hit' : 'bad');
    refresh();
  };

  const next = () => {
    quiz.next();
    setHint(false);
    refresh();
  };

  const elapsed = explanation ? Math.max(0, clockRef.current - answeredAt.current) : 0;
  const view = quizStageView(
    slot.id,
    explanation ? explanation.observation : null,
    explanation ? explanation.correct : null,
    elapsed,
    clockRef.current,
  );

  return (
    <div className="screen arena-backdrop quiz">
      <div className="arcade-panel quiz-panel">
        <div className="quiz-head">
          <span className="seal small" style={{ background: slot.color }}>
            {slot.kanji}
          </span>
          <strong>{slot.label}</strong>
          <span className="quiz-score">
            正解 <strong>{quiz.correct}</strong> / {quiz.answered}
          </span>
          <button className="button" onClick={onQuit}>
            終わる
          </button>
        </div>

        <div className="quiz-stage">
          <Stage
            view={view}
            scale={1}
            now={clockRef.current}
            stageWidth={764}
            stageHeight={196}
            floorY={174}
            fighterScale={0.78}
          />
        </div>

        {!explanation ? (
          <div className="quiz-controls">
            <p className="quiz-note" role="status">
              {hint
                ? quiz.seen.length === 0
                  ? 'この状況では、まだ何も見ていない'
                  : `見た反応: ${quiz.seen.map((s) => `${optionLabel(s.option)} → ${observationLabels[s.observation]}`).join(' / ')}`
                : 'どれを選ぶ?'}
            </p>
            <div className="row">
              {level.optionIds.map((id) => (
                <button key={id} className="button" onClick={() => answer(id)}>
                  {optionLabel(id)}
                </button>
              ))}
              <button className={`button ${hint ? 'selected' : ''}`} aria-pressed={hint} onClick={() => setHint(!hint)}>
                ヒント
              </button>
            </div>
          </div>
        ) : (
          <div className="quiz-answer" role="status">
            <p>
              <strong className={explanation.correct ? 'right' : 'wrong'}>
                {!explanation.informed ? 'まず様子を見る' : explanation.correct ? '正解' : '不正解'}
              </strong>{' '}
              {gradeMarks[explanation.grade]} {observationLabels[explanation.observation]}
            </p>
            {explanation.informed ? (
              <>
                <p>
                  おすすめ: {explanation.advised.map(optionLabel).join('・')}
                  {explanation.candidates.length > 1 && '(残る候補のどれが相手でも損をしない)'}
                </p>
                <p className="quiz-reason">
                  {explanation.candidates
                    .map(
                      (habit) =>
                        `${habitLabel(habit)}なら ${explanation.advised
                          .map((o) => `${optionLabel(o)}${gradeMarks[cellOf(sf6, habit, o).grade]}`)
                          .join('・')}`,
                    )
                    .join(' / ')}
                </p>
              </>
            ) : (
              <p>この状況の反応をまだ見ていないので、どれを選んでもよい</p>
            )}
            <button className="button primary" onClick={next}>
              次へ
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
