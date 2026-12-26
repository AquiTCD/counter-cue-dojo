import { useEffect, useRef, useState } from 'react';
import { cellOf } from '../core/judge';
import { Quiz } from '../core/quiz';
import type { OptionId } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { play, unlockAudio } from './audio';
import { observationFeedback, playScheduled, type HitStopTarget, type JuiceBurst } from './feedback';
import { Stage } from './pixi/FighterSprite';
import { quizStageView } from './pixi/stageView';
import { gradeMarks, rivalActionLabels } from './text';

const optionLabel = (id: OptionId) => sf6.options.find((o) => o.id === id)!.label;
const habitLabel = (id: string) => sf6.habits.find((h) => h.id === id)!.label;
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

export function QuizScreen({ levelId, onQuit }: { levelId: string; onQuit: () => void }) {
  const [quiz] = useState(() => new Quiz(sf6, levelId, Date.now() >>> 0));
  const [hint, setHint] = useState(false);
  const [reducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [, setVersion] = useState(0);
  const answeredAt = useRef(0);
  const clockRef = useRef(0);
  const traumaRef = useRef(0);
  const hitStopUntilRef = useRef(0);
  const hitStopFrozenNowRef = useRef<number | null>(null);
  const hitStopTargetRef = useRef<HitStopTarget>('foe');
  const issenAlphaRef = useRef(0);
  const flashRef = useRef<{ alpha: number; color: number }>({ alpha: 0, color: 0xffbe2e });

  const refresh = () => setVersion((v) => v + 1);
  const { slot, explanation, level } = quiz;

  const addJuice = (burst: JuiceBurst) => {
    if (reducedMotion) return;
    traumaRef.current = Math.min(1, traumaRef.current + burst.trauma);
    if (burst.stopMs > 0) {
      const target = clockRef.current + burst.stopMs;
      if (target >= hitStopUntilRef.current) {
        hitStopUntilRef.current = target;
        hitStopFrozenNowRef.current = clockRef.current;
        hitStopTargetRef.current = burst.stopTarget;
      }
    }
    if (burst.flashColor !== undefined && (burst.flashAlpha ?? 0) > flashRef.current.alpha) {
      flashRef.current = { alpha: burst.flashAlpha ?? 0, color: burst.flashColor };
    }
    if (burst.issen) {
      issenAlphaRef.current = 1;
    }
  };

  const demoProbe: OptionId = level.optionIds.includes('meaty') ? 'meaty' : level.optionIds[0]!;

  const runOpeningDemo = (withAudio: boolean) => {
    if (quiz.seen.length > 0 || quiz.explanation) return;
    const res = quiz.answer(demoProbe);
    answeredAt.current = clockRef.current;
    const fb = observationFeedback(res.observation, null);
    if (withAudio) playScheduled(fb.sounds);
    addJuice(fb.juice);
    refresh();
  };

  useEffect(() => {
    runOpeningDemo(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const start = last;
    const loop = (stamp: number) => {
      const delta = Math.min(stamp - last, 100);
      last = stamp;
      clockRef.current = stamp - start;
      traumaRef.current = Math.max(0, traumaRef.current - delta * 0.0024);
      flashRef.current.alpha = Math.max(0, flashRef.current.alpha - delta * 0.002);
      issenAlphaRef.current = Math.max(0, issenAlphaRef.current - delta * 0.0055);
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
    const fb = observationFeedback(res.observation, res.correct ? 'read' : 'miss', res.grade);
    playScheduled(fb.sounds);
    addJuice(fb.juice);
    refresh();
  };

  const next = () => {
    unlockAudio();
    play('uiConfirm');
    quiz.next();
    setHint(false);
    if (quiz.seen.length === 0 && !quiz.explanation) {
      runOpeningDemo(true);
    } else {
      refresh();
    }
  };

  const now = clockRef.current;
  const inHitStop = !reducedMotion && now < hitStopUntilRef.current && hitStopFrozenNowRef.current !== null;
  const visualNow = inHitStop ? hitStopFrozenNowRef.current! : now;
  const elapsed = explanation ? Math.max(0, visualNow - answeredAt.current) : 0;
  const view = quizStageView(
    slot.id,
    explanation ? explanation.observation : null,
    explanation ? explanation.correct : null,
    elapsed,
    visualNow,
  );
  const t2 = reducedMotion ? 0 : traumaRef.current * traumaRef.current;
  const shakeX = t2 * (Math.sin(now * 0.072) * 12 + Math.sin(now * 0.121) * 5);
  const shakeY = t2 * (Math.cos(now * 0.089) * 8 + Math.sin(now * 0.149) * 4);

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
          <button
            className="button"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              onQuit();
            }}
          >
            終わる
          </button>
        </div>

        <div className="quiz-stage">
          <Stage
            view={view}
            scale={1}
            now={reducedMotion ? 0 : visualNow}
            realNow={reducedMotion ? 0 : now}
            shakeX={shakeX}
            shakeY={shakeY}
            flashAlpha={reducedMotion ? 0 : flashRef.current.alpha}
            flashColor={flashRef.current.color}
            hitStopTarget={inHitStop ? hitStopTargetRef.current : null}
            issenAlpha={reducedMotion ? 0 : issenAlphaRef.current}
            stageWidth={764}
            stageHeight={196}
            floorY={174}
            fighterScale={0.78}
          />
          {explanation && (() => {
            const rival = rivalActionLabels[explanation.observation];
            if (!rival) return null;
            return (
              <div className={`quiz-rival-hero tone-${rival.tone}`} role="status">
                <span className="quiz-rival-tag">
                  {!explanation.informed
                    ? `まずは相手の反応を観察！（${optionLabel(demoProbe)}を出してみた）`
                    : explanation.correct
                      ? '正解！'
                      : '不正解'}
                </span>
                <span className="quiz-rival-ja">{rival.ja}</span>
                <span className="quiz-rival-en">{rival.en}</span>
              </div>
            );
          })()}
        </div>

        {!explanation ? (
          <div className="quiz-controls">
            <p className="quiz-note" role="status">
              {quiz.seen.length > 0
                ? `見た反応: ${quiz.seen.map((s) => `${optionLabel(s.option)} → ${observationLabels[s.observation]}`).join(' / ')}`
                : hint
                  ? 'この状況では、まだ何も見ていない'
                  : 'どれを選ぶ?'}
            </p>
            <div className="row">
              {level.optionIds.map((id) => (
                <button key={id} className="button" onClick={() => answer(id)}>
                  {optionLabel(id)}
                </button>
              ))}
              <button
                className={`button ${hint ? 'selected' : ''}`}
                aria-pressed={hint}
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  setHint(!hint);
                }}
              >
                ヒント
              </button>
            </div>
          </div>
        ) : (
          <div className="quiz-answer" role="status">
            {explanation.informed ? (
              <>
                <p>
                  <strong className={explanation.correct ? 'right' : 'wrong'}>
                    {explanation.correct ? '正解' : '不正解'}
                  </strong>{' '}
                  {gradeMarks[explanation.grade]} {observationLabels[explanation.observation]} ／ おすすめ:{' '}
                  {explanation.advised.map(optionLabel).join('・')}
                  {explanation.candidates.length > 1 && '（どれが相手でも損をしない）'}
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
              <p className="quiz-demo-note">この反応を覚えて、次の読み合いで対策を選ぼう</p>
            )}
            <button className="button primary" onClick={next}>
              {explanation.informed ? '次へ' : '次へ（読み合いへ）'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
