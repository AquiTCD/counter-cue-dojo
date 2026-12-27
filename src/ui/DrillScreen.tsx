import { useEffect, useMemo, useRef, useState } from 'react';
import { Drill, drillPresets, type DrillEvent, type DrillMode, type DrillPresetId } from '../core/drill';
import { bestOptions } from '../core/judge';
import type { OptionId } from '../core/types';
import type { Control } from '../input/gate';
import { observationLabels, sf6 } from '../packs/sf6';
import { canDeal } from '../core/scheduler';
import { newRunId, recordDrill, type ButtonLayout, type ControlScheme } from '../storage';
import { AttackPad, PadButton, type PadInput } from './AttackPad';
import { play, unlockAudio } from './audio';
import { keyMap } from './keyboard';
import { observationFeedback, playScheduled, shimmyOutcomeFeedback, type HitStopTarget, type JuiceBurst } from './feedback';
import { Stage } from './pixi/FighterSprite';
import { drillStageView } from './pixi/stageView';
import { gradeMarks, percent, rivalActionLabels } from './text';
import { ShimmyConfirmBar } from './ShimmyConfirmBar';
import { VirtualStick } from './VirtualStick';

const slotStanceLabels: Record<string, string> = { A: 'DOWN・起き攻め', B: '立ちガード有利' };
const portraitQuery = '(orientation: portrait)';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';

const optionLabel = (id: OptionId) => sf6.options.find((o) => o.id === id)?.label ?? id;
const habitLabel = (id: string) => sf6.habits.find((h) => h.id === id)?.label ?? id;
const formatSec = (ms: number | null) => (ms === null ? '―' : `${(ms / 1000).toFixed(2)}s`);

const presetOrder: DrillPresetId[] = ['basic', 'standard', 'full'];

function detectPreset(selected: readonly string[]): DrillPresetId | null {
  const s = [...selected].sort().join(',');
  for (const id of presetOrder) {
    if ([...drillPresets[id].habitIds].sort().join(',') === s) return id;
  }
  return null;
}

interface Props {
  levelId: string;
  scale: number;
  controlScheme: ControlScheme;
  buttonLayout: ButtonLayout;
  hints: boolean;
  onChangeLevel: (levelId: string) => void;
  onPlayMatch: () => void;
  onQuit: () => void;
}

export function DrillScreen({
  levelId,
  scale,
  controlScheme,
  buttonLayout,
  hints: hintsOn,
  onPlayMatch,
  onQuit,
}: Props) {
  const defaultPreset: DrillPresetId = levelId === 'intro' ? 'basic' : levelId === 'middle' ? 'standard' : 'full';
  const [stage, setStage] = useState<'setup' | 'running'>('setup');
  const [mode, setMode] = useState<DrillMode>('reflex');
  const [reps, setReps] = useState(20);
  const [selectedHabits, setSelectedHabits] = useState<string[]>(() => [...drillPresets[defaultPreset].habitIds]);
  const [showMemoryStrip, setShowMemoryStrip] = useState(hintsOn);
  const [runKey, setRunKey] = useState(0);

  // One id per run, fixed with the set it was started with.
  const { drill, runId, preset } = useMemo(
    () => ({
      drill: new Drill(sf6, levelId, mode, (Date.now() ^ (runKey * 0x9e3779b1)) >>> 0, 0, reps, selectedHabits),
      runId: newRunId(),
      preset: detectPreset(selectedHabits),
    }),
    [levelId, mode, reps, runKey, selectedHabits],
  );
  // A memory run on such a set would be won by holding one button.
  const blocked = mode === 'memory' && !canDeal(sf6, drill.level, drill.slots);
  const clock = useRef(0);
  const paused = useRef(false);
  const [isPaused, setPaused] = useState(false);
  const [reducedMotion] = useState(() => window.matchMedia(reducedMotionQuery).matches);
  const [, setFrame] = useState(0);

  const trauma = useRef(0);
  const hitStopUntil = useRef(0);
  const hitStopFrozenNow = useRef<number | null>(null);
  const hitStopTargetRef = useRef<HitStopTarget>('foe');
  const issenAlphaRef = useRef(0);
  const flashState = useRef<{ alpha: number; color: number }>({ alpha: 0, color: 0xffbe2e });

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

  const handleEvent = (event: DrillEvent) => {
    if (event.type === 'shimmyBait') {
      const obs = event.prompt.observation;
      if (obs === 'parryWhiff') play('parry', { gain: 0.65, rate: 0.9 });
      else if (obs === 'reversalWhiff') {
        play('reversal', { gain: 0.78 });
        play('soft', { delaySec: 0.16 });
      }
      else play('whiffSwing');
      addJuice({ trauma: 0.25, stopMs: 0, stopTarget: 'foe', flashColor: 0xf0be4c, flashAlpha: 0.14 });
    } else if (event.type === 'resolved') {
      const r = event.record;
      if (r.observation) {
        const fb =
          r.shimmyConfirmed || r.shimmyFailed
            ? shimmyOutcomeFeedback(r.observation, Boolean(r.shimmyConfirmed), r.verdict, r.grade)
            : observationFeedback(r.observation, r.verdict, r.grade);
        playScheduled(fb.sounds);
        addJuice(fb.juice);
      } else {
        play('readFail');
        addJuice({ trauma: 0.36, stopMs: 0, stopTarget: 'me', flashColor: 0xd92b1e, flashAlpha: 0.24 });
      }
    }
  };

  const pause = () => {
    // The summary has no clock to stop.
    if (paused.current || drill.phase === 'done') return;
    paused.current = true;
    drill.interrupt();
    setPaused(true);
  };

  const resume = () => {
    unlockAudio();
    drill.resume(clock.current);
    paused.current = false;
    setPaused(false);
  };

  useEffect(() => {
    if (stage !== 'running') return;
    paused.current = false;
    setPaused(false);
    clock.current = 0;
    trauma.current = 0;
    hitStopUntil.current = 0;
    hitStopFrozenNow.current = null;
    issenAlphaRef.current = 0;
    flashState.current = { alpha: 0, color: 0xffbe2e };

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
        drill.tick(clock.current);
        drill.drainEvents().forEach(handleEvent);
      }
      setFrame((n) => n + 1);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const portrait = window.matchMedia(portraitQuery);
    const onHidden = () => document.hidden && pause();
    const onPortrait = () => portrait.matches && pause();
    const onBlur = () => pause();
    const onKey = (e: KeyboardEvent) => {
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
      if (!control || e.repeat || paused.current) return;
      unlockAudio();
      drill.press(control, clock.current);
      drill.drainEvents().forEach(handleEvent);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const control = keyMap(buttonLayout)[e.key.toLowerCase()];
      if (control) drill.release(control);
    };
    onPortrait();
    document.addEventListener('visibilitychange', onHidden);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drill, stage]);

  // Only a finished run is a record; the summary is recomputed on every frame, the save happens once.
  const done = stage === 'running' && drill.phase === 'done';
  useEffect(() => {
    if (!done) return;
    recordDrill(window.localStorage, {
      runId,
      playedAt: new Date().toISOString(),
      summary: drill.summarize(),
      packVersion: sf6.version,
      preset,
      cheatSheet: showMemoryStrip,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, drill]);

  const toggleHabit = (id: string) => {
    setSelectedHabits((prev) => {
      if (prev.includes(id)) {
        if (prev.length <= 2) return prev;
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  };

  if (stage === 'setup') {
    const activePreset = detectPreset(selectedHabits);
    const hasDelayedOption = selectedHabits.some((id) => !drillPresets.basic.habitIds.includes(id));
    return (
      <div className="screen arena-backdrop drill-setup-screen">
        <div className="arcade-panel drill-setup">
          <div className="panel-head">
            <h2>打ち込みドリル設定</h2>
            <span className="panel-en">DRILL SETUP</span>
          </div>

          <div className="drill-setup-body">
            <div className="drill-setup-row">
              <span className="drill-setup-label">モード</span>
              <div className="drill-preset-row">
                <button
                  className={mode === 'reflex' ? 'button selected' : 'button'}
                  aria-pressed={mode === 'reflex'}
                  onClick={() => {
                    unlockAudio();
                    play('uiClick');
                    setMode('reflex');
                  }}
                >
                  型打ち
                </button>
                <button
                  className={mode === 'memory' ? 'button selected' : 'button'}
                  aria-pressed={mode === 'memory'}
                  onClick={() => {
                    unlockAudio();
                    play('uiClick');
                    setMode('memory');
                  }}
                >
                  記憶連戦
                </button>
                <span className="drill-setup-label drill-reps-label">本数</span>
                {[10, 20].map((count) => (
                  <button
                    key={count}
                    className={reps === count ? 'button selected' : 'button'}
                    aria-pressed={reps === count}
                    onClick={() => {
                      unlockAudio();
                      play('uiClick');
                      setReps(count);
                    }}
                  >
                    {count}本
                  </button>
                ))}
                {mode === 'memory' && (
                  <button
                    className={`button drill-cheat-toggle ${showMemoryStrip ? 'selected' : ''}`}
                    aria-pressed={showMemoryStrip}
                    onClick={() => {
                      unlockAudio();
                      play('uiClick');
                      setShowMemoryStrip((v) => !v);
                    }}
                  >
                    カンペ: {showMemoryStrip ? 'ON' : 'OFF'}
                  </button>
                )}
              </div>
            </div>

            <div className="drill-setup-row">
              <span className="drill-setup-label">セット</span>
              <div className="drill-preset-row">
                {presetOrder.map((pid) => {
                  const p = drillPresets[pid];
                  return (
                    <button
                      key={pid}
                      className={activePreset === pid ? 'button selected' : 'button'}
                      aria-pressed={activePreset === pid}
                      onClick={() => {
                        unlockAudio();
                        play('uiClick');
                        setSelectedHabits([...p.habitIds]);
                      }}
                    >
                      {p.short}（{p.habitIds.length}種）
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="drill-setup-row col">
              <span className={blocked ? 'drill-setup-label blocked' : 'drill-setup-label'} role="status">
                {blocked ? '1つの手で全部取れる組です。手癖を足してください / ' : ''}出題する手癖（{selectedHabits.length}種選択中 / 最低2種・{hasDelayedOption ? '4択：遅らせ含む' : '3択：重ね・投げ・シミー'}）
              </span>
              <div className="drill-habit-grid">
                {sf6.habits.map((h) => {
                  const on = selectedHabits.includes(h.id);
                  return (
                    <button
                      key={h.id}
                      className={`drill-habit-chip ${on ? 'active' : ''}`}
                      aria-pressed={on}
                      onClick={() => {
                        unlockAudio();
                        play('uiClick');
                        toggleHabit(h.id);
                      }}
                    >
                      {h.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="panel-foot row">
            <button
              className="button"
              onClick={() => {
                unlockAudio();
                play('uiClick');
                onQuit();
              }}
            >
              戻る
            </button>
            <button
              className="button primary large"
              disabled={blocked}
              onClick={() => {
                unlockAudio();
                play('uiConfirm');
                setRunKey((k) => k + 1);
                setStage('running');
              }}
            >
              打ち込み開始
            </button>
          </div>
        </div>
      </div>
    );
  }

  const padInput: PadInput = {
    held: (control) => drill.gate.held(control),
    onPress: (control) => {
      if (paused.current) return;
      drill.press(control, clock.current);
      drill.drainEvents().forEach(handleEvent);
    },
    onRelease: (control) => drill.release(control),
  };

  const now = clock.current;
  const inHitStop = !reducedMotion && now < hitStopUntil.current && hitStopFrozenNow.current !== null;
  const visualNow = inHitStop ? hitStopFrozenNow.current! : now;
  const elapsed = Math.max(0, now - drill.phaseStartedAt);
  const { phase, slot } = drill;
  const record = phase === 'result' ? drill.lastRecord() : undefined;
  const lastTimed = drill.lastRecord()?.reactionMs ?? null;
  const shimmyPrompt = phase === 'shimmyConfirm' ? drill.shimmyPrompt : null;
  const hasDelayed = drill.level.optionIds.includes('delayed');
  const promptLimit = drill.promptLimitMs();
  const promptRatio = Math.max(0, Math.min(1, 1 - elapsed / Math.max(1, promptLimit)));

  const view = drillStageView(drill, visualNow);
  const t2 = reducedMotion ? 0 : trauma.current * trauma.current;
  const shakeX = t2 * (Math.sin(now * 0.072) * 12 + Math.sin(now * 0.121) * 5);
  const shakeY = t2 * (Math.cos(now * 0.089) * 8 + Math.sin(now * 0.149) * 4);
  const impact = phase === 'result' && record?.correct ? Math.max(0, 1 - elapsed / 260) : 0;

  const isPrompt = phase === 'prompt';
  const promptDims: Control[] = hasDelayed
    ? ['up', 'down', 'forward', 'offense']
    : ['up', 'down', 'heavy', 'forward', 'offense'];
  const shimmyDims: Control[] = ['up', 'down', 'back', 'forward', 'light', 'offense'];
  const slotHistory = drill.slotHistory(slot.id);
  const showLearningStrip = mode === 'memory' && phase === 'prompt' && showMemoryStrip;

  const summary = phase === 'done' ? drill.summarize() : null;

  return (
    <div className="screen arena-backdrop drill-screen">
      <Stage
        view={view}
        scale={scale}
        now={reducedMotion ? 0 : visualNow}
        realNow={reducedMotion ? 0 : now}
        impact={reducedMotion ? 0 : impact}
        shakeX={shakeX}
        shakeY={shakeY}
        hitStopTarget={inHitStop ? hitStopTargetRef.current : null}
        flashAlpha={reducedMotion ? 0 : flashState.current.alpha}
        flashColor={flashState.current.color}
        issenAlpha={reducedMotion ? 0 : issenAlphaRef.current}
      />

      {/* Top compact Drill HUD */}
      <div className="drill-hud">
        <div className="drill-tabs" role="tablist" aria-label="ドリルモード">
          <button
            role="tab"
            aria-selected={mode === 'reflex'}
            className={mode === 'reflex' ? 'drill-tab active' : 'drill-tab'}
            onClick={() => {
              unlockAudio();
              play('uiClick');
              setMode('reflex');
              setRunKey((k) => k + 1);
            }}
          >
            型打ち
          </button>
          <button
            role="tab"
            aria-selected={mode === 'memory'}
            className={mode === 'memory' ? 'drill-tab active' : 'drill-tab'}
            onClick={() => {
              unlockAudio();
              play('uiClick');
              setMode('memory');
              setRunKey((k) => k + 1);
            }}
          >
            記憶連戦
          </button>
        </div>

        <div className="drill-levels">
          <span className="drill-pill num">{selectedHabits.length}手癖</span>
          <button
            className="drill-level"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              setStage('setup');
            }}
          >
            設定
          </button>
        </div>

        <div className="drill-stats">
          <span className="drill-pill num">
            {drill.completed}/{drill.targetReps}
          </span>
          <span className={`drill-pill streak ${drill.streak >= 3 ? 'hot' : ''}`}>{drill.streak}連</span>
          <span className="drill-pill speed">{formatSec(lastTimed)}</span>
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
      </div>

      {/* Opening Scout Briefing (memory mode) */}
      {phase === 'scout' && mode === 'memory' && (
        <div className="banner with-scout">
          <span className="banner-en">記憶連戦</span>
          <span className="banner-ja">開始前</span>
          <div className="scout-card" role="status">
            <span className="scout-title">相手の癖</span>
            <div className="scout-rows">
              {drill.slots.map((s) => {
                const seen = drill.scout[s.id];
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
            <button
              className="button primary scout-start"
              autoFocus
              onKeyDown={(e) => e.repeat && e.preventDefault()}
              onClick={() => {
                if (paused.current) return;
                unlockAudio();
                play('uiConfirm');
                drill.begin(clock.current);
              }}
            >
              開始
            </button>
          </div>
        </div>
      )}

      {/* Ready beat after a pause: what comes next is not decided yet, so nothing hints at it */}
      {phase === 'ready' && (
        <div className="drill-prompt-card" role="status">
          <div className="drill-prompt-head">
            <strong className="drill-habit">構え</strong>
          </div>
        </div>
      )}

      {/* Active Prompt Card — always visible in Drill (no blind text-hiding) */}
      {phase === 'prompt' && (
        <div className="drill-prompt-card" role="status">
          <div className="drill-prompt-head">
            {mode === 'memory' ? (
              <>
                <span className="seal small" style={{ background: slot.color }}>
                  {slot.kanji}
                </span>
                <span className={`stance-tag stance-${slot.id.toLowerCase()}`}>{slotStanceLabels[slot.id] ?? slot.label}</span>
              </>
            ) : (
              <>
                <span className="drill-eyebrow">{drill.isRetry ? '再挑戦' : '敵の癖'}</span>
                <strong className="drill-habit">{habitLabel(drill.habitId)}</strong>
                {drill.isRetry && <span className="drill-retry-badge">RETRY</span>}
              </>
            )}
          </div>
          <div className="drill-timer-bar">
            {/* Shrinks while its hue runs from green through yellow to red. */}
            <i style={{ transform: `scaleX(${promptRatio})`, background: `hsl(${Math.round(promptRatio * 130)} 75% 52%)` }} />
          </div>
        </div>
      )}

      {/* Cheat-sheet learning strip ONLY when enabled in Drill setup */}
      {showLearningStrip && (
        <div className="learning-strip drill-learning" role="status">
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

      {/* Shimmy Punish Confirm Bar */}
      {shimmyPrompt && <ShimmyConfirmBar prompt={shimmyPrompt} now={now} />}

      {/* Result Editorial Matchup Card — always shows opponent text & coach on miss in Drill */}
      {phase === 'result' && record && (() => {
        const rival = record.observation ? rivalActionLabels[record.observation] ?? null : null;
        const myAction = record.option ? optionLabel(record.option) : '時間切れ';
        const foeAction = rival?.short ?? (record.observation ? observationLabels[record.observation] : '―');
        const effectiveGrade = record.shimmyFailed || record.verdict === 'timeout' ? 'loss' : record.grade;
        const subBadge = record.shimmyFailed
          ? '確反ミス'
          : record.verdict === 'timeout'
            ? '時間切れ'
            : record.correct
              ? '正解！'
              : '最適逃し';
        const bestLabels = bestOptions(sf6, drill.level, record.habitId).map(optionLabel).join('・');
        return (
          <div className="result-editorial drill-result" role="status" key={record.index}>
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
                <strong className="matchup-move">{foeAction}</strong>
              </div>
            </div>
            <div className={`grade-stamp grade-${effectiveGrade}`}>
              <span className="grade-symbol">{gradeMarks[effectiveGrade]}</span>
            </div>
            <div className="drill-result-meta">
              <span className={`grade-sub-badge grade-${effectiveGrade}`}>{subBadge}</span>
              {record.reactionMs !== null && <span className="drill-speed-badge">{formatSec(record.reactionMs)}</span>}
            </div>
            {record.shimmyFailed && (
              <span className="result-coach-line bad">
                確反は【{record.observation === 'parryWhiff' ? '投' : '強'}】
              </span>
            )}
            {!record.shimmyFailed && !record.correct && (
              <span className={`result-coach-line ${effectiveGrade === 'loss' ? 'bad' : ''}`}>
                ▶ {habitLabel(record.habitId)}には【{bestLabels}】
              </span>
            )}
          </div>
        );
      })()}

      {/* Exact Fighting-Game Pad */}
      {phase !== 'done' && (
        <div className="controls">
          {controlScheme === 'stick' ? (
            <VirtualStick
              match={drill}
              clock={clock}
              paused={paused}
              dim={
                shimmyPrompt
                  ? (['up', 'down', 'forward', 'back'] as const)
                  : isPrompt
                    ? (['up', 'down', 'forward'] as const)
                    : []
              }
            />
          ) : (
            <div className="dpad-cluster">
              <PadButton
                control="back"
                label={isPrompt ? 'シミー' : '◀'}
                name="後ろ"
                className="pad-back"
                extra={[isPrompt && 'small-label', shimmyPrompt && shimmyDims.includes('back') && 'dim']
                  .filter(Boolean)
                  .join(' ')}
                sub={isPrompt ? 'SHIMMY' : undefined}
                {...padInput}
              />
              <PadButton
                control="forward"
                label="▶"
                name="前"
                className="pad-forward"
                extra={(isPrompt && promptDims.includes('forward')) || (shimmyPrompt && shimmyDims.includes('forward'))
                  ? 'dim'
                  : ''}
                {...padInput}
              />
              <PadButton
                control="up"
                label="▲"
                name="上"
                className="pad-up"
                extra={(isPrompt && promptDims.includes('up')) || (shimmyPrompt && shimmyDims.includes('up')) ? 'dim' : ''}
                {...padInput}
              />
              <PadButton
                control="down"
                label="▼"
                name="しゃがみ"
                className="pad-down"
                extra={(isPrompt && promptDims.includes('down')) || (shimmyPrompt && shimmyDims.includes('down')) ? 'dim' : ''}
                {...padInput}
              />
            </div>
          )}
          <AttackPad
            layout={buttonLayout}
            faces={{
              heavy: {
                label: isPrompt && hasDelayed ? '遅らせ' : '強',
                extra: [
                  isPrompt && hasDelayed && 'small-label',
                  shimmyPrompt?.requiredControl === 'heavy' && 'hint glow',
                  ((isPrompt && promptDims.includes('heavy')) || (shimmyPrompt && shimmyPrompt.requiredControl !== 'heavy')) &&
                    'dim',
                ]
                  .filter(Boolean)
                  .join(' '),
                sub: shimmyPrompt?.requiredControl === 'heavy' ? '確反！' : isPrompt && hasDelayed ? 'DELAY' : 'HP',
              },
              throw: {
                label: isPrompt ? '投げ' : '投',
                extra: [
                  isPrompt && 'small-label',
                  shimmyPrompt?.requiredControl === 'throw' && 'hint glow',
                  shimmyPrompt && shimmyPrompt.requiredControl !== 'throw' && 'dim',
                ]
                  .filter(Boolean)
                  .join(' '),
                sub: shimmyPrompt?.requiredControl === 'throw' ? '確反！' : isPrompt ? 'THROW' : 'TH',
              },
              light: {
                label: isPrompt ? (hasDelayed ? '重ね' : '打撃') : '弱',
                extra: [isPrompt && 'small-label', shimmyPrompt && shimmyDims.includes('light') && 'dim']
                  .filter(Boolean)
                  .join(' '),
                sub: isPrompt ? (hasDelayed ? 'MEATY' : 'STRIKE') : 'LP',
              },
              offense: {
                label: '追',
                extra: (isPrompt && promptDims.includes('offense')) || (shimmyPrompt && shimmyDims.includes('offense')) ? 'dim' : '',
                sub: 'CHASE',
              },
            }}
            {...padInput}
          />
        </div>
      )}

      {/* Done Summary & Weak-Habit Carte */}
      {summary && (
        <div className="overlay drill-summary-overlay">
          <div className="arcade-panel drill-summary">
            <div className="result-hero">
              <span className="result-en">{mode === 'reflex' ? '型打ち結果' : '記憶連戦結果'}</span>
              <div className="result-stat primary">
                <span className="result-stat-label">正答率</span>
                <strong>{percent(summary.accuracy)}</strong>
              </div>
              <div className="result-stat-divider" aria-hidden="true" />
              <div className="result-stat neutral">
                <span className="result-stat-label">平均速度</span>
                <strong>{formatSec(summary.avgMs)}</strong>
              </div>
              <div className="result-stat-divider" aria-hidden="true" />
              <div className="result-stat neutral">
                <span className="result-stat-label">最大連続</span>
                <strong>{summary.bestStreak}</strong>
              </div>
            </div>

            <div className="drill-weak-section">
              <span className="drill-weak-title">苦手カルテ（弱い順）</span>
              <div className="drill-weak-list">
                {summary.habitStats.map((stat) => (
                  <div
                    key={stat.habitId}
                    className={`drill-weak-chip ${stat.accuracy < 0.6 ? 'weak' : stat.accuracy >= 0.9 ? 'strong' : ''}`}
                  >
                    <strong className="drill-weak-name">{habitLabel(stat.habitId)}</strong>
                    <span className="drill-weak-acc">{percent(stat.accuracy)}</span>
                    <span className="drill-weak-ms">{formatSec(stat.avgMs)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="panel-foot row">
              <button
                className="button"
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  setStage('setup');
                }}
              >
                設定に戻る
              </button>
              <button
                className="button"
                onClick={() => {
                  unlockAudio();
                  play('uiConfirm');
                  setRunKey((k) => k + 1);
                }}
              >
                もう一度
              </button>
              <button
                className="button primary large"
                onClick={() => {
                  unlockAudio();
                  play('uiConfirm');
                  onPlayMatch();
                }}
              >
                実戦へ（稽古）
              </button>
            </div>
          </div>
        </div>
      )}

      {isPaused && (
        <div className="overlay">
          <div className="overlay-card">
            <span className="panel-en">DRILL PAUSED</span>
            <h2 className="overlay-title">一時停止中</h2>
            <div className="row">
              <button
                className="button"
                onClick={() => {
                  unlockAudio();
                  play('uiClick');
                  onQuit();
                }}
              >
                ドリルをやめる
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
