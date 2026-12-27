import { useEffect, useRef, useState } from 'react';
import { cellOf, commonBest } from '../core/judge';
import { Quiz, setSize } from '../core/quiz';
import type { OptionId } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { play, unlockAudio } from './audio';
import { observationFeedback, playScheduled, type HitStopTarget, type JuiceBurst } from './feedback';
import { Stage } from './pixi/FighterSprite';
import { quizStageView } from './pixi/stageView';
import { gradeMarks, rivalActionLabels } from './text';

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

const optionLabel = (id: OptionId) => sf6.options.find((o) => o.id === id)!.label;
const habitLabel = (id: string) => sf6.habits.find((h) => h.id === id)!.label;
const slotKanji = (id: string) => sf6.slots.find((s) => s.id === id)!.kanji;
const seenText = (seen: Quiz['seen']) =>
  `見た反応: ${seen.map((s) => `${optionLabel(s.option)} → ${observationLabels[s.observation]}`).join(' / ')}`;

export function QuizScreen({
  levelId,
  onGoDrill,
  onQuit,
}: {
  levelId: string;
  onGoDrill?: () => void;
  onQuit: () => void;
}) {
  const [tab, setTab] = useState<'guide' | 'quiz'>('guide');
  const [guideStep, setGuideStep] = useState(0);
  const newQuiz = () => new Quiz(sf6, levelId, Date.now() >>> 0);
  const [quiz, setQuiz] = useState(newQuiz);
  const [showSummary, setShowSummary] = useState(false);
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

  const runOpeningDemo = (target: Quiz, withAudio: boolean) => {
    if (target.seen.length > 0 || target.explanation) return;
    const res = target.answer(demoProbe, { scouted: true });
    answeredAt.current = clockRef.current;
    const fb = observationFeedback(res.observation, null);
    if (withAudio) playScheduled(fb.sounds);
    addJuice(fb.juice);
    refresh();
  };

  useEffect(() => {
    runOpeningDemo(quiz, false);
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
    setHint(false);
    if (quiz.done) {
      setShowSummary(true);
      return;
    }
    quiz.next();
    if (quiz.seen.length === 0 && !quiz.explanation) {
      runOpeningDemo(quiz, true);
    } else {
      refresh();
    }
  };

  const restart = () => {
    unlockAudio();
    play('uiConfirm');
    const fresh = newQuiz();
    setQuiz(fresh);
    setShowSummary(false);
    setHint(false);
    runOpeningDemo(fresh, true);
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

  const isGuardSlot = slot.id === 'B';
  const stanceBanner = isGuardSlot
    ? '【ガード有利】相手立ちガード中 — 密着から攻め続ける場面'
    : '【起き攻め】相手ダウン中 — 起き上がりに択をかける場面';

  const guideSteps = [
    {
      title: '1. 2つの有利状況を見分けよう',
      body: (
        <div className="tutorial-grid cols-2">
          <div className="tutorial-box slot-a">
            <div className="tutorial-box-head">
              <span className="seal small" style={{ background: '#a92a19' }}>
                起
              </span>
              <strong>起き攻め（相手ダウン中）</strong>
            </div>
            <p>対空やコンボ足払い締めから入る有利状況。足元の赤いリングが目印！</p>
          </div>
          <div className="tutorial-box slot-b">
            <div className="tutorial-box-head">
              <span className="seal small" style={{ background: '#1f4a7a' }}>
                守
              </span>
              <strong>ガード有利（相手立ちガード中）</strong>
            </div>
            <p>ガードさせた連携からそのまま攻め続ける状況。青い盾エフェクトが目印！</p>
          </div>
        </div>
      ),
    },
    {
      title: '2. 読み合いの4択（ボタン配置）',
      body: (
        <div className="tutorial-grid cols-2">
          <div className="tutorial-box">
            <strong>
              <kbd className="keycap light">弱</kbd> 重ね打撃
            </strong>
            <p>最速暴れを潰す。迷っても誤爆しない専用ボタン！</p>
          </div>
          <div className="tutorial-box">
            <strong>
              <kbd className="keycap heavy">強</kbd> 遅らせ打撃（中級〜）
            </strong>
            <p>投げ抜け・遅らせ暴れを狩る。</p>
          </div>
          <div className="tutorial-box">
            <strong>
              <kbd className="keycap throw">投</kbd> 投げ
            </strong>
            <p>ガード・パリィを崩す。パリィ相手にはパニッシュ！</p>
          </div>
          <div className="tutorial-box">
            <strong>
              <kbd className="keycap">◀</kbd> シミー → 確反
            </strong>
            <p>投げ抜け・無敵暴れ・パリィ空振りを誘って <kbd className="keycap heavy">強</kbd>/<kbd className="keycap throw">投</kbd> で大ダメージ！</p>
          </div>
        </div>
      ),
    },
    {
      title: '3. 見て → 覚えて → 刺す',
      body: (
        <div className="tutorial-grid cols-3">
          <div className="tutorial-box">
            <strong>① 事前偵察</strong>
            <p>1戦目の最初に、相手が重ね打撃へどう反応するかを必ず確認。</p>
          </div>
          <div className="tutorial-box">
            <strong>② 記憶で択る</strong>
            <p>起き攻め（起）とガード有利（守）それぞれの癖を頭に残して対策を選択。</p>
          </div>
          <div className="tutorial-box">
            <strong>③ 変化を読む</strong>
            <p>同じ手が通ると相手は受け方を変えてくる。違和感が出たら即スイッチ！</p>
          </div>
        </div>
      ),
    },
    {
      title: '4. おすすめの上達ルート',
      body: (
        <div className="tutorial-grid cols-3">
          <div className="tutorial-box">
            <strong>STEP 1：座学クイズ</strong>
            <p>反応から「何が相手か」を時間無制限で落ち着いて確認。</p>
          </div>
          <div className="tutorial-box">
            <strong>STEP 2：打ち込みドリル</strong>
            <p>好きな手癖セットを選んで、本番パッドで即答する反射を体に染み込ませる。</p>
          </div>
          <div className="tutorial-box">
            <strong>STEP 3：稽古（実戦）</strong>
            <p>差し合い＋記憶＋適応を通して90秒の読み合いスコアに挑戦！</p>
          </div>
        </div>
      ),
    },
  ];

  const currentGuide = guideSteps[guideStep]!;

  return (
    <div className="screen arena-backdrop quiz">
      <div className="arcade-panel quiz-panel">
        <div className="quiz-head">
          <div className="quiz-mode-tabs" role="tablist" aria-label="チュートリアル切替">
            <button
              role="tab"
              aria-selected={tab === 'guide'}
              className={tab === 'guide' ? 'drill-tab active' : 'drill-tab'}
              onClick={() => {
                unlockAudio();
                play('uiClick');
                setTab('guide');
              }}
            >
              基本ガイド
            </button>
            <button
              role="tab"
              aria-selected={tab === 'quiz'}
              className={tab === 'quiz' ? 'drill-tab active' : 'drill-tab'}
              onClick={() => {
                unlockAudio();
                play('uiClick');
                setTab('quiz');
              }}
            >
              座学クイズ
            </button>
          </div>
          {tab === 'quiz' && showSummary ? (
            <span className="quiz-score">結果</span>
          ) : tab === 'quiz' ? (
            <>
              <span className="seal small" style={{ background: slot.color }}>
                {slot.kanji}
              </span>
              <strong>{slot.label}</strong>
              <span className="quiz-score">
                正解 <strong>{quiz.correct}</strong> / {quiz.answered}（全{setSize}回）
              </span>
            </>
          ) : (
            <span className="quiz-score">
              STEP <strong>{guideStep + 1}</strong> / {guideSteps.length}
            </span>
          )}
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

        {tab === 'guide' ? (
          <div className="tutorial-card">
            <h3 className="tutorial-title">{currentGuide.title}</h3>
            {currentGuide.body}
            <div className="tutorial-foot row">
              <button
                className="button"
                disabled={guideStep === 0}
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  setGuideStep((s) => Math.max(0, s - 1));
                }}
              >
                前へ
              </button>
              {guideStep < guideSteps.length - 1 ? (
                <button
                  className="button primary"
                  onClick={() => {
                    unlockAudio();
                    play('uiConfirm');
                    setGuideStep((s) => Math.min(guideSteps.length - 1, s + 1));
                  }}
                >
                  次へ
                </button>
              ) : (
                <>
                  <button
                    className="button"
                    onClick={() => {
                      unlockAudio();
                      play('uiConfirm');
                      setTab('quiz');
                    }}
                  >
                    座学クイズへ
                  </button>
                  {onGoDrill && (
                    <button
                      className="button primary"
                      onClick={() => {
                        unlockAudio();
                        play('uiConfirm');
                        onGoDrill();
                      }}
                    >
                      打ち込みドリルへ
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : showSummary ? (
          <div className="quiz-summary">
            <p className="quiz-summary-score">
              {setSize}回中 <strong>{quiz.correct}</strong> 回正解
            </p>
            <ol className="quiz-summary-list">
              {quiz.log.map((entry, i) => (
                <li key={i}>
                  <strong className={entry.correct ? 'right' : 'wrong'}>{entry.correct ? '正解' : '不正解'}</strong>{' '}
                  {slotKanji(entry.slotId)}・相手は{habitLabel(entry.habitId)}／{optionLabel(entry.option)}
                  {!entry.correct && `（おすすめ: ${entry.advised.map(optionLabel).join('・')}）`}
                </li>
              ))}
            </ol>
            <button className="button primary" onClick={restart}>
              もう一度
            </button>
          </div>
        ) : (
          <>
            <div className={`quiz-stance-banner ${isGuardSlot ? 'slot-b' : 'slot-a'}`} role="note">
              {stanceBanner}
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
                ? seenText(quiz.seen)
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
                <p>{seenText(explanation.seen)}</p>
                <p>残る癖: {explanation.candidates.map(habitLabel).join('・')}</p>
                <p>
                  おすすめ: {explanation.advised.map(optionLabel).join('・')}{' '}
                  <span className="quiz-reason">
                    {explanation.candidates
                      .map(
                        (habit) =>
                          `${habitLabel(habit)}なら ${explanation.advised
                            .map((o) => `${optionLabel(o)}${gradeMarks[cellOf(sf6, habit, o).grade]}`)
                            .join('・')}`,
                      )
                      .join(' / ')}
                  </span>
                </p>
              </>
            ) : (
              <p className="quiz-demo-note">この反応を覚えて、次の読み合いで対策を選ぼう</p>
            )}
            <div className="quiz-answer-foot">
              {explanation.informed && (
                <p>
                  <strong className={explanation.correct ? 'right' : 'wrong'}>
                    {explanation.correct ? '正解' : '不正解'}
                  </strong>{' '}
                  {gradeMarks[explanation.grade]} {observationLabels[explanation.observation]}
                  {!explanation.correct &&
                    explanation.seen.some((s) => s.option === explanation.option) &&
                    commonBest(sf6, level, explanation.candidates).length === 0 &&
                    '（同じ手では、もう見分けられない）'}
                  {explanation.solved && (
                    <span className="quiz-solved">
                      {' '}
                      相手の癖を読み切った！{quiz.done ? '' : '次は別の相手'}
                    </span>
                  )}
                </p>
              )}
              <button className="button primary" onClick={next}>
                {quiz.done
                  ? '結果を見る'
                  : explanation.solved
                    ? '次の相手へ'
                    : explanation.informed
                      ? '次へ'
                      : '次へ（読み合いへ）'}
              </button>
            </div>
          </div>
        )}
          </>
        )}
      </div>
    </div>
  );
}
