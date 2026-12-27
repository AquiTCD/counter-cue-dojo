import { useSyncExternalStore } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { applyPwaUpdate, checkForPwaUpdate, getPwaUpdateStatus, setSwRegistration, subscribePwaUpdate } from '../pwaUpdate';

/**
 * registerType is 'prompt': a waiting service worker never takes over on its own, so without
 * this the installed PWA would keep serving whatever build it first cached, forever. Reload is
 * only ever user-triggered (never automatic), so it never cuts in mid-match.
 */
export function UpdateToast() {
  const status = useSyncExternalStore(subscribePwaUpdate, getPwaUpdateStatus);
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      setSwRegistration(reg);
      void checkForPwaUpdate();
    },
  });

  if (needRefresh || status === 'ready') {
    return (
      <div className="update-toast" role="status">
        <span>新しいバージョンがあります</span>
        <button className="button primary" onClick={() => applyPwaUpdate(updateServiceWorker)}>
          更新する
        </button>
      </div>
    );
  }

  if (status === 'downloading') {
    return (
      <div className="update-toast downloading" role="status">
        <span>更新をダウンロード中…</span>
      </div>
    );
  }

  return null;
}
