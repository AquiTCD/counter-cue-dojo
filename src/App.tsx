import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Match, MatchConfig } from './core/match';
import { presetFor } from './core/presets';
import { summarize, type Summary } from './core/summary';
import {
  appendLog,
  loadSettings,
  matchCondition,
  recordBest,
  recordMatch,
  saveSettings,
  type Settings,
} from './storage';
import { sf6 } from './packs/sf6';
import { checkForPwaUpdate } from './pwaUpdate';
import { buildShare, type Share } from './share';
import { AboutScreen } from './ui/AboutScreen';
import { withLevel } from './ui/customRules';
import { setSoundEnabled, unlockAudio } from './ui/audio';
import { CustomScreen } from './ui/CustomScreen';
import { customMatch } from './ui/customRules';
import { DrillScreen } from './ui/DrillScreen';
import { GameScreen, type MatchRun } from './ui/GameScreen';
import { QuizScreen } from './ui/QuizScreen';
import type { JustPlayed } from './ui/records';
import { RecordsScreen } from './ui/RecordsScreen';
import { HowTo, Result, Setup, Title } from './ui/screens';
import { TutorialScreen } from './ui/TutorialScreen';
import { UpdateToast } from './ui/UpdateToast';

const WIDTH = 844;
const HEIGHT = 390;

type View =
  | { name: 'title' | 'setup' | 'custom' | 'drill' | 'quiz' | 'about' }
  | { name: 'howTo'; next: 'title' | 'setup' }
  | { name: 'tutorial'; from: 'setup' | 'quiz' }
  | { name: 'game'; config: MatchConfig }
  | ResultView
  | { name: 'records'; back: ResultView | { name: 'title' }; justPlayed?: JustPlayed };

interface ResultView {
  name: 'result';
  config: MatchConfig;
  summary: Summary;
  previousBest: number | null;
  /** Null for a custom match, which has no records to open. */
  justPlayed: JustPlayed | null;
  /** Drawn when the match ends, so the line survives leaving the screen. */
  share: Share | null;
  revisit: boolean;
}

/** Scales the fixed-size stage into whatever safe area the device offers. */
function useStageScale() {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current!;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setScale(Math.min(width / WIDTH, height / HEIGHT));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { frame, scale };
}

export function App() {
  const [settings, setSettings] = useState(() => loadSettings(window.localStorage));
  const [view, setView] = useState<View>({ name: 'title' });
  const { frame, scale } = useStageScale();

  useEffect(() => setSoundEnabled(settings.sound), [settings.sound]);
  useEffect(() => {
    void checkForPwaUpdate();
    const onCheck = () => void checkForPwaUpdate();
    const onVisible = () => {
      if (document.visibilityState === 'visible') onCheck();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onCheck);
    window.addEventListener('pageshow', onCheck);
    window.addEventListener('online', onCheck);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onCheck);
      window.removeEventListener('pageshow', onCheck);
      window.removeEventListener('online', onCheck);
    };
  }, []);

  const update = (next: Settings) => {
    setSettings(next);
    saveSettings(window.localStorage, next);
  };

  const play = (config: MatchConfig) => {
    unlockAudio();
    void checkForPwaUpdate();
    setView({ name: 'game', config });
  };
  const newSeed = () => Date.now() >>> 0;
  const start = () => {
    const { levelId } = settings;
    play({ levelId, ...presetFor(levelId), seed: newSeed() });
  };

  const finish = (match: Match, { runId, hintsUsed }: MatchRun) => {
    const summary = summarize(match);
    // A custom match leaves no trace: no log, record, best or share.
    if (match.config.custom) {
      setView({
        name: 'result',
        config: match.config,
        summary,
        previousBest: null,
        justPlayed: null,
        share: null,
        revisit: false,
      });
      return;
    }
    const store = window.localStorage;
    const playedAt = new Date().toISOString();
    const packVersion = match.pack.version;
    appendLog(store, {
      ...match.config,
      packId: match.pack.id,
      packVersion,
      playedAt,
      neutralHits: match.neutralHits,
      neutralMisses: match.neutralMisses,
      voided: match.voided,
      decisions: match.decisions,
    });
    const saved = recordMatch(store, { runId, playedAt, config: match.config, packVersion, hintsUsed, summary });
    const condition = matchCondition(match.config, packVersion, hintsUsed);
    const previousBest = saved ? recordBest(store, condition, summary.readRate!) : null;
    const unsaved = saved ? null : summary.official ? 'noReadRate' : 'unofficial';
    const levelLabel = sf6.levels.find((l) => l.id === match.config.levelId)?.label ?? match.config.levelId;
    const share = buildShare({ ...summary, levelLabel }, Math.random);
    const justPlayed: JustPlayed = { condition, unsaved };
    setView({ name: 'result', config: match.config, summary, previousBest, justPlayed, share, revisit: false });
  };

  const setupView = (s: Settings): View => (s.seenHowTo ? { name: 'setup' } : { name: 'howTo', next: 'setup' });
  const openSetup = () =>
    setView(settings.seenTutorial ? setupView(settings) : { name: 'tutorial', from: 'setup' });

  // The tutorial does not cover everything, so the first-time how-to still follows it.
  const leaveTutorial = (from: 'setup' | 'quiz') => {
    const next = { ...settings, seenTutorial: true };
    update(next);
    setView(from === 'quiz' ? { name: 'quiz' } : setupView(next));
  };

  return (
    <div className="frame" ref={frame}>
      <div className="stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {view.name === 'title' && (
          <Title
            sound={settings.sound}
            onStart={openSetup}
            onDrill={() => setView({ name: 'drill' })}
            onQuiz={() => setView({ name: 'quiz' })}
            onHowTo={() => setView({ name: 'howTo', next: 'title' })}
            onToggleSound={() => update({ ...settings, sound: !settings.sound })}
            onAbout={() => setView({ name: 'about' })}
            onRecords={() => setView({ name: 'records', back: { name: 'title' } })}
          />
        )}
        {view.name === 'records' && <RecordsScreen justPlayed={view.justPlayed} onClose={() => setView(view.back)} />}
        {view.name === 'about' && <AboutScreen onClose={() => setView({ name: 'title' })} />}
        {view.name === 'howTo' && (
          <HowTo
            onClose={() => {
              update({ ...settings, seenHowTo: true });
              setView({ name: view.next });
            }}
          />
        )}
        {view.name === 'setup' && (
          <Setup
            settings={settings}
            onChange={update}
            onStart={start}
            onCustom={() => setView({ name: 'custom' })}
            onBack={() => setView({ name: 'title' })}
          />
        )}
        {view.name === 'custom' && (
          <CustomScreen
            settings={settings}
            onChange={update}
            onStart={() => play(customMatch(settings, newSeed()))}
            onBack={() => setView({ name: 'setup' })}
          />
        )}
        {view.name === 'drill' && (
          <DrillScreen
            levelId={settings.levelId}
            scale={scale}
            controlScheme={settings.controlScheme}
            buttonLayout={settings.buttonLayout}
            hints={settings.hints}
            onChangeLevel={(levelId) => update(withLevel(settings, levelId))}
            onPlayMatch={start}
            onQuit={() => setView({ name: 'title' })}
          />
        )}
        {view.name === 'quiz' && (
          <QuizScreen
            levelId={settings.levelId}
            onGoDrill={() => setView({ name: 'drill' })}
            onTutorial={() => setView({ name: 'tutorial', from: 'quiz' })}
            onQuit={() => setView({ name: 'title' })}
          />
        )}
        {view.name === 'tutorial' && (
          <TutorialScreen
            scale={scale}
            controlScheme={settings.controlScheme}
            buttonLayout={settings.buttonLayout}
            doneLabel={view.from === 'quiz' ? '座学へ戻る' : '稽古へ進む'}
            onSkip={() => leaveTutorial(view.from)}
            onFinish={() => leaveTutorial(view.from)}
          />
        )}
        {view.name === 'game' && (
          <GameScreen
            config={view.config}
            onFinish={finish}
            onQuit={() => setView({ name: 'title' })}
            scale={scale}
            controlScheme={settings.controlScheme}
            buttonLayout={settings.buttonLayout}
            hints={settings.hints}
            onToggleHints={() => update({ ...settings, hints: !settings.hints })}
          />
        )}
        {view.name === 'result' && (
          <Result
            summary={view.summary}
            previousBest={view.previousBest}
            share={view.share}
            custom={view.config.custom !== undefined}
            revisit={view.revisit}
            onAgain={() => play({ ...view.config, seed: newSeed() })}
            onTitle={() => setView({ name: 'title' })}
            onRecords={() =>
              setView({ name: 'records', back: { ...view, revisit: true }, justPlayed: view.justPlayed ?? undefined })
            }
          />
        )}
      </div>
      <div className="rotate" role="status">
        <div className="rotate-backdrop" aria-hidden="true" />
        <div className="rotate-scrim" aria-hidden="true" />
        <div className="rotate-card">
          <div className="rotate-eyebrow">
            <span className="title-badge">看・究</span>
            <span className="title-badge alt">緩急</span>
            <span className="title-ja-tag">カンキュー道場</span>
          </div>
          <div className="rotate-logo">
            <span className="rotate-logo-main">COUNTER-CUE</span>
            <span className="rotate-logo-sub">DOJO</span>
          </div>
          <div className="title-divider rotate-divider" aria-hidden="true">
            <span className="left" />
            <i />
            <span className="right" />
          </div>
          <div className="rotate-icon-wrap" aria-hidden="true">
            <svg className="rotate-phone-svg" viewBox="0 0 88 88" width="84" height="84" fill="none">
              <rect
                x="11"
                y="26"
                width="66"
                height="36"
                rx="7"
                stroke="rgba(240, 190, 76, 0.34)"
                strokeWidth="2"
                strokeDasharray="4 4"
              />
              <g className="rotate-phone-body">
                <rect
                  x="28"
                  y="13"
                  width="32"
                  height="62"
                  rx="6"
                  fill="rgba(20, 17, 14, 0.94)"
                  stroke="#f5c962"
                  strokeWidth="2.4"
                />
                <rect x="33" y="20" width="22" height="44" rx="2" fill="rgba(240, 190, 76, 0.14)" />
                <circle cx="44" cy="69.5" r="2" fill="#f5c962" />
              </g>
              <path d="M64 17 C74 23 77 33 74 43" stroke="#e84b36" strokeWidth="2.4" strokeLinecap="round" />
              <path
                d="M70 40 L74.2 44.6 L78.2 39.2"
                stroke="#e84b36"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p className="rotate-headline">端末を横向きにしてください</p>
          <p className="rotate-sub">LANDSCAPE MODE ・ 横画面専用</p>
        </div>
      </div>
      <UpdateToast />
    </div>
  );
}
