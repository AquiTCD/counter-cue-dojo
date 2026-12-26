import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkForPwaUpdate, setSwRegistration } from './pwaUpdate';

describe('pwaUpdate', () => {
  afterEach(() => {
    setSwRegistration(undefined);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('skips update checks completely while offline', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    setSwRegistration({ update } as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: false });

    expect(await checkForPwaUpdate()).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });

  it('calls reg.update() when online', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    setSwRegistration({ update } as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(await checkForPwaUpdate()).toBe(true);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('swallows rejected update() calls without throwing', async () => {
    const update = vi.fn().mockRejectedValue(new Error('network error'));
    setSwRegistration({ update } as unknown as ServiceWorkerRegistration);
    vi.stubGlobal('navigator', { onLine: true });

    expect(await checkForPwaUpdate()).toBe(false);
    expect(update).toHaveBeenCalledTimes(1);
  });
});
