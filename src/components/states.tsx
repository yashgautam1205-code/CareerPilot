import type { ReactNode } from 'react';

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="state-block"><span className="spinner" />{label}</div>;
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="empty-state">
      <b>{title}</b>
      {hint && <p>{hint}</p>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-state">
      <span>{message}</span>
      {onRetry && <button className="outline-btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function PageHeader({ eyebrow, title, subtitle, action }: { eyebrow: string; title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <>
      <div className="eyebrow"><span className="live-dot" /> {eyebrow}</div>
      <div className="page-title-row">
        <div>
          <h1>{title}</h1>
          {subtitle && <p className="subhead">{subtitle}</p>}
        </div>
        {action}
      </div>
    </>
  );
}