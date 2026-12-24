import { describe, expect, it } from 'vitest';
import { canKeisei, keiseiCooldown, keiseiCooldownAfterTask } from './neutral';

describe('canKeisei', () => {
  it('refuses while a task is on screen, however much time has passed', () => {
    expect(canKeisei(100_000, true, -Infinity, -Infinity)).toBe(false);
  });

  it('refuses right after a task ends', () => {
    const taskEndedAt = 1000;
    expect(canKeisei(taskEndedAt + keiseiCooldownAfterTask - 1, false, taskEndedAt, -Infinity)).toBe(false);
  });

  it('refuses right after the previous keisei', () => {
    const lastKeiseiAt = 1000;
    expect(canKeisei(lastKeiseiAt + keiseiCooldown - 1, false, -Infinity, lastKeiseiAt)).toBe(false);
  });

  it('allows a fresh poke once no task is shown and both cooldowns have passed', () => {
    const taskEndedAt = 1000;
    const lastKeiseiAt = 1000;
    const now = Math.max(taskEndedAt + keiseiCooldownAfterTask, lastKeiseiAt + keiseiCooldown);
    expect(canKeisei(now, false, taskEndedAt, lastKeiseiAt)).toBe(true);
  });
});
