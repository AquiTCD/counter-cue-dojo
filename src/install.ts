/**
 * Adding the app to the home screen. Chromium hands the page a prompt to show later;
 * iOS offers no API, so all we can do there is explain the steps.
 */
export type InstallMode = 'prompt' | 'iosGuide' | null;

export const isIos = (userAgent: string, touchPoints: number): boolean =>
  /iPhone|iPad|iPod/.test(userAgent) || (userAgent.includes('Macintosh') && touchPoints > 1);

export function installMode(state: { installed: boolean; ios: boolean; canPrompt: boolean }): InstallMode {
  if (state.installed) return null;
  if (state.canPrompt) return 'prompt';
  return state.ios ? 'iosGuide' : null;
}

interface InstallPrompt extends Event {
  prompt(): Promise<unknown>;
}

let deferred: InstallPrompt | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** Call once at startup: the browser may offer its prompt before any screen has mounted. */
export function watchInstall(): void {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as InstallPrompt;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    installedNow = true;
    deferred = null;
    changed();
  });
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function currentInstallMode(): InstallMode {
  const standalone =
    window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  return installMode({
    installed: standalone || installedNow,
    ios: isIos(navigator.userAgent, navigator.maxTouchPoints),
    canPrompt: deferred !== null,
  });
}

/** Shows the browser's own dialog. The event can be used only once. */
export async function promptInstall(): Promise<void> {
  const event = deferred;
  deferred = null;
  changed();
  await event?.prompt();
}
