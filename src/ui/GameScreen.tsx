import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Match, timing, type MatchConfig, type MatchEvent } from '../core/match';
import { keiseiReach, type TaskKind } from '../core/neutral';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import type { AttackControl, ButtonLayout, ControlScheme } from '../storage';
import { play, unlockAudio } from './audio';
import { Stage } from './pixi/FighterSprite';
import { stageView } from './pixi/stageView';
import { failureReasonLabels, gradeMarks, taskCorrectInputLabels, verdictLabels } from './text';
import { VirtualStick } from './VirtualStick';

const keys: Record<string, Control> = {
  a: 'back',
  d: 'forward',
  s: 'down',
  w: 'up',
  j: 'light',
  k: 'heavy',
  l: 'throw',
  i: 'offense',
};

const taskLabels: Record<TaskKind, string> = { jump: '飛', rush: '突', whiff: '振' };
const counterCallouts: Record<TaskKind, string> = { jump: '対空！', rush: '止め！', whiff: '差し返し！' };

const portraitQuery = '(orientation: portrait)';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

interface Props {
  config: MatchConfig;
  onFinish: (match: Match) => void;
  onQuit: () => void;
  /** The CSS scale the fixed-size stage is drawn at; feeds Pixi's canvas resolution. */
  scale: number;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
}

const positionClass: Record<keyof ButtonLayout, string> = {
  tl: 'pad-tl',
  tr: 'pad-tr',
  bl: 'pad-bl',
  br: 'pad-br',
};

export function GameScreen({ config, onFinish, onQuit, scale, controlScheme, buttonLayout }: Props) {
  const classByControl = useMemo(() => {
    const result = {} as Record<AttackControl, string>;
    for (const [position, control] of Object.entries(buttonLayout) as [keyof ButtonLayout, AttackControl][]) {
      result[control] = positionClass[position];
    }
    return result;
  }, [buttonLayout]);
  const positionOf = (control: AttackControl): string => classByControl[control];

  const [match] = useState(() => new Match(sf6, config, 0));
  const clock = useRef(0);
  const paused = useRef(false);
  const finished = useRef(false);
  const [isPaused, setPaused] = useState(false);
  const [hintsOn, setHintsOn] = useState(true);
  const [reducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [, setFrame] = useState(0);
  const finish = useRef(onFinish);
  finish.current = onFinish;

  // Smooths the foe's idle<->wind-up x so the tell reads as a pose change, not a position jump.
  const smoothFoeX = useRef<number | null>(null);
  const smoothFoeXAt = useRef<number | null>(null);

  // Trauma² camera shake & visual-only hit-stop (never blocks `match.tick` or player input).
  const trauma = useRef(0);
  const hitStopUntil = useRef(0);
  const hitStopFrozenNow = useRef<number | null>(null);
  const flashState = useRef<{ alpha: number; color: number }>({ alpha: 0, color: 0xf2b544 });

  const addJuice = (amount: number, stopMs = 0, flashColor?: number, flashAlpha = 0) => {
    if (reducedMotion) return;
    trauma.current = Math.min(1, trauma.current + amount);
    if (stopMs > 0) {
      const target = clock.current + stopMs;
      if (target > hitStopUntil.current) {
        hitStopUntil.current = target;
        hitStopFrozenNow.current = clock.current;
      }
    }
    if (flashColor !== undefined && flashAlpha > flashState.current.alpha) {
      flashState.current = { alpha: flashAlpha, color: flashColor };
    }
  };

  const handleEvent = (event: MatchEvent) => {
    react(event);
    if (event.type === 'cutIn') {
      addJuice(0.42, 40, 0xf2b544, 0.22);
    } else if (event.type === 'task') {
      if (event.result === 'hit') addJuice(0.48, 45, 0xfff0b8, 0.18);
      else addJuice(0.28, 0, 0xc92c1b, 0.16);
    } else if (event.type === 'keisei') {
      if (event.result === 'hit') {
        addJuice(event.strength === 'heavy' ? 0.5 : 0.24, event.strength === 'heavy' ? 45 : 0, 0xf2b544, event.strength === 'heavy' ? 0.16 : 0.08);
      } else if (event.result === 'guard') {
        addJuice(event.strength === 'heavy' ? 0.26 : 0.14, 0, 0x4b7cb8, 0.08);
      } else if (event.result === 'whiff') {
        addJuice(0.18, 0);
      }
    } else if (event.type === 'decided') {
      const { verdict, grade } = event.decision;
      if (verdict === 'read') addJuice(0.85, 85, 0xf2b544, 0.34);
      else if (grade === 'big' || grade === 'gain') addJuice(0.42, 45, 0xfff0b8, 0.16);
      else if (grade === 'loss' || grade === null) addJuice(0.32, 0, 0xc92c1b, 0.2);
    }
  };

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
      const delta = last === null ? 0 : Math.min(stamp - last, 100);
      last = stamp;
      if (!paused.current) {
        clock.current += delta;
        trauma.current = Math.max(0, trauma.current - delta * 0.0024);
        flashState.current.alpha = Math.max(0, flashState.current.alpha - delta * 0.0018);
        match.tick(clock.current);
        match.drainEvents().forEach(handleEvent);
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
  }, [match]);

  const pad = (control: Control, label: string, name: string, className: string, extra = '') => (
    <button
      className={`pad pad-control-${control} ${className} ${extra}`}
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
  const visualNow = !reducedMotion && now < hitStopUntil.current && hitStopFrozenNow.current !== null ? hitStopFrozenNow.current : now;
  const elapsed = now - match.phaseStartedAt;
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted = slot !== null && (phase === 'cutIn' || phase === 'decide' || decision !== undefined);
  const hasDelayed = match.level.optionIds.includes('delayed');
  const read = decision?.verdict === 'read';
  const roundLength = timing.round + (match.level.id === 'intro' ? timing.introBonusTime : 0);
  const timeLeft = match.roundEndsAt === 0 || phase === 'roundStart' ? roundLength : match.roundEndsAt - now;
  const secondsLeft = Math.max(0, Math.ceil(timeLeft / 1000));

  const rawView = stageView(match, visualNow);
  const u = match.upcomingTask;
  const inWindup = u !== null && u.windupMs > 0 && now >= u.at - u.windupMs && now < u.at;
  const inReaction =
    (match.lastTask?.result === 'hit' && now - match.lastTask.at < 360) ||
    (match.lastKeisei !== null && now - match.lastKeisei.at < 320);
  const activeMotion = phase === 'neutral' && (task !== null || inWindup || inReaction);
  const dt = smoothFoeXAt.current === null ? 0 : Math.max(0, now - smoothFoeXAt.current);
  smoothFoeXAt.current = now;
  if (smoothFoeX.current === null || !(phase === 'neutral' && !interrupted) || activeMotion) {
    smoothFoeX.current = rawView.foe.x;
  } else if (dt > 0) {
    const tau = 90;
    smoothFoeX.current += (rawView.foe.x - smoothFoeX.current) * (1 - Math.exp(-dt / tau));
  }
  const view = { ...rawView, foe: { ...rawView.foe, x: smoothFoeX.current } };

  const offenseLit = phase === 'neutral' && match.offenseWindowUntil !== null && now <= match.offenseWindowUntil;
  const keiseiFeedback =
    phase === 'neutral' && match.lastKeisei && now - match.lastKeisei.at < 520 ? match.lastKeisei : null;
  const feedbackDuration = match.level.id === 'intro' ? 1200 : 560;
  const feedback =
    !keiseiFeedback && phase === 'neutral' && match.lastTask && now - match.lastTask.at < feedbackDuration
      ? match.lastTask
      : null;

  const impactMs = 240;
  const pulseFrom = (at: number | undefined) => (at === undefined ? 0 : Math.max(0, 1 - (now - at) / impactMs));
  const impact = Math.max(
    feedback?.result === 'hit' ? pulseFrom(feedback.at) : 0,
    keiseiFeedback?.result === 'hit' ? pulseFrom(keiseiFeedback.at) : 0,
    read && phase === 'result' ? pulseFrom(match.phaseStartedAt) : 0,
  );

  // Smooth multi-frequency sin trauma² camera shake.
  const t2 = reducedMotion ? 0 : trauma.current * trauma.current;
  const shakeX = t2 * (Math.sin(now * 0.068) * 10 + Math.sin(now * 0.113) * 4);
  const shakeY = t2 * (Math.cos(now * 0.083) * 7 + Math.sin(now * 0.141) * 3);

  const showHints = hintsOn && match.level.id === 'intro';
  const hintFor = (control: Control): boolean => {
    if (!showHints || phase !== 'neutral') return false;
    if (task) {
      if (control === 'heavy') return task.kind === 'jump' || task.kind === 'whiff';
      if (control === 'down') return task.kind === 'jump';
      if (control === 'back') return task.kind === 'whiff';
      if (control === 'light') return task.kind === 'rush';
      return false;
    }
    if (offenseLit) return control === 'offense';
    return control === 'light' && match.canPokeNow(now) && match.distance <= keiseiReach;
  };
  const decideLabels: Partial<Record<Control, string>> = { light: '打撃', throw: '投げ', back: 'シミー' };
  const decideDims: Control[] = ['up', 'down', 'heavy', 'forward', 'offense'];

  let banner: ReactNode = null;
  if (phase === 'roundStart') banner = <div className="banner">第 {match.round} 戦</div>;
  if (phase === 'roundBreak') banner = <div className="banner">仕切り直し</div>;

  return (
    <div className="game">
      <div className="hud hud-left">
        <span>
          第 {match.round} / {config.rounds} 戦
        </span>
        <span className="round-pips" aria-hidden="true">
          {Array.from({ length: config.rounds }, (_, i) => (
            <i key={i} className={i + 1 < match.round ? 'pip done' : i + 1 === match.round ? 'pip current' : 'pip'} />
          ))}
        </span>
      </div>
      <div className={`hud hud-time ${secondsLeft <= 5 ? 'critical' : secondsLeft <= 10 ? 'warning' : ''}`}>
        {secondsLeft}
      </div>
      <button className="hud hud-pause" onClick={() => pause(true)}>
        一時停止
      </button>
      {match.level.id === 'intro' && (
        <button className="hud hud-hints" aria-pressed={hintsOn} onClick={() => setHintsOn((v) => !v)}>
          ヒント: {hintsOn ? 'あり' : 'なし'}
        </button>
      )}

      <Stage
        view={view}
        scale={scale}
        now={reducedMotion ? 0 : visualNow}
        impact={reducedMotion ? 0 : impact}
        shakeX={shakeX}
        shakeY={shakeY}
        flashAlpha={reducedMotion ? 0 : flashState.current.alpha}
        flashColor={flashState.current.color}
      />

      {view.preview && (
        <div className="preview-badge" style={{ opacity: view.preview.alpha }}>
          <span className="seal small preview-seal" style={{ background: view.preview.color }}>
            {view.preview.kanji}
          </span>
        </div>
      )}

      {phase === 'neutral' && task && (
        <div className="task-mark" aria-label={taskLabels[task.kind]}>
          <span className="task-mark-glyph">{taskLabels[task.kind]}</span>
        </div>
      )}

      {feedback && (
        <div className={`task-feedback ${feedback.result}`}>
          {feedback.result === 'hit' ? counterCallouts[feedback.kind] : '✕'}
          {feedback.reason && (
            <span className="task-feedback-reason">
              {failureReasonLabels[feedback.reason]}
              {match.level.id === 'intro' && ` ・ ${taskCorrectInputLabels[feedback.kind]}`}
            </span>
          )}
        </div>
      )}
      {keiseiFeedback && (
        <div
          className={`task-feedback ${
            keiseiFeedback.result === 'hit' ? 'bonus' : keiseiFeedback.result === 'whiff' ? 'whiff' : 'guard'
          }`}
        >
          {keiseiFeedback.result === 'hit' ? '当' : keiseiFeedback.result === 'whiff' ? '空振り！' : '守'}
        </div>
      )}

      {interrupted && slot && !decision && (
        <div className={`cutin ${phase === 'cutIn' ? 'combo' : ''}`} key={match.decisions.length}>
          <span className="seal" style={{ background: slot.color }}>
            {slot.kanji}
          </span>
          <span className="cutin-label">{slot.label}</span>
        </div>
      )}

      {phase === 'decide' && (
        <div className="limit" aria-hidden="true">
          <div className="limit-track">
            <div className="limit-fill" style={{ width: `${Math.max(0, 1 - elapsed / timing.decide) * 100}%` }} />
            {hasDelayed && (
              <div className="limit-mark" style={{ left: `${(1 - timing.delayedFrom / timing.decide) * 100}%` }} />
            )}
          </div>
          {hasDelayed && (
            <>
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
            <span className="verdict-detail">
              {decision.grade && gradeMarks[decision.grade]} {observationLabels[decision.observation]}
            </span>
          )}
        </div>
      )}
      {banner}

      <div className={phase === 'cutIn' ? 'controls locked' : 'controls'}>
        {controlScheme === 'stick' ? (
          <VirtualStick
            match={match}
            clock={clock}
            paused={paused}
            dim={phase === 'decide' ? (['up', 'down', 'forward'] as const) : []}
          />
        ) : (
          <div className="dpad-cluster">
            {pad(
              'back',
              phase === 'decide' ? decideLabels.back! : '◀',
              '後ろ',
              'pad-back',
              [phase === 'decide' && 'small-label', hintFor('back') && 'hint'].filter(Boolean).join(' '),
            )}
            {pad(
              'forward',
              '▶',
              '前',
              'pad-forward',
              phase === 'decide' && decideDims.includes('forward') ? 'dim' : '',
            )}
            {pad('up', '▲', '上', 'pad-up', phase === 'decide' && decideDims.includes('up') ? 'dim' : '')}
            {pad(
              'down',
              '▼',
              'しゃがみ',
              'pad-down',
              [hintFor('down') && 'hint', phase === 'decide' && decideDims.includes('down') && 'dim']
                .filter(Boolean)
                .join(' '),
            )}
          </div>
        )}
        {pad(
          'heavy',
          '強',
          '強攻撃',
          positionOf('heavy'),
          [hintFor('heavy') && 'hint', phase === 'decide' && decideDims.includes('heavy') && 'dim']
            .filter(Boolean)
            .join(' '),
        )}
        {pad('throw', phase === 'decide' ? decideLabels.throw! : '投', '投げ', positionOf('throw'))}
        {pad(
          'light',
          phase === 'decide' ? decideLabels.light! : '弱',
          '弱攻撃',
          positionOf('light'),
          hintFor('light') ? 'hint' : '',
        )}
        {pad(
          'offense',
          '攻',
          '攻め',
          positionOf('offense'),
          [offenseLit && 'glow', phase === 'decide' && decideDims.includes('offense') && 'dim']
            .filter(Boolean)
            .join(' '),
        )}
      </div>

      {isPaused && (
        <div className="overlay">
          <div className="overlay-card">
            <h2 className="overlay-title">一時停止中</h2>
            {match.voided && <p className="overlay-warn">選択中に停止したため、この試合は無効です</p>}
            <div className="row">
              <button className="button" onClick={onQuit}>
                試合をやめる
              </button>
              <button className="button primary large" onClick={resume}>
                再開する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function react(event: MatchEvent): void {
  if (event.type === 'roundStart') play('clapper');
  if (event.type === 'cutIn') play('taiko');
  if (event.type === 'heavyWindup') play('heavyWindup');
  if (event.type === 'rushTell') play('rushTell');
  if (event.type === 'task') play(event.result === 'hit' ? 'bright' : 'bad');
  if (event.type === 'keisei') {
    if (event.result === 'whiff') play('bad');
    else if (event.result === 'guard') play('soft');
    else play(event.strength === 'heavy' ? 'hit' : 'poke');
  }
  if (event.type === 'decided') {
    const { verdict, grade } = event.decision;
    if (verdict === 'read') play('read');
    else play(grade === 'loss' || grade === null ? 'bad' : 'hit');
  }
}
