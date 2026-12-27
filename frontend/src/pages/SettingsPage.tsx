import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Check,
  Cpu,
  Gauge,
  Minus,
  RefreshCw,
  Server,
  Settings,
  ShieldCheck,
  UserCog,
  type LucideIcon,
} from 'lucide-react';
import { settingsService } from '../services/settings';
import { useAuth } from '../hooks/useAuth';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { Panel, PanelHeader } from '../components/common/Panel';
import { RoleBadge } from '../components/common/StatusBadge';
import { ChangePasswordPanel } from '../components/settings/ChangePasswordPanel';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import type { HealthResponse } from '../types/api';
import type { PublicSettings } from '../types/settings';
import { ROLE_DESCRIPTIONS, roleLabel } from '../utils/labels';
import {
  canChat,
  canManageTools,
  canManageUsers,
  canReadAudit,
  isReviewerRole,
} from '../utils/roles';
import { formatDateTimeFull, formatNumber } from '../utils/format';

function Fact({
  label,
  children,
  mono = true,
  wide = false,
}: {
  label: string;
  children: ReactNode;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={`glass-secondary rounded-2xl px-4 py-3 ${wide ? 'sm:col-span-2' : ''}`}>
      <dt className="eyebrow mb-1">{label}</dt>
      <dd
        className={`break-words text-sm leading-relaxed text-ink ${mono ? 'font-mono text-[13px]' : ''}`}
      >
        {children}
      </dd>
    </div>
  );
}

function SettingsSection({
  eyebrow,
  title,
  description,
  icon: Icon,
  children,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <Panel>
      <PanelHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={<Icon aria-hidden="true" className="h-4 w-4 text-ink-3" />}
      />
      {children}
    </Panel>
  );
}

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

export function SettingsPage() {
  const { user } = useAuth();
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const seqRef = useRef(0);
  const hasDataRef = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'manual' | 'silent') => {
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    if (mode === 'initial') setLoading(true);
    if (mode === 'manual') setRefreshing(true);
    const [settingsResult, healthResult] = await Promise.allSettled([
      settingsService.get(),
      settingsService.health(),
    ]);
    if (seqRef.current !== seq) return;

    if (settingsResult.status === 'fulfilled') {
      setSettings(settingsResult.value);
      hasDataRef.current = true;
      setError(null);
      setUpdatedAt(new Date().toISOString());
    } else if (mode !== 'silent' || !hasDataRef.current) {
      setError(settingsResult.reason);
    }

    if (healthResult.status === 'fulfilled') {
      setHealth(healthResult.value);
      setHealthError(null);
    } else {
      setHealth(null);
      setHealthError(healthResult.reason);
    }

    if (seqRef.current === seq) {
      if (mode === 'initial') setLoading(false);
      if (mode === 'manual') setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load('initial');
  }, [load]);

  const role = user?.role;
  const roleCaps = [
    { label: 'Chat with the agent', enabled: canChat(role) },
    { label: 'Approve or reject sensitive actions', enabled: isReviewerRole(role) },
    { label: 'Enable or disable tools', enabled: canManageTools(role) },
    { label: 'Manage users and roles', enabled: canManageUsers(role) },
    { label: 'Read audit logs', enabled: canReadAudit(role) },
  ];

  const healthOk = health?.status === 'ok';
  const databaseOk = health?.database === 'ok';

  return (
    <div>
      <PageHeader
        eyebrow="System"
        title="Settings"
        description="Read-only view of the runtime configuration and platform health. Values here are non-secret and cannot be changed from the browser — update environment configuration and restart the backend instead."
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
        meta={
          updatedAt ? (
            <p className="text-xs text-ink-3">
              Last refreshed <span className="font-mono">{formatDateTimeFull(updatedAt)}</span>
            </p>
          ) : undefined
        }
      />

      {loading && !settings ? (
        <div className="grid gap-6 xl:grid-cols-2">
          <div className="glass-primary p-5">
            <LoadingState label="Loading runtime settings…" rows={4} />
          </div>
          <div className="glass-primary p-5">
            <LoadingState label="Checking platform health…" rows={4} />
          </div>
        </div>
      ) : error && !settings ? (
        <ErrorState
          error={error}
          title="Settings could not be loaded"
          onRetry={() => void load('initial')}
        />
      ) : !settings ? (
        <EmptyState
          icon={Settings}
          title="No settings were returned"
          description="The backend responded without runtime configuration. Refresh to try again."
          action={
            <Button variant="primary" onClick={() => void load('initial')}>
              Reload settings
            </Button>
          }
        />
      ) : (
        <div className="space-y-6">
          {error ? (
            <ErrorState
              compact
              error={error}
              title="Could not refresh runtime settings"
              onRetry={() => void load('manual')}
            />
          ) : null}

          <div className="glass-primary flex items-start gap-3 px-5 py-4 text-sm leading-relaxed text-ink-2">
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
              <ShieldCheck aria-hidden="true" className="h-4 w-4" />
            </span>
            <p>
              <span className="font-semibold text-ink">Read-only by design.</span> This page reports
              limits enforced by the backend. API keys, database credentials, signing secrets and
              model tokens are never included in the response, and no setting can be modified here.
            </p>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            {/* Platform + health */}
            <SettingsSection
              eyebrow="Runtime"
              title="Platform"
              description="Build identity and live service health reported by the public health check."
              icon={Server}
            >
              <dl className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <Fact label="Application">{settings.app_name}</Fact>
                <Fact label="Version">{settings.app_version}</Fact>
                <Fact label="Environment">{settings.environment}</Fact>
                <Fact label="Checkpoint backend">{settings.checkpoint_backend}</Fact>
                <Fact label="API health" mono={false}>
                  {health ? (
                    <Badge tone={healthOk ? 'ok' : 'warn'} dot>
                      {health.status}
                    </Badge>
                  ) : healthError ? (
                    <Badge tone="warn" dot>
                      Unavailable
                    </Badge>
                  ) : (
                    <span className="text-ink-3">Checking…</span>
                  )}
                </Fact>
                <Fact label="Database" mono={false}>
                  {health ? (
                    <Badge tone={databaseOk ? 'ok' : 'danger'} dot>
                      {health.database}
                    </Badge>
                  ) : healthError ? (
                    <Badge tone="warn" dot>
                      Unknown
                    </Badge>
                  ) : (
                    <span className="text-ink-3">Checking…</span>
                  )}
                </Fact>
              </dl>
              {healthError ? (
                <div className="border-t border-rule p-3.5">
                  <ErrorState
                    compact
                    error={healthError}
                    title="Health check did not report a healthy status"
                    onRetry={() => void load('manual')}
                  />
                </div>
              ) : null}
            </SettingsSection>

            {/* AI runtime */}
            <SettingsSection
              eyebrow="Inference"
              title="AI runtime"
              description="The model provider is configurable on the backend. No provider credentials are ever sent to this page."
              icon={Cpu}
            >
              <dl className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <Fact label="LLM provider">{settings.llm_provider}</Fact>
                <Fact label="Model">{settings.llm_model}</Fact>
                <Fact label="LLM timeout">{formatNumber(settings.llm_timeout_seconds)} s</Fact>
                <Fact label="Agent iteration cap">
                  {formatNumber(settings.agent_max_iterations)} iterations
                </Fact>
                <Fact label="Chat request limit" wide>
                  {formatNumber(settings.chat_request_max_chars)} characters per request
                </Fact>
              </dl>
              <p className="border-t border-rule px-4 py-3 text-[12.5px] leading-relaxed text-ink-3">
                Model output is never treated as authorization. Every proposed tool call is
                validated and permission-checked by the backend before it can run.
              </p>
            </SettingsSection>

            {/* Approvals and sessions */}
            <SettingsSection
              eyebrow="Human in the loop"
              title="Approvals & session bounds"
              description="Time windows and execution limits applied to every request."
              icon={Gauge}
            >
              <dl className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <Fact label="Approval expiry">
                  {formatNumber(settings.approval_ttl_minutes)} minutes
                </Fact>
                <Fact label="Session lifetime">
                  {formatNumber(settings.access_token_expire_minutes)} minutes
                </Fact>
                <Fact label="Tool timeout">{formatNumber(settings.tool_timeout_seconds)} s</Fact>
                <Fact label="Tool approval policy">Sensitive tools pause for human approval</Fact>
              </dl>
              <p className="border-t border-rule px-4 py-3 text-[12.5px] leading-relaxed text-ink-3">
                An approval is bound to the exact action payload through its SHA-256 hash. When the
                window elapses, the request expires and can never execute. Approved actions run at
                most once.
              </p>
            </SettingsSection>

            {/* Limits and rate limiting */}
            <SettingsSection
              eyebrow="Limits"
              title="Record limits & rate limiting"
              description="Input bounds enforced by request schemas and throttling applied per authenticated user."
              icon={Gauge}
            >
              <dl className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <Fact label="Record title max">
                  {formatNumber(settings.record_title_max)} chars
                </Fact>
                <Fact label="Record content max">
                  {formatNumber(settings.record_content_max)} chars
                </Fact>
                <Fact label="Record category max">
                  {formatNumber(settings.record_category_max)} chars
                </Fact>
                <Fact label="Rate limiting" mono={false}>
                  <Badge tone={settings.rate_limit_enabled ? 'ok' : 'warn'} dot>
                    {settings.rate_limit_enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                </Fact>
                <Fact label="Rate limit window">
                  {formatNumber(settings.rate_limit_window_seconds)} s
                </Fact>
                <Fact label="Auth requests">
                  {formatNumber(settings.rate_limit_auth_per_minute)} / min
                </Fact>
                <Fact label="Agent requests">
                  {formatNumber(settings.rate_limit_agent_per_minute)} / min
                </Fact>
                <Fact label="Approval decisions">
                  {formatNumber(settings.rate_limit_approvals_per_minute)} / min
                </Fact>
                <Fact label="Other requests" wide>
                  {formatNumber(settings.rate_limit_default_per_minute)} / min
                </Fact>
              </dl>
              <p className="border-t border-rule px-4 py-3 text-[12.5px] leading-relaxed text-ink-3">
                When a limit is exceeded the API responds with HTTP 429 and a retry hint. Requests
                are never executed while throttled.
              </p>
            </SettingsSection>

            {/* Security posture */}
            <SettingsSection
              eyebrow="Security"
              title="Transport & session posture"
              description="Safe indicators derived from runtime configuration. Secrets are not exposed."
              icon={ShieldCheck}
            >
              <dl className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <Fact label="Cookie Secure flag" mono={false}>
                  <Badge tone={settings.cookie_secure ? 'ok' : 'warn'} dot>
                    {settings.cookie_secure ? 'Enabled' : 'Disabled'}
                  </Badge>
                </Fact>
                <Fact label="Session cookie" mono={false}>
                  <span className="text-[13.5px]">HttpOnly · never read by JavaScript</span>
                </Fact>
                <Fact label="CSRF protection" mono={false}>
                  <span className="text-[13.5px]">
                    Double-submit header on state-changing requests
                  </span>
                </Fact>
                <Fact label="Frontend token storage" mono={false}>
                  <span className="text-[13.5px]">
                    None — no auth tokens in local or session storage
                  </span>
                </Fact>
              </dl>
              <ul className="space-y-2 border-t border-rule px-4 py-3.5 text-[12.5px] leading-relaxed text-ink-2">
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    aria-hidden="true"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                  />
                  <span>
                    {settings.cookie_secure
                      ? 'Secure cookies are enforced by the backend; use HTTPS in front of the API.'
                      : 'The Secure cookie flag is off for this environment, which is typical for local HTTP development. Enable it behind HTTPS in production.'}
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck
                    aria-hidden="true"
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                  />
                  <span>
                    Role checks shown in this console are presentation only. The backend
                    independently authorizes every protected action.
                  </span>
                </li>
              </ul>
            </SettingsSection>

            {/* Your access */}
            <SettingsSection
              eyebrow="Account"
              title="Your access"
              description="What your current role makes available in this console. The backend re-checks every request."
              icon={UserCog}
            >
              <div className="px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-sm font-semibold text-ink">
                    {user?.username ?? 'Signed-in user'}
                  </span>
                  {user ? <RoleBadge role={user.role} /> : null}
                </div>
                <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">
                  {role ? ROLE_DESCRIPTIONS[role] : 'Role details are unavailable.'}
                </p>
                {role ? (
                  <p className="mt-1 text-[12px] text-ink-3">
                    Role label: <span className="font-semibold text-ink-2">{roleLabel(role)}</span>
                  </p>
                ) : null}
              </div>
              <ul className="divide-y divide-rule border-t border-rule">
                {roleCaps.map((capability) => (
                  <li
                    key={capability.label}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <span className="text-ink-2">{capability.label}</span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-display text-[12px] font-semibold uppercase tracking-[0.08em] ${
                        capability.enabled ? 'text-ok' : 'text-ink-3'
                      }`}
                    >
                      {capability.enabled ? (
                        <Check aria-hidden="true" className="h-3.5 w-3.5" />
                      ) : (
                        <Minus aria-hidden="true" className="h-3.5 w-3.5" />
                      )}
                      {capability.enabled ? 'Available' : 'Not available'}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="border-t border-rule px-4 py-2.5 text-[12px] text-ink-3">
                Session cookies: {yesNo(true)} · Role changes are managed by administrators on the
                Users page.
              </p>
            </SettingsSection>

            {/* Change password (all roles, own account only) */}
            <div className="xl:col-span-2">
              <ChangePasswordPanel />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
