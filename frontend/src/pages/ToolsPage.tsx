import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Eye, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { toolService } from '../services/tools';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { ToolCard, ToolGroupHeading } from '../components/tools/ToolCard';
import type { ToolOut } from '../types/tool';
import { canManageTools } from '../utils/roles';
import { errorMessage } from '../utils/errors';
import { pluralize } from '../utils/format';

interface PendingToggle {
  tool: ToolOut;
  next: boolean;
}

function toggleConsequence(tool: ToolOut, next: boolean): string {
  if (next) {
    if (tool.requires_approval) {
      return `Enabling ${tool.tool_name} lets the agent request this action. Every invocation still pauses for human approval and executes at most once after review.`;
    }
    if (tool.category === 'CREATE' || tool.category === 'UPDATE') {
      return `Enabling ${tool.tool_name} lets the agent propose this ${tool.category.toLowerCase()} action. The backend still checks role permissions, record ownership, argument schema and audit-logs every call.`;
    }
    return `Enabling ${tool.tool_name} lets the agent call it whenever policy allows. Requests that use it will be permission-checked and audited.`;
  }
  return `Disabling ${tool.tool_name} stops the agent from invoking it. Any request that depends on it will be denied by policy until an administrator re-enables it.`;
}

export function ToolsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canManage = canManageTools(user?.role);

  const [tools, setTools] = useState<ToolOut[] | null>(null);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const hasDataRef = useRef(false);

  const [pending, setPending] = useState<PendingToggle | null>(null);
  const [updating, setUpdating] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async (mode: 'initial' | 'manual' | 'silent') => {
    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setRefreshing(true);
    try {
      const page = await toolService.list(1, 100);
      setTools(page.items);
      setTotal(page.total);
      hasDataRef.current = true;
      setError(null);
    } catch (err) {
      if (!hasDataRef.current || mode !== 'silent') setError(err);
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'manual') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load('initial');
  }, [load]);

  const { readOnly, stateChanging } = useMemo(() => {
    const list = tools ?? [];
    return {
      readOnly: list.filter((tool) => tool.category === 'READ'),
      stateChanging: list.filter((tool) => tool.category !== 'READ'),
    };
  }, [tools]);

  const requestToggle = (tool: ToolOut, next: boolean) => {
    setDialogError(null);
    setPending({ tool, next });
  };

  const confirmToggle = async () => {
    if (!pending) return;
    setUpdating(true);
    setDialogError(null);
    try {
      const updated = await toolService.update(pending.tool.id, { is_enabled: pending.next });
      toast.success(
        updated.tool_name + (updated.is_enabled ? ' enabled' : ' disabled'),
        updated.is_enabled
          ? 'The change takes effect immediately for new agent requests.'
          : 'Agent requests that need this tool will now be denied.',
      );
      setPending(null);
      await load('silent');
    } catch (err) {
      setDialogError(errorMessage(err));
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div>
      <PageHeader
        eyebrow="Registry"
        title="Tool Management"
        description="Every tool the agent may invoke is registered in the backend with a fixed input schema, required permission, risk classification and approval policy. Only the enabled state is adjustable here."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void load('manual')}
            loading={refreshing}
            icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
        }
      />

      <div className="glass-primary mb-6 flex items-start gap-3 px-5 py-4">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <ShieldCheck aria-hidden="true" className="h-4 w-4" />
        </span>
        <div className="text-sm leading-relaxed text-ink-2">
          <p>
            <span className="font-semibold text-ink">Tool metadata is code-defined.</span> Names,
            schemas, permissions and risk levels cannot be changed through the API — administrators
            can only switch a tool on or off.
          </p>
          <p className="mt-1">
            Deleting a record is a <span className="font-semibold text-ink">high-risk</span> action:
            it always requires human approval, and{' '}
            <span className="font-mono text-[13px] text-ink">delete_record</span> ships disabled by
            default.
          </p>
        </div>
      </div>

      {loading && !tools ? (
        <LoadingState label="Loading the tool registry…" rows={4} />
      ) : error && !tools ? (
        <ErrorState
          error={error}
          title="The tool registry could not be loaded"
          onRetry={() => void load('initial')}
        />
      ) : tools && tools.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="No tools are registered"
          description="The backend registry is empty. Seed the backend to register the built-in tools."
          action={
            <Button variant="primary" onClick={() => void load('initial')}>
              Reload registry
            </Button>
          }
        />
      ) : tools ? (
        <div className="space-y-8">
          {error ? (
            <ErrorState
              compact
              error={error}
              title="Could not refresh the tool registry"
              onRetry={() => void load('manual')}
            />
          ) : null}

          <p className="text-[13px] text-ink-3">
            {pluralize(total, 'tool')} registered · {tools.filter((tool) => tool.is_enabled).length}{' '}
            currently enabled
          </p>

          <section aria-label="Read-only tools">
            <ToolGroupHeading
              icon={Eye}
              title="Read-only tools"
              description="Low-risk lookups. They read the requesting user's own records or shared knowledge and never modify data."
              count={readOnly.length}
            />
            {readOnly.length === 0 ? (
              <EmptyState compact title="No read-only tools registered" />
            ) : (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {readOnly.map((tool) => (
                  <ToolCard
                    key={tool.id}
                    tool={tool}
                    canManage={canManage}
                    onRequestToggle={requestToggle}
                    busy={updating && pending?.tool.id === tool.id}
                  />
                ))}
              </div>
            )}
          </section>

          <section aria-label="State-changing tools">
            <ToolGroupHeading
              icon={Wrench}
              title="State-changing tools"
              description="Create, update and delete operations. Each is permission-checked against your role and record ownership; destructive and high-risk tools additionally pause for human approval."
              count={stateChanging.length}
            />
            {stateChanging.length === 0 ? (
              <EmptyState compact title="No state-changing tools registered" />
            ) : (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                {stateChanging.map((tool) => (
                  <ToolCard
                    key={tool.id}
                    tool={tool}
                    canManage={canManage}
                    onRequestToggle={requestToggle}
                    busy={updating && pending?.tool.id === tool.id}
                  />
                ))}
              </div>
            )}
          </section>
        </div>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        title={
          pending
            ? `${pending.next ? 'Enable' : 'Disable'} ${pending.tool.tool_name}?`
            : 'Change tool state?'
        }
        description="This changes what the agent is allowed to request. The backend enforces the change immediately."
        confirmLabel={pending?.next ? 'Enable tool' : 'Disable tool'}
        tone={pending?.next ? 'primary' : 'danger'}
        busy={updating}
        error={dialogError}
        onConfirm={() => void confirmToggle()}
        onClose={() => {
          if (!updating) {
            setPending(null);
            setDialogError(null);
          }
        }}
      >
        {pending ? (
          <div className="space-y-3 text-sm leading-relaxed text-ink-2">
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rule bg-paper-2/70 px-3.5 py-2.5">
              <span className="font-mono text-[13px] font-semibold text-ink">
                {pending.tool.tool_name}
              </span>
              <span aria-hidden="true" className="text-ink-3">
                ·
              </span>
              <span className="font-display text-[12px] font-semibold uppercase tracking-wider text-ink-3">
                {pending.tool.is_enabled ? 'Enabled' : 'Disabled'}
              </span>
              <span aria-hidden="true" className="text-ink-3">
                →
              </span>
              <span
                className={`font-display text-[12px] font-semibold uppercase tracking-wider ${
                  pending.next ? 'text-ok' : 'text-danger'
                }`}
              >
                {pending.next ? 'Enabled' : 'Disabled'}
              </span>
            </div>
            <p>{toggleConsequence(pending.tool, pending.next)}</p>
            <p className="text-[13px] text-ink-3">
              Every enable/disable action is recorded in the audit log with your identity.
            </p>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
