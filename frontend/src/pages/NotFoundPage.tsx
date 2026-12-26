import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export function NotFoundPage() {
  const { status } = useAuth();
  const home = status === 'authenticated' ? '/' : '/login';

  return (
    <main className="ledger-grid flex min-h-screen items-center justify-center bg-paper px-5 py-12">
      <div className="w-full max-w-lg border border-rule-strong bg-paper-2 p-8 shadow-seal animate-fade-up sm:p-10">
        <p className="eyebrow mb-2">AEGENTIX · Ledger</p>
        <p className="font-display text-[64px] font-extrabold leading-none tracking-[-0.04em] text-ink">
          404
        </p>
        <h1 className="mt-3 font-display text-2xl font-extrabold tracking-[-0.02em] text-ink">
          This entry is not on the ledger.
        </h1>
        <p className="mt-2.5 text-[15px] leading-relaxed text-ink-2">
          The page you requested does not exist, or it was moved. Nothing was executed.
        </p>
        <Link
          to={home}
          className="mt-6 inline-flex items-center gap-2 border border-accent bg-accent px-4 py-2 font-display text-sm font-semibold text-accent-ink transition-colors hover:bg-accent/90"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          {status === 'authenticated' ? 'Back to dashboard' : 'Go to sign in'}
        </Link>
      </div>
    </main>
  );
}
