import { Check, Minus } from 'lucide-react';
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
    <section aria-labelledby="capabilities-heading" className="border border-rule bg-paper-2">
      <div className="border-b border-rule px-4 py-3.5 sm:px-5">
        <p className="eyebrow mb-1">Authorization</p>
        <h2 id="capabilities-heading" className="font-display text-base font-bold text-ink">
          What your role can do
        </h2>
      </div>
      <ul className="grid grid-cols-1 gap-px bg-rule sm:grid-cols-2">
        {capabilities.map((capability) => (
          <li
            key={capability.label}
            className="flex items-start gap-2.5 bg-paper-2 px-4 py-3 sm:px-5"
          >
            <span
              aria-hidden="true"
              className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center border ${
                capability.enabled
                  ? 'border-ok/50 bg-ok-soft text-ok'
                  : 'border-rule bg-paper-3 text-ink-3'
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
              <p className="text-[12.5px] leading-snug text-ink-3">{capability.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="border-t border-rule px-4 py-2.5 text-[12px] text-ink-3 sm:px-5">
        Capabilities are reported by the backend and re-checked on every request.
      </p>
    </section>
  );
}
