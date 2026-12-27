import { Outlet } from 'react-router-dom';
import { ArrowRight, Bot, ShieldCheck, Users } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { BrandLogo } from '../components/common/BrandLogo';
import { ThemeSwitch } from '../components/common/ThemeSwitch';
import { AiShieldIllustration } from '../components/common/AiShieldIllustration';

const STEPS = [
  {
    icon: Bot,
    title: 'AI Proposes',
    body: 'Plan & Select Tools',
  },
  {
    icon: ShieldCheck,
    title: 'Policy Authorizes',
    body: 'Govern & Guard',
  },
  {
    icon: Users,
    title: 'Humans Approve',
    body: 'Review & Authorize',
  },
] as const;

/** Two-column glassmorphism authentication shell. */
export function AuthLayout() {
  const { sessionExpired } = useAuth();

  return (
    <div className="app-canvas relative flex min-h-screen flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-10">
      {/* Top-right floating theme switch (absolute on desktop so card grid has equal top/bottom spacing) */}
      <div className="mb-4 flex w-full max-w-[1060px] items-center justify-between lg:pointer-events-none lg:absolute lg:right-8 lg:top-6 lg:mb-0 lg:w-auto lg:justify-end">
        <div className="lg:hidden">
          <BrandLogo size="sm" showTagline />
        </div>
        <div className="lg:pointer-events-auto">
          <ThemeSwitch />
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-[1060px] items-stretch gap-5 lg:grid-cols-[1.05fr_0.95fr] lg:gap-6">
        {/* LEFT COLUMN: Brand, Headline, AI Shield, 3-step visual */}
        <section className="glass-primary hidden flex-col justify-between rounded-[22px] px-7 py-5 lg:flex xl:px-8 xl:py-6">
          <div>
            <BrandLogo size="md" showTagline />

            <h1 className="mt-4 font-display text-[30px] font-bold leading-[1.08] tracking-[-0.03em] text-ink xl:text-[34px]">
              The AI proposes.
              <br />
              <span className="text-accent">The policy engine</span> authorizes.
            </h1>
            <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-ink-2">
              Humans approve. Secure actions at scale.
            </p>
          </div>

          <div className="my-2.5">
            <AiShieldIllustration className="h-36 max-w-[260px]" />
          </div>

          <div className="grid grid-cols-3 gap-2.5 border-t border-rule/75 pt-3.5">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <div key={step.title} className="relative flex flex-col items-center text-center">
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-accent/25 bg-accent-soft text-accent shadow-sm">
                      <Icon aria-hidden="true" className="h-4 w-4" />
                    </span>
                    {idx < STEPS.length - 1 ? (
                      <ArrowRight
                        aria-hidden="true"
                        className="hidden h-3 w-3 text-ink-3 xl:inline"
                      />
                    ) : null}
                  </div>
                  <p className="mt-1.5 font-display text-[12px] font-semibold text-ink">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-3">{step.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* RIGHT COLUMN: Frosted-glass Auth Form Card */}
        <section className="glass-primary flex flex-col justify-center rounded-[22px] px-6 py-5 sm:px-8 sm:py-6">
          <div className="mx-auto w-full max-w-[420px] animate-fade-up">
            {sessionExpired ? (
              <div
                role="status"
                className="mb-5 flex items-start gap-2.5 rounded-xl border border-warn/45 bg-warn-soft/75 px-3.5 py-3 text-sm leading-relaxed text-ink"
              >
                <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
                <span>Your session has ended. Sign in again to continue where you left off.</span>
              </div>
            ) : null}
            <Outlet />
          </div>
        </section>
      </div>
    </div>
  );
}
