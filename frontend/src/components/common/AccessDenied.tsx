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
      className="mx-auto my-6 max-w-xl border border-rule-strong bg-paper-2 shadow-seal sm:my-12"
    >
      <div className="flex items-center gap-2 border-b border-rule bg-paper-3/60 px-5 py-3">
        <Lock aria-hidden="true" className="h-4 w-4 text-accent" />
        <p className="eyebrow">{eyebrow}</p>
      </div>
      <div className="px-6 py-7">
        <h1
          id="access-denied-title"
          className="font-display text-2xl font-extrabold tracking-[-0.02em] text-ink"
        >
          {title}
        </h1>
        <div className="mt-2.5 text-[15px] leading-relaxed text-ink-2">{message}</div>
        <p className="mt-5 border-t border-rule pt-4 text-[13px] leading-relaxed text-ink-3">
          Permissions are enforced by the backend on every request. If you believe you need access,
          ask an administrator to review your role.
        </p>
        <Link
          to="/"
          className="mt-5 inline-flex items-center gap-2 border border-rule-strong bg-paper px-3.5 py-2 font-display text-sm font-semibold text-ink transition-colors hover:border-ink-3 hover:bg-paper-3"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          Return to dashboard
        </Link>
      </div>
    </section>
  );
}
