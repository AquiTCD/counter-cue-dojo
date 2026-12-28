import { Fragment, useState } from 'react';
import { percents, Quiz, type Mix } from '../core/quiz';
import type { OptionId } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { uiSound, unlockAudio } from './audio';
import { observationFeedback, playScheduled } from './feedback';
import { QuizTable } from './QuizTable';
import { comparison, habitLabel, nextText, reasonSteps, type Comparison } from './quizText';
import { gradeMarks } from './text';

/** The table and what it says about the last choice. */
export function QuizLesson({
  quiz,
  onChoose,
  onNext,
}: {
  quiz: Quiz;
  onChoose: (option: OptionId) => void;
  onNext: () => void;
}) {
  const { level, mix, turn } = quiz;
  return (
    <div className="quiz-learn">
      {/* Once answered, the room goes to the comparison; the reason for these odds has been read. */}
      {!turn && (
        <ol className="quiz-why">
          {reasonSteps(sf6, quiz.cause).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      )}
      <QuizTable pack={sf6} level={level} mix={mix} turn={turn} onChoose={onChoose} />
      {turn ? (
        <div className="quiz-feedback">
          <div className="quiz-answer" role="status">
            <p className="quiz-line">
              <em>今回</em>
              <span className="quiz-wide">
                <strong className={turn.grade}>{gradeMarks[turn.grade]}</strong> {observationLabels[turn.observation]}
                （相手は{habitLabel(sf6, turn.habit)}）
              </span>
            </p>
            {comparison(sf6, level, turn).map((row) => (
              <CompareRow key={row.label} row={row} />
            ))}
            <p className="quiz-line">
              <em>相手の次</em>
              <span className="quiz-wide">
                {/* After a △ the table above already shows these odds. */}
                {turn.grade !== 'none' && <NextMix mix={turn.after} />}
                <span className="quiz-chunk">{nextText(sf6, turn)}</span>
              </span>
            </p>
          </div>
          <button className="button primary" onClick={onNext}>
            次へ
          </button>
        </div>
      ) : (
        <p className="quiz-legend">
          ◎大きく勝つ(2点) ○勝つ(1点) △五分(0点) ×負ける(-1点)
          <br />
          ★＝いまの割合で、平均点がいちばん高い手　ファジー＝少し遅らせる守り（ファジー投げ抜けは通称「遅らせグラップ」）
        </p>
      )}
    </div>
  );
}

function CompareRow({ row }: { row: Comparison }) {
  const wins = row.groups.filter((group) => group.mark !== gradeMarks.loss);
  const losses = row.groups.filter((group) => group.mark === gradeMarks.loss);
  const group = ({ mark, names, share }: Comparison['groups'][number]) => (
    <span key={mark} className="quiz-group">
      <b className={mark === gradeMarks.big ? 'big' : mark === gradeMarks.gain ? 'gain' : 'loss'}>{mark}</b>{' '}
      {names.map((name, i) => (
        // A long row breaks between habits, never inside a name.
        <Fragment key={name}>
          <span className="quiz-chunk">{i < names.length - 1 ? `${name}・` : `${name} ${share}%`}</span>
          <wbr />
        </Fragment>
      ))}
    </span>
  );

  return (
    <p className={row.best ? 'quiz-line best' : 'quiz-line'}>
      <em>{row.label}</em>
      <span className="quiz-pick">
        <span className="quiz-chunk">{row.option}</span>
        <span className="quiz-pick-value">
          {row.best && '★'}
          {row.value}
        </span>
      </span>
      <span className="quiz-groups">
        {wins.map(group)}
        {row.noWin && <span className="quiz-group">勝てる癖なし</span>}
        {losses.map(group)}
        {row.tie && <span className="quiz-group quiz-chunk">{row.tie}</span>}
      </span>
    </p>
  );
}

function NextMix({ mix }: { mix: Mix }) {
  const shares = percents(mix);
  // Only the likeliest few, so eight habits do not push the panel over.
  const top = Object.keys(mix)
    .filter((habit) => mix[habit]! > 0)
    .sort((x, y) => mix[y]! - mix[x]!)
    .slice(0, 3);
  const rest = 100 - top.reduce((sum, habit) => sum + shares[habit]!, 0);
  return (
    <span className="quiz-next-mix">
      {top.map((habit) => (
          <span key={habit}>
            {habitLabel(sf6, habit)} <b>{shares[habit]}%</b>
          </span>
      ))}
      {rest > 0 && <span>他 {rest}%</span>}
    </span>
  );
}

const freshQuiz = (levelId: string) => new Quiz(sf6, levelId, Date.now() >>> 0);

/** Opens at the match's level; switching it here is only for the quiz. */
export function QuizScreen({
  levelId,
  onGoDrill,
  onTutorial,
  onQuit,
}: {
  levelId: string;
  onGoDrill?: () => void;
  onTutorial: () => void;
  onQuit: () => void;
}) {
  const [tab, setTab] = useState<'guide' | 'quiz'>('guide');
  const [quiz, setQuiz] = useState(() => freshQuiz(levelId));
  const [, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  const slot = sf6.slots[0]!;

  const choose = (option: OptionId) => {
    unlockAudio();
    const { observation, grade } = quiz.choose(option);
    const read = grade === 'gain' || grade === 'big';
    playScheduled(observationFeedback(observation, read ? 'read' : 'miss', grade).sounds);
    refresh();
  };

  const next = () => {
    uiSound('uiConfirm');
    quiz.next();
    refresh();
  };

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
                uiSound('uiClick');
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
                uiSound('uiClick');
                setTab('quiz');
              }}
            >
              座学クイズ
            </button>
          </div>
          {tab === 'quiz' ? (
            <>
              <span className="seal small" style={{ background: slot.color }}>
                {slot.kanji}
              </span>
              <strong>{slot.label}</strong>
              <div className="quiz-levels" role="group" aria-label="レベル">
                {sf6.levels.map((l) => (
                  <button
                    key={l.id}
                    aria-pressed={l.id === quiz.level.id}
                    className={l.id === quiz.level.id ? 'drill-tab active' : 'drill-tab'}
                    onClick={() => {
                      uiSound('uiClick');
                      if (l.id !== quiz.level.id) setQuiz(freshQuiz(l.id));
                    }}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <span className="quiz-levels" />
          )}
          <button
            className="button"
            onClick={() => {
              uiSound('uiClick');
              onQuit();
            }}
          >
            終了
          </button>
        </div>

        {tab === 'guide' ? (
          <div className="tutorial-card">
            <h3 className="tutorial-title">まずは体験チュートリアル</h3>
            <div className="tutorial-grid cols-3">
              <div className="tutorial-box">
                <strong>STEP 1：座学クイズ</strong>
                <p>相手の手の割合と得点の目安を見ながら、読み合いの回し方を時間無制限で学ぶ。</p>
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
            <p className="quiz-legend">
              投げは、いつもぴったり重なる前提。ファジー行動は動く前に数フレームのガードがあり、ファジー投げ抜け以外は投げられる。
              <br />
              最速ジャンプは、投げ無敵が切れる前に飛ぶので投げられない。
            </p>
            <div className="tutorial-foot row">
              <button
                className="button"
                onClick={() => {
                  uiSound('uiConfirm');
                  setTab('quiz');
                }}
              >
                座学クイズへ
              </button>
              {onGoDrill && (
                <button
                  className="button"
                  onClick={() => {
                    uiSound('uiConfirm');
                    onGoDrill();
                  }}
                >
                  打ち込みドリルへ
                </button>
              )}
              <button
                className="button primary large"
                onClick={() => {
                  uiSound('uiConfirm');
                  onTutorial();
                }}
              >
                体験チュートリアルを始める（約3分）
              </button>
            </div>
          </div>
        ) : (
          <QuizLesson quiz={quiz} onChoose={choose} onNext={next} />
        )}
      </div>
    </div>
  );
}
