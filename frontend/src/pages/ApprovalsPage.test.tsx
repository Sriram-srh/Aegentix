import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { approvalService } from '../services/approvals';
import { makeApproval, pageOf } from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { ApprovalsPage } from './ApprovalsPage';

vi.mock('../services/approvals', () => ({
  approvalService: { listPending: vi.fn(), get: vi.fn(), approve: vi.fn(), reject: vi.fn() },
}));

const mocked = vi.mocked(approvalService);

function setup(
  options: { approval?: ReturnType<typeof makeApproval>; role?: 'ADMIN' | 'OPERATOR' } = {},
) {
  const approval = options.approval ?? makeApproval();
  mocked.listPending.mockResolvedValue(pageOf([approval], { total: 1 }));
  mocked.get.mockResolvedValue(approval);
  return renderWithProviders(<ApprovalsPage />, {
    route: '/approvals',
    auth: makeAuth({
      role: options.role ?? 'OPERATOR',
      user: { ...makeAuth().user!, id: 1, role: options.role ?? 'OPERATOR' },
    }),
  });
}

describe('ApprovalsPage', () => {
  beforeEach(() => {
    mocked.listPending.mockReset();
    mocked.get.mockReset();
    mocked.approve.mockReset();
    mocked.reject.mockReset();
  });

  it('loads the pending queue, selects the first dossier and approves it after confirmation', async () => {
    const executed = makeApproval({
      status: 'EXECUTED',
      reviewed_by: 1,
      reviewed_by_username: 'reviewer',
      reviewed_at: '2026-12-25T10:05:00Z',
      executed_at: '2026-12-25T10:05:01Z',
    });
    mocked.approve.mockResolvedValue({
      approval: executed,
      execution_id: 7,
      execution_status: 'COMPLETED',
      response: 'Deleted after approval.',
    });
    const { user, findByText, findAllByRole, findByRole } = setup();

    expect(await findByText('delete_record')).toBeInTheDocument();
    expect(await findByText('Obsolete vendor draft')).toBeInTheDocument();
    expect(await findByText('Sealed action payload')).toBeInTheDocument();

    const approveButton = await findByRole('button', { name: 'Approve & execute' });
    await user.click(approveButton);
    expect(await findByText('Approve delete_record?')).toBeInTheDocument();

    const confirmButtons = await findAllByRole('button', { name: 'Approve & execute' });
    await user.click(confirmButtons[confirmButtons.length - 1]!);

    expect(mocked.approve).toHaveBeenCalledWith(42);
    expect(await findByText('Decision outcome')).toBeInTheDocument();
    expect(await findByText('Deleted after approval.')).toBeInTheDocument();
    // The queue is refreshed after a decision so decided items disappear.
    expect(mocked.listPending.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('rejects a request only after the confirmation dialog', async () => {
    const rejected = makeApproval({
      status: 'REJECTED',
      reviewed_by: 1,
      reviewed_by_username: 'reviewer',
      reviewed_at: '2026-12-25T10:05:00Z',
    });
    mocked.reject.mockResolvedValue({
      approval: rejected,
      execution_id: 7,
      execution_status: 'REJECTED',
      response: null,
    });
    const { user, findByText, findByRole, findAllByRole } = setup();

    await user.click(await findByRole('button', { name: 'Reject' }));
    expect(await findByText('Reject delete_record?')).toBeInTheDocument();
    expect(mocked.reject).not.toHaveBeenCalled();

    const confirm = await findAllByRole('button', { name: 'Reject request' });
    await user.click(confirm[confirm.length - 1]!);

    expect(mocked.reject).toHaveBeenCalledWith(42);
    expect(await findByText('Decision outcome')).toBeInTheDocument();
  });

  it('surfaces a 409 conflict, closes the dialog and resyncs the dossier', async () => {
    mocked.approve.mockRejectedValue(
      new ApiError(409, 'APPROVAL_EXPIRED', 'This approval request has expired.'),
    );
    const { user, findByRole, findByText } = setup();

    await user.click(await findByRole('button', { name: 'Approve & execute' }));
    await user.click(await screenFindConfirm('Approve & execute'));

    const alert = await findByText('Decision was not recorded');
    expect(alert).toBeInTheDocument();
    expect(
      (await screenFindAllText('This approval request has expired.')).length,
    ).toBeGreaterThanOrEqual(1);
    // Both queue and dossier are resynchronized from the server.
    expect(mocked.get.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mocked.listPending.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mocked.approve).toHaveBeenCalledTimes(1);
  });

  it('blocks self-review in the UI for own requests', async () => {
    const own = makeApproval({ requested_by: 1, requested_by_username: 'self.reviewer' });
    const { findByText, queryAllByRole } = setup({ approval: own });

    expect(await findByText(/You requested this action/)).toBeInTheDocument();
    expect(queryAllByRole('button', { name: 'Approve & execute' })).toHaveLength(0);
    expect(queryAllByRole('button', { name: 'Reject' })).toHaveLength(0);
  });

  it('shows an empty queue state', async () => {
    mocked.listPending.mockResolvedValue(pageOf([], { total: 0 }));
    const { findByText } = renderWithProviders(<ApprovalsPage />, {
      route: '/approvals',
      auth: makeAuth({ role: 'OPERATOR' }),
    });

    expect(await findByText('Queue clear')).toBeInTheDocument();
    expect(await findByText('Select a request to open its dossier')).toBeInTheDocument();
  });

  it('shows a queue error with retry', async () => {
    mocked.listPending.mockRejectedValueOnce(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'Try again shortly.'),
    );
    const { findByText, findByRole } = renderWithProviders(<ApprovalsPage />, {
      route: '/approvals',
      auth: makeAuth({ role: 'OPERATOR' }),
    });

    expect(await findByText('Try again shortly.')).toBeInTheDocument();
    expect(await findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

async function screenFindAllText(text: string): Promise<HTMLElement[]> {
  return screen.findAllByText(text);
}

async function screenFindConfirm(name: string): Promise<HTMLElement> {
  const buttons = await screen.findAllByRole('button', { name });
  const last = buttons[buttons.length - 1];
  if (!last) throw new Error('confirmation button not rendered');
  return last;
}
