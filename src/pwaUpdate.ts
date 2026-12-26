let registration: ServiceWorkerRegistration | undefined;

export function setSwRegistration(reg: ServiceWorkerRegistration | undefined): void {
  registration = reg;
}

/**
 * Checks for a newer service worker only when the browser reports online connectivity.
 * Safe to call on startup, match start, and replay: skips cleanly offline and never throws.
 */
export async function checkForPwaUpdate(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.onLine) return false;
  try {
    const reg = registration ?? (await navigator.serviceWorker?.getRegistration?.());
    if (!reg) return false;
    await reg.update();
    return true;
  } catch {
    return false;
  }
}
