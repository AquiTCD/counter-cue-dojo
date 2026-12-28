import { useEffect, useMemo, useRef, useState } from 'react';
import { Drill, drillPresets, type DrillEvent, type DrillMode, type DrillPresetId } from '../core/drill';
import { bestOptions } from '../core/judge';
import { sf6 } from '../packs/sf6';
import { canDeal } from '../core/scheduler';
import { newRunId, recordDrill, type ButtonLayout, type ControlScheme } from '../storage';
import type { PadInput } from './AttackPad';
import { play, uiSound, unlockAudio } from './audio';
import { ControlPad } from './ControlPad';
import { habitLabel, LearningStrip, MatchupCard, optionLabel, ScoutRows } from './exchange';
import { exchangeFaces } from './exchangeFaces';
import { observationFeedback, playScheduled, shimmyOutcomeFeedback } from './feedback';
import { PauseOverlay } from './PauseOverlay';
import { Stage } from './pixi/FighterSprite';
import { drillStageView } from './pixi/stageView';
import { useGameLoop, useInterruption, usePadKeys, useStageJuice } from './playHooks';
import { gradeMarks, percent, verdictLabels } from './text';
import { ShimmyConfirmBar } from './ShimmyConfirmBar';

const slotStanceLabels: Record<string, string> = { A: 'DOWN・起き攻め', B: '立ちガード有利' };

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
  const dealable = canDeal(sf6, drill.level, drill.slots);
  const blocked = mode === 'memory' && !dealable;
  const clock = useRef(0);
  const paused = useRef(false);
  const [isPaused, setPaused] = useState(false);
  const [, setFrame] = useState(0);
  const { addJuice, decayJuice, resetJuice, visualNow, stageProps } = useStageJuice(clock);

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
            ? shimmyOutcomeFeedback(r.observation, Boolean(r.shimmyConfirmed), r.grade)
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

  const padInput: PadInput = {
    held: (control) => drill.gate.held(control),
    onPress: (control) => {
      if (paused.current) return;
      drill.press(control, clock.current);
      drill.drainEvents().forEach(handleEvent);
    },
    onRelease: (control) => drill.release(control),
  };

  const running = stage === 'running';
  // Before the hooks below: `useInterruption` may pause the new run at once.
  useEffect(() => {
    if (!running) return;
    paused.current = false;
    setPaused(false);
    clock.current = 0;
    resetJuice();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drill, running]);
  useGameLoop(
    (delta) => {
      // Pausing and resuming redraw by themselves, and nothing moves in between.
      if (paused.current) return;
      clock.current += delta;
      decayJuice(delta);
      drill.tick(clock.current);
      drill.drainEvents().forEach(handleEvent);
      setFrame((n) => n + 1);
    },
    drill,
    running,
  );
  usePadKeys(
    buttonLayout,
    {
      ...padInput,
      onPress: (control) => {
        if (!paused.current) unlockAudio();
        padInput.onPress(control);
      },
    },
    running,
  );
  useInterruption(pause, drill, running);

  // Only a finished run is a record; the summary is recomputed on every frame, the save happens once.
  const done = running && drill.phase === 'done';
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
                    uiSound('uiClick');
                    setMode('reflex');
                  }}
                >
                  型打ち
                </button>
                <button
                  className={mode === 'memory' ? 'button selected' : 'button'}
                  aria-pressed={mode === 'memory'}
                  onClick={() => {
                    uiSound('uiClick');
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
                      uiSound('uiClick');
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
                      uiSound('uiClick');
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
                        uiSound('uiClick');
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
                        uiSound('uiClick');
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
                uiSound('uiClick');
                onQuit();
              }}
            >
              戻る
            </button>
            <button
              className="button primary large"
              disabled={blocked}
              onClick={() => {
                uiSound('uiConfirm');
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

  const now = clock.current;
  const elapsed = Math.max(0, now - drill.phaseStartedAt);
  const { phase, slot } = drill;
  const record = phase === 'result' ? drill.lastRecord() : undefined;
  const lastTimed = drill.lastRecord()?.reactionMs ?? null;
  const shimmyPrompt = phase === 'shimmyConfirm' ? drill.shimmyPrompt : null;
  const promptLimit = drill.promptLimitMs();
  const promptRatio = Math.max(0, Math.min(1, 1 - elapsed / Math.max(1, promptLimit)));

  const view = drillStageView(drill, visualNow());
  const impact = phase === 'result' && record?.correct ? Math.max(0, 1 - elapsed / 260) : 0;

  const showLearningStrip = mode === 'memory' && phase === 'prompt' && showMemoryStrip;

  const summary = phase === 'done' ? drill.summarize() : null;

  return (
    <div className="screen arena-backdrop drill-screen">
      <Stage view={view} scale={scale} {...stageProps(impact)} />

      {/* Top compact Drill HUD */}
      <div className="drill-hud">
        <div className="drill-tabs" role="tablist" aria-label="ドリルモード">
          <button
            role="tab"
            aria-selected={mode === 'reflex'}
            className={mode === 'reflex' ? 'drill-tab active' : 'drill-tab'}
            onClick={() => {
              uiSound('uiClick');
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
              uiSound('uiClick');
              setMode('memory');
              setRunKey((k) => k + 1);
              // The setup says what is missing and refuses to start until it is fixed.
              if (!dealable) setStage('setup');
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
              uiSound('uiClick');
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
              uiSound('uiClick');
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
            <ScoutRows slots={drill.slots} scout={drill.scout} />
            <button
              className="button primary scout-start"
              autoFocus
              onKeyDown={(e) => e.repeat && e.preventDefault()}
              onClick={() => {
                if (paused.current) return;
                uiSound('uiConfirm');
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
      {showLearningStrip && <LearningStrip className="drill-learning" last={drill.slotHistory(slot.id).at(-1)} />}

      {/* Shimmy Punish Confirm Bar */}
      {shimmyPrompt && <ShimmyConfirmBar prompt={shimmyPrompt} now={now} />}

      {/* Result Editorial Matchup Card — always shows opponent text & coach on miss in Drill */}
      {phase === 'result' && record && (() => {
        const effectiveGrade = record.shimmyFailed || record.verdict === 'timeout' ? 'loss' : record.grade;
        const subBadge = record.shimmyFailed
          ? '確反ミス'
          : record.verdict === 'timeout'
            ? '時間切れ'
            : record.correct
              ? record.verdict === 'foresee'
                ? verdictLabels.foresee
                : '正解！'
              : '最適逃し';
        const bestLabels = bestOptions(sf6, drill.level, record.habitId).map(optionLabel).join('・');
        return (
          <div className="result-editorial drill-result" role="status" key={record.index}>
            <MatchupCard option={record.option} observation={record.observation} />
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
        <ControlPad
          scheme={controlScheme}
          layout={buttonLayout}
          input={padInput}
          faces={exchangeFaces({
            deciding: phase === 'prompt',
            hasDelayed: drill.level.optionIds.includes('delayed'),
            shimmyPrompt,
          })}
        />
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
                  uiSound('uiClick');
                  setStage('setup');
                }}
              >
                設定に戻る
              </button>
              <button
                className="button"
                onClick={() => {
                  uiSound('uiConfirm');
                  setRunKey((k) => k + 1);
                }}
              >
                もう一度
              </button>
              <button
                className="button primary large"
                onClick={() => {
                  uiSound('uiConfirm');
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
        <PauseOverlay eyebrow="DRILL PAUSED" quitLabel="ドリルをやめる" onQuit={onQuit} onResume={resume} />
      )}
    </div>
  );
}
