import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { bestOptions } from '../core/judge';
import { Match, maxOffenseGauge, timing, type MatchConfig, type MatchEvent } from '../core/match';
import { keiseiReach, type TaskKind } from '../core/neutral';
import type { OptionId } from '../core/types';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import type { AttackControl, ButtonLayout, ControlScheme } from '../storage';
import { play, unlockAudio } from './audio';
import {
  comboCutInSounds,
  observationFeedback,
  playScheduled,
  shimmyOutcomeFeedback,
  streakPitch,
  type HitStopTarget,
  type JuiceBurst,
} from './feedback';
import { Stage } from './pixi/FighterSprite';
import { stageView } from './pixi/stageView';
import { failureReasonLabels, rivalActionLabels, taskCorrectInputLabels } from './text';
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
const taskEnglish: Record<TaskKind, string> = { jump: 'JUMP', rush: 'RUSH', whiff: 'WHIFF' };
const counterCallouts: Record<TaskKind, { en: string; ja: string }> = {
  jump: { en: 'ANTI-AIR!!', ja: '対空！' },
  rush: { en: 'COUNTER!!', ja: '止め！' },
  whiff: { en: 'PUNISH!!', ja: '差し返し！' },
};
const levelBadges: Record<string, string> = {
  intro: '入門',
  middle: '中級',
  advanced: '上級',
  expert: '達人',
};
const slotEnglish: Record<string, string> = { A: '起・起き攻め', B: '守・ガード有利' };
const slotStanceLabels: Record<string, string> = { A: 'DOWN・起き攻め', B: '立ちガード有利' };
const optionLabel = (id: OptionId) => sf6.options.find((o) => o.id === id)?.label ?? id;

const portraitQuery = '(orientation: portrait)';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

interface Props {
  config: MatchConfig;
  onFinish: (match: Match) => void;
  onQuit: () => void;
  scale: number;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  hints: boolean;
  onToggleHints: () => void;
}

const positionClass: Record<keyof ButtonLayout, string> = {
  tl: 'pad-tl',
  tr: 'pad-tr',
  bl: 'pad-bl',
  br: 'pad-br',
};

export function GameScreen({
  config,
  onFinish,
  onQuit,
  scale,
  controlScheme,
  buttonLayout,
  hints: hintsOn,
  onToggleHints,
}: Props) {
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
  const [reducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [, setFrame] = useState(0);
  const finish = useRef(onFinish);
  finish.current = onFinish;

  // Additive streak counter (visual hype only; never penalizes on miss).
  const streakRef = useRef(0);

  // Smooths the foe's idle<->wind-up x so the tell reads as a pose change, not a position jump.
  const smoothFoeX = useRef<number | null>(null);
  const smoothFoeXAt = useRef<number | null>(null);

  // Trauma² camera shake, visual-only hit-stop (never blocks `match.tick` or player input), and Issen flash.
  const trauma = useRef(0);
  const hitStopUntil = useRef(0);
  const hitStopFrozenNow = useRef<number | null>(null);
  const hitStopTargetRef = useRef<HitStopTarget>('foe');
  const issenAlphaRef = useRef(0);
  const flashState = useRef<{ alpha: number; color: number }>({ alpha: 0, color: 0xffbe2e });

  // Transition trackers for neutral telegraphs, combo beats, and countdown warning ticks (no src/core/ edits).
  const comboBeatRef = useRef<{ phaseStartedAt: number; fired: number }>({ phaseStartedAt: -1, fired: 0 });
  const prevJumpTaskAtRef = useRef<number | null>(null);
  const prevWhiffWindupAtRef = useRef<number | null>(null);
  const prevOffenseOpenRef = useRef(false);
  const prevCountdownSecRef = useRef<number | null>(null);

  const addJuice = (burst: JuiceBurst) => {
    if (reducedMotion) return;
    trauma.current = Math.min(1, trauma.current + burst.trauma);
    if (burst.stopMs > 0) {
      const target = clock.current + burst.stopMs;
      if (target >= hitStopUntil.current) {
        hitStopUntil.current = target;
        hitStopFrozenNow.current = clock.current;
        hitStopTargetRef.current = burst.stopTarget;
      }
    }
    if (burst.flashColor !== undefined && (burst.flashAlpha ?? 0) > flashState.current.alpha) {
      flashState.current = { alpha: burst.flashAlpha ?? 0, color: burst.flashColor };
    }
    if (burst.issen) {
      issenAlphaRef.current = 1;
    }
  };

  const handleEvent = (event: MatchEvent) => {
    if (event.type === 'roundStart') {
      play('clapper');
    } else if (event.type === 'roundBreak' || event.type === 'matchResult') {
      play('gong');
    } else if (event.type === 'heavyWindup') {
      play('heavyWindup');
    } else if (event.type === 'rushTell') {
      play('rushTell');
    } else if (event.type === 'cutIn') {
      const kind = match.cutInKind ?? (match.slot?.id === 'B' ? 'guardString' : 'sweepCombo');
      playScheduled(comboCutInSounds(kind));
      addJuice({
        trauma: kind === 'antiairDash' ? 0.16 : kind === 'guardString' ? 0.24 : 0.35,
        stopMs: 0,
        stopTarget: 'foe',
        flashColor: kind === 'guardString' ? 0x4584c4 : 0xffbe2e,
        flashAlpha: kind === 'antiairDash' ? 0.08 : 0.16,
      });
    } else if (event.type === 'task') {
      if (event.result === 'hit') {
        streakRef.current += 1;
        const rate = streakPitch(streakRef.current);
        const kind = match.lastTask?.kind;
        if (kind === 'jump') {
          play('antiair', { rate });
        } else if (kind === 'whiff') {
          play('hit', { rate });
          play('bright', { delaySec: 0.03, rate, gain: 0.72 });
        } else {
          play('bright', { rate });
        }
        addJuice({
          trauma: kind === 'whiff' ? 0.64 : 0.56,
          stopMs: kind === 'whiff' ? 75 : 65,
          stopTarget: 'foe',
          flashColor: kind === 'whiff' ? 0xf0be4c : 0x5ea8e6,
          flashAlpha: 0.24,
        });
      } else {
        streakRef.current = 0;
        play('damage');
        addJuice({ trauma: 0.42, stopMs: 55, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.24 });
      }
    } else if (event.type === 'keisei') {
      const rate = streakPitch(streakRef.current);
      if (event.result === 'hit') {
        if (event.strength === 'heavy') {
          play('hit', { rate });
          addJuice({ trauma: 0.56, stopMs: 65, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.22 });
        } else {
          play('poke', { rate });
          addJuice({ trauma: 0.28, stopMs: 32, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.1 });
        }
      } else if (event.result === 'guard') {
        const heavy = event.strength === 'heavy';
        play('soft', { rate: heavy ? 0.92 : 1.08 });
        addJuice({
          trauma: heavy ? 0.3 : 0.16,
          stopMs: heavy ? 46 : 28,
          stopTarget: 'foe',
          flashColor: 0x4584c4,
          flashAlpha: 0.1,
        });
      } else if (event.result === 'whiff') {
        const heavy = event.strength === 'heavy';
        play(heavy ? 'whiffSwing' : 'bad');
        addJuice({ trauma: heavy ? 0.28 : 0.18, stopMs: 0, stopTarget: 'me' });
      }
    } else if (event.type === 'offenseEmpty') {
      play('bad', { rate: 0.78 });
      addJuice({ trauma: 0.36, stopMs: 0, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.22 });
    } else if (event.type === 'shimmyBait') {
      const obs = event.prompt.observation;
      if (obs === 'parryWhiff') play('parry', { gain: 0.65, rate: 0.9 });
      else if (obs === 'reversalWhiff') play('reversal', { gain: 0.78 });
      else play('whiffSwing');
      addJuice({ trauma: 0.25, stopMs: 0, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.14 });
    } else if (event.type === 'decided') {
      const { observation, verdict, shimmyConfirmed, shimmyFailed } = event.decision;
      if (observation) {
        const fb =
          shimmyConfirmed || shimmyFailed
            ? shimmyOutcomeFeedback(observation, Boolean(shimmyConfirmed), verdict)
            : observationFeedback(observation, verdict);
        playScheduled(fb.sounds);
        addJuice(fb.juice);
      } else {
        play('bad');
        addJuice({ trauma: 0.36, stopMs: 0, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.24 });
      }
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
        flashState.current.alpha = Math.max(0, flashState.current.alpha - delta * 0.002);
        issenAlphaRef.current = Math.max(0, issenAlphaRef.current - delta * 0.0055);
        match.tick(clock.current);
        match.drainEvents().forEach(handleEvent);

        const nowMs = clock.current;
        // Combo rush micro hit-stops synced with `comboCutInSounds` (skipped on `antiairDash`).
        if (match.phase === 'cutIn' && match.slot && match.cutInKind !== 'antiairDash') {
          if (comboBeatRef.current.phaseStartedAt !== match.phaseStartedAt) {
            comboBeatRef.current = { phaseStartedAt: match.phaseStartedAt, fired: 0 };
          }
          const isGuard = match.cutInKind === 'guardString';
          const p = (nowMs - match.phaseStartedAt) / timing.cutIn;
          if (comboBeatRef.current.fired < 1 && p >= 0.11) {
            comboBeatRef.current.fired = 1;
            addJuice({
              trauma: isGuard ? 0.2 : 0.3,
              stopMs: isGuard ? 22 : 28,
              stopTarget: 'foe',
              flashColor: isGuard ? 0x4584c4 : 0x5ea8e6,
              flashAlpha: 0.14,
            });
          } else if (comboBeatRef.current.fired < 2 && p >= 0.3) {
            comboBeatRef.current.fired = 2;
            addJuice({
              trauma: isGuard ? 0.3 : 0.45,
              stopMs: isGuard ? 30 : 42,
              stopTarget: 'foe',
              flashColor: isGuard ? 0x4584c4 : 0xf0be4c,
              flashAlpha: isGuard ? 0.14 : 0.2,
            });
          } else if (comboBeatRef.current.fired < 3 && p >= 0.58) {
            comboBeatRef.current.fired = 3;
            addJuice({
              trauma: isGuard ? 0.44 : 0.72,
              stopMs: isGuard ? 48 : 68,
              stopTarget: 'foe',
              flashColor: isGuard ? 0x4584c4 : 0xd92b1e,
              flashAlpha: isGuard ? 0.2 : 0.28,
            });
          }
        }

        // Neutral telegraph SFX & countdown ticks detected from state transitions.
        if (match.phase === 'neutral') {
          if (match.task?.kind === 'jump' && prevJumpTaskAtRef.current !== match.task.shownAt) {
            prevJumpTaskAtRef.current = match.task.shownAt;
            play('jumpWhoosh');
          }
          const up = match.upcomingTask;
          if (up?.kind === 'whiff' && up.windupMs > 0 && nowMs >= up.at - up.windupMs && prevWhiffWindupAtRef.current !== up.at) {
            prevWhiffWindupAtRef.current = up.at;
            play('whiffSwing');
          }
          const offenseOpen = match.offenseWindowUntil !== null && nowMs <= match.offenseWindowUntil;
          if (offenseOpen && !prevOffenseOpenRef.current) {
            play('offenseReady');
            addJuice({ trauma: 0.12, stopMs: 0, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.1 });
          }
          prevOffenseOpenRef.current = offenseOpen;

          const roundLen = timing.round + (match.level.id === 'intro' ? timing.introBonusTime : 0);
          const leftMs = match.roundEndsAt === 0 ? roundLen : match.roundEndsAt - nowMs;
          const sec = Math.max(0, Math.ceil(leftMs / 1000));
          if (sec !== prevCountdownSecRef.current) {
            if (prevCountdownSecRef.current !== null && sec >= 1 && sec <= 5) {
              play('uiClick', { rate: 1.25, gain: 0.42 });
            }
            prevCountdownSecRef.current = sec;
          }
        } else {
          prevOffenseOpenRef.current = false;
          prevCountdownSecRef.current = null;
        }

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

  const pad = (control: Control, label: string, name: string, className: string, extra = '', sub?: string) => {
    const held = match.gate.held(control);
    return (
      <button
        className={`pad pad-control-${control} ${className} ${extra} ${held ? 'held' : ''}`}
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
        <span className="pad-main">{label}</span>
        {sub && <span className="pad-sub">{sub}</span>}
      </button>
    );
  };

  const now = clock.current;
  const inHitStop = !reducedMotion && now < hitStopUntil.current && hitStopFrozenNow.current !== null;
  const visualNow = inHitStop ? hitStopFrozenNow.current! : now;
  const elapsed = now - match.phaseStartedAt;
  const { phase, slot, task } = match;
  const decision = phase === 'result' || phase === 'resume' ? match.lastDecision() : undefined;
  const interrupted =
    slot !== null && (phase === 'cutIn' || phase === 'decide' || phase === 'shimmyConfirm' || decision !== undefined);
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
  const offenseOutOfGauge = offenseLit && match.offenseCost === 1 && match.offenseGauge <= 0;
  const offenseEmptyBanner = phase === 'neutral' && now - match.lastOffenseEmptyAt < 650;
  const taskFill =
    phase === 'neutral' && task !== null
      ? Math.max(0, Math.min(1, 1 - (now - task.shownAt) / match.taskLimitFor(task.kind)))
      : 0;
  const decodedCount = match.slots.filter((s) => match.slotStatus(s.id) === 'read').length;

  const keiseiFeedback =
    phase === 'neutral' && match.lastKeisei && now - match.lastKeisei.at < 540 ? match.lastKeisei : null;
  const feedbackDuration = match.level.id === 'intro' ? 1200 : 620;
  const feedback =
    !keiseiFeedback &&
    !offenseEmptyBanner &&
    phase === 'neutral' &&
    match.lastTask &&
    now - match.lastTask.at < feedbackDuration
      ? match.lastTask
      : null;

  const impactMs = 260;
  const pulseFrom = (at: number | undefined) => (at === undefined ? 0 : Math.max(0, 1 - (now - at) / impactMs));
  const impact = Math.max(
    feedback?.result === 'hit' ? pulseFrom(feedback.at) : 0,
    keiseiFeedback?.result === 'hit' ? pulseFrom(keiseiFeedback.at) : 0,
    read && phase === 'result' ? pulseFrom(match.phaseStartedAt) : 0,
  );

  // Smooth multi-frequency sin trauma² camera shake.
  const t2 = reducedMotion ? 0 : trauma.current * trauma.current;
  const shakeX = t2 * (Math.sin(now * 0.072) * 12 + Math.sin(now * 0.121) * 5);
  const shakeY = t2 * (Math.cos(now * 0.089) * 8 + Math.sin(now * 0.149) * 4);

  const showHints = hintsOn && match.level.id === 'intro';
  const slotHistory = slot ? match.slotHistory(slot.id) : [];
  const slotAdvised = slot ? match.slotAdvice(slot.id) : [];
  const showLearningStrip =
    phase === 'decide' && slot !== null && (showHints || match.level.id === 'middle');
  const shimmyPrompt = phase === 'shimmyConfirm' ? match.shimmyPrompt : null;

  const hintFor = (control: Control): boolean => {
    if (!showHints) return false;
    if (shimmyPrompt) return control === shimmyPrompt.requiredControl;
    if (phase === 'decide' && slot && slotHistory.length > 0) {
      if (control === 'light') return slotAdvised.includes('meaty') || slotAdvised.includes('delayed');
      if (control === 'throw') return slotAdvised.includes('throw');
      if (control === 'back') return slotAdvised.includes('shimmy');
      return false;
    }
    if (phase !== 'neutral') return false;
    if (task) {
      if (control === 'heavy') return task.kind === 'jump' || task.kind === 'whiff';
      if (control === 'down') return task.kind === 'jump';
      if (control === 'back') return task.kind === 'whiff';
      if (control === 'light') return task.kind === 'rush';
      return false;
    }
    if (offenseLit && !offenseOutOfGauge) return control === 'offense';
    return control === 'light' && match.canPokeNow(now) && match.distance <= keiseiReach;
  };
  const decideDims: Control[] = ['up', 'down', 'heavy', 'forward', 'offense'];
  const shimmyDims: Control[] = ['up', 'down', 'back', 'forward', 'light', 'offense'];
  const rivalStampKey = shimmyPrompt?.observation ?? null;
  const rivalStamp = rivalStampKey ? rivalActionLabels[rivalStampKey] ?? null : null;

  // Right-side COUNTER / PUNISH fighting-game callout.
  let combatTag: { kind: 'counter' | 'punish'; en: string; ja: string } | null = null;
  if (phase === 'result' && decision) {
    if (decision.shimmyConfirmed || decision.observation === 'parryThrown') {
      combatTag = { kind: 'punish', en: 'PUNISH', ja: 'パニッシュ' };
    } else if (decision.observation === 'counterHit') {
      combatTag = { kind: 'counter', en: 'COUNTER', ja: 'カウンター' };
    }
  } else if (feedback?.result === 'hit') {
    if (feedback.kind === 'whiff') {
      combatTag = { kind: 'punish', en: 'PUNISH', ja: 'パニッシュ' };
    } else if (feedback.kind === 'rush') {
      combatTag = { kind: 'counter', en: 'COUNTER', ja: 'カウンター' };
    }
  }

  let banner: ReactNode = null;
  const roundKanji = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
  if (phase === 'roundStart') {
    const showScout = match.round === 1;
    banner = (
      <div className={showScout ? 'banner with-scout' : 'banner'}>
        <span className="banner-en">いざ尋常に</span>
        <span className="banner-ja">第{roundKanji[match.round] ?? match.round}戦</span>
        {showScout && (
          <div className="scout-card" role="status">
            <span className="scout-title">事前偵察（重ね打撃への初動反応）</span>
            <div className="scout-rows">
              {match.slots.map((s) => {
                const seen = match.scout[s.id];
                const rival = seen ? rivalActionLabels[seen.observation] : null;
                const adv =
                  match.level.id === 'intro' && hintsOn ? match.slotAdvice(s.id).map(optionLabel).join('・') : '';
                return (
                  <div key={s.id} className="scout-row">
                    <span className="seal small scout-seal" style={{ background: s.color }}>
                      {s.kanji}
                    </span>
                    <span className="scout-slot">{s.label}</span>
                    <span className="scout-arrow">{seen ? `${optionLabel(seen.option)} →` : ''}</span>
                    <strong className={`scout-obs tone-${rival?.tone ?? 'guard'}`}>
                      {rival?.ja ?? (seen ? observationLabels[seen.observation] : '')}
                    </strong>
                    {adv && <span className="scout-hint">▶ {adv}を狙え</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
  if (phase === 'roundBreak') {
    banner = (
      <div className="banner">
        <span className="banner-en">一息入れよ</span>
        <span className="banner-ja">仕切り直し</span>
      </div>
    );
  }

  return (
    <div className="game">
      {/* === Samurai Fighting-Game Top Battle Bar (Score + 3-Bar Chase Gauge + Clue Board) === */}
      <header className="battle-bar">
        <div className="bar-wing left">
          <div className="bar-meta">
            <span className="fighter-tag p1">
              己 <small>YOU</small>
            </span>
            <span className="round-orbs" aria-label={`第 ${match.round} / ${config.rounds} 戦`}>
              {Array.from({ length: config.rounds }, (_, i) => (
                <i
                  key={i}
                  className={i + 1 < match.round ? 'orb done' : i + 1 === match.round ? 'orb current' : 'orb'}
                />
              ))}
            </span>
            <span className="score-pill">{match.score} PTS</span>
            {streakRef.current >= 2 && (
              <div className="chain-counter inline" key={streakRef.current} aria-hidden="true">
                <strong>{streakRef.current}</strong> <span>連撃</span>
              </div>
            )}
            {offenseLit && !offenseOutOfGauge && (
              <span className="bar-alert gold">{match.offenseCost === 0 ? '無料追撃！' : '追撃！'}</span>
            )}
          </div>
          <div
            className={`chase-row prominent ${offenseEmptyBanner ? 'empty-flash' : ''} ${offenseLit && !offenseOutOfGauge ? 'ignited' : ''}`}
            aria-label={`追撃ゲージ ${match.offenseGauge}/${maxOffenseGauge}`}
          >
            <span className="chase-label">追撃</span>
            <div className="chase-pips">
              {Array.from({ length: maxOffenseGauge }, (_, i) => (
                <i key={i} className={i < match.offenseGauge ? 'chase-pip filled' : 'chase-pip spent'} />
              ))}
            </div>
            <span className="chase-count">
              {match.offenseGauge}/{maxOffenseGauge}
            </span>
          </div>
        </div>

        <div className={`arcade-clock ${secondsLeft <= 5 ? 'critical' : secondsLeft <= 10 ? 'warning' : ''}`}>
          <span className="clock-label">刻</span>
          <span className="clock-num">{secondsLeft}</span>
        </div>

        <div className="bar-wing right">
          <div className="bar-meta right">
            {phase === 'neutral' && task && <span className="bar-alert red">{taskLabels[task.kind]}！</span>}
            {interrupted && slot && <span className="bar-alert slot">{slotEnglish[slot.id] ?? slot.id}</span>}
            <span className="level-chip">{levelBadges[match.level.id] ?? match.level.id}</span>
            <span className="fighter-tag p2">
              <small>RIVAL</small> 敵
            </span>
          </div>
          {phase === 'neutral' && task ? (
            <div className="gauge p2 danger">
              <div className="gauge-fill" style={{ width: `${Math.round(taskFill * 100)}%` }} />
            </div>
          ) : (
            <div className="clue-board" aria-label={`癖解明 ${decodedCount}/${match.slots.length}`}>
              {match.slots.map((s) => {
                const st = match.slotStatus(s.id);
                return (
                  <span key={s.id} className={`clue-chip ${st}`}>
                    <b style={{ background: s.color }}>{s.kanji}</b>
                    <em>{st === 'read' ? '読' : st === 'seen' ? '観' : '未'}</em>
                  </span>
                );
              })}
              <div className="clue-bar">
                <div className="clue-bar-fill" style={{ width: `${Math.round((decodedCount / match.slots.length) * 100)}%` }} />
              </div>
            </div>
          )}
        </div>
      </header>

      <div className="hud-utils">
        {match.level.id === 'intro' && (
          <button
            className="hud-util"
            aria-pressed={hintsOn}
            onClick={() => {
              unlockAudio();
              play('uiClick');
              onToggleHints();
            }}
          >
            ヒント: {hintsOn ? 'あり' : 'なし'}
          </button>
        )}
        <button
          className="hud-util"
          onClick={() => {
            unlockAudio();
            play('uiClick');
            pause(true);
          }}
        >
          一時停止
        </button>
        <button
          className="hud-util hud-quit"
          onClick={() => {
            unlockAudio();
            play('uiClick');
            onQuit();
          }}
        >
          やめる
        </button>
      </div>

      <Stage
        view={view}
        scale={scale}
        now={reducedMotion ? 0 : visualNow}
        realNow={reducedMotion ? 0 : now}
        impact={reducedMotion ? 0 : impact}
        shakeX={shakeX}
        shakeY={shakeY}
        flashAlpha={reducedMotion ? 0 : flashState.current.alpha}
        flashColor={flashState.current.color}
        hitStopTarget={inHitStop ? hitStopTargetRef.current : null}
        issenAlpha={reducedMotion ? 0 : issenAlphaRef.current}
      />

      {view.preview && (
        <div className="preview-badge" style={{ opacity: view.preview.alpha }}>
          <span className="seal small preview-seal" style={{ background: view.preview.color }}>
            {view.preview.kanji}
          </span>
        </div>
      )}

      {phase === 'neutral' && task && (
        <div className={`task-mark kind-${task.kind}`} aria-label={taskLabels[task.kind]}>
          <span className="task-mark-glyph">{taskLabels[task.kind]}</span>
          <span className="task-mark-en">{taskEnglish[task.kind]}</span>
        </div>
      )}

      {offenseEmptyBanner && (
        <div className="task-feedback whiff">
          <span className="fb-ja">ゲージ枯渇！</span>
          <span className="fb-en">NO GAUGE</span>
        </div>
      )}
      {feedback && (
        <div className={`task-feedback ${feedback.result}`}>
          {feedback.result === 'hit' ? (
            <>
              <span className="fb-ja">{counterCallouts[feedback.kind].ja}</span>
              <span className="fb-en">{counterCallouts[feedback.kind].en}</span>
            </>
          ) : (
            <>
              <span className="fb-ja">失</span>
              <span className="fb-en">MISS</span>
              {feedback.reason && (
                <span className="task-feedback-reason">
                  {failureReasonLabels[feedback.reason]}
                  {match.level.id === 'intro' && ` ・ ${taskCorrectInputLabels[feedback.kind]}`}
                </span>
              )}
            </>
          )}
        </div>
      )}
      {keiseiFeedback && (
        <div
          className={`task-feedback ${
            keiseiFeedback.result === 'hit' ? 'bonus' : keiseiFeedback.result === 'whiff' ? 'whiff' : 'guard'
          }`}
        >
          {keiseiFeedback.result === 'hit' ? (
            <>
              <span className="fb-ja">当！</span>
              <span className="fb-en">HIT</span>
            </>
          ) : keiseiFeedback.result === 'whiff' ? (
            <>
              <span className="fb-ja">空振り！</span>
              <span className="fb-en">WHIFF</span>
            </>
          ) : (
            <>
              <span className="fb-ja">守</span>
              <span className="fb-en">GUARD</span>
            </>
          )}
        </div>
      )}

      {interrupted && slot && !decision && !shimmyPrompt && (
        <div className={`cutin ${phase === 'cutIn' ? 'combo' : ''}`} key={match.decisions.length}>
          <span className="seal" style={{ background: slot.color }}>
            {slot.kanji}
          </span>
          <div className="cutin-text">
            {phase === 'cutIn' && <span className="cutin-en">攻勢一閃</span>}
            <span className="cutin-label">{slot.label}</span>
          </div>
          {phase === 'decide' && (
            <span className={`stance-tag stance-${slot.id.toLowerCase()}`}>{slotStanceLabels[slot.id] ?? slot.id}</span>
          )}
        </div>
      )}

      {showLearningStrip && slot && (
        <div className="learning-strip" role="status">
          {slotHistory.length === 0 ? (
            <span>初見：打撃・投げで反応を見よう</span>
          ) : (
            <>
              <span>
                前回：{optionLabel(slotHistory.at(-1)!.option)} → {observationLabels[slotHistory.at(-1)!.observation]}
              </span>
              {showHints && slotAdvised.length > 0 && (
                <strong className="learning-next">▶ 次は【{slotAdvised.map(optionLabel).join('・')}】！</strong>
              )}
            </>
          )}
        </div>
      )}

      {shimmyPrompt && (
        <div className="shimmy-confirm-bar" role="status">
          <span className="shimmy-confirm-text">
            {shimmyPrompt.observation === 'parryWhiff'
              ? 'パリィ空振り！ → 投でパニカン！'
              : shimmyPrompt.observation === 'reversalWhiff'
                ? '無敵スカり！ → 強で確反！'
                : '投げスカり！ → 強で確反！'}
          </span>
          <div className="limit-track">
            <div
              className="limit-fill"
              style={{
                width: `${Math.max(0, Math.min(1, (shimmyPrompt.deadlineAt - now) / Math.max(1, shimmyPrompt.deadlineAt - shimmyPrompt.startedAt))) * 100}%`,
              }}
            />
          </div>
        </div>
      )}

      {rivalStamp && (
        <div className={`rival-callout tone-${rivalStamp.tone}`} role="status">
          <span className="rival-callout-ja">{rivalStamp.ja}</span>
          <span className="rival-callout-en">{rivalStamp.en}</span>
        </div>
      )}

      {combatTag && (
        <div className={`combat-tag kind-${combatTag.kind}`} role="status">
          <span className="combat-tag-en">{combatTag.en}</span>
          <span className="combat-tag-ja">{combatTag.ja}</span>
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

      {decision && (() => {
        const rival = decision.observation ? rivalActionLabels[decision.observation] ?? null : null;
        const resultSlot = decision.slotId ? match.slots.find((s) => s.id === decision.slotId) : null;
        const nextAdvised =
          match.level.id === 'intro' && hintsOn && decision.slotId ? match.slotAdvice(decision.slotId) : [];
        const trueHabitLabel = sf6.habits.find((h) => h.id === decision.habitId)?.label ?? decision.habitId;
        const trueBestLabels = bestOptions(sf6, match.level, decision.habitId).map(optionLabel).join('・');
        const showAnswer = decision.informed || match.level.id === 'intro' || match.level.id === 'middle';
        const isBad = decision.shimmyFailed || decision.verdict === 'miss' || decision.verdict === 'timeout';
        const chipLabel = decision.shimmyFailed
          ? '✕ 確反ミス！'
          : decision.verdict === 'read'
            ? '◎ 最適解！読み切り'
            : decision.verdict === 'safe'
              ? '○ 堅実な選択'
              : decision.verdict === 'probe'
                ? '△ 様子見'
                : decision.verdict === 'repeat'
                  ? '△ 単調'
                  : decision.verdict === 'lucky'
                    ? '△ たまたま成功'
                    : decision.verdict === 'timeout'
                      ? '✕ 時間切れ'
                      : '✕ 悪手・見落とし';
        return (
          <div className={`result-callout-stack ${decision.verdict}`} role="status">
            <div className={`verdict-chip ${isBad ? 'miss' : decision.verdict}`}>
              <strong>{chipLabel}</strong>
            </div>
            {rival ? (
              <div className={`rival-hero tone-${rival.tone}`}>
                <span className="rival-hero-ja">{rival.ja}</span>
                <span className="rival-hero-en">{rival.en}</span>
              </div>
            ) : decision.observation ? (
              <div className="rival-hero tone-guard">
                <span className="rival-hero-ja">相手：{observationLabels[decision.observation]}</span>
              </div>
            ) : null}
            {decision.shimmyFailed && (
              <span className="verdict-detail">
                正しくは {decision.observation === 'parryWhiff' ? '投' : '強'}
              </span>
            )}
            {showAnswer && (
              <span className={`answer-reveal-pill ${isBad ? 'bad' : decision.verdict === 'read' ? 'good' : ''}`}>
                答え：相手は「{trueHabitLabel}」 → 最適は <b>{trueBestLabels}◎</b>
              </span>
            )}
            {!decision.shimmyFailed && resultSlot && nextAdvised.length > 0 && (
              <span className="next-advice-pill">
                ▶ 次の「{resultSlot.kanji}」は 【{nextAdvised.map(optionLabel).join('・')}】 を狙え！
              </span>
            )}
          </div>
        );
      })()}
      {banner}

      <div className={phase === 'cutIn' ? 'controls locked' : 'controls'}>
        {controlScheme === 'stick' ? (
          <VirtualStick
            match={match}
            clock={clock}
            paused={paused}
            dim={
              shimmyPrompt
                ? (['up', 'down', 'forward', 'back'] as const)
                : phase === 'decide'
                  ? (['up', 'down', 'forward'] as const)
                  : []
            }
          />
        ) : (
          <div className="dpad-cluster">
            {pad(
              'back',
              phase === 'decide' ? 'シミー' : '◀',
              '後ろ',
              'pad-back',
              [
                phase === 'decide' && 'small-label',
                hintFor('back') && 'hint',
                shimmyPrompt && shimmyDims.includes('back') && 'dim',
              ]
                .filter(Boolean)
                .join(' '),
              phase === 'decide' ? 'SHIMMY' : undefined,
            )}
            {pad(
              'forward',
              '▶',
              '前',
              'pad-forward',
              (phase === 'decide' && decideDims.includes('forward')) || (shimmyPrompt && shimmyDims.includes('forward'))
                ? 'dim'
                : '',
            )}
            {pad(
              'up',
              '▲',
              '上',
              'pad-up',
              (phase === 'decide' && decideDims.includes('up')) || (shimmyPrompt && shimmyDims.includes('up')) ? 'dim' : '',
            )}
            {pad(
              'down',
              '▼',
              'しゃがみ',
              'pad-down',
              [
                hintFor('down') && 'hint',
                ((phase === 'decide' && decideDims.includes('down')) || (shimmyPrompt && shimmyDims.includes('down'))) && 'dim',
              ]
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
          [
            (hintFor('heavy') || shimmyPrompt?.requiredControl === 'heavy') && 'hint',
            shimmyPrompt?.requiredControl === 'heavy' && 'glow',
            phase === 'decide' && decideDims.includes('heavy') && 'dim',
          ]
            .filter(Boolean)
            .join(' '),
          shimmyPrompt?.requiredControl === 'heavy' ? '確反！' : 'HP',
        )}
        {pad(
          'throw',
          phase === 'decide' ? '投げ' : '投',
          '投げ',
          positionOf('throw'),
          [
            phase === 'decide' && 'small-label',
            (hintFor('throw') || shimmyPrompt?.requiredControl === 'throw') && 'hint',
            shimmyPrompt?.requiredControl === 'throw' && 'glow',
            shimmyPrompt && shimmyPrompt.requiredControl !== 'throw' && 'dim',
          ]
            .filter(Boolean)
            .join(' '),
          shimmyPrompt?.requiredControl === 'throw' ? '確反！' : phase === 'decide' ? 'THROW' : 'TH',
        )}
        {pad(
          'light',
          phase === 'decide' ? '打撃' : '弱',
          '弱攻撃',
          positionOf('light'),
          [
            hintFor('light') && 'hint',
            phase === 'decide' && 'small-label',
            shimmyPrompt && shimmyDims.includes('light') && 'dim',
          ]
            .filter(Boolean)
            .join(' '),
          phase === 'decide' ? 'STRIKE' : 'LP',
        )}
        {pad(
          'offense',
          '追',
          '追撃',
          positionOf('offense'),
          [
            offenseLit && !offenseOutOfGauge && 'glow',
            offenseOutOfGauge && 'empty-warn',
            ((phase === 'decide' && decideDims.includes('offense')) || (shimmyPrompt && shimmyDims.includes('offense'))) &&
              'dim',
          ]
            .filter(Boolean)
            .join(' '),
          offenseOutOfGauge ? '枯渇' : offenseLit ? (match.offenseCost === 0 ? '無料！' : '今！') : 'CHASE',
        )}
      </div>

      {isPaused && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">GAME PAUSED</span>
            <h2 className="overlay-title">一時停止中</h2>
            {match.voided && <p className="overlay-warn">選択中に停止したため、この試合は無効です</p>}
            <div className="row">
              <button
                className="button"
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  onQuit();
                }}
              >
                試合をやめる
              </button>
              <button
                className="button primary large"
                onClick={() => {
                  unlockAudio();
                  play('uiConfirm');
                  resume();
                }}
              >
                再開する
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
