import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Lock } from 'lucide-react';

export interface AccessDeniedProps {
  title: string;
  message: ReactNode;
  eyebrow?: string;
}

/** Clear in-shell notice when a route or control is not available to the current role. */
export function AccessDenied({ title, message, eyebrow = 'Access restricted' }: AccessDeniedProps) {
  return (
    <section
      aria-labelledby="access-denied-title"
      className="glass-primary mx-auto my-6 max-w-xl overflow-hidden sm:my-12"
    >
      <div className="flex items-center gap-2 border-b border-rule/75 bg-paper-3/45 px-6 py-3.5">
        <Lock aria-hidden="true" className="h-4 w-4 text-accent" />
        <p className="eyebrow">{eyebrow}</p>
      </div>
      <div className="px-6 py-7">
        <h1
          id="access-denied-title"
          className="font-display text-2xl font-bold tracking-[-0.02em] text-ink"
        >
          {title}
        </h1>
        <div className="mt-2.5 text-[14.5px] leading-relaxed text-ink-2">{message}</div>
        <p className="mt-5 border-t border-rule/75 pt-4 text-[13px] leading-relaxed text-ink-3">
          Permissions are enforced by the backend on every request. If you believe you need access,
          ask an administrator to review your role.
        </p>
        <Link
          to="/"
          className="btn-orange-gradient mt-5 inline-flex items-center gap-2 rounded-xl px-4 py-2 font-display text-sm font-semibold transition-all"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Return to dashboard
        </Link>
      </div>
    </section>
  );
}
