import { Check, Minus, ShieldCheck } from 'lucide-react';
import type { DashboardSummary } from '../../types/dashboard';

interface Capability {
  label: string;
  detail: string;
  enabled: boolean;
}

/** Server-derived capability flags for the signed-in user (never inferred client-side). */
export function CapabilityPanel({ summary }: { summary: DashboardSummary }) {
  const capabilities: Capability[] = [
    {
      label: 'Review approvals',
      detail: 'Approve or reject other users’ sensitive actions.',
      enabled: summary.can_review_approvals,
    },
    {
      label: 'Manage tools',
      detail: 'Enable or disable registered tools.',
      enabled: summary.can_manage_tools,
    },
    {
      label: 'Manage users',
      detail: 'Change roles and deactivate accounts.',
      enabled: summary.can_manage_users,
    },
    {
      label: 'Read audit logs',
      detail: 'Inspect the append-only activity ledger.',
      enabled: summary.can_read_audit,
    },
  ];

  return (
    <section aria-labelledby="capabilities-heading" className="glass-primary overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-rule/75 px-5 py-4">
        <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-ok-soft text-ok">
          <ShieldCheck aria-hidden="true" className="h-4 w-4" />
        </span>
        <div>
          <h2 id="capabilities-heading" className="font-display text-[17px] font-semibold text-ink">
            What your role can do
          </h2>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
        {capabilities.map((capability) => (
          <div
            key={capability.label}
            className="glass-secondary flex items-start gap-3 rounded-2xl p-3.5"
          >
            <span
              aria-hidden="true"
              className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                capability.enabled
                  ? 'bg-ok-soft text-ok'
                  : 'bg-paper-3 text-ink-3'
              }`}
            >
              {capability.enabled ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Minus className="h-3.5 w-3.5" />
              )}
            </span>
            <div className="min-w-0">
              <p className="font-display text-[13.5px] font-semibold text-ink">
                {capability.label}
                <span className="sr-only">
                  {capability.enabled ? ' — enabled' : ' — not available'}
                </span>
              </p>
              <p className="mt-0.5 text-[12px] leading-snug text-ink-3">{capability.detail}</p>
            </div>
          </div>
        ))}
      </div>
      <p className="border-t border-rule/70 bg-paper-3/30 px-5 py-2.5 text-[12px] text-ink-3">
        Capabilities are reported by the backend and re-checked on every request.
      </p>
    </section>
  );
}
