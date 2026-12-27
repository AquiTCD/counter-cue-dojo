import { useState, useSyncExternalStore } from 'react';
import { affiliateLabel, affiliateUrl, feedbackUrl, pickLead, prLink } from '../links';

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

export function FeedbackLink({ className = '' }: { className?: string }) {
  if (feedbackUrl === '') return null;
  return (
    <a className={`text-link feedback-link ${className}`} href={feedbackUrl} target="_blank" rel="noopener">
      {/* Drawn, not typed: the bundled font has no envelope glyph. */}
      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d="M3 6h18v12H3zM3 7l9 7 9-7" />
      </svg>{' '}
      ご意見・不具合報告
    </a>
  );
}

export function PrLink() {
  const online = useOnline();
  const [lead] = useState(() => pickLead(Math.random));
  const url = prLink(affiliateUrl, online);
  if (url === null) return null;
  return (
    <span className="pr-link">
      <span className="pr-mark">PR</span>
      {lead}{' '}
      <a className="text-link" href={url} target="_blank" rel="nofollow sponsored noopener">
        {affiliateLabel}
      </a>
    </span>
  );
}
