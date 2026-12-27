import { useEffect, useRef, useState, type ReactNode } from 'react';
import { bestOptions } from '../core/judge';
import { Match, maxOffenseGauge, timing, type MatchConfig, type MatchEvent } from '../core/match';
import type { TaskKind } from '../core/neutral';
import { assistFor, type OptionId } from '../core/types';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import { newRunId, type ButtonLayout, type ControlScheme } from '../storage';
import { AttackPad, PadButton, type PadInput } from './AttackPad';
import { play, unlockAudio } from './audio';
import { keyMap } from './keyboard';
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
import { failureReasonLabels, gradeMarks, rivalActionLabels, taskCorrectInputLabels } from './text';
import { VirtualStick } from './VirtualStick';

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

export interface MatchRun {
  runId: string;
  /** Whether hints were on at any time during the match. */
  hintsUsed: boolean;
}

interface Props {
  config: MatchConfig;
  onFinish: (match: Match, run: MatchRun) => void;
  onQuit: () => void;
  scale: number;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  hints: boolean;
  onToggleHints: () => void;
}

/** What can be done before anyone is knocked down, one situation per line. */
const neutralMoves: readonly [string, string][] = [
  ['飛んできた', '▼＋強で落とす'],
  ['突っ込んできた', '弱で止める'],
  ['大振りをスカした', '◀→強で差し返す'],
  ['何もないとき', '◀▶で間合い／弱・強で牽制'],
  ['返した・当たった', '追が光ったら押して攻める'],
];

function NeutralGuide() {
  return (
    <dl className="neutral-guide">
      <div className="neutral-guide-title">立ち回りでできること</div>
      {neutralMoves.map(([when, then]) => (
        <div key={when} className="neutral-move">
          <dt>{when}</dt>
          <dd>{then}</dd>
        </div>
      ))}
    </dl>
  );
}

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
  const [match] = useState(() => new Match(sf6, config, 0));
  const [runId] = useState(newRunId);
  const hintsUsed = useRef(false);
  if (hintsOn) hintsUsed.current = true;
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
      const { observation, verdict, grade, shimmyConfirmed, shimmyFailed } = event.decision;
      if (observation) {
        const fb =
          shimmyConfirmed || shimmyFailed
            ? shimmyOutcomeFeedback(observation, Boolean(shimmyConfirmed), verdict, grade)
            : observationFeedback(observation, verdict, grade);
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
          const b1 = isGuard ? 0.11 : 0.1;
          const b2 = isGuard ? 0.3 : 0.26;
          const b3 = isGuard ? 0.58 : 0.45;
          if (comboBeatRef.current.fired < 1 && p >= b1) {
            comboBeatRef.current.fired = 1;
            addJuice({
              trauma: isGuard ? 0.2 : 0.3,
              stopMs: isGuard ? 22 : 28,
              stopTarget: 'foe',
              flashColor: isGuard ? 0x4584c4 : 0x5ea8e6,
              flashAlpha: 0.14,
            });
          } else if (comboBeatRef.current.fired < 2 && p >= b2) {
            comboBeatRef.current.fired = 2;
            addJuice({
              trauma: isGuard ? 0.3 : 0.45,
              stopMs: isGuard ? 30 : 42,
              stopTarget: 'foe',
              flashColor: isGuard ? 0x4584c4 : 0xf0be4c,
              flashAlpha: isGuard ? 0.14 : 0.2,
            });
          } else if (comboBeatRef.current.fired < 3 && p >= b3) {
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
          finish.current(match, { runId, hintsUsed: hintsUsed.current });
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
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
      if (!control || e.repeat || paused.current) return;
      match.press(control, clock.current);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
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
  }, [match, runId]);

  const padInput: PadInput = {
    held: (control) => match.gate.held(control),
    onPress: (control) => {
      if (!paused.current) match.press(control, clock.current);
    },
    onRelease: (control) => match.release(control),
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

  const assist = assistFor(match.level);
  const showHints = hintsOn && match.level.id === 'intro';
  const slotHistory = slot ? match.slotHistory(slot.id) : [];
  const shimmyPrompt = phase === 'shimmyConfirm' ? match.shimmyPrompt : null;
  const showLearningStrip =
    phase === 'decide' && slot !== null && !decision && !shimmyPrompt && assist.showHistoryStrip && hintsOn;

  const hintFor = (control: Control): boolean => {
    if (!showHints) return false;
    if (shimmyPrompt) return control === shimmyPrompt.requiredControl;
    // Never glow buttons during `decide` so reading choices stay mental, not reflex-based.
    if (phase !== 'neutral') return false;
    if (task) {
      if (control === 'heavy') return task.kind === 'jump' || task.kind === 'whiff';
      if (control === 'down') return task.kind === 'jump';
      if (control === 'back') return task.kind === 'whiff';
      if (control === 'light') return task.kind === 'rush';
      return false;
    }
    if (offenseLit && !offenseOutOfGauge) return control === 'offense';
    // No attack lights up for range: judging the distance is the player's job, for both pokes alike.
    return false;
  };
  const decideDims: Control[] = hasDelayed
    ? ['up', 'down', 'forward', 'offense']
    : ['up', 'down', 'heavy', 'forward', 'offense'];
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
          <div className="scout-card with-guide" role="status">
            <span className="scout-title">相手の癖</span>
            <div className="scout-rows">
              {match.slots.map((s) => {
                const seen = match.scout[s.id];
                const habit = sf6.habits.find((h) => h.id === seen?.habit);
                return (
                  <div key={s.id} className="scout-row">
                    <span className="seal small scout-seal" style={{ background: s.color }}>
                      {s.kanji}
                    </span>
                    <span className="scout-slot">{s.label}</span>
                    <strong className="scout-habit">{habit?.label}</strong>
                  </div>
                );
              })}
            </div>
            <NeutralGuide />
            <button
              className="button primary scout-start"
              autoFocus
              // A held Enter from the previous screen must not skip the briefing.
              onKeyDown={(e) => e.repeat && e.preventDefault()}
              onClick={() => {
                if (paused.current) return;
                unlockAudio();
                play('uiConfirm');
                match.begin(clock.current);
              }}
            >
              開始
            </button>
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
        </div>
      )}
      {feedback && (
        <div className={`task-feedback ${feedback.result}`}>
          {feedback.result === 'hit' ? (
            <span className="fb-ja">{counterCallouts[feedback.kind].ja}</span>
          ) : (
            <>
              <span className="fb-ja">失</span>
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
            <span className="fb-ja">当！</span>
          ) : keiseiFeedback.result === 'whiff' ? (
            <span className="fb-ja">空振り！</span>
          ) : (
            <span className="fb-ja">守</span>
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
            <span>初見：まずは反応を見よう</span>
          ) : (
            slotHistory.at(-1)!.habit ? (
              // Still only what the briefing said: nothing has been tried yet.
              <span>相手の癖：{sf6.habits.find((h) => h.id === slotHistory.at(-1)!.habit)?.label}</span>
            ) : (
              <span>
                前回：{optionLabel(slotHistory.at(-1)!.option)} →{' '}
                {rivalActionLabels[slotHistory.at(-1)!.observation]?.short ??
                  observationLabels[slotHistory.at(-1)!.observation]}
              </span>
            )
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
        </div>
      )}

      {combatTag && (
        <div className={`combat-tag kind-${combatTag.kind}`} role="status">
          <span className="combat-tag-en">{combatTag.en}</span>
        </div>
      )}

      {phase === 'decide' && (
        <div className="limit" aria-hidden="true">
          <div className="limit-track">
            <div className="limit-fill" style={{ width: `${Math.max(0, 1 - elapsed / timing.decide) * 100}%` }} />
          </div>
        </div>
      )}

      {decision && (() => {
        const rival = decision.observation ? rivalActionLabels[decision.observation] ?? null : null;
        const myAction = decision.option ? optionLabel(decision.option) : '時間切れ';
        const foeAction = rival?.short ?? (decision.observation ? observationLabels[decision.observation] : '―');
        const foeTextRevealed =
          assist.foeTextMode === 'immediate' ||
          (assist.foeTextMode === 'delayed' && now - match.phaseStartedAt >= 500);
        const foeDisplay = foeTextRevealed ? foeAction : assist.foeTextMode === 'hidden' ? '動きで判別' : '？？？';
        const effectiveGrade =
          decision.shimmyFailed || decision.verdict === 'timeout'
            ? 'loss'
            : (decision.grade ?? (decision.verdict === 'read' ? 'big' : decision.verdict === 'safe' ? 'gain' : decision.verdict === 'miss' ? 'loss' : 'none'));
        const subBadge = decision.shimmyFailed
          ? '確反ミス'
          : decision.verdict === 'timeout'
            ? '時間切れ'
            : decision.verdict === 'read'
              ? '読み切り！'
              : decision.verdict === 'miss' && effectiveGrade !== 'loss'
                ? '最適逃し'
                : null;
        const trueHabitLabel = sf6.habits.find((h) => h.id === decision.habitId)?.label ?? decision.habitId;
        const trueBestLabels = bestOptions(sf6, match.level, decision.habitId).map(optionLabel).join('・');
        const showCoach =
          !decision.shimmyFailed &&
          effectiveGrade !== 'big' &&
          decision.verdict !== 'read' &&
          (assist.coachMode === 'always'
            ? hintsOn
            : assist.coachMode === 'missOnly'
              ? effectiveGrade === 'loss' || decision.verdict === 'miss'
              : false);
        return (
          <div className="result-editorial" role="status" key={match.decisions.length}>
            <div className="matchup-card">
              <div className="matchup-side me">
                <span className="matchup-eyebrow">己</span>
                <strong className="matchup-move">{myAction}</strong>
              </div>
              <span className="matchup-x" aria-hidden="true">
                ×
              </span>
              <div className={`matchup-side foe tone-${rival?.tone ?? 'guard'}`}>
                <span className="matchup-eyebrow">敵</span>
                <strong className={`matchup-move ${foeTextRevealed ? '' : 'masked'}`}>{foeDisplay}</strong>
              </div>
            </div>
            <div className={`grade-stamp grade-${effectiveGrade}`}>
              <span className="grade-symbol">{gradeMarks[effectiveGrade]}</span>
            </div>
            {subBadge && <span className={`grade-sub-badge grade-${effectiveGrade}`}>{subBadge}</span>}
            {decision.shimmyFailed && (
              <span className="result-coach-line bad">
                確反は【{decision.observation === 'parryWhiff' ? '投' : '強'}】
              </span>
            )}
            {showCoach && (
              <span className={`result-coach-line ${effectiveGrade === 'loss' ? 'bad' : ''}`}>
                {assist.coachMode === 'always'
                  ? `▶ ${trueHabitLabel}には【${trueBestLabels}】`
                  : `最適：【${trueBestLabels}】`}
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
            <PadButton
              control="back"
              label={phase === 'decide' ? 'シミー' : '◀'}
              name="後ろ"
              className="pad-back"
              extra={[
                phase === 'decide' && 'small-label',
                hintFor('back') && 'hint',
                shimmyPrompt && shimmyDims.includes('back') && 'dim',
              ]
                .filter(Boolean)
                .join(' ')}
              sub={phase === 'decide' ? 'SHIMMY' : undefined}
              {...padInput}
            />
            <PadButton
              control="forward"
              label="▶"
              name="前"
              className="pad-forward"
              extra={(phase === 'decide' && decideDims.includes('forward')) || (shimmyPrompt && shimmyDims.includes('forward'))
                ? 'dim'
                : ''}
              {...padInput}
            />
            <PadButton
              control="up"
              label="▲"
              name="上"
              className="pad-up"
              extra={(phase === 'decide' && decideDims.includes('up')) || (shimmyPrompt && shimmyDims.includes('up')) ? 'dim' : ''}
              {...padInput}
            />
            <PadButton
              control="down"
              label="▼"
              name="しゃがみ"
              className="pad-down"
              extra={[
                hintFor('down') && 'hint',
                ((phase === 'decide' && decideDims.includes('down')) || (shimmyPrompt && shimmyDims.includes('down'))) && 'dim',
              ]
                .filter(Boolean)
                .join(' ')}
              {...padInput}
            />
          </div>
        )}
        <AttackPad
          layout={buttonLayout}
          faces={{
            heavy: {
              label: phase === 'decide' && hasDelayed ? '遅らせ' : '強',
              extra: [
                phase === 'decide' && hasDelayed && 'small-label',
                (hintFor('heavy') || shimmyPrompt?.requiredControl === 'heavy') && 'hint',
                shimmyPrompt?.requiredControl === 'heavy' && 'glow',
                ((phase === 'decide' && decideDims.includes('heavy')) ||
                  (shimmyPrompt && shimmyPrompt.requiredControl !== 'heavy')) &&
                  'dim',
              ]
                .filter(Boolean)
                .join(' '),
              sub: shimmyPrompt?.requiredControl === 'heavy' ? '確反！' : phase === 'decide' && hasDelayed ? 'DELAY' : 'HP',
            },
            throw: {
              label: phase === 'decide' ? '投げ' : '投',
              extra: [
                phase === 'decide' && 'small-label',
                (hintFor('throw') || shimmyPrompt?.requiredControl === 'throw') && 'hint',
                shimmyPrompt?.requiredControl === 'throw' && 'glow',
                shimmyPrompt && shimmyPrompt.requiredControl !== 'throw' && 'dim',
              ]
                .filter(Boolean)
                .join(' '),
              sub: shimmyPrompt?.requiredControl === 'throw' ? '確反！' : phase === 'decide' ? 'THROW' : 'TH',
            },
            light: {
              label: phase === 'decide' ? (hasDelayed ? '重ね' : '打撃') : '弱',
              extra: [
                hintFor('light') && 'hint',
                phase === 'decide' && 'small-label',
                shimmyPrompt && shimmyDims.includes('light') && 'dim',
              ]
                .filter(Boolean)
                .join(' '),
              sub: phase === 'decide' ? (hasDelayed ? 'MEATY' : 'STRIKE') : 'LP',
            },
            offense: {
              label: '追',
              extra: [
                offenseLit && !offenseOutOfGauge && 'glow',
                offenseOutOfGauge && 'empty-warn',
                ((phase === 'decide' && decideDims.includes('offense')) || (shimmyPrompt && shimmyDims.includes('offense'))) &&
                  'dim',
              ]
                .filter(Boolean)
                .join(' '),
              sub: offenseOutOfGauge ? '枯渇' : offenseLit ? (match.offenseCost === 0 ? '無料！' : '今！') : 'CHASE',
            },
          }}
          {...padInput}
        />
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
                autoFocus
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
