import { useState } from 'react';
import { percents, Quiz, type Mix } from '../core/quiz';
import type { OptionId } from '../core/types';
import { observationLabels, sf6 } from '../packs/sf6';
import { play, unlockAudio } from './audio';
import { observationFeedback, playScheduled } from './feedback';
import { QuizTable } from './QuizTable';
import { adviceText, habitLabel, reasonText } from './quizText';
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
      <p className="quiz-why">{reasonText(sf6, quiz.cause)}</p>
      <QuizTable pack={sf6} level={level} mix={mix} turn={turn} onChoose={onChoose} />
      {turn ? (
        <div className="quiz-feedback">
          <dl role="status">
            <dt>結果</dt>
            <dd>
              <strong className={turn.grade}>{gradeMarks[turn.grade]}</strong> {observationLabels[turn.observation]}
              （相手は{habitLabel(sf6, turn.habit)}）
            </dd>
            <dt>今回はこう</dt>
            <dd>{adviceText(sf6, level, turn)}</dd>
            <dt>相手の次</dt>
            <dd>
              {/* After a △ the table above already shows these odds. */}
              {turn.grade !== 'none' && <NextMix mix={turn.after} />}
              {reasonText(sf6, turn)}
            </dd>
          </dl>
          <button className="button primary" onClick={onNext}>
            次へ
          </button>
        </div>
      ) : (
        <p className="quiz-legend">
          出したい行を押す。期待値は目安（◎=2 ○=1 △=0 ×=-1 を相手の割合で平均、★が最大）
          <br />
          ※簡略版。実戦の相手は同じ手を重ねると変えてくる。シミーは何か見てから出すほど高く評価される
        </p>
      )}
    </div>
  );
}

function NextMix({ mix }: { mix: Mix }) {
  const shares = percents(mix);
  return (
    <span className="quiz-next-mix">
      {Object.keys(mix)
        .filter((habit) => mix[habit]! > 0)
        .map((habit) => (
          <span key={habit}>
            {habitLabel(sf6, habit)} <b>{shares[habit]}%</b>
          </span>
        ))}
    </span>
  );
}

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
  const [quiz] = useState(() => new Quiz(sf6, levelId, Date.now() >>> 0));
  const [, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);
  const { level } = quiz;
  const slot = sf6.slots[0]!;

  const choose = (option: OptionId) => {
    unlockAudio();
    const { observation, grade } = quiz.choose(option);
    const read = grade === 'gain' || grade === 'big';
    playScheduled(observationFeedback(observation, read ? 'read' : 'miss', grade).sounds);
    refresh();
  };

  const next = () => {
    unlockAudio();
    play('uiConfirm');
    quiz.next();
    refresh();
  };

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
            <p>相手の手の割合と期待値を見ながら、読み合いの回し方を時間無制限で学ぶ。</p>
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
          {tab === 'quiz' ? (
            <>
              <span className="seal small" style={{ background: slot.color }}>
                {slot.kanji}
              </span>
              <strong>{slot.label}</strong>
              <span className="quiz-score">{level.label}</span>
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
        ) : (
          <QuizLesson quiz={quiz} onChoose={choose} onNext={next} />
        )}
      </div>
    </div>
  );
}
