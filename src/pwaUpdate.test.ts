import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForPwaUpdate, getPwaUpdateStatus, setSwRegistration } from './pwaUpdate';

function makeMockReg(overrides: Partial<ServiceWorkerRegistration> = {}) {
  const listeners = new Map<string, Set<() => void>>();
  return {
    update: vi.fn().mockResolvedValue(undefined),
    waiting: null,
    installing: null,
    addEventListener: (type: string, cb: () => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
    },
    emit: (type: string) => {
      for (const cb of listeners.get(type) ?? []) cb();
    },
    ...overrides,
  };
}

describe('pwaUpdate', () => {
  afterEach(() => {
    setSwRegistration(undefined);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('skips update checks completely while offline and reports offline when forced', async () => {
    const reg = makeMockReg();
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: false });

    expect(await checkForPwaUpdate()).toBe(false);
    expect(reg.update).not.toHaveBeenCalled();
    expect(getPwaUpdateStatus()).toBe('idle');

    expect(await checkForPwaUpdate({ force: true })).toBe(false);
    expect(getPwaUpdateStatus()).toBe('offline');
  });

  it('calls reg.update() when online and transitions to upToDate', async () => {
    const reg = makeMockReg();
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(await checkForPwaUpdate()).toBe(true);
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(getPwaUpdateStatus()).toBe('upToDate');
  });

  it('immediately marks status ready when reg.waiting already exists', async () => {
    const waiting = { state: 'installed' } as ServiceWorker;
    const reg = makeMockReg({ waiting });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(getPwaUpdateStatus()).toBe('ready');
    expect(await checkForPwaUpdate()).toBe(true);
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('tracks downloading -> ready through installing worker statechange', async () => {
    let onState: (() => void) | undefined;
    const sw = {
      state: 'installing',
      addEventListener: (_type: string, cb: () => void) => {
        onState = cb;
      },
    } as unknown as ServiceWorker;
    const reg = makeMockReg({ installing: sw, active: {} as ServiceWorker });
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: {} } });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);

    expect(getPwaUpdateStatus()).toBe('downloading');
    (sw as unknown as { state: string }).state = 'installed';
    onState?.();
    expect(getPwaUpdateStatus()).toBe('ready');
  });

  it('stays quiet on the very first install, when no worker controls the page yet', () => {
    const sw = { state: 'installing', addEventListener: () => {} } as unknown as ServiceWorker;
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: null } });
    const reg = makeMockReg({ installing: sw });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    reg.emit('updatefound');

    expect(getPwaUpdateStatus()).toBe('idle');
  });

  it('does not stay on checking when a new build arrives during the first visit', async () => {
    const sw = { state: 'installing', addEventListener: () => {} } as unknown as ServiceWorker;
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: null } });
    const reg = makeMockReg({ active: {} as ServiceWorker });
    reg.update = vi.fn().mockImplementation(async () => {
      (reg as { installing: ServiceWorker | null }).installing = sw;
    });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);

    await checkForPwaUpdate({ force: true });
    // A page without a controller can still be on an older build: this is a real update.
    expect(getPwaUpdateStatus()).toBe('downloading');
  });

  it('settles a forced check that only finds the first install', async () => {
    const sw = { state: 'installing', addEventListener: () => {} } as unknown as ServiceWorker;
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { controller: null } });
    const reg = makeMockReg();
    reg.update = vi.fn().mockImplementation(async () => {
      (reg as { installing: ServiceWorker | null }).installing = sw;
    });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);

    await checkForPwaUpdate({ force: true });
    expect(getPwaUpdateStatus()).toBe('upToDate');
  });

  it('swallows rejected update() calls and reports error', async () => {
    const reg = makeMockReg({ update: vi.fn().mockRejectedValue(new Error('network error')) });
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(await checkForPwaUpdate()).toBe(false);
    expect(reg.update).toHaveBeenCalledTimes(1);
    expect(getPwaUpdateStatus()).toBe('error');
  });

  it('throttles automatic checks with a 10s cooldown unless force is true', async () => {
    const reg = makeMockReg();
    setSwRegistration(reg as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(await checkForPwaUpdate()).toBe(true);
    expect(await checkForPwaUpdate()).toBe(false);
    expect(reg.update).toHaveBeenCalledTimes(1);

    expect(await checkForPwaUpdate({ force: true })).toBe(true);
    expect(reg.update).toHaveBeenCalledTimes(2);
  });
});
