import { Fragment, useState } from 'react';
import { bestChoices, initialMix, type Mix } from '../core/quiz';
import type { Level, OptionId } from '../core/types';
import { sf6 } from '../packs/sf6';
import { uiSound } from './audio';
import { QuizTable } from './QuizTable';
import { lesson, optionLabel, outlook, reasonSteps, type Breakdown, type Cause, type Matchup } from './quizText';
import { gradeMarks } from './text';

/** The odds of one level, what each option is worth against them, and where keeping one up leads. */
function QuizLesson({ level }: { level: Level }) {
  const [mix, setMix] = useState<Mix>(() => initialMix(level));
  const [cause, setCause] = useState<Cause | null>(null);
  // Until a row is tapped, the recommended option is the one explained.
  const [picked, setPicked] = useState<OptionId | null>(null);
  const selected = picked ?? bestChoices(sf6, level, mix)[0]!;
  const { rows, reason } = lesson(sf6, level, mix, selected);
  const next = outlook(sf6, level, mix, selected);

  const show = (to: Mix, by: Cause | null) => {
    uiSound('uiConfirm');
    setMix(to);
    setCause(by);
    setPicked(null);
  };

  return (
    <div className="quiz-learn">
      <div className="quiz-top">
        <ol className="quiz-why">
          {reasonSteps(sf6, mix, cause).map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        {cause && (
          <button className="button quiz-step" onClick={() => show(initialMix(level), null)}>
            ふだんの割合に戻す
          </button>
        )}
      </div>
      <QuizTable
        pack={sf6}
        level={level}
        mix={mix}
        cause={cause}
        selected={selected}
        onSelect={(option) => {
          uiSound('uiClick');
          setPicked(option);
        }}
      />
      <div className="quiz-breakdown" role="status">
        {rows.map((row) => (
          <BreakdownRow key={row.label} row={row} />
        ))}
        <p className="quiz-line">
          <em>{rows.length === 1 ? '理由' : '比べると'}</em>
          <span className="quiz-wide">{reason}</span>
        </p>
      </div>
      <div className="quiz-outlook">
        {next.moves ? (
          <>
            <p>
              <span className="quiz-chunk">
                <b>{optionLabel(sf6, selected)}を通し続けると</b>、相手は
              </span>
              {next.rises.map(({ name, before, after }, i) => (
                <Fragment key={name}>
                  <span className="quiz-chunk">
                    {name} {before}→{after}%{i < next.rises.length - 1 ? '・' : 'に寄る。'}
                  </span>
                  <wbr />
                </Fragment>
              ))}
              <span className="quiz-chunk">
                次に丸いのは
                <b>
                  ★{next.best} {next.value}
                </b>
              </span>
            </p>
            <button
              className="button primary quiz-step"
              onClick={() => show(next.after, { option: selected, before: mix })}
            >
              この割合に進む
            </button>
          </>
        ) : (
          <p>
            <b>{optionLabel(sf6, selected)}を通し続けても</b>、
            {next.beaten === 0
              ? '勝てる行動がないので相手の割合は変わらない'
              : `勝てる行動は合計${next.beaten}%だけなので、相手の割合はほとんど変わらない`}
          </p>
        )}
      </div>
      <p className="quiz-legend">
        期待値＝◎2点・○1点・△0点・×-1点の平均　行を押すと内訳を表示　ファジー＝少し遅らせる守り（投げ抜けは通称「遅らせグラップ」）
        <br />
        実戦のシミーは、相手の反応を見たあとか、行動の変化を先読みして当てたときだけ高く評価される
      </p>
    </div>
  );
}

function BreakdownRow({ row }: { row: Breakdown }) {
  const wins = row.groups.filter((group) => group.grade !== 'loss');
  const losses = row.groups.filter((group) => group.grade === 'loss');
  const group = ({ grade, names, share }: Matchup) => (
    <span key={grade} className="quiz-group">
      <b className={grade}>{gradeMarks[grade]}</b>{' '}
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
        {row.noWin && <span className="quiz-group">勝てる行動なし</span>}
        {losses.map(group)}
      </span>
    </p>
  );
}

/** Opens at the match's level; switching it here is only for the lesson. */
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
  const [level, setLevel] = useState(() => sf6.levels.find((l) => l.id === levelId)!);
  const slot = sf6.slots[0]!;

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
              座学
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
                    aria-pressed={l.id === level.id}
                    className={l.id === level.id ? 'drill-tab active' : 'drill-tab'}
                    onClick={() => {
                      uiSound('uiClick');
                      setLevel(l);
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
                <strong>STEP 1：座学</strong>
                <p>相手の行動の割合と期待値から、どれを選ぶと丸いかを時間無制限で学ぶ。</p>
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
                座学へ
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
          // Another level starts over from its usual odds.
          <QuizLesson key={level.id} level={level} />
        )}
      </div>
    </div>
  );
}
