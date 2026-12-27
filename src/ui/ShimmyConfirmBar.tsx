import type { ShimmyPrompt } from '../core/match';

/** The punish instruction and the time left to enter it, after a shimmy draws a whiff. */
export function ShimmyConfirmBar({ prompt, now }: { prompt: ShimmyPrompt; now: number }) {
  const left = (prompt.deadlineAt - now) / Math.max(1, prompt.deadlineAt - prompt.startedAt);
  return (
    <div className="shimmy-confirm-bar" role="status">
      <span className="shimmy-confirm-text">
        {prompt.observation === 'parryWhiff'
          ? 'パリィ空振り！ → 投でパニカン！'
          : prompt.observation === 'reversalWhiff'
            ? '無敵をガード！ → 強で確反！'
            : '投げスカり！ → 強で確反！'}
      </span>
      <div className="limit-track">
        <div className="limit-fill" style={{ width: `${Math.max(0, Math.min(1, left)) * 100}%` }} />
      </div>
    </div>
  );
}
