import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, History, MessageSquare, RefreshCw, X } from 'lucide-react';
import { executionService } from '../services/executions';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { SelectInput } from '../components/common/Fields';
import { ExecutionStatusBadge } from '../components/common/StatusBadge';
import { Pagination } from '../components/common/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import type { Page } from '../types/api';
import type { ExecutionStatus, ExecutionSummary } from '../types/execution';
import { EXECUTION_STATUSES, executionStatusLabel } from '../utils/labels';
import { formatDateTime, formatDuration, truncate } from '../utils/format';

const PAGE_SIZE = 15;

function parseStatusParam(raw: string | null): ExecutionStatus | '' {
  return raw && (EXECUTION_STATUSES as string[]).includes(raw) ? (raw as ExecutionStatus) : '';
}

export function ExecutionsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState<ExecutionStatus | ''>(() =>
    parseStatusParam(searchParams.get('status')),
  );
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const [data, setData] = useState<Page<ExecutionSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const result = await executionService.list({
          page,
          page_size: PAGE_SIZE,
          status,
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
  }, [page, status, reloadKey]);

  const onStatusChange = (next: ExecutionStatus | '') => {
    setStatus(next);
    setPage(1);
    setSearchParams(
      (previous) => {
        const params = new URLSearchParams(previous);
        if (next) params.set('status', next);
        else params.delete('status');
        return params;
      },
      { replace: true },
    );
  };

  const clearFilter = () => onStatusChange('');
  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);

  return (
    <div>
      <PageHeader
        eyebrow="Ledger"
        title="Execution History"
        description="Every request you send to the agent is recorded as an execution: the request text, how policy classified it, which tools ran, and whether a human approval was required."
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
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 border border-rule bg-paper-2 p-4">
        <div className="w-full sm:w-64">
          <SelectInput
            label="Status"
            value={status}
            onChange={(event) => onStatusChange(event.target.value as ExecutionStatus | '')}
          >
            <option value="">All statuses</option>
            {EXECUTION_STATUSES.map((option) => (
              <option key={option} value={option}>
                {executionStatusLabel(option)}
              </option>
            ))}
          </SelectInput>
        </div>
        {status ? (
          <Button
            variant="ghost"
            onClick={clearFilter}
            icon={<X aria-hidden="true" className="h-4 w-4" />}
            className="mb-0.5"
          >
            Clear filter
          </Button>
        ) : (
          <p className="mb-2.5 text-[13px] text-ink-3">
            Showing only your own executions · most recent first
          </p>
        )}
      </div>

      <section aria-label="Executions" className="border border-rule bg-paper-2">
        {loading && !data ? (
          <div className="p-5">
            <LoadingState label="Loading execution history…" rows={6} />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState
              error={error}
              title="Execution history could not be loaded"
              onRetry={refresh}
            />
          </div>
        ) : data && data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={History}
              title={status ? 'No executions with this status' : 'No executions yet'}
              description={
                status
                  ? 'Try a different status filter to see more of your history.'
                  : 'When you ask the agent to search records, create notes or request a deletion, the execution is traced here.'
              }
              action={
                status ? (
                  <Button variant="secondary" onClick={clearFilter}>
                    Clear filter
                  </Button>
                ) : (
                  <Link
                    to="/agent"
                    className="inline-flex items-center gap-2 border border-accent bg-accent px-3.5 py-2 font-display text-sm font-semibold text-accent-ink transition-colors hover:bg-accent/90"
                  >
                    <MessageSquare aria-hidden="true" className="h-4 w-4" />
                    Open Agent Chat
                  </Link>
                )
              }
            />
          </div>
        ) : data ? (
          <>
            <div className="overflow-x-auto">
              <table className="data-table min-w-[820px]">
                <thead>
                  <tr>
                    <th scope="col">Exec</th>
                    <th scope="col">Request</th>
                    <th scope="col">Status</th>
                    <th scope="col">Error</th>
                    <th scope="col">Started</th>
                    <th scope="col">Duration</th>
                    <th scope="col" className="text-right">
                      Detail
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={item.id}>
                      <td className="num whitespace-nowrap font-mono text-[12.5px] text-ink-2">
                        #{item.id}
                      </td>
                      <td className="max-w-[360px]">
                        <Link
                          to={`/executions/${item.id}`}
                          className="line-clamp-2 text-sm leading-snug text-ink hover:text-accent"
                          title={item.request}
                        >
                          {truncate(item.request, 140)}
                        </Link>
                        <p className="num mt-0.5 font-mono text-[11px] text-ink-3">
                          session #{item.session_id}
                        </p>
                      </td>
                      <td>
                        <ExecutionStatusBadge status={item.execution_status} />
                      </td>
                      <td>
                        {item.error_code ? (
                          <code className="break-all font-mono text-[11.5px] text-danger">
                            {item.error_code}
                          </code>
                        ) : (
                          <span className="text-ink-3">—</span>
                        )}
                      </td>
                      <td className="num whitespace-nowrap font-mono text-[12px] text-ink-2">
                        {formatDateTime(item.started_at)}
                      </td>
                      <td className="num whitespace-nowrap font-mono text-[12px] text-ink-2">
                        {formatDuration(item.started_at, item.completed_at)}
                      </td>
                      <td className="text-right">
                        <Link
                          to={`/executions/${item.id}`}
                          className="inline-flex items-center gap-1.5 border border-rule-strong bg-paper-2 px-2.5 py-1.5 font-display text-[13px] font-semibold text-ink transition-colors hover:border-ink-3 hover:bg-paper-3"
                          aria-label={`Open execution ${item.id}`}
                        >
                          Open
                          <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              pageSize={data.page_size}
              itemLabel="executions"
              onPageChange={setPage}
              disabled={loading}
            />
          </>
        ) : null}
      </section>

      {loading && data ? (
        <p className="mt-2 text-right text-xs text-ink-3" role="status">
          Updating list…
        </p>
      ) : null}
    </div>
  );
}
