import { Component, useState, type ReactNode } from 'react';
import { deleteAllData } from '../storage';
import { uiSound } from './audio';
import { UpdateToast } from './UpdateToast';

/** Deletes the data and reloads: a fresh start, with nothing in memory to write the old state back. */
export function deleteAndReload(): boolean {
  let deleted = false;
  try {
    deleted = deleteAllData(window.localStorage);
  } catch {
    // Merely reaching for the storage throws where the browser blocks it.
  }
  if (deleted) window.location.reload();
  return deleted;
}

/** Stands in for the whole app when the stored data is unusable, or when the app crashed. */
export function DataReset({ crashed = false }: { crashed?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="frame data-reset">
      <div className="arcade-panel data-reset-panel" role="alert">
        <h1>{crashed ? '画面を表示できませんでした' : 'データを一度削除してください'}</h1>
        <p>
          {crashed
            ? '再読み込みしても直らないときは、データを一度削除してください。'
            : '保存されているデータを、今の版では読み込めません。'}
        </p>
        <p>削除すると、成績も設定もすべて消えます。</p>
        <div className="row">
          {crashed && (
            <button className="button" onClick={() => window.location.reload()}>
              再読み込み
            </button>
          )}
          <button
            className="button danger"
            onClick={() => {
              uiSound('uiClick');
              setFailed(!deleteAndReload());
            }}
          >
            データをすべて削除
          </button>
        </div>
        {failed && <p role="status">削除できませんでした</p>}
      </div>
      {/* The crash may already be fixed in a build that is waiting. */}
      <UpdateToast />
    </div>
  );
}

export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    return this.state.crashed ? <DataReset crashed /> : this.props.children;
  }
}
