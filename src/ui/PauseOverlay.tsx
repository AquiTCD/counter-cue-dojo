import { play, unlockAudio } from './audio';

interface Props {
  eyebrow: string;
  quitLabel: string;
  /** Shown when stopping here cost the player something. */
  warning?: string;
  onQuit: () => void;
  onResume: () => void;
}

export function PauseOverlay({ eyebrow, quitLabel, warning, onQuit, onResume }: Props) {
  return (
    <div className="overlay">
      <div className="overlay-card">
        <span className="panel-en">{eyebrow}</span>
        <h2 className="overlay-title">一時停止中</h2>
        {warning && <p className="overlay-warn">{warning}</p>}
        <div className="row">
          <button
            className="button"
            onClick={() => {
              unlockAudio();
              play('uiClick');
              onQuit();
            }}
          >
            {quitLabel}
          </button>
          <button
            className="button primary large"
            autoFocus
            onClick={() => {
              unlockAudio();
              play('uiConfirm');
              onResume();
            }}
          >
            再開する
          </button>
        </div>
      </div>
    </div>
  );
}
