import { useRegisterSW } from 'virtual:pwa-register/react';
import { checkForPwaUpdate, setSwRegistration } from '../pwaUpdate';

/**
 * registerType is 'prompt': a waiting service worker never takes over on its own, so without
 * this the installed PWA would keep serving whatever build it first cached, forever. Reload is
 * only ever user-triggered (never automatic), so it never cuts in mid-match.
 */
export function UpdateToast() {
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, reg) {
      setSwRegistration(reg);
      void checkForPwaUpdate();
    },
  });

  if (!needRefresh) return null;

  return (
    <div className="update-toast" role="status">
      <span>新しいバージョンがあります</span>
      <button className="button primary" onClick={() => void updateServiceWorker(true)}>
        更新する
      </button>
    </div>
  );
}
