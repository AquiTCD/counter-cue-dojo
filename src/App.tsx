import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Match, MatchConfig } from './core/match';
import { summarize, type Summary } from './core/summary';
import { appendLog, loadSettings, modeKey, recordBest, saveSettings, type Settings } from './storage';
import { checkForPwaUpdate } from './pwaUpdate';
import { setSoundEnabled, unlockAudio } from './ui/audio';
import { GameScreen } from './ui/GameScreen';
import { QuizScreen } from './ui/QuizScreen';
import { HowTo, Result, Setup, Title } from './ui/screens';
import { UpdateToast } from './ui/UpdateToast';

const WIDTH = 844;
const HEIGHT = 390;

type View =
  | { name: 'title' | 'setup' | 'quiz' }
  | { name: 'howTo'; next: 'title' | 'setup' }
  | { name: 'game'; config: MatchConfig }
  | { name: 'result'; config: MatchConfig; summary: Summary; previousBest: number | null };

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
  }, []);

  const update = (next: Settings) => {
    setSettings(next);
    saveSettings(window.localStorage, next);
  };

  const start = () => {
    unlockAudio();
    void checkForPwaUpdate();
    const { levelId, rounds, tempo } = settings;
    setView({ name: 'game', config: { levelId, rounds, tempo, seed: Date.now() >>> 0 } });
  };

  const finish = (match: Match) => {
    const summary = summarize(match);
    const store = window.localStorage;
    appendLog(store, {
      ...match.config,
      packId: match.pack.id,
      packVersion: match.pack.version,
      playedAt: new Date().toISOString(),
      neutralHits: match.neutralHits,
      neutralMisses: match.neutralMisses,
      voided: match.voided,
      decisions: match.decisions,
    });
    const previousBest =
      summary.official && summary.readRate !== null
        ? recordBest(store, modeKey(match.config), summary.readRate)
        : null;
    setView({ name: 'result', config: match.config, summary, previousBest });
  };

  const openSetup = () => setView(settings.seenHowTo ? { name: 'setup' } : { name: 'howTo', next: 'setup' });

  return (
    <div className="frame" ref={frame}>
      <div className="stage" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        {view.name === 'title' && (
          <Title
            sound={settings.sound}
            onStart={openSetup}
            onQuiz={() => setView({ name: 'quiz' })}
            onHowTo={() => setView({ name: 'howTo', next: 'title' })}
            onToggleSound={() => update({ ...settings, sound: !settings.sound })}
          />
        )}
        {view.name === 'howTo' && (
          <HowTo
            onClose={() => {
              update({ ...settings, seenHowTo: true });
              setView({ name: view.next });
            }}
          />
        )}
        {view.name === 'setup' && (
          <Setup settings={settings} onChange={update} onStart={start} onBack={() => setView({ name: 'title' })} />
        )}
        {view.name === 'quiz' && (
          <QuizScreen levelId={settings.levelId} onQuit={() => setView({ name: 'title' })} />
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
            onAgain={start}
            onTitle={() => setView({ name: 'title' })}
          />
        )}
      </div>
      <div className="rotate">端末を横向きにしてください</div>
      <UpdateToast />
    </div>
  );
}
