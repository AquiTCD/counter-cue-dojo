import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Match, timing, type MatchConfig, type MatchEvent } from '../core/match';
import type { TaskKind } from '../core/neutral';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import { play, unlockAudio } from './audio';
import { Fighter, type Pose } from './Fighter';
import { gradeMarks, verdictLabels } from './text';

const INK = '#1d1a16';
const FOE = '#6e1c12';

const keys: Record<string, Control> = {
  a: 'back',
  d: 'forward',
  s: 'down',
  w: 'up',
  j: 'light',
  k: 'heavy',
  l: 'throw',
};

const taskViews: Record<TaskKind, { pose: Pose; x: number; label: string }> = {
  jump: { pose: 'jump', x: 420, label: '飛' },
  rush: { pose: 'rush', x: 390, label: '突' },
  whiff: { pose: 'windup', x: 450, label: '振' },
};

const slotPoses: Record<string, Pose> = { A: 'down', B: 'guard', C: 'reel' };

/** What is visible after a choice: [player, opponent]. Keyed by observation so hidden habits look alike. */
const scenes: Record<string, [Pose, Pose]> = {
  blocked: ['attack', 'guard'],
  guarding: ['stand', 'guard'],
  thrown: ['attack', 'down'],
  teched: ['reel', 'reel'],
  techWhiff: ['stand', 'attack'],
  counterHit: ['attack', 'reel'],
  gotHit: ['reel', 'attack'],
  jabHit: ['reel', 'attack'],
  lateJab: ['stand', 'attack'],
  reversal: ['reel', 'jump'],
  reversalWhiff: ['stand', 'jump'],
  jumpCaught: ['attack', 'reel'],
  jumped: ['attack', 'jump'],
  jumpedAway: ['stand', 'jump'],
  throwJumped: ['attack', 'jump'],
  parried: ['reel', 'parry'],
  parryThrown: ['attack', 'down'],
  parryWhiff: ['stand', 'parry'],
};

const portraitQuery = '(orientation: portrait)';

interface Props {
  config: MatchConfig;
  onFinish: (match: Match) => void;
  onQuit: () => void;
}

export function GameScreen({ config, onFinish, onQuit }: Props) {
  const [match] = useState(() => new Match(sf6, config, 0));
  const clock = useRef(0);
  const paused = useRef(false);
  const finished = useRef(false);
  const [isPaused, setPaused] = useState(false);
  const [, setFrame] = useState(0);
  const finish = useRef(onFinish);
  finish.current = onFinish;

  const pause = (byHand = false) => {
    if (paused.current) return;
    paused.current = true;
    match.interrupt(clock.current, byHand);
    setPaused(true);
  };

  const resume = () => {
    unlockAudio();
    paused.current = false;
    setPaused(false);
  };

  useEffect(() => {
    let frame = 0;
    let last: number | null = null;
    const loop = (stamp: number) => {
      // Long gaps (tab switches, stalls) must not eat into the round or a time limit.
      const delta = last === null ? 0 : Math.min(stamp - last, 100);
      last = stamp;
      if (!paused.current) {
        clock.current += delta;
        match.tick(clock.current);
        match.drainEvents().forEach(react);
        if (match.phase === 'matchResult' && !finished.current) {
          finished.current = true;
          finish.current(match);
        }
      }
      setFrame((n) => n + 1);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const portrait = window.matchMedia(portraitQuery);
    const onHidden = () => document.hidden && pause();
    const onPortrait = () => portrait.matches && pause();
    const onKey = (e: KeyboardEvent) => {
      const control = keys[e.key.toLowerCase()];
      if (!control || e.repeat || paused.current) return;
      match.press(control, clock.current);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const control = keys[e.key.toLowerCase()];
      if (control) match.release(control);
    };
    onPortrait();
    document.addEventListener('visibilitychange', onHidden);
    const onBlur = () => pause();
    window.addEventListener('blur', onBlur);
    portrait.addEventListener('change', onPortrait);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('blur', onBlur);
      portrait.removeEventListener('change', onPortrait);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
    // The match and its callbacks are stable for the lifetime of this screen.
  }, [match]);

  const pad = (control: Control, label: string, name: string, className: string) => (
    <button
      className={`pad ${className}`}
      aria-label={name}
      onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        unlockAudio();
        if (!paused.current) match.press(control, clock.current);
      }}
      onPointerUp={() => match.release(control)}
      onPointerCancel={() => match.release(control)}
      onLostPointerCapture={() => match.release(control)}
    >
      {label}
    </button>
  );

  const now = clock.current;
  const elapsed = now - match.phaseStartedAt;
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted = slot !== null && (phase === 'cutIn' || phase === 'decide' || decision !== undefined);
  const hasDelayed = match.level.optionIds.includes('delayed');
  const read = decision?.verdict === 'read';
  const timeLeft = match.roundEndsAt === 0 || phase === 'roundStart' ? timing.round : match.roundEndsAt - now;

  let me: Pose = 'stand';
  let meX = 230;
  let foe: Pose = 'stand';
  let foeX = 490;
  if (decision?.observation) {
    [me, foe] = scenes[decision.observation]!;
    meX = decision.option === 'shimmy' ? 240 : 320;
    foeX = 420;
  } else if (interrupted && slot) {
    foe = slotPoses[slot.id]!;
    meX = 300;
    foeX = 420;
  } else if (phase === 'neutral' && task) {
    foe = taskViews[task.kind].pose;
    foeX = taskViews[task.kind].x;
  }

  const feedback = phase === 'neutral' && match.lastTask && now - match.lastTask.at < 450 ? match.lastTask : null;

  let banner: ReactNode = null;
  if (phase === 'roundStart') banner = <div className="banner">第 {match.round} 戦</div>;
  if (phase === 'roundBreak') banner = <div className="banner">仕切り直し</div>;

  return (
    <div className={`game ${read && phase === 'result' ? 'shake' : ''}`}>
      <div className="hud hud-left">
        第 {match.round} / {config.rounds} 戦
      </div>
      <div className="hud hud-time">{Math.max(0, Math.ceil(timeLeft / 1000))}</div>
      <button className="hud hud-pause" onClick={() => pause(true)}>
        一時停止
      </button>

      <div className="floor" />
      <Fighter pose={me} color={INK} x={meX} />
      <Fighter pose={foe} color={FOE} x={foeX} facingLeft />

      {phase === 'neutral' && task && <div className="task-mark">{taskViews[task.kind].label}</div>}
      {feedback && <div className={`task-feedback ${feedback.result}`}>{feedback.result === 'hit' ? '○' : '✕'}</div>}

      {interrupted && slot && !decision && (
        <div className="cutin" key={match.decisions.length}>
          <span className="seal" style={{ background: slot.color }}>
            {slot.kanji}
          </span>
          <span>{slot.label}</span>
        </div>
      )}

      {phase === 'decide' && (
        <div className="limit" aria-hidden="true">
          <div className="limit-fill" style={{ width: `${Math.max(0, 1 - elapsed / timing.decide) * 100}%` }} />
          {hasDelayed && (
            <>
              {/* The bar drains from the right, so the boundary sits at the time remaining. */}
              <div className="limit-mark" style={{ left: `${(1 - timing.delayedFrom / timing.decide) * 100}%` }} />
              <span className="limit-label early">重ね</span>
              <span className="limit-label late">遅らせ</span>
            </>
          )}
        </div>
      )}

      {decision && (
        <div className={`verdict ${decision.verdict}`} role="status">
          <strong>{verdictLabels[decision.verdict]}</strong>
          {decision.observation && (
            <span>
              {decision.grade && gradeMarks[decision.grade]} {observationLabels[decision.observation]}
            </span>
          )}
        </div>
      )}
      {read && phase === 'result' && <div className="flash" />}
      {banner}

      <div className={phase === 'cutIn' ? 'controls locked' : 'controls'}>
        {pad('back', '◀', '後ろ', 'pad-back')}
        {pad('forward', '▶', '前', 'pad-forward')}
        {pad('up', '▲', '上', 'pad-up')}
        {pad('down', '▼', 'しゃがみ', 'pad-down')}
        {pad('heavy', '強', '強攻撃', 'pad-heavy')}
        {pad('throw', '投', '投げ', 'pad-throw')}
        {pad('light', '弱', '弱攻撃', 'pad-light')}
      </div>

      {isPaused && (
        <div className="overlay">
          <p>一時停止中</p>
          {match.voided && <p>選択中に停止したため、この試合は無効です</p>}
          <button className="button primary" onClick={resume}>
            再開する
          </button>
          <button className="button" onClick={onQuit}>
            試合をやめる
          </button>
        </div>
      )}
    </div>
  );
}

function react(event: MatchEvent): void {
  if (event.type === 'roundStart') play('clapper');
  if (event.type === 'cutIn') play('taiko');
  if (event.type === 'task') play(event.result === 'hit' ? 'soft' : 'bad');
  if (event.type === 'decided') {
    const { verdict, grade } = event.decision;
    if (verdict === 'read') play('read');
    else play(grade === 'loss' || grade === null ? 'bad' : 'hit');
  }
}
