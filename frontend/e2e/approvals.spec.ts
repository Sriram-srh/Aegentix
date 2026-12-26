import { expect, test } from '@playwright/test';
import { CSRF_TOKEN, approvalFixture, installMockBackend } from './mock-backend';

test.describe('human-in-the-loop approvals', () => {
  test('a reviewer approves a sealed deletion and it executes exactly once', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/approvals');
    await expect(page.getByRole('heading', { name: 'Pending Approvals' })).toBeVisible();
    const queueItem = page.getByTestId('approval-queue-item-42');
    await expect(queueItem).toBeVisible();
    await expect(queueItem).toContainText('delete_record');

    // The dossier shows the sealed payload and reason.
    await expect(page.getByText('Sealed action payload')).toBeVisible();
    await expect(page.getByText('Obsolete vendor draft').first()).toBeVisible();
    await expect(page.getByText('record:9').first()).toBeVisible();

    const decision = page.getByRole('region', { name: 'Review decision' });
    await decision.getByRole('button', { name: 'Approve & execute' }).click();

    const dialog = page.getByRole('dialog', { name: 'Approve delete_record?' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Approving executes this action exactly once.');
    await expect(dialog).toContainText('maya.operator');
    await dialog.getByRole('button', { name: 'Approve & execute' }).click();

    await expect(page.getByText('Decision outcome')).toBeVisible();
    await expect(page.getByText('Record 9 was deleted after approval.')).toBeVisible();

    const approval = state.approvals[0];
    expect(approval?.status).toBe('EXECUTED');
    expect(approval?.reviewed_by_username).toBe('admin');
    expect(approval?.executed_at).toBeTruthy();
    expect(state.executions.find((row) => row.id === 7)?.execution_status).toBe('COMPLETED');

    const approveCall = state.calls.find(
      (call) => call.method === 'POST' && call.path === '/approvals/42/approve',
    );
    expect(approveCall?.csrf).toBe(CSRF_TOKEN);
    expect(state.calls.filter((call) => call.path === '/approvals/42/approve')).toHaveLength(1);
    expect(state.calls.some((call) => call.path === '/approvals/42/reject')).toBe(false);

    // The queue is refreshed: the decided request is gone.
    await expect(page.getByText('Queue clear')).toBeVisible();
  });

  test('rejection never executes the action and closes the workflow', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/approvals');
    const decision = page.getByRole('region', { name: 'Review decision' });
    await decision.getByRole('button', { name: 'Reject' }).click();

    const dialog = page.getByRole('dialog', { name: 'Reject delete_record?' });
    await expect(dialog).toContainText('The action will never execute.');
    await dialog.getByRole('button', { name: 'Reject request' }).click();

    await expect(page.getByText('Decision outcome')).toBeVisible();
    await expect(
      page.getByText('The execution produced no additional response text.'),
    ).toBeVisible();

    const approval = state.approvals[0];
    expect(approval?.status).toBe('REJECTED');
    expect(approval?.executed_at).toBeNull();
    expect(state.executions.find((row) => row.id === 7)?.execution_status).toBe('REJECTED');
    expect(state.calls.some((call) => call.path === '/approvals/42/approve')).toBe(false);
    const rejectCall = state.calls.find(
      (call) => call.method === 'POST' && call.path === '/approvals/42/reject',
    );
    expect(rejectCall?.csrf).toBe(CSRF_TOKEN);

    await expect(page.getByText('Queue clear')).toBeVisible();
  });

  test('a 409 conflict keeps the decision unrecorded and resynchronizes the dossier', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });
    state.approvalConflict = 'expired';

    await page.goto('/approvals');
    await expect(page.getByTestId('approval-queue-item-42')).toBeVisible();
    const decision = page.getByRole('region', { name: 'Review decision' });
    await decision.getByRole('button', { name: 'Approve & execute' }).click();

    const dialog = page.getByRole('dialog', { name: 'Approve delete_record?' });
    await dialog.getByRole('button', { name: 'Approve & execute' }).click();

    // The dialog closes and the page shows the conflict without claiming success.
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Decision was not recorded')).toBeVisible();
    await expect(page.getByText('This approval request has expired.').first()).toBeVisible();

    expect(state.approvals[0]?.status).toBe('EXPIRED');
    expect(state.executions.find((row) => row.id === 7)?.execution_status).toBe('EXPIRED');
    expect(state.approvals[0]?.reviewed_by).toBeNull();

    // Both the queue and the dossier were re-fetched from the server.
    const pendingCalls = state.calls.filter(
      (call) => call.method === 'GET' && call.path === '/approvals/pending',
    );
    const detailCalls = state.calls.filter(
      (call) => call.method === 'GET' && call.path === '/approvals/42',
    );
    expect(pendingCalls.length).toBeGreaterThanOrEqual(2);
    expect(detailCalls.length).toBeGreaterThanOrEqual(2);

    // Nothing is executable anymore.
    await expect(page.getByText('Queue clear')).toBeVisible();
  });

  test('requesters cannot review their own action', async ({ page }) => {
    await installMockBackend(page, { as: 'OPERATOR' });

    await page.goto('/approvals');
    await expect(page.getByTestId('approval-queue-item-42')).toBeVisible();
    await expect(
      page.getByText('You requested this action — another reviewer must decide'),
    ).toBeVisible();

    const decision = page.getByRole('region', { name: 'Review decision' });
    await expect(decision.getByRole('button', { name: 'Approve & execute' })).toHaveCount(0);
    await expect(decision.getByRole('button', { name: 'Reject' })).toHaveCount(0);
  });

  test('an empty queue shows clear guidance instead of a dossier', async ({ page }) => {
    await installMockBackend(page, { as: 'OPERATOR', approvals: [] });

    await page.goto('/approvals');
    await expect(page.getByText('Queue clear')).toBeVisible();
    await expect(page.getByText('Select a request to open its dossier')).toBeVisible();
  });

  test('the dossier exposes requester, action, target, risk and expiry metadata', async ({
    page,
  }) => {
    const second = approvalFixture({
      id: 43,
      execution_id: 8,
      requested_by: 2,
      requested_by_username: 'maya.operator',
      action_type: 'delete_record',
      reason: 'Second cleanup request',
      target_resource: 'record:11',
    });
    await installMockBackend(page, { as: 'ADMIN', approvals: [second] });

    await page.goto('/approvals');
    await expect(page.getByTestId('approval-queue-item-43')).toBeVisible();
    await expect(page.getByText('Second cleanup request').first()).toBeVisible();
    await expect(page.getByText('record:11').first()).toBeVisible();
    await expect(page.getByText('maya.operator').first()).toBeVisible();
    await expect(page.getByText('High risk').first()).toBeVisible();
  });
});
