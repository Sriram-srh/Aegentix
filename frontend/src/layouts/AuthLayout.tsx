import { Outlet } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

const PRINCIPLES = [
  {
    n: '01',
    title: 'The AI proposes.',
    body: 'Agents interpret requests and select registered tools. They never grant themselves permission.',
  },
  {
    n: '02',
    title: 'Policy authorizes.',
    body: 'Deterministic backend checks validate arguments, ownership, role and risk before anything runs.',
  },
  {
    n: '03',
    title: 'Humans approve.',
    body: 'High-risk actions pause as a sealed dossier bound to an exact payload hash and expiry.',
  },
];

/** Split-screen shell for sign-in and registration. */
export function AuthLayout() {
  const { sessionExpired } = useAuth();

  return (
    <div className="grid min-h-screen bg-paper lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
      {/* Brand / doctrine panel */}
      <section className="ledger-grid relative hidden flex-col justify-between overflow-hidden border-r border-rule bg-paper-2 px-10 py-10 lg:flex xl:px-14">
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="relative inline-flex h-9 w-9 items-center justify-center border-2 border-ink bg-ink font-display text-lg font-extrabold leading-none text-paper"
          >
            A<span className="absolute -right-[3px] -top-[3px] h-2 w-2 bg-accent" />
          </span>
          <div>
            <p className="font-display text-xl font-extrabold tracking-[0.16em] text-ink">
              AEGENTIX
            </p>
            <p className="text-[12px] text-ink-3">Intelligent Agents. Secured Actions.</p>
          </div>
        </div>

        <div className="max-w-xl py-10">
          <p className="eyebrow mb-3">Signed operations</p>
          <h1 className="font-display text-[44px] font-extrabold leading-[1.02] tracking-[-0.025em] text-ink xl:text-[54px]">
            The AI proposes.
            <br />
            <span className="text-accent">The policy engine authorizes.</span>
          </h1>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-2">
            AEGENTIX orchestrates AI agents that read, create, update and delete records on your
            behalf — inside guardrails, with a human signature on every sensitive action.
          </p>

          {/* Miniature approval dossier: the hero artifact, shown as a sealed slip */}
          <div className="mt-9 max-w-md rotate-[-1.2deg] border border-rule-strong bg-paper-2 p-5 shadow-seal">
            <div className="flex items-start justify-between gap-4 border-b border-rule pb-3">
              <div>
                <p className="eyebrow">Approval dossier · Nº 0042</p>
                <p className="mt-1 font-mono text-sm font-semibold text-ink">delete_record</p>
              </div>
              <span className="stamp stamp-accent mt-1">Pending</span>
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-[13px]">
              <dt className="text-ink-3">Requested by</dt>
              <dd className="font-mono text-ink">maya.ops</dd>
              <dt className="text-ink-3">Target</dt>
              <dd className="font-mono text-ink">record #118</dd>
              <dt className="text-ink-3">Risk</dt>
              <dd className="font-display font-semibold uppercase tracking-wide text-danger">
                High
              </dd>
              <dt className="text-ink-3">Payload hash</dt>
              <dd className="truncate font-mono text-ink">sha256:9f2c41d0e7a3…</dd>
            </dl>
            <p className="mt-3 border-t border-dashed border-rule pt-2 font-mono text-[11px] text-ink-3">
              Bound to this payload · executes once · expires in 30:00
            </p>
          </div>
        </div>

        <ul className="grid grid-cols-3 gap-6 border-t border-rule-strong pt-6">
          {PRINCIPLES.map((item) => (
            <li key={item.n}>
              <p className="font-mono text-[11px] text-accent">{item.n}</p>
              <p className="mt-1 font-display text-sm font-bold text-ink">{item.title}</p>
              <p className="mt-1 text-[12.5px] leading-snug text-ink-2">{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* Form panel */}
      <section className="flex flex-col px-5 py-8 sm:px-10 lg:justify-center lg:px-12 xl:px-20">
        <div className="mb-8 flex items-center gap-2.5 lg:hidden">
          <span
            aria-hidden="true"
            className="relative inline-flex h-8 w-8 items-center justify-center border-2 border-ink bg-ink font-display text-base font-extrabold leading-none text-paper"
          >
            A<span className="absolute -right-[3px] -top-[3px] h-2 w-2 bg-accent" />
          </span>
          <div>
            <p className="font-display text-lg font-extrabold tracking-[0.14em] text-ink">
              AEGENTIX
            </p>
            <p className="text-[11px] text-ink-3">Intelligent Agents. Secured Actions.</p>
          </div>
        </div>

        <div className="w-full max-w-md animate-fade-up">
          {sessionExpired ? (
            <div
              role="status"
              className="mb-5 flex items-start gap-2.5 border border-warn/50 bg-warn-soft/60 px-3.5 py-3 text-sm leading-relaxed text-ink"
            >
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <span>Your session has ended. Sign in again to continue where you left off.</span>
            </div>
          ) : null}
          <Outlet />
        </div>

        <p className="mt-10 hidden text-[12px] text-ink-3 lg:block">
          Protected by HttpOnly cookie sessions, CSRF double-submit validation and backend-enforced
          role permissions.
        </p>
      </section>
    </div>
  );
}
