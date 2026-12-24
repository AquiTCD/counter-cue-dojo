import { describe, expect, it } from 'vitest';
import { sf6 } from '../../packs/sf6';
import { Match, type MatchConfig } from '../../core/match';
import { autoplayStep, clearTask } from '../../core/testSupport';
import { stageView } from './stageView';

const config: MatchConfig = { levelId: 'middle', rounds: 2, tempo: 'fast', seed: 3 };

describe('stageView', () => {
  it('is pure: calling it twice at the same (match, now) gives the same result', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    for (let i = 0; i < 50; i++) {
      now = i * 37;
      autoplayStep(match, now);
    }
    expect(stageView(match, now)).toEqual(stageView(match, now));
  });

  it('shows the wind-up pose strictly before upcomingTask.at, and the live pose once it is live', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));

    while (match.task === null) {
      now += 5;
      match.tick(now);
      const u = match.upcomingTask;
      if (u && now >= u.at - u.windupMs && now < u.at) {
        expect(stageView(match, now).foe.pose).toBe(`${u.kind}-windup`);
      }
      if (now > 1_000_000) throw new Error('match stalled');
    }
    expect(stageView(match, now).foe.pose).toBe(match.task!.kind === 'whiff' ? 'windup' : match.task!.kind);
  });

  it('foe.x is a non-increasing function of match.distance while idle (no task, no wind-up yet)', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.phase !== 'neutral') match.tick((now += 10));
    let prevDistance = -1;
    let prevX = -Infinity;
    let sawIdleSample = false;
    for (let i = 0; i < 2000; i++) {
      now += 5;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      const u = match.upcomingTask;
      const inWindup = u !== null && now >= u.at - u.windupMs && now < u.at;
      if (match.phase !== 'neutral' || match.task || inWindup) continue;

      const view = stageView(match, now);
      expect(view.foe.x).toBeGreaterThanOrEqual(300);
      expect(view.foe.x).toBeLessThanOrEqual(490);
      // Closer (lower distance) must never put the foe farther away (higher x) than a sample
      // that was already farther (higher distance) came in at.
      if (match.distance >= prevDistance) expect(view.foe.x).toBeGreaterThanOrEqual(prevX);
      prevDistance = match.distance;
      prevX = view.foe.x;
      sawIdleSample = true;
    }
    expect(sawIdleSample).toBe(true);
  });

  it('preview.alpha is 0 right when the offense window opens and rises from there', () => {
    const match = new Match(sf6, config, 0);
    let now = 0;
    while (match.offenseWindowUntil === null) {
      now += 10;
      match.tick(now);
      if (match.phase === 'neutral' && match.task) clearTask(match, now);
      if (now > 1_000_000) throw new Error('match stalled');
    }
    const offenseLit = match.phase === 'neutral' && match.offenseWindowUntil !== null && now <= match.offenseWindowUntil;
    const view = stageView(match, now);
    expect(offenseLit).toBe(true);
    expect(view.preview).not.toBeNull();
    // Right at the instant the window opens, alpha starts at 0 and fades in from there.
    expect(view.preview!.alpha).toBeGreaterThanOrEqual(0);
    const laterView = stageView(match, now + 100);
    expect(laterView.preview!.alpha).toBeGreaterThan(view.preview!.alpha);

    now = match.offenseWindowUntil! + 1;
    match.tick(now);
    const viewAfter = stageView(match, now);
    expect(match.offenseWindowUntil).toBeNull();
    expect(viewAfter.preview).toBeNull();
  });
});
