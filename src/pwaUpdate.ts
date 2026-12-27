declare const __BUILD_STAMP__: string | undefined;

export type PwaUpdateStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'upToDate' | 'offline' | 'error';

export const buildStamp: string = typeof __BUILD_STAMP__ !== 'undefined' ? __BUILD_STAMP__ : 'dev';

const CHECK_COOLDOWN_MS = 10_000;

let registration: ServiceWorkerRegistration | undefined;
let status: PwaUpdateStatus = 'idle';
let lastCheckAt = -Infinity;
let reloading = false;
const listeners = new Set<() => void>();
const watchedRegs = new WeakSet<ServiceWorkerRegistration>();
const watchedWorkers = new WeakSet<ServiceWorker>();

function setStatus(next: PwaUpdateStatus): void {
  if (status === next) return;
  status = next;
  for (const listener of listeners) listener();
}

function watchInstalling(reg: ServiceWorkerRegistration, sw: ServiceWorker | null): void {
  if (!sw) return;
  // With no active worker yet this is the first install, not an update: nothing to tell the player.
  // (`controller` cannot tell: it stays null for the whole first visit, even once a new build ships.)
  if (!reg.active) {
    if (status === 'checking') setStatus('upToDate');
    return;
  }
  setStatus('downloading');
  if (watchedWorkers.has(sw)) return;
  watchedWorkers.add(sw);
  sw.addEventListener?.('statechange', () => {
    if (sw.state === 'installed' && (reg.waiting === sw || Boolean(navigator.serviceWorker?.controller))) {
      setStatus('ready');
    } else if (sw.state === 'redundant' && status === 'downloading') {
      setStatus('error');
    }
  });
}

export function getPwaUpdateStatus(): PwaUpdateStatus {
  return status;
}

export function subscribePwaUpdate(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setSwRegistration(reg: ServiceWorkerRegistration | undefined): void {
  registration = reg;
  if (!reg) {
    lastCheckAt = -Infinity;
    reloading = false;
    setStatus('idle');
    return;
  }
  if (reg.waiting) {
    setStatus('ready');
  } else if (reg.installing) {
    watchInstalling(reg, reg.installing);
  }
  if (!watchedRegs.has(reg)) {
    watchedRegs.add(reg);
    reg.addEventListener?.('updatefound', () => {
      watchInstalling(reg, reg.installing);
    });
  }
}

/**
 * Checks for a newer service worker only when the browser reports online connectivity.
 * Throttles automatic checks with a short cooldown; manual calls pass `{ force: true }`.
 */
export async function checkForPwaUpdate(options?: { force?: boolean }): Promise<boolean> {
  const force = Boolean(options?.force);
  if (typeof navigator === 'undefined' || !navigator.onLine) {
    if (force) setStatus('offline');
    return false;
  }
  if (!force && Date.now() - lastCheckAt < CHECK_COOLDOWN_MS) {
    return false;
  }
  try {
    const reg = registration ?? (await navigator.serviceWorker?.getRegistration?.());
    if (!reg) {
      if (force) setStatus('upToDate');
      return false;
    }
    if (!registration) setSwRegistration(reg);
    if (reg.waiting) {
      setStatus('ready');
      return true;
    }
    lastCheckAt = Date.now();
    setStatus('checking');
    await reg.update();
    if (reg.waiting) {
      setStatus('ready');
    } else if (reg.installing) {
      watchInstalling(reg, reg.installing);
    } else {
      setStatus('upToDate');
    }
    return true;
  } catch {
    setStatus('error');
    return false;
  }
}

/**
 * Activates a waiting service worker and reloads reliably even on iOS Safari PWAs where
 * `controllerchange` or `updateServiceWorker(true)` can occasionally stall.
 */
export function applyPwaUpdate(updateServiceWorker?: (reload?: boolean) => Promise<void>): void {
  const triggerReload = () => {
    if (reloading) return;
    reloading = true;
    window.location.reload();
  };
  navigator.serviceWorker?.addEventListener?.('controllerchange', triggerReload, { once: true });
  try {
    registration?.waiting?.postMessage({ type: 'SKIP_WAITING' });
  } catch {
    // Ignore postMessage failure; fallback reload still runs below.
  }
  if (updateServiceWorker) {
    void updateServiceWorker(true);
  }
  window.setTimeout(triggerReload, 1500);
}
