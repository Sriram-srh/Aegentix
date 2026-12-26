import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { agentService } from '../services/agent';
import { executionService } from '../services/executions';
import { settingsService } from '../services/settings';
import {
  SETTINGS,
  makeApproval,
  makeExecutionDetail,
  makeExecutionSummary,
  pageOf,
} from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { AgentChatPage } from './AgentChatPage';

vi.mock('../services/agent', () => ({
  agentService: { chat: vi.fn(), listSessions: vi.fn(), getSession: vi.fn() },
}));
vi.mock('../services/executions', () => ({
  executionService: { list: vi.fn(), get: vi.fn() },
}));
vi.mock('../services/settings', () => ({
  settingsService: { get: vi.fn(), health: vi.fn() },
}));

const mockedAgent = vi.mocked(agentService);
const mockedExecutions = vi.mocked(executionService);
const mockedSettings = vi.mocked(settingsService);

const SESSION = {
  id: 3,
  session_name: 'Vendor cleanup',
  status: 'ACTIVE',
  created_at: '2026-12-25T10:00:00Z',
  updated_at: '2026-12-25T10:00:00Z',
};

describe('AgentChatPage', () => {
  beforeEach(() => {
    mockedAgent.chat.mockReset();
    mockedAgent.listSessions.mockReset();
    mockedAgent.getSession.mockReset();
    mockedExecutions.list.mockReset();
    mockedExecutions.get.mockReset();
    mockedSettings.get.mockReset();

    mockedSettings.get.mockResolvedValue(SETTINGS);
    mockedAgent.listSessions.mockResolvedValue(pageOf([]));
  });

  it('sends a request, opens the returned session and renders the completed exchange', async () => {
    const summary = makeExecutionSummary({
      id: 11,
      session_id: 3,
      request: 'Find onboarding notes',
      execution_status: 'COMPLETED',
    });
    mockedAgent.chat.mockResolvedValue({
      execution_id: 11,
      session_id: 3,
      status: 'COMPLETED',
      response: 'Found two records.',
      error_code: null,
      approval: null,
    });
    mockedAgent.getSession.mockResolvedValue(SESSION);
    mockedExecutions.list.mockResolvedValue(pageOf([summary]));
    mockedExecutions.get.mockResolvedValue(
      makeExecutionDetail({ ...summary, response: 'Found two records.' }),
    );

    const { user, getByLabelText, getByRole, findByText, findByTestId } = renderWithProviders(
      <AgentChatPage />,
      { auth: makeAuth({ role: 'OPERATOR' }) },
    );

    const input = getByLabelText('Message the agent');
    expect(getByRole('button', { name: 'Send request' })).toBeDisabled();

    await user.type(input, 'Find onboarding notes');
    await user.click(getByRole('button', { name: 'Send request' }));

    expect(mockedAgent.chat).toHaveBeenCalledWith({
      message: 'Find onboarding notes',
      session_id: null,
    });
    const article = await findByTestId('chat-execution-11');
    expect(article).toHaveTextContent('Find onboarding notes');
    expect(article).toHaveTextContent('Found two records.');
    expect(await findByText('Vendor cleanup')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('locks the composer when the latest execution is parked for approval', async () => {
    const approval = makeApproval({ id: 42, execution_id: 12, status: 'PENDING' });
    const summary = makeExecutionSummary({
      id: 12,
      session_id: 3,
      request: 'Delete the old vendor draft',
      execution_status: 'PENDING_APPROVAL',
    });
    mockedAgent.getSession.mockResolvedValue(SESSION);
    mockedExecutions.list.mockResolvedValue(pageOf([summary]));
    mockedExecutions.get.mockResolvedValue(
      makeExecutionDetail({
        ...summary,
        response: null,
        approvals: [approval],
      }),
    );

    const { getByLabelText, getByRole, findByTestId, findByText } = renderWithProviders(
      <AgentChatPage />,
      { route: '/agent?session=3', auth: makeAuth({ role: 'OPERATOR' }) },
    );

    expect(await findByTestId('chat-parked-banner')).toHaveTextContent('Workflow parked');
    expect(
      await findByText(/Nothing runs until an authorized reviewer decides/),
    ).toBeInTheDocument();
    expect(getByLabelText('Message the agent')).toBeDisabled();
    expect(getByRole('button', { name: 'Send request' })).toBeDisabled();
  });

  it('keeps the draft and shows a structured error when the API fails', async () => {
    mockedAgent.chat.mockRejectedValue(
      new ApiError(429, 'RATE_LIMITED', 'Too many requests.', { retryAfter: 12 }),
    );

    const { user, getByLabelText, getByRole, findByRole, findByText } = renderWithProviders(
      <AgentChatPage />,
      { auth: makeAuth({ role: 'VIEWER' }) },
    );

    const input = getByLabelText('Message the agent');
    await user.type(input, 'Search my records');
    await user.click(getByRole('button', { name: 'Send request' }));

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('Too many requests.');
    expect(await findByText(/Try again in 12 seconds/)).toBeInTheDocument();
    expect(input).toHaveValue('Search my records');
  });

  it('validates an empty message without calling the API', async () => {
    const { getByLabelText, findByText } = renderWithProviders(<AgentChatPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    const input = getByLabelText('Message the agent') as HTMLTextAreaElement;
    input.focus();
    // Enter on an empty composer surfaces the validation message through the form submit path.
    const form = input.closest('form');
    expect(form).not.toBeNull();
    form!.requestSubmit();

    expect(await findByText('Write a request for the agent.')).toBeInTheDocument();
    expect(mockedAgent.chat).not.toHaveBeenCalled();
  });

  it('shows session history from the backend rail', async () => {
    mockedAgent.listSessions.mockResolvedValue(pageOf([SESSION]));
    mockedAgent.getSession.mockResolvedValue(SESSION);
    mockedExecutions.list.mockResolvedValue(pageOf([]));

    const { user, findByTestId, findByText } = renderWithProviders(<AgentChatPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    const item = await findByTestId('chat-session-3');
    expect(item).toHaveTextContent('Vendor cleanup');
    await user.click(item);
    expect(await findByText('This session has no exchanges yet')).toBeInTheDocument();
  });

  it('shows an error state when the session thread cannot be loaded', async () => {
    mockedAgent.getSession.mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'The session could not be loaded.'),
    );
    mockedExecutions.list.mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'The session could not be loaded.'),
    );

    const { findByText } = renderWithProviders(<AgentChatPage />, {
      route: '/agent?session=3',
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByText('The session could not be loaded.')).toBeInTheDocument();
  });
});
