import { Lock, ShieldCheck, Wrench } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Toggle } from '../common/Toggle';
import { RiskBadge } from '../common/StatusBadge';
import type { ToolOut } from '../../types/tool';
import { toolCategoryLabel } from '../../utils/labels';
import { formatDateTime } from '../../utils/format';

export interface ToolCardProps {
  tool: ToolOut;
  canManage: boolean;
  onRequestToggle: (tool: ToolOut, next: boolean) => void;
  busy?: boolean;
}

export function ToolCard({ tool, canManage, onRequestToggle, busy = false }: ToolCardProps) {
  const switchLabelId = `tool-state-${tool.id}`;
  return (
    <article
      className={`glass-primary flex h-full flex-col overflow-hidden transition-all duration-150 hover:-translate-y-0.5 ${
        tool.is_enabled ? '' : 'opacity-85'
      }`}
      aria-labelledby={`tool-name-${tool.id}`}
    >
      <div className="flex items-start justify-between gap-3 border-b border-rule/75 px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              id={`tool-name-${tool.id}`}
              className="break-all font-mono text-[15px] font-semibold text-ink"
            >
              {tool.tool_name}
            </h3>
            {tool.requires_approval ? (
              <Badge tone="accent">
                <ShieldCheck aria-hidden="true" className="h-3 w-3" />
                Approval required
              </Badge>
            ) : null}
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{tool.description}</p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1.5">
          <RiskBadge risk={tool.risk_level} />
          <Badge tone={tool.is_enabled ? 'ok' : 'neutral'} dot>
            {tool.is_enabled ? 'Enabled' : 'Disabled'}
          </Badge>
        </div>
      </div>

      <dl className="grid flex-1 grid-cols-1 gap-x-6 gap-y-2.5 px-4 py-3.5 text-[13px] sm:grid-cols-2">
        <div>
          <dt className="eyebrow mb-0.5">Category</dt>
          <dd className="font-display font-semibold text-ink">
            {toolCategoryLabel(tool.category)}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Required permission</dt>
          <dd className="font-mono text-[12.5px] text-ink">{tool.required_permission}</dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Human approval</dt>
          <dd className="text-ink">
            {tool.requires_approval
              ? 'Required before every execution'
              : 'Not required — policy checks apply'}
          </dd>
        </div>
        <div>
          <dt className="eyebrow mb-0.5">Last updated</dt>
          <dd className="font-mono text-[12px] text-ink-2">{formatDateTime(tool.updated_at)}</dd>
        </div>
      </dl>

      <div className="flex items-center justify-between gap-3 border-t border-rule/75 bg-paper-3/40 px-5 py-3.5">
        {canManage ? (
          <>
            <label
              id={switchLabelId}
              htmlFor={`tool-switch-${tool.id}`}
              className="font-display text-[13px] font-semibold text-ink"
            >
              Tool enabled
              <span className="ml-2 font-sans text-[12px] font-normal text-ink-3">
                {tool.is_enabled ? 'Agent may request it' : 'Blocked by policy'}
              </span>
            </label>
            <Toggle
              checked={tool.is_enabled}
              onChange={(next) => onRequestToggle(tool, next)}
              busy={busy}
              disabled={busy}
              label={`Toggle ${tool.tool_name}`}
              labelledBy={switchLabelId}
            />
          </>
        ) : (
          <p className="flex items-center gap-2 text-[12.5px] text-ink-3">
            <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            Only administrators can enable or disable tools.
          </p>
        )}
      </div>
    </article>
  );
}

export function ToolGroupHeading({
  title,
  description,
  count,
  icon: Icon = Wrench,
}: {
  title: string;
  description: string;
  count: number;
  icon?: typeof Wrench;
}) {
  return (
    <div className="mb-4 flex items-start gap-3">
      <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon aria-hidden="true" className="h-4 w-4" />
      </span>
      <div>
        <h2 className="font-display text-lg font-bold text-ink">
          {title}{' '}
          <span className="num ml-1 font-mono text-[13px] font-medium text-ink-3">({count})</span>
        </h2>
        <p className="mt-0.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-2">{description}</p>
      </div>
    </div>
  );
}
