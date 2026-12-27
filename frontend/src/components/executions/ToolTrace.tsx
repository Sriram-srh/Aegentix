import { Wrench } from 'lucide-react';
import { JsonBlock } from '../common/JsonBlock';
import { RiskBadge, ToolStatusBadge } from '../common/StatusBadge';
import { EmptyState } from '../common/States';
import type { ToolExecutionOut } from '../../types/execution';
import { formatDateTime, formatDuration } from '../../utils/format';

function compactArgs(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

export function ToolTraceItem({
  tool,
  compact = false,
}: {
  tool: ToolExecutionOut;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <li className="glass-secondary rounded-xl px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Wrench aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-ink-3" />
            <span className="truncate font-mono text-[12.5px] font-semibold text-ink">
              {tool.tool_name}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            <RiskBadge risk={tool.risk_level} />
            <ToolStatusBadge status={tool.status} />
          </span>
        </div>
        <p className="mt-1 break-all font-mono text-[11.5px] leading-snug text-ink-3">
          args {compactArgs(tool.arguments)}
        </p>
        {tool.error_code || tool.error_message ? (
          <p className="mt-1 break-words text-[12px] leading-snug text-danger">
            {tool.error_code ? <span className="font-mono">{tool.error_code}: </span> : null}
            {tool.error_message ?? 'Tool execution failed.'}
          </p>
        ) : null}
      </li>
    );
  }

  return (
    <li className="glass-primary overflow-hidden" data-testid={`tool-trace-${tool.id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-rule/75 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Wrench aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-3" />
            <span className="break-all font-mono text-sm font-semibold text-ink">
              {tool.tool_name}
            </span>
            <ToolStatusBadge status={tool.status} />
            <RiskBadge risk={tool.risk_level} />
          </div>
          <p className="num mt-1.5 font-mono text-[11.5px] text-ink-3">
            started {formatDateTime(tool.started_at)} · duration{' '}
            {formatDuration(tool.started_at, tool.completed_at)} ·{' '}
            {tool.requires_approval
              ? tool.approval_id !== null
                ? `requires approval (approval #${tool.approval_id})`
                : 'requires approval'
              : 'no approval required'}
          </p>
        </div>
      </div>

      <div className="space-y-3 px-4 py-3.5">
        <JsonBlock value={tool.arguments} label="Validated arguments" maxHeightClass="max-h-48" />

        {tool.error_code || tool.error_message ? (
          <div
            role="alert"
            className="rounded-xl border border-danger/40 bg-danger-soft/65 px-3.5 py-2.5 text-sm leading-relaxed"
          >
            <p className="font-display text-[13px] font-bold text-ink">
              {tool.error_code ? (
                <span className="font-mono">{tool.error_code}</span>
              ) : (
                'Tool execution failed'
              )}
            </p>
            {tool.error_message ? <p className="mt-0.5 text-ink-2">{tool.error_message}</p> : null}
          </div>
        ) : null}

        {tool.result !== null ? (
          <JsonBlock value={tool.result} label="Result" maxHeightClass="max-h-64" />
        ) : !tool.error_code && !tool.error_message ? (
          <p className="text-[13px] text-ink-3">
            No result recorded
            {tool.status === 'AWAITING_APPROVAL' ? ' yet — waiting for human approval.' : '.'}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function ToolTraceList({
  tools,
  compact = false,
  emptyTitle = 'No tools were invoked',
  emptyDescription,
}: {
  tools: ToolExecutionOut[];
  compact?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
}) {
  if (tools.length === 0) {
    return <EmptyState compact icon={Wrench} title={emptyTitle} description={emptyDescription} />;
  }
  return (
    <ul className={compact ? 'space-y-2' : 'space-y-3'} aria-label="Tool executions">
      {tools.map((tool) => (
        <ToolTraceItem key={tool.id} tool={tool} compact={compact} />
      ))}
    </ul>
  );
}
