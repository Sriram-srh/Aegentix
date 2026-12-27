import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowUpRight,
  Bot,
  Clock,
  Lock,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { agentService } from '../services/agent';
import { executionService } from '../services/executions';
import { settingsService } from '../services/settings';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { usePolling } from '../hooks/usePolling';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { TextAreaInput } from '../components/common/Fields';
import { EmptyState, ErrorState, LoadingState, Spinner } from '../components/common/States';
import { ExecutionStatusBadge, RiskBadge } from '../components/common/StatusBadge';
import { ApprovalStamp } from '../components/approvals/ApprovalStamp';
import { ToolTraceList } from '../components/executions/ToolTrace';
import type { SessionOut } from '../types/agent';
import type { ExecutionDetail } from '../types/execution';
import { isReviewerRole } from '../utils/roles';
import {
  formatDateTime,
  formatNumber,
  formatRelative,
  pluralize,
  shortHash,
  truncate,
} from '../utils/format';

const FALLBACK_MAX_CHARS = 4000;
const SESSION_POLL_MS = 8000;

const PROMPT_IDEAS = [
  'Search my records for onboarding notes.',
  'List the knowledge articles you can access.',
  'Create a record titled “Vendor review notes” with a short summary.',
  'Request deletion of my record “Old vendor draft” because it is obsolete.',
] as const;

const FLOW_STEPS = [
  {
    title: 'Input guardrail',
    body: 'Screens length and prompt-injection patterns before the model sees anything.',
  },
  {
    title: 'Policy & permissions',
    body: 'Checks your role, record ownership, tool state, risk and argument schema.',
  },
  {
    title: 'Human approval',
    body: 'Sensitive actions pause as a dossier sealed to the exact payload hash.',
  },
  {
    title: 'Controlled execution',
    body: 'Approved actions run once through the backend. Rejected or expired requests never run.',
  },
  {
    title: 'Audit trail',
    body: 'The request, decision and result are written to the append-only log with your identity.',
  },
] as const;

type LoadMode = 'initial' | 'manual' | 'silent';

function parseSessionParam(raw: string | null): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

export function AgentChatPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const isReviewer = isReviewerRole(user?.role);

  const [sessionId, setSessionId] = useState<number | null>(() =>
    parseSessionParam(searchParams.get('session')),
  );
  const [sessionMeta, setSessionMeta] = useState<SessionOut | null>(null);
  const [thread, setThread] = useState<ExecutionDetail[] | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [threadError, setThreadError] = useState<unknown>(null);

  const [sessions, setSessions] = useState<SessionOut[] | null>(null);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<unknown>(null);

  const [maxChars, setMaxChars] = useState(FALLBACK_MAX_CHARS);
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [sending, setSending] = useState(false);
  const [inFlight, setInFlight] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const threadScrollRef = useRef<HTMLDivElement | null>(null);
  const sendingRef = useRef(false);
  const threadSeq = useRef(0);
  const loadedSessionRef = useRef<number | null>(null);
  const sessionsSeq = useRef(0);
  const sessionsRef = useRef<SessionOut[] | null>(null);

  const latest = thread && thread.length > 0 ? (thread[thread.length - 1] ?? null) : null;
  const isParked = latest?.execution_status === 'PENDING_APPROVAL';
  const pendingApproval = isParked
    ? (latest?.approvals.find((approval) => approval.status === 'PENDING') ?? null)
    : null;
  const overLimit = draft.length > maxChars;
  const shouldPoll =
    latest !== null &&
    (latest.execution_status === 'PENDING_APPROVAL' || latest.execution_status === 'RUNNING');

  /* ------------------------------------------------- keep state in sync with ?session= */
  useEffect(() => {
    const next = parseSessionParam(searchParams.get('session'));
    setSessionId((current) => (current === next ? current : next));
  }, [searchParams]);

  /* ------------------------------------------------------------- server limits */
  useEffect(() => {
    let cancelled = false;
    settingsService
      .get()
      .then((publicSettings) => {
        if (!cancelled && publicSettings.chat_request_max_chars > 0) {
          setMaxChars(publicSettings.chat_request_max_chars);
        }
      })
      .catch(() => {
        // Keep the documented default; the backend still validates the real limit.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /* ------------------------------------------------------------- sessions rail */
  const loadSessions = useCallback(async (mode: 'initial' | 'silent' = 'initial') => {
    const seq = sessionsSeq.current + 1;
    sessionsSeq.current = seq;
    if (mode === 'initial') setSessionsLoading(true);
    try {
      const page = await agentService.listSessions(1, 50);
      if (sessionsSeq.current !== seq) return;
      sessionsRef.current = page.items;
      setSessions(page.items);
      setSessionsError(null);
    } catch (err) {
      if (sessionsSeq.current !== seq) return;
      if (mode !== 'silent' || sessionsRef.current === null) setSessionsError(err);
    } finally {
      if (sessionsSeq.current === seq && mode === 'initial') setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions('initial');
  }, [loadSessions]);

  /* --------------------------------------------------------------- thread load */
  const loadThread = useCallback(async (targetId: number, mode: LoadMode) => {
    const seq = threadSeq.current + 1;
    threadSeq.current = seq;
    if (mode === 'initial') setThreadLoading(true);
    if (mode === 'manual') setRefreshing(true);
    try {
      const [meta, page] = await Promise.all([
        agentService.getSession(targetId),
        executionService.list({
          session_id: targetId,
          page: 1,
          page_size: 50,
        }),
      ]);
      const ordered = [...page.items].sort((a, b) => a.id - b.id);
      const details = await Promise.all(ordered.map((item) => executionService.get(item.id)));
      if (threadSeq.current !== seq) return;
      loadedSessionRef.current = targetId;
      setSessionMeta(meta);
      setThread(details);
      setThreadError(null);
    } catch (err) {
      if (threadSeq.current !== seq) return;
      const hasData = loadedSessionRef.current === targetId;
      if (mode === 'initial' || !hasData) {
        setThreadError(err);
        if (mode === 'initial') {
          loadedSessionRef.current = null;
          setThread(null);
          setSessionMeta(null);
        }
      } else {
        setThreadError(err);
      }
    } finally {
      if (threadSeq.current === seq) {
        if (mode === 'initial') setThreadLoading(false);
        if (mode === 'manual') setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    if (sessionId === null) {
      threadSeq.current += 1;
      loadedSessionRef.current = null;
      setThread(null);
      setSessionMeta(null);
      setThreadError(null);
      setThreadLoading(false);
      setRefreshing(false);
      return;
    }
    loadedSessionRef.current = null;
    setThread(null);
    setSessionMeta(null);
    setThreadError(null);
    void loadThread(sessionId, 'initial');
  }, [sessionId, loadThread]);

  /* --------------------------------------------------- polling while unfinished */
  const pollThread = useCallback(() => {
    if (sessionId === null) return;
    void loadThread(sessionId, 'silent');
  }, [sessionId, loadThread]);

  usePolling(pollThread, SESSION_POLL_MS, sessionId !== null && shouldPoll);

  // Auto-scroll the inner thread when new content arrives.
  useEffect(() => {
    const node = threadScrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [thread, inFlight]);

  // Let the user know when a parked workflow was decided while they were watching.
  const previousLatestRef = useRef<{ id: number; status: string } | null>(null);
  useEffect(() => {
    if (!latest) {
      previousLatestRef.current = null;
      return;
    }
    const previous = previousLatestRef.current;
    if (
      previous &&
      previous.id === latest.id &&
      previous.status === 'PENDING_APPROVAL' &&
      latest.execution_status !== 'PENDING_APPROVAL'
    ) {
      if (latest.execution_status === 'COMPLETED') {
        toast.success(
          'Approved and executed',
          `Execution #${latest.id} completed after human review.`,
        );
      } else if (latest.execution_status === 'REJECTED') {
        toast.info('Request rejected', `Execution #${latest.id} was rejected and did not execute.`);
      } else if (latest.execution_status === 'EXPIRED') {
        toast.warning(
          'Approval expired',
          `Execution #${latest.id} expired without a decision and did not execute.`,
        );
      } else if (latest.execution_status === 'FAILED') {
        toast.error(
          'Approved action failed',
          `Execution #${latest.id} failed after review. Open the execution ledger for details.`,
        );
      } else if (latest.execution_status === 'BLOCKED') {
        toast.warning(
          'Execution blocked',
          `Execution #${latest.id} was blocked by policy after review.`,
        );
      }
    }
    previousLatestRef.current = { id: latest.id, status: latest.execution_status };
  }, [latest, toast]);

  /* ------------------------------------------------------------- navigation */
  const activateSession = useCallback(
    (id: number) => {
      setSessionId(id);
      setSearchParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          next.set('session', String(id));
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const selectSession = (id: number) => {
    if (sendingRef.current || id === sessionId) return;
    setSubmitError(null);
    setFieldError(null);
    activateSession(id);
  };

  const startNewChat = () => {
    if (sendingRef.current) return;
    threadSeq.current += 1;
    loadedSessionRef.current = null;
    setSessionId(null);
    setSessionMeta(null);
    setThread(null);
    setThreadError(null);
    setThreadLoading(false);
    setRefreshing(false);
    setInFlight(null);
    setSubmitError(null);
    setFieldError(null);
    setDraft('');
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete('session');
        return next;
      },
      { replace: true },
    );
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const refreshAll = () => {
    void loadSessions('silent');
    if (sessionId !== null) {
      void loadThread(sessionId, 'manual');
    } else {
      void loadSessions('initial');
    }
  };

  const applyIdea = (idea: string) => {
    if (isParked || sending) return;
    setDraft(idea);
    setFieldError(null);
    setSubmitError(null);
    window.setTimeout(() => {
      const node = textareaRef.current;
      if (!node) return;
      node.focus();
      node.setSelectionRange(idea.length, idea.length);
      node.scrollTop = node.scrollHeight;
    }, 0);
  };

  /* ------------------------------------------------------------------- send */
  const sendMessage = async () => {
    if (sendingRef.current) return;
    if (isParked) {
      setFieldError('This workflow is parked for human approval. Wait for a reviewer’s decision.');
      return;
    }
    const text = draft.trim();
    if (!text) {
      setFieldError('Write a request for the agent.');
      return;
    }
    if (text.length > maxChars) {
      setFieldError(
        `Shorten the request to ${formatNumber(maxChars)} characters or fewer (currently ${formatNumber(text.length)}).`,
      );
      return;
    }

    setFieldError(null);
    setSubmitError(null);
    setDraft('');
    setInFlight(text);
    sendingRef.current = true;
    setSending(true);

    try {
      const response = await agentService.chat({
        message: text,
        session_id: sessionId,
      });

      const previousSession = sessionId;
      void loadSessions('silent');

      if (previousSession === response.session_id) {
        await loadThread(response.session_id, 'initial');
      } else {
        threadSeq.current += 1;
        loadedSessionRef.current = null;
        setThread(null);
        setSessionMeta(null);
        setThreadError(null);
        setThreadLoading(true);
        activateSession(response.session_id);
      }

      if (response.status === 'PENDING_APPROVAL') {
        toast.info(
          'Human approval required',
          'The agent paused before executing a sensitive action. Another reviewer must decide it before this session can continue.',
        );
      } else if (response.status === 'FAILED') {
        toast.error(
          'Agent request failed',
          response.response ?? 'The execution failed. Check the execution ledger for details.',
        );
      } else if (response.status === 'BLOCKED') {
        toast.warning(
          'Request blocked',
          response.response ?? 'Guardrails blocked this request before any action ran.',
        );
      } else if (response.status === 'REJECTED' || response.status === 'EXPIRED') {
        toast.info('Request closed', `Execution status: ${response.status}.`);
      }
    } catch (err) {
      setDraft(text);
      setSubmitError(err);
    } finally {
      sendingRef.current = false;
      setSending(false);
      setInFlight(null);
    }
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void sendMessage();
  };

  const onComposerKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (!sending && !isParked) void sendMessage();
    }
  };

  const composerDisabled = sending || isParked;
  const canSend = !sending && !isParked && !overLimit && draft.trim().length > 0;
  const liveError =
    fieldError ??
    (overLimit
      ? `Request is ${formatNumber(draft.length - maxChars)} characters over the ${formatNumber(maxChars)} character limit.`
      : null);

  return (
    <div>
      <PageHeader
        eyebrow="Agent console"
        title="Agent Chat"
        description="Ask the agent to search records and knowledge, create or update notes, or request a deletion. The agent can recommend an action, but backend policy and human reviewers decide whether it runs."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={refreshAll}
              loading={refreshing}
              icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={startNewChat}
              disabled={sending}
              icon={<Plus aria-hidden="true" className="h-4 w-4" />}
            >
              New chat
            </Button>
          </>
        }
        meta={
          <p className="text-xs text-ink-3">
            Every request is executed server-side under your role,{' '}
            <span className="font-semibold text-ink-2">{user?.role ?? 'VIEWER'}</span> permissions.
            Sensitive actions pause for human approval and run at most once.
          </p>
        }
      />

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_310px]">
        {/* ---------------------------------------------------------- chat card */}
        <section
          aria-label="Agent conversation"
          className="glass-primary min-w-0 overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/75 bg-paper-3/45 px-5 py-3.5 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#17191F] font-display text-[17px] font-extrabold leading-none text-white shadow-sm"
              >
                A<span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-[3px] bg-accent ring-2 ring-white/80" />
              </span>
              <div className="min-w-0">
                <p className="eyebrow">Session</p>
                <p className="truncate font-display text-sm font-semibold text-ink">
                  {sessionMeta?.session_name ??
                    (sessionId !== null ? `Session #${sessionId}` : 'New conversation')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink-3">
              {sessionId !== null ? <span className="font-mono">#{sessionId}</span> : null}
              {thread ? <span>{pluralize(thread.length, 'exchange')}</span> : null}
              {threadLoading && thread ? (
                <span role="status" className="inline-flex items-center gap-1.5 text-accent">
                  <Spinner className="h-3.5 w-3.5" />
                  Syncing
                </span>
              ) : null}
            </div>
          </div>

          {/* Thread */}
          <div
            ref={threadScrollRef}
            role="region"
            aria-label="Conversation thread"
            aria-busy={sending || undefined}
            className="max-h-[58vh] min-h-[280px] overflow-y-auto px-4 py-5 sm:px-6"
          >
            {sessionId === null ? (
              <div className="flex flex-col items-center justify-center py-3 text-center sm:py-6">
                <span
                  aria-hidden="true"
                  className="mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent shadow-sm"
                >
                  <Bot className="h-6 w-6" />
                </span>
                <h2 className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
                  Ask under guardrails
                </h2>
                <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">
                  Describe what you need in plain language. The agent can search your records, read
                  shared knowledge, create or update notes, and request deletion of a record. It
                  cannot grant itself permission — sensitive actions are sealed and paused for a
                  human reviewer.
                </p>
                <p className="eyebrow mt-6 mb-2">Try one of these</p>
                <div className="grid w-full max-w-2xl gap-2 sm:grid-cols-2">
                  {PROMPT_IDEAS.map((idea) => (
                    <button
                      key={idea}
                      type="button"
                      onClick={() => applyIdea(idea)}
                      className="glass-secondary group rounded-2xl px-4 py-3 text-left font-sans text-[13.5px] leading-snug text-ink-2 transition-all duration-150 hover:-translate-y-0.5 hover:border-accent/40 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span className="flex items-start gap-2">
                        <MessageSquare
                          aria-hidden="true"
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-3 group-hover:text-accent"
                        />
                        <span>{idea}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : threadLoading && !thread ? (
              <LoadingState label={`Loading conversation for session #${sessionId}…`} rows={5} />
            ) : threadError && !thread ? (
              <ErrorState
                error={threadError}
                title={`Session #${sessionId} could not be loaded`}
                onRetry={() => void loadThread(sessionId, 'initial')}
              />
            ) : thread && thread.length === 0 ? (
              <EmptyState
                icon={Bot}
                title="This session has no exchanges yet"
                description="Send the first request below. The agent’s plan, tool calls, approvals and result will appear here."
              />
            ) : thread ? (
              <div className="space-y-5">
                {threadError ? (
                  <ErrorState
                    compact
                    error={threadError}
                    title="Could not refresh this conversation"
                    onRetry={() => void loadThread(sessionId, 'manual')}
                  />
                ) : null}

                {thread.map((item) => (
                  <article
                    key={item.id}
                    data-testid={`chat-execution-${item.id}`}
                    aria-label={`Exchange for execution ${item.id}`}
                    className="space-y-2.5"
                  >
                    {/* User request */}
                    <div className="flex justify-end">
                      <div className="max-w-[92%] rounded-2xl rounded-tr-sm border border-accent/20 bg-accent-soft/75 px-4 py-3 shadow-sm sm:max-w-[82%]">
                        <div className="mb-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-[11px] text-ink-3">
                          <span className="font-display font-semibold uppercase tracking-[0.12em] text-ink-2">
                            You
                          </span>
                          <span className="font-mono">{formatDateTime(item.started_at)}</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
                          {item.request}
                        </p>
                      </div>
                    </div>

                    {/* Agent response */}
                    <div className="glass-secondary overflow-hidden rounded-2xl rounded-tl-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule/75 bg-paper-2/60 px-4 py-2.5">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-[#17191F] text-white"
                          >
                            <Bot className="h-3.5 w-3.5" />
                          </span>
                          <span className="font-display text-[13px] font-semibold tracking-[0.02em] text-ink">
                            AEGENTIX Agent
                          </span>
                        </div>
                        <ExecutionStatusBadge status={item.execution_status} />
                      </div>

                      <div className="space-y-3 px-4 py-3.5">
                        {item.response ? (
                          <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
                            {item.response}
                          </p>
                        ) : (
                          <p className="text-sm leading-relaxed text-ink-3">
                            {item.execution_status === 'PENDING_APPROVAL'
                              ? 'The agent paused before executing a sensitive action and returned no final response yet.'
                              : 'No response text was recorded for this execution.'}
                          </p>
                        )}

                        {item.error_code ? (
                          <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-2">
                            <span className="eyebrow">Stop code</span>
                            <code className="border border-danger/40 bg-danger-soft/50 px-1.5 py-0.5 font-mono text-[11.5px] text-danger">
                              {item.error_code}
                            </code>
                          </p>
                        ) : null}

                        {item.execution_status === 'PENDING_APPROVAL' ? (
                          <p className="flex items-start gap-2 border-l-2 border-accent pl-3 text-[13px] leading-relaxed text-ink-2">
                            <Clock
                              aria-hidden="true"
                              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent"
                            />
                            <span>
                              Paused for human approval. The proposed action is sealed and has not
                              executed.
                            </span>
                          </p>
                        ) : null}

                        {item.approvals.map((approval) => (
                          <div
                            key={approval.id}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-rule bg-paper-2/75 px-3.5 py-2.5"
                          >
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <ApprovalStamp status={approval.status} size="sm" />
                              <span className="break-all font-mono text-[12.5px] font-semibold text-ink">
                                {approval.action_type}
                              </span>
                              <RiskBadge risk={approval.risk_level} />
                              <span className="text-[12px] text-ink-3">
                                Approval #{approval.id}
                                {approval.target_resource ? (
                                  <>
                                    {' '}
                                    · target{' '}
                                    <span className="font-mono text-ink-2">
                                      {truncate(approval.target_resource, 42)}
                                    </span>
                                  </>
                                ) : null}
                              </span>
                            </div>
                            <span
                              className="font-mono text-[11px] text-ink-3"
                              title={approval.payload_hash}
                            >
                              SHA-256 {shortHash(approval.payload_hash, 12)}
                            </span>
                          </div>
                        ))}

                        {item.tool_executions.length > 0 ? (
                          <div>
                            <p className="eyebrow mb-2">
                              Tool trace · {pluralize(item.tool_executions.length, 'call')}
                            </p>
                            <ToolTraceList tools={item.tool_executions} compact />
                          </div>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule px-4 py-2 text-[12px] text-ink-3">
                        <span className="font-mono">
                          Execution #{item.id} · {formatDateTime(item.started_at)}
                        </span>
                        <Link
                          to={`/executions/${item.id}`}
                          className="link-accent inline-flex items-center gap-1 text-[12.5px]"
                        >
                          Open in execution ledger
                          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </article>
                ))}

                {inFlight ? (
                  <div className="space-y-2.5" data-testid="chat-inflight">
                    <div className="flex justify-end">
                      <div className="max-w-[92%] rounded-2xl rounded-tr-sm border border-accent/20 bg-accent-soft/75 px-4 py-3 shadow-sm sm:max-w-[82%]">
                        <div className="mb-1 flex flex-wrap items-center justify-end gap-x-2 gap-y-0.5 text-[11px] text-ink-3">
                          <span className="font-display font-semibold uppercase tracking-[0.12em] text-ink-2">
                            You
                          </span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-ink">
                          {inFlight}
                        </p>
                      </div>
                    </div>
                    <div
                      role="status"
                      className="glass-secondary flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm leading-relaxed text-ink-2"
                    >
                      <Spinner className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                      <span>
                        Agent is reasoning under guardrails. Sensitive actions pause for approval
                        before anything executes.
                      </span>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Composer / parked state */}
          <div className="border-t border-rule/75 bg-paper-3/35 px-4 py-4 sm:px-6">
            {isParked && latest ? (
              <div
                role="status"
                data-testid="chat-parked-banner"
                className="mb-4 rounded-2xl border border-accent/40 bg-accent-soft/70 px-4 py-3.5"
              >
                <div className="flex items-start gap-3">
                  <ShieldAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-ink">
                      Workflow parked — awaiting human approval
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-ink-2">
                      {pendingApproval ? (
                        <>
                          The agent proposed{' '}
                          <span className="break-all font-mono text-[13px] font-semibold text-ink">
                            {pendingApproval.action_type}
                          </span>
                          {pendingApproval.target_resource ? (
                            <>
                              {' '}
                              on{' '}
                              <span className="break-all font-mono text-[13px] text-ink">
                                {pendingApproval.target_resource}
                              </span>
                            </>
                          ) : null}
                          . Nothing runs until an authorized reviewer decides.{' '}
                        </>
                      ) : (
                        <>
                          A sensitive action is sealed and waiting for a human reviewer. Nothing
                          runs until it is decided.{' '}
                        </>
                      )}
                      {isReviewer
                        ? 'You cannot approve your own request — another operator or administrator must decide it.'
                        : 'An operator or administrator will review it.'}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px] text-ink-2">
                      {pendingApproval ? (
                        <span className="font-mono text-[12px] text-ink-3">
                          Approval #{pendingApproval.id} · expires{' '}
                          {formatDateTime(pendingApproval.expires_at)}
                        </span>
                      ) : null}
                      <Link
                        to={`/executions/${latest.id}`}
                        className="link-accent inline-flex items-center gap-1 text-[13px]"
                      >
                        View execution #{latest.id}
                        <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                    <p className="mt-2 text-[12px] leading-snug text-ink-3">
                      This conversation unlocks automatically once the decision is recorded.
                      Checking for a reviewer’s decision every 8 seconds while this tab is visible.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}

            <form onSubmit={onSubmit} noValidate className="space-y-3">
              {submitError ? (
                <div className="space-y-2">
                  <ErrorState compact error={submitError} title="Message not delivered" />
                  <p className="text-[12.5px] leading-relaxed text-ink-3">
                    Your draft was kept. Before sending again, check the{' '}
                    <Link to="/executions" className="link-accent">
                      execution ledger
                    </Link>{' '}
                    to confirm whether the request was already recorded.
                  </p>
                </div>
              ) : null}

              <TextAreaInput
                ref={textareaRef}
                label="Message the agent"
                name="message"
                rows={3}
                placeholder={
                  isParked
                    ? 'Waiting for a human approval decision…'
                    : 'e.g. Search my records for onboarding notes, or request deletion of an old record.'
                }
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  if (fieldError) setFieldError(null);
                  if (submitError) setSubmitError(null);
                }}
                onKeyDown={onComposerKeyDown}
                error={liveError}
                disabled={composerDisabled}
                hint={
                  isParked
                    ? undefined
                    : 'Enter sends · Shift+Enter adds a line. Requests are screened, permission-checked and audit-logged.'
                }
                counter={
                  <span className={overLimit ? 'font-semibold text-danger' : undefined}>
                    {formatNumber(draft.length)} / {formatNumber(maxChars)}
                  </span>
                }
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="flex items-center gap-1.5 text-[12px] leading-snug text-ink-3">
                  <Lock aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                  {isParked
                    ? 'Input is locked until the approval is resolved.'
                    : 'The agent proposes. Backend policy authorizes. Sensitive actions wait for a human.'}
                </p>
                <Button
                  type="submit"
                  variant="primary"
                  disabled={!canSend}
                  loading={sending}
                  icon={<Send aria-hidden="true" className="h-4 w-4" />}
                >
                  {sending ? 'Sending…' : 'Send request'}
                </Button>
              </div>
            </form>
          </div>
        </section>

        {/* ------------------------------------------------------------- side rail */}
        <aside className="space-y-6">
          <section
            aria-labelledby="chat-sessions-heading"
            className="glass-primary overflow-hidden"
          >
            <div className="flex items-center justify-between gap-2 border-b border-rule/75 px-5 py-4">
              <div>
                <p className="eyebrow mb-1">History</p>
                <h2
                  id="chat-sessions-heading"
                  className="font-display text-base font-bold text-ink"
                >
                  Your sessions{' '}
                  {sessions ? (
                    <span className="num font-mono text-[12px] font-medium text-ink-3">
                      ({sessions.length})
                    </span>
                  ) : null}
                </h2>
              </div>
            </div>

            {sessionsLoading && sessions === null ? (
              <div className="p-4">
                <LoadingState label="Loading sessions…" rows={3} />
              </div>
            ) : sessionsError && sessions === null ? (
              <div className="p-4">
                <ErrorState
                  compact
                  error={sessionsError}
                  title="Sessions could not be loaded"
                  onRetry={() => void loadSessions('initial')}
                />
              </div>
            ) : sessions && sessions.length === 0 ? (
              <div className="p-4">
                <EmptyState
                  compact
                  icon={MessageSquare}
                  title="No sessions yet"
                  description="Your first request starts a session and it will be listed here."
                />
              </div>
            ) : sessions ? (
              <>
                {sessionsError ? (
                  <div className="border-b border-rule p-3">
                    <ErrorState
                      compact
                      error={sessionsError}
                      title="Could not refresh sessions"
                      onRetry={() => void loadSessions('initial')}
                    />
                  </div>
                ) : null}
                <ul className="divide-y divide-rule/70" aria-label="Chat sessions">
                  {sessions.map((session) => {
                    const active = session.id === sessionId;
                    return (
                      <li key={session.id}>
                        <button
                          type="button"
                          onClick={() => selectSession(session.id)}
                          disabled={sending}
                          aria-current={active ? 'true' : undefined}
                          data-testid={`chat-session-${session.id}`}
                          className={[
                            'relative block w-full px-5 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-60',
                            active
                              ? 'bg-gradient-to-r from-[#FF853D]/15 to-transparent before:absolute before:inset-y-2 before:left-0 before:w-1 before:rounded-r-full before:bg-accent'
                              : 'hover:bg-paper-2/60',
                          ].join(' ')}
                        >
                          <span className="flex items-center justify-between gap-2">
                            <span
                              className={`truncate font-display text-[13px] ${
                                active ? 'font-bold text-ink' : 'font-semibold text-ink-2'
                              }`}
                            >
                              {session.session_name}
                            </span>
                          </span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-ink-3">
                            <span className="font-mono">#{session.id}</span>
                            <span aria-hidden="true">·</span>
                            <span>{formatRelative(session.updated_at)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : null}
          </section>

          <section aria-labelledby="agent-flow-heading" className="glass-primary overflow-hidden">
            <div className="border-b border-rule/75 px-5 py-4">
              <p className="eyebrow mb-1">Guardrails</p>
              <h2 id="agent-flow-heading" className="font-display text-base font-bold text-ink">
                How a request runs
              </h2>
            </div>
            <ol className="divide-y divide-rule">
              {FLOW_STEPS.map((step, index) => (
                <li key={step.title} className="flex gap-2.5 px-4 py-3">
                  <span className="shrink-0 font-mono text-[11px] font-semibold text-accent">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <div className="min-w-0">
                    <p className="font-display text-[13px] font-semibold text-ink">{step.title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-ink-2">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <p className="flex items-start gap-2 border-t border-rule px-4 py-3 text-[12px] leading-snug text-ink-3">
              <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
              <span>
                The model can suggest actions, but the backend decides what runs and records every
                decision.
              </span>
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
