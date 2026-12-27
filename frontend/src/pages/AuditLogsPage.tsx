import { Fragment, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown, Filter, RefreshCw, ScrollText, X } from 'lucide-react';
import { auditService } from '../services/audit';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { SelectInput, TextInput } from '../components/common/Fields';
import { Pagination } from '../components/common/Pagination';
import { JsonBlock } from '../components/common/JsonBlock';
import { OutcomeBadge } from '../components/common/StatusBadge';
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/common/States';
import type { Page } from '../types/api';
import type { AuditLogOut, AuditOutcome } from '../types/audit';
import { AUDIT_EVENT_TYPES, AUDIT_OUTCOMES, auditEventLabel, outcomeTone } from '../utils/labels';
import { formatDateTimeFull, formatNumber } from '../utils/format';

const PAGE_SIZE = 20;
const FILTER_KEYS = ['execution_id', 'event_type', 'user_id', 'outcome'] as const;

interface AuditFilters {
  execution_id?: number;
  event_type?: string;
  user_id?: number;
  outcome?: AuditOutcome | '';
}

interface FilterErrors {
  execution?: string;
  user?: string;
}

function parsePositiveId(raw: string | null): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function parseOutcome(raw: string | null): AuditOutcome | '' {
  return raw && (AUDIT_OUTCOMES as string[]).includes(raw) ? (raw as AuditOutcome) : '';
}

function readFilters(params: URLSearchParams): AuditFilters {
  return {
    execution_id: parsePositiveId(params.get('execution_id')),
    user_id: parsePositiveId(params.get('user_id')),
    event_type: (params.get('event_type') ?? '').trim() || undefined,
    outcome: parseOutcome(params.get('outcome')) || undefined,
  };
}

function parseNumericFilter(raw: string, label: string): { value?: number; error?: string } {
  const trimmed = raw.trim();
  if (trimmed === '') return {};
  if (!/^\d+$/.test(trimmed)) {
    return { error: `Enter a positive whole ${label} ID.` };
  }
  const value = Number(trimmed);
  if (!Number.isSafeInteger(value) || value <= 0) {
    return { error: `Enter a positive whole ${label} ID.` };
  }
  return { value };
}

function resourceLabel(log: AuditLogOut): string {
  if (!log.resource_type && !log.resource_id) return '—';
  if (log.resource_type && log.resource_id) return `${log.resource_type} #${log.resource_id}`;
  return log.resource_type ?? `#${log.resource_id ?? ''}`;
}

export function AuditLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<AuditFilters>(() => readFilters(searchParams));
  const [executionInput, setExecutionInput] = useState(() =>
    filters.execution_id !== undefined ? String(filters.execution_id) : '',
  );
  const [eventInput, setEventInput] = useState(() => filters.event_type ?? '');
  const [userInput, setUserInput] = useState(() =>
    filters.user_id !== undefined ? String(filters.user_id) : '',
  );
  const [outcomeInput, setOutcomeInput] = useState<AuditOutcome | ''>(() => filters.outcome ?? '');
  const [fieldErrors, setFieldErrors] = useState<FilterErrors>({});

  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<Page<AuditLogOut> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const result = await auditService.list({
          page,
          page_size: PAGE_SIZE,
          execution_id: filters.execution_id,
          event_type: filters.event_type,
          user_id: filters.user_id,
          outcome: filters.outcome,
        });
        if (requestSeq.current !== seq) return;
        setData(result);
        if (result.items.length === 0 && result.total > 0 && page > 1) {
          setPage(Math.max(1, result.pages));
        }
      } catch (err) {
        if (requestSeq.current !== seq) return;
        setError(err);
      } finally {
        if (requestSeq.current === seq) setLoading(false);
      }
    })();
  }, [page, filters, reloadKey]);

  const refresh = () => setReloadKey((key) => key + 1);

  const hasActiveFilters =
    filters.execution_id !== undefined ||
    Boolean(filters.event_type) ||
    filters.user_id !== undefined ||
    Boolean(filters.outcome);
  const draftHasValues =
    executionInput.trim() !== '' ||
    eventInput.trim() !== '' ||
    userInput.trim() !== '' ||
    outcomeInput !== '';

  const toggleDetails = (id: number) => {
    setExpandedId((current) => (current === id ? null : id));
  };

  const applyFilters = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const execution = parseNumericFilter(executionInput, 'execution');
    const user = parseNumericFilter(userInput, 'user');
    const nextErrors: FilterErrors = {};
    if (execution.error) nextErrors.execution = execution.error;
    if (user.error) nextErrors.user = user.error;
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const next: AuditFilters = {
      execution_id: execution.value,
      user_id: user.value,
      event_type: eventInput.trim() || undefined,
      outcome: outcomeInput || undefined,
    };
    setExpandedId(null);
    setFilters(next);
    setPage(1);
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        FILTER_KEYS.forEach((key) => params.delete(key));
        if (next.execution_id !== undefined) params.set('execution_id', String(next.execution_id));
        if (next.event_type) params.set('event_type', next.event_type);
        if (next.user_id !== undefined) params.set('user_id', String(next.user_id));
        if (next.outcome) params.set('outcome', next.outcome);
        return params;
      },
      { replace: true },
    );
  };

  const clearFilters = () => {
    setExecutionInput('');
    setEventInput('');
    setUserInput('');
    setOutcomeInput('');
    setFieldErrors({});
    setExpandedId(null);
    setFilters({});
    setPage(1);
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        FILTER_KEYS.forEach((key) => params.delete(key));
        return params;
      },
      { replace: true },
    );
  };

  const customEventType =
    eventInput !== '' && !AUDIT_EVENT_TYPES.some((option) => option.value === eventInput);

  return (
    <div>
      <PageHeader
        eyebrow="Governance"
        title="Audit Logs"
        description="Append-only record of authentication events, guardrail decisions, approvals, tool executions and administrative changes. Entries are listed newest first with IST timestamps."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={refresh}
            loading={loading && data !== null}
            icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
        }
        meta={
          <p className="text-xs text-ink-3">
            Administrator only · entries cannot be edited or deleted from the console · sensitive
            values are redacted by the backend before they are written.
          </p>
        }
      />

      {/* Filters */}
      <form
        onSubmit={applyFilters}
        noValidate
        aria-label="Filter audit logs"
        className="glass-primary mb-5 p-4 sm:p-5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <TextInput
            label="Execution ID"
            name="execution_id"
            inputMode="numeric"
            placeholder="Any execution"
            value={executionInput}
            onChange={(event) => {
              setExecutionInput(event.target.value);
              if (fieldErrors.execution) {
                setFieldErrors((current) => ({ ...current, execution: undefined }));
              }
            }}
            error={fieldErrors.execution}
          />
          <SelectInput
            label="Event type"
            name="event_type"
            value={eventInput}
            onChange={(event) => setEventInput(event.target.value)}
          >
            <option value="">All event types</option>
            {customEventType ? <option value={eventInput}>{eventInput} (custom)</option> : null}
            {AUDIT_EVENT_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectInput>
          <TextInput
            label="User ID"
            name="user_id"
            inputMode="numeric"
            placeholder="Any user"
            value={userInput}
            onChange={(event) => {
              setUserInput(event.target.value);
              if (fieldErrors.user) {
                setFieldErrors((current) => ({ ...current, user: undefined }));
              }
            }}
            error={fieldErrors.user}
          />
          <SelectInput
            label="Outcome"
            name="outcome"
            value={outcomeInput}
            onChange={(event) => setOutcomeInput(event.target.value as AuditOutcome | '')}
          >
            <option value="">All outcomes</option>
            {AUDIT_OUTCOMES.map((outcome) => (
              <option key={outcome} value={outcome}>
                {outcome}
              </option>
            ))}
          </SelectInput>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-rule/75 pt-3.5">
          <p className="text-[12.5px] text-ink-3">
            Filters combine with AND · events are shown newest first in IST.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
              disabled={!draftHasValues && !hasActiveFilters}
              icon={<X aria-hidden="true" className="h-3.5 w-3.5" />}
            >
              Clear filters
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              icon={<Filter aria-hidden="true" className="h-3.5 w-3.5" />}
            >
              Apply filters
            </Button>
          </div>
        </div>
      </form>

      <section aria-label="Audit events" className="glass-primary overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/75 bg-paper-3/40 px-5 py-3.5">
          <p className="text-[13px] text-ink-2" role="status" aria-live="polite">
            {data ? (
              <>
                <span className="num font-semibold text-ink">{formatNumber(data.total)}</span>{' '}
                {data.total === 1 ? 'event' : 'events'} · newest first
                {hasActiveFilters ? <span className="ml-2 text-ink-3">· filtered</span> : null}
              </>
            ) : (
              'Audit ledger'
            )}
          </p>
          {loading && data ? (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-accent">
              <Spinner className="h-3.5 w-3.5" />
              Updating…
            </span>
          ) : null}
        </div>

        {loading && !data ? (
          <div className="p-5">
            <LoadingState label="Loading audit events…" rows={7} />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState error={error} title="Audit logs could not be loaded" onRetry={refresh} />
          </div>
        ) : !data ? (
          <div className="p-5">
            <EmptyState
              icon={ScrollText}
              title="No audit response"
              description="The backend did not return any audit events. Try refreshing."
              action={
                <Button variant="primary" onClick={refresh}>
                  Refresh audit logs
                </Button>
              }
            />
          </div>
        ) : data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={ScrollText}
              title={
                hasActiveFilters ? 'No audit events match these filters' : 'No audit events yet'
              }
              description={
                hasActiveFilters
                  ? 'Try a different execution ID, event type, user ID or outcome. Filters combine with AND.'
                  : 'Sign-ins, agent requests, policy decisions, approvals and administrative changes are recorded here as they happen.'
              }
              action={
                hasActiveFilters ? (
                  <Button variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : (
                  <Button variant="secondary" onClick={refresh}>
                    Refresh audit logs
                  </Button>
                )
              }
            />
          </div>
        ) : (
          <>
            {/* Mobile cards */}
            <ul className="divide-y divide-rule lg:hidden" aria-label="Audit events list">
              {data.items.map((log) => {
                const expanded = expandedId === log.id;
                return (
                  <li key={log.id} className="px-4 py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-display text-[13.5px] font-semibold leading-snug text-ink">
                          {auditEventLabel(log.event_type)}
                        </p>
                        <p className="mt-0.5 break-all font-mono text-[11px] text-ink-3">
                          {log.event_type}
                        </p>
                      </div>
                      <OutcomeBadge outcome={log.outcome} />
                    </div>
                    <p className="num mt-1.5 font-mono text-[11.5px] text-ink-3">
                      {formatDateTimeFull(log.created_at)}
                    </p>
                    <dl className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                      <div className="flex items-center gap-1.5">
                        <dt className="text-ink-3">Execution</dt>
                        <dd className="font-mono">
                          {log.execution_id !== null ? (
                            <Link to={`/executions/${log.execution_id}`} className="link-accent">
                              #{log.execution_id}
                            </Link>
                          ) : (
                            <span className="text-ink-3">—</span>
                          )}
                        </dd>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <dt className="text-ink-3">User</dt>
                        <dd className="num font-mono text-ink-2">
                          {log.user_id !== null ? `#${log.user_id}` : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <dt className="text-ink-3">Resource</dt>
                        <dd className="break-all font-mono text-ink-2">{resourceLabel(log)}</dd>
                      </div>
                    </dl>
                    {log.event_details ? (
                      <>
                        <button
                          type="button"
                          onClick={() => toggleDetails(log.id)}
                          aria-expanded={expanded}
                          aria-controls={`audit-details-sm-${log.id}`}
                          className="mt-2.5 inline-flex items-center gap-1 rounded-lg border border-rule bg-paper-2/80 px-2.5 py-1 font-display text-[12px] font-semibold text-ink-2 transition-colors hover:border-rule-strong hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <ChevronDown
                            aria-hidden="true"
                            className={`h-3.5 w-3.5 transition-transform ${
                              expanded ? 'rotate-180' : ''
                            }`}
                          />
                          {expanded ? 'Hide details' : 'Show details'}
                        </button>
                        {expanded ? (
                          <div id={`audit-details-sm-${log.id}`} className="mt-2">
                            <JsonBlock
                              value={log.event_details}
                              label="Event details"
                              copyable
                              maxHeightClass="max-h-64"
                            />
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <p className="mt-2 text-[12px] text-ink-3">
                        No additional details were recorded.
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="data-table min-w-[980px]">
                <thead>
                  <tr>
                    <th scope="col">Time (IST)</th>
                    <th scope="col">Event</th>
                    <th scope="col">Outcome</th>
                    <th scope="col">Execution</th>
                    <th scope="col">User</th>
                    <th scope="col">Resource</th>
                    <th scope="col" className="text-right">
                      Details
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((log) => {
                    const expanded = expandedId === log.id;
                    const detailsId = `audit-details-lg-${log.id}`;
                    return (
                      <Fragment key={log.id}>
                        <tr>
                          <td className="num whitespace-nowrap font-mono text-[12px] text-ink-2">
                            {formatDateTimeFull(log.created_at)}
                          </td>
                          <td>
                            <p className="font-display text-[13px] font-semibold leading-snug text-ink">
                              {auditEventLabel(log.event_type)}
                            </p>
                            <p className="mt-0.5 break-all font-mono text-[11px] text-ink-3">
                              {log.event_type}
                            </p>
                          </td>
                          <td>
                            <OutcomeBadge outcome={log.outcome} />
                          </td>
                          <td className="font-mono text-[12.5px]">
                            {log.execution_id !== null ? (
                              <Link to={`/executions/${log.execution_id}`} className="link-accent">
                                #{log.execution_id}
                              </Link>
                            ) : (
                              <span className="text-ink-3">—</span>
                            )}
                          </td>
                          <td className="num font-mono text-[12.5px] text-ink-2">
                            {log.user_id !== null ? `#${log.user_id}` : '—'}
                          </td>
                          <td className="break-words font-mono text-[12px] text-ink-2">
                            {resourceLabel(log)}
                          </td>
                          <td className="text-right">
                            {log.event_details ? (
                              <button
                                type="button"
                                onClick={() => toggleDetails(log.id)}
                                aria-expanded={expanded}
                                aria-controls={detailsId}
                                className="inline-flex items-center gap-1 border border-rule-strong bg-paper-2 px-2 py-1 font-display text-[12px] font-semibold text-ink-2 transition-colors hover:border-ink-3 hover:bg-paper-3 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                              >
                                <ChevronDown
                                  aria-hidden="true"
                                  className={`h-3.5 w-3.5 transition-transform ${
                                    expanded ? 'rotate-180' : ''
                                  }`}
                                />
                                {expanded ? 'Hide' : 'Details'}
                              </button>
                            ) : (
                              <span className="text-ink-3">—</span>
                            )}
                          </td>
                        </tr>
                        {expanded && log.event_details ? (
                          <tr>
                            <td colSpan={7} id={detailsId} className="bg-paper px-4 py-3">
                              <JsonBlock
                                value={log.event_details}
                                label="Event details"
                                copyable
                                maxHeightClass="max-h-64"
                              />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              pageSize={data.page_size}
              itemLabel="events"
              onPageChange={(next) => {
                setExpandedId(null);
                setPage(next);
              }}
              disabled={loading}
            />
          </>
        )}
      </section>

      {/* Legend for outcome tones — purely descriptive */}
      <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
        <span className="font-display font-semibold uppercase tracking-[0.1em] text-ink-3">
          Outcome tones
        </span>
        {AUDIT_OUTCOMES.map((outcome) => (
          <span key={outcome} className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`h-2 w-2 ${
                outcomeTone(outcome) === 'ok'
                  ? 'bg-ok'
                  : outcomeTone(outcome) === 'danger'
                    ? 'bg-danger'
                    : outcomeTone(outcome) === 'critical'
                      ? 'bg-critical'
                      : 'bg-info'
              }`}
            />
            {outcome}
          </span>
        ))}
      </p>
    </div>
  );
}
