import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { auditService } from '../services/audit';
import { makeAuditLog, pageOf } from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { AuditLogsPage } from './AuditLogsPage';

vi.mock('../services/audit', () => ({
  auditService: { list: vi.fn(), listForExecution: vi.fn() },
}));

const mocked = vi.mocked(auditService);

describe('AuditLogsPage', () => {
  beforeEach(() => {
    mocked.list.mockReset();
  });

  it('renders append-only audit entries with event type, outcome and resource', async () => {
    mocked.list.mockResolvedValue(
      pageOf([
        makeAuditLog({
          id: 2,
          event_type: 'approval_approved',
          outcome: 'SUCCESS',
          resource_type: 'approval',
          resource_id: '42',
        }),
        makeAuditLog({ id: 1, event_type: 'agent_execution_completed', outcome: 'SUCCESS' }),
      ]),
    );

    const { findAllByText, getByRole } = renderWithProviders(<AuditLogsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    expect((await findAllByText('approval_approved')).length).toBeGreaterThanOrEqual(1);
    expect((await findAllByText('agent_execution_completed')).length).toBeGreaterThanOrEqual(1);
    expect(getByRole('table')).toBeInTheDocument();
    expect(mocked.list).toHaveBeenCalledWith({
      page: 1,
      page_size: 20,
      execution_id: undefined,
      event_type: undefined,
      user_id: undefined,
      outcome: undefined,
    });
  });

  it('validates numeric filters before querying the API', async () => {
    mocked.list.mockResolvedValue(pageOf([makeAuditLog()]));

    const { user, getByLabelText, getByRole, findByText, findAllByText } = renderWithProviders(
      <AuditLogsPage />,
      {
        auth: makeAuth({ role: 'ADMIN' }),
      },
    );

    expect((await findAllByText('agent_execution_completed')).length).toBeGreaterThanOrEqual(1);
    await user.type(getByLabelText('Execution ID'), 'abc');
    await user.type(getByLabelText('User ID'), '-4');
    await user.click(getByRole('button', { name: 'Apply filters' }));

    expect(await findByText('Enter a positive whole execution ID.')).toBeInTheDocument();
    expect(await findByText('Enter a positive whole user ID.')).toBeInTheDocument();
    expect(mocked.list).toHaveBeenCalledTimes(1);
  });

  it('applies valid filters through the API', async () => {
    mocked.list.mockResolvedValue(pageOf([makeAuditLog()]));

    const { user, getByLabelText, getByRole, findByText } = renderWithProviders(<AuditLogsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    await user.type(getByLabelText('Execution ID'), '7');
    await user.selectOptions(getByLabelText('Outcome'), 'DENIED');
    await user.click(getByRole('button', { name: 'Apply filters' }));

    expect(mocked.list).toHaveBeenLastCalledWith({
      page: 1,
      page_size: 20,
      execution_id: 7,
      event_type: undefined,
      user_id: undefined,
      outcome: 'DENIED',
    });
    expect(await findByText(/filtered/)).toBeInTheDocument();
  });

  it('shows an error state with retry', async () => {
    mocked.list
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Audit store unavailable.'))
      .mockResolvedValueOnce(pageOf([]));

    const { user, findByRole, findByText } = renderWithProviders(<AuditLogsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    expect(await findByRole('alert')).toHaveTextContent('Audit store unavailable.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect(await findByText('No audit events yet')).toBeInTheDocument();
  });
});
