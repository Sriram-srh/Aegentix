import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { BrandLogo } from '../components/common/BrandLogo';

export function NotFoundPage() {
  const { status } = useAuth();
  const home = status === 'authenticated' ? '/' : '/login';

  return (
    <main className="app-canvas flex min-h-screen items-center justify-center px-5 py-12">
      <div className="glass-primary w-full max-w-lg rounded-[24px] p-8 animate-fade-up sm:p-10">
        <BrandLogo size="sm" className="mb-6" />
        <p className="font-display text-[64px] font-extrabold leading-none tracking-[-0.04em] text-accent">
          404
        </p>
        <h1 className="mt-3 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
          This entry is not on the ledger.
        </h1>
        <p className="mt-2.5 text-[14.5px] leading-relaxed text-ink-2">
          The page you requested does not exist, or it was moved. Nothing was executed.
        </p>
        <Link
          to={home}
          className="btn-orange-gradient mt-6 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 font-display text-sm font-semibold transition-all"
        >
          <ArrowLeft aria-hidden="true" className="h-4 w-4" />
          {status === 'authenticated' ? 'Back to dashboard' : 'Go to sign in'}
        </Link>
      </div>
    </main>
  );
}
