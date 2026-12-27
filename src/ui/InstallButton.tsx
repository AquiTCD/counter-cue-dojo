import { useState, useSyncExternalStore } from 'react';
import { currentInstallMode, promptInstall, subscribeInstall } from '../install';
import { play, unlockAudio } from './audio';

const click = () => {
  unlockAudio();
  play('uiClick');
};

/** A quiet corner button. It never opens anything by itself. */
export function InstallButton() {
  const mode = useSyncExternalStore(subscribeInstall, currentInstallMode);
  const [guide, setGuide] = useState(false);
  if (mode === null) return null;

  return (
    <>
      <button
        className="text-link install-link"
        onClick={() => {
          click();
          if (mode === 'prompt') void promptInstall();
          else setGuide(true);
        }}
      >
        アプリとして追加
      </button>
      {guide && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="ホーム画面への追加">
          <div className="arcade-panel install-guide">
            <h3>ホーム画面に追加する</h3>
            <ol>
              <li>
                Safari の共有ボタン
                {/* The iOS share symbol, drawn because the fonts have no glyph for it. */}
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 15V3M8 7l4-4 4 4M7 11H5v10h14V11h-2" />
                </svg>
                を押す（見当たらないときは「…」の中）
              </li>
              <li>「ホーム画面に追加」を選ぶ</li>
              <li>右上の「追加」を押す</li>
            </ol>
            <p>X などのアプリ内で開いているときは、先に Safari で開いてください。追加した版には、いまの成績は引き継がれない場合があります。</p>
            <button
              className="button primary"
              autoFocus
              onClick={() => {
                click();
                setGuide(false);
              }}
            >
              閉じる
            </button>
          </div>
        </div>
      )}
    </>
  );
}
