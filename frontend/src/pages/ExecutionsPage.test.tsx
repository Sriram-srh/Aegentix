import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { executionService } from '../services/executions';
import { makeApproval, makeExecutionDetail, makeExecutionSummary, pageOf } from '../test/fixtures';
import { makeAuth, renderRoute, renderWithProviders } from '../test/render';
import { ExecutionDetailPage } from './ExecutionDetailPage';
import { ExecutionsPage } from './ExecutionsPage';

vi.mock('../services/executions', () => ({
  executionService: { list: vi.fn(), get: vi.fn() },
}));

const mocked = vi.mocked(executionService);

describe('ExecutionsPage', () => {
  beforeEach(() => {
    mocked.list.mockReset();
  });

  it('lists the user executions with status, error and duration', async () => {
    mocked.list.mockResolvedValue(
      pageOf([
        makeExecutionSummary({
          id: 14,
          request: 'Find onboarding notes',
          execution_status: 'COMPLETED',
        }),
        makeExecutionSummary({
          id: 13,
          request: 'Delete old draft',
          execution_status: 'PENDING_APPROVAL',
          error_code: null,
          completed_at: null,
        }),
        makeExecutionSummary({
          id: 12,
          request: 'Run shell command',
          execution_status: 'BLOCKED',
          error_code: 'POLICY_DENIED',
        }),
      ]),
    );

    const { findByText, getByText } = renderWithProviders(<ExecutionsPage />, {
      auth: makeAuth({ role: 'OPERATOR' }),
    });

    expect(await findByText('Find onboarding notes')).toBeInTheDocument();
    expect(getByText('POLICY_DENIED')).toBeInTheDocument();
    expect(getByText('#14')).toBeInTheDocument();
    expect(mocked.list).toHaveBeenCalledWith({ page: 1, page_size: 15, status: '' });
  });

  it('passes the selected status filter to the API', async () => {
    mocked.list.mockResolvedValue(pageOf([]));

    const { user, findByLabelText, findByText } = renderWithProviders(<ExecutionsPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByText('No executions yet')).toBeInTheDocument();
    await user.selectOptions(await findByLabelText('Status'), 'PENDING_APPROVAL');

    expect(await findByText('No executions with this status')).toBeInTheDocument();
    expect(mocked.list).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 15,
      status: 'PENDING_APPROVAL',
    });
  });

  it('shows an error with retry when loading fails', async () => {
    mocked.list
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Ledger unavailable.'))
      .mockResolvedValueOnce(pageOf([makeExecutionSummary({ request: 'Retry succeeded' })]));

    const { user, findByRole, findByText } = renderWithProviders(<ExecutionsPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByRole('alert')).toHaveTextContent('Ledger unavailable.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect(await findByText('Retry succeeded')).toBeInTheDocument();
  });
});

describe('ExecutionDetailPage', () => {
  beforeEach(() => {
    mocked.get.mockReset();
  });

  it('renders request, response, approval and tool trace', async () => {
    const approval = makeApproval({
      status: 'EXECUTED',
      reviewed_by: 1,
      reviewed_by_username: 'admin',
      reviewed_at: '2026-12-25T10:05:00Z',
      executed_at: '2026-12-25T10:05:01Z',
    });
    mocked.get.mockResolvedValue(
      makeExecutionDetail({
        id: 7,
        request: 'Delete my onboarding notes record.',
        response: 'The record was deleted after approval.',
        approvals: [approval],
        tool_executions: [
          {
            id: 3,
            execution_id: 7,
            approval_id: 42,
            tool_name: 'delete_record',
            arguments: { record_id: 9 },
            result: { deleted: true },
            status: 'EXECUTED',
            risk_level: 'HIGH',
            requires_approval: true,
            error_code: null,
            error_message: null,
            started_at: '2026-12-25T10:05:01Z',
            completed_at: '2026-12-25T10:05:01Z',
          },
        ],
      }),
    );

    const { findByText, getAllByText } = renderRoute(
      '/executions/:executionId',
      <ExecutionDetailPage />,
      { route: '/executions/7', auth: makeAuth({ role: 'OPERATOR' }) },
    );

    expect(await findByText('Delete my onboarding notes record.')).toBeInTheDocument();
    expect(await findByText('The record was deleted after approval.')).toBeInTheDocument();
    expect(getAllByText('delete_record').length).toBeGreaterThanOrEqual(1);
    expect(getAllByText('Executed').length).toBeGreaterThanOrEqual(1);
  });

  it('rejects a non-numeric execution id without calling the API', async () => {
    const { findByText } = renderRoute('/executions/:executionId', <ExecutionDetailPage />, {
      route: '/executions/not-a-number',
      auth: makeAuth(),
    });

    expect(await findByText('That execution ID is not valid')).toBeInTheDocument();
    expect(mocked.get).not.toHaveBeenCalled();
  });

  it('shows an error state with back link', async () => {
    mocked.get.mockRejectedValue(new ApiError(404, 'EXECUTION_NOT_FOUND', 'Execution not found.'));

    const { findByRole } = renderRoute('/executions/:executionId', <ExecutionDetailPage />, {
      route: '/executions/999',
      auth: makeAuth(),
    });

    expect(await findByRole('alert')).toHaveTextContent('Execution not found.');
    expect(screen.getByText('Back to execution history')).toBeInTheDocument();
  });
});
