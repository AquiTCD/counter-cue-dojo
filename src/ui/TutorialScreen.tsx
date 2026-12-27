import { useEffect, useRef, useState } from 'react';
import { Tutorial, tutorialParts } from '../core/tutorial';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import type { ButtonLayout, ControlScheme } from '../storage';
import { AttackPad, PadButton, type PadInput } from './AttackPad';
import { play, unlockAudio } from './audio';
import { keyMap } from './keyboard';
import { comboCutInSounds, observationFeedback, playScheduled, shimmyOutcomeFeedback } from './feedback';
import { Stage } from './pixi/FighterSprite';
import { tutorialView } from './tutorialStage';
import { hintFor, padMarks, reviewLines, reviewTitles, partNames, stepLines, stepNames } from './tutorialText';
import { VirtualStick } from './VirtualStick';

const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

interface Props {
  scale: number;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  /** Label of the button that leaves once the tutorial is complete. */
  doneLabel: string;
  onSkip: () => void;
  onFinish: () => void;
}

export function TutorialScreen({ scale, controlScheme, buttonLayout, doneLabel, onSkip, onFinish }: Props) {
  const [tutorial] = useState(() => new Tutorial(sf6));
  const clock = useRef(0);
  const paused = useRef(false);
  const [reducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [, setFrame] = useState(0);
  const redraw = () => setFrame((n) => n + 1);

  const press = (control: Control) => {
    const { step, reviewing, misses } = tutorial;
    tutorial.press(control, clock.current);
    const moved = tutorial.step !== step;
    const reaction = tutorial.reaction;
    if (moved && step === 'task') play('antiair');
    else if (!reviewing && tutorial.reviewing && control === 'offense')
      playScheduled(comboCutInSounds(step === 'chase' ? 'antiairDash' : step === 'pokeChase' ? 'guardString' : 'sweepCombo'));
    else if (!reviewing && tutorial.reviewing && step === 'poke') play('soft');
    else if (moved && step === 'shimmy') play('whiffSwing');
    else if (!reviewing && tutorial.reviewing && !reaction) play('hit');
    else if (!reviewing && tutorial.reviewing && reaction) {
      const fb =
        step === 'confirm'
          ? shimmyOutcomeFeedback(reaction.observation, true, 'read', reaction.grade)
          : observationFeedback(reaction.observation, step === 'exploit' ? 'read' : 'probe', reaction.grade);
      playScheduled(fb.sounds);
    } else if (tutorial.misses !== misses) play('soft');
    redraw();
  };

  useEffect(() => {
    let frame = 0;
    let last: number | null = null;
    const loop = (stamp: number) => {
      clock.current += last === null ? 0 : Math.min(stamp - last, 100);
      last = stamp;
      redraw();
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const onKey = (e: KeyboardEvent) => {
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
      if (!control || e.repeat) return;
      unlockAudio();
      press(control);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
      if (control) tutorial.release(control);
    };
    const onBlur = () => tutorial.gate.reset();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tutorial]);

  const padInput: PadInput = {
    held: (control) => tutorial.gate.held(control),
    onPress: press,
    onRelease: (control) => tutorial.release(control),
  };

  const click = (action: () => void) => () => {
    unlockAudio();
    play('uiConfirm');
    action();
  };

  const now = clock.current;
  const { step, reviewing, miss, reaction } = tutorial;
  const acting = step !== 'intro' && step !== 'bridge' && step !== 'bridge2' && step !== 'done' ? step : null;
  // A step that starts a new exchange right after a knockdown: dip to black so the reset reads as a cut.
  const freshExchange = step === 'rush' || step === 'whiff' || step === 'heavy';
  const part = tutorialParts.findIndex((steps) => (steps as readonly string[]).includes(step));
  const read = step === 'probe' || step === 'exploit' || step === 'again' || step === 'shimmy';
  const marks = reviewing ? {} : padMarks(step);
  const view = tutorialView(tutorial, now, reducedMotion);

  return (
    <div className="game tutorial">
      <Stage view={view} scale={scale} now={reducedMotion ? 0 : now} realNow={reducedMotion ? 0 : now} />

      {freshExchange && !reviewing && <div className="tutorial-wipe" key={step} aria-hidden="true" />}

      {acting && (
        <div className="tutorial-guide" role="status">
          <div className="tutorial-progress">
            <b>{partNames[part]}</b>
            {tutorialParts[part]!.map((s) => (
              <span key={s} className={s === acting ? 'current' : undefined}>
                {stepNames[s]}
              </span>
            ))}
          </div>
          {reviewing ? (
            <>
              <p className="tutorial-task">{reaction ? observationLabels[reaction.observation] : reviewTitles[acting]}</p>
              <p className="tutorial-why">{reviewLines[acting]}</p>
            </>
          ) : (
            <>
              <p className="tutorial-task">{stepLines[acting].task}</p>
              <p className="tutorial-why">{stepLines[acting].why}</p>
              {miss && <p className="tutorial-hint">{hintFor(acting, miss)}</p>}
            </>
          )}
        </div>
      )}
      {acting && (
        <button className="hud-util tutorial-skip" onClick={click(onSkip)}>
          スキップ
        </button>
      )}

      {reviewing && (
        <button
          className="button primary large tutorial-next"
          onClick={click(() => {
            tutorial.next(clock.current);
            redraw();
          })}
        >
          次へ
        </button>
      )}

      <div className={reviewing || !acting || tutorial.cutting(now) ? 'controls locked' : 'controls'}>
        {controlScheme === 'stick' ? (
          <VirtualStick
            match={{ gate: tutorial.gate, press, release: (control) => tutorial.release(control) }}
            clock={clock}
            paused={paused}
            dim={(['up', 'down', 'forward', 'back'] as const).filter((c) => marks[c] === 'dim')}
          />
        ) : (
          <div className="dpad-cluster">
            <PadButton
              control="back"
              label={read ? 'シミー' : '◀'}
              name="後ろ"
              className="pad-back"
              extra={[read && 'small-label', marks.back].filter(Boolean).join(' ')}
              sub={read ? 'SHIMMY' : undefined}
              {...padInput}
            />
            <PadButton control="forward" label="▶" name="前" className="pad-forward" extra={marks.forward} {...padInput} />
            <PadButton control="up" label="▲" name="上" className="pad-up" extra={marks.up} {...padInput} />
            <PadButton control="down" label="▼" name="しゃがみ" className="pad-down" extra={marks.down} {...padInput} />
          </div>
        )}
        <AttackPad
          layout={buttonLayout}
          faces={{
            heavy: { label: '強', extra: marks.heavy, sub: step === 'confirm' && !reviewing ? '確反！' : 'HP' },
            throw: {
              label: read ? '投げ' : '投',
              extra: [read && 'small-label', marks.throw].filter(Boolean).join(' '),
              sub: read ? 'THROW' : 'TH',
            },
            light: {
              label: read ? '打撃' : '弱',
              extra: [read && 'small-label', marks.light].filter(Boolean).join(' '),
              sub: read ? 'STRIKE' : 'LP',
            },
            offense: { label: '追', extra: marks.offense, sub: 'CHASE' },
          }}
          {...padInput}
        />
      </div>

      {step === 'intro' && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">TUTORIAL</span>
            <h2 className="overlay-title">体験チュートリアル</h2>
            <p className="tutorial-lead">
              約3分・時間制限なし。実際のボタンで
              <br />
              起き上がりの読み合いと、そこに持ち込む立ち回りを体験します。
            </p>
            <div className="row tutorial-actions">
              <button className="button" onClick={click(onSkip)}>
                スキップ
              </button>
              <button
                className="button primary large"
                onClick={click(() => {
                  tutorial.start(clock.current);
                  redraw();
                })}
              >
                はじめる
              </button>
            </div>
          </div>
        </div>
      )}

      {step === 'bridge' && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">PART 2</span>
            <h2 className="overlay-title">ダウンを取る立ち回り</h2>
            <p className="tutorial-lead">
              読み合いを仕掛けるには、まず相手をダウンさせる。
              <br />
              相手の動きを返して【追】で追撃しよう。
            </p>
            <button
              className="button primary large"
              onClick={click(() => {
                tutorial.next(clock.current);
                redraw();
              })}
            >
              次へ
            </button>
          </div>
        </div>
      )}

      {step === 'bridge2' && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">PART 3</span>
            <h2 className="overlay-title">自分から仕掛ける</h2>
            <p className="tutorial-lead">
              相手が動かない時は、こちらから当てに行く。
              <br />
              弱でも強でも、ヒットならダウン、ガードでも有利。
              <br />
              どちらになるかは、相手次第で決まる。
            </p>
            <button
              className="button primary large"
              onClick={click(() => {
                tutorial.next(clock.current);
                redraw();
              })}
            >
              次へ
            </button>
          </div>
        </div>
      )}

      {step === 'done' && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">COMPLETE</span>
            <h2 className="overlay-title">修了</h2>
            <p className="tutorial-lead">
              相手は結果を受けて手を変える。反応を根拠に、次を読もう。
              <br />
              返すか当てるかできたら、【追】で攻めに持ち込もう。
            </p>
            <button className="button primary large" onClick={click(onFinish)}>
              {doneLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
