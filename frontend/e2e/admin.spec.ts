import { expect, test } from '@playwright/test';
import { CSRF_TOKEN, installMockBackend } from './mock-backend';

test.describe('administration console', () => {
  test('an administrator enables and disables delete_record only after confirmation', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/tools');
    await expect(page.getByRole('heading', { name: 'Tool Management' })).toBeVisible();

    const card = page.getByRole('article', { name: 'delete_record' });
    const toggle = card.getByRole('switch');
    await expect(toggle).toHaveAttribute('aria-checked', 'false');

    await toggle.click();
    const enableDialog = page.getByRole('dialog', { name: 'Enable delete_record?' });
    await expect(enableDialog).toBeVisible();
    await expect(enableDialog).toContainText('Every invocation still pauses for human approval');
    // Nothing happened yet.
    expect(state.tools.find((tool) => tool.tool_name === 'delete_record')?.is_enabled).toBe(false);

    await enableDialog.getByRole('button', { name: 'Enable tool' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
    expect(state.tools.find((tool) => tool.tool_name === 'delete_record')?.is_enabled).toBe(true);

    const enableCall = state.calls.find(
      (call) => call.method === 'PATCH' && call.path === '/tools/6',
    );
    expect(enableCall?.body).toEqual({ is_enabled: true });
    expect(enableCall?.csrf).toBe(CSRF_TOKEN);

    // Reverse path.
    await card.getByRole('switch').click();
    const disableDialog = page.getByRole('dialog', { name: 'Disable delete_record?' });
    await disableDialog.getByRole('button', { name: 'Disable tool' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
    expect(state.tools.find((tool) => tool.tool_name === 'delete_record')?.is_enabled).toBe(false);
  });

  test('non-administrators see the tool registry without switches', async ({ page }) => {
    await installMockBackend(page, { as: 'OPERATOR' });

    await page.goto('/tools');
    await expect(page.getByRole('article', { name: 'delete_record' })).toBeVisible();
    await expect(page.getByRole('switch')).toHaveCount(0);
    await expect(
      page.getByText('Only administrators can enable or disable tools.').first(),
    ).toBeVisible();
  });

  test('an administrator changes a role through the review-and-confirm dialog', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/users');
    await expect(page.getByRole('heading', { name: 'User & Role Management' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit maya.operator' }).click();

    const editDialog = page.getByRole('dialog', { name: 'Edit maya.operator' });
    await expect(editDialog).toBeVisible();
    await editDialog.getByLabel('Role').selectOption('ADMIN');
    await editDialog.getByRole('button', { name: 'Review change' }).click();

    const confirmDialog = page.getByRole('dialog', { name: 'Confirm changes to maya.operator' });
    await expect(confirmDialog).toContainText('Role change');
    expect(state.calls.some((call) => call.method === 'PATCH')).toBe(false);

    await confirmDialog.getByRole('button', { name: 'Confirm change' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    expect(state.users.find((user) => user.username === 'maya.operator')?.role).toBe('ADMIN');
    const patch = state.calls.find((call) => call.method === 'PATCH' && call.path === '/users/2');
    expect(patch?.body).toMatchObject({ role: 'ADMIN' });
    expect(patch?.csrf).toBe(CSRF_TOKEN);
    await expect(page.getByText('maya.operator is now Administrator')).toBeVisible();
  });

  test('the audit log can be filtered by execution id', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/audit');
    await expect(page.getByRole('heading', { name: 'Audit Logs', exact: true })).toBeVisible();
    const table = page.locator('table');
    await expect(table).toContainText('agent_execution_completed');
    await expect(table).toContainText('policy_denied');

    await page.getByLabel('Execution ID').fill('14');
    await page.getByRole('button', { name: 'Apply filters' }).click();

    await expect(table).not.toContainText('policy_denied');
    await expect(table).toContainText('agent_execution_completed');

    const lastAuditCall = [...state.calls]
      .reverse()
      .find((call) => call.method === 'GET' && call.path === '/audit-logs');
    const params = new URLSearchParams(lastAuditCall?.search ?? '');
    expect(params.get('execution_id')).toBe('14');

    // Invalid filters are rejected client-side without another API call.
    const callsBefore = state.calls.length;
    await page.getByLabel('Execution ID').fill('abc');
    await page.getByRole('button', { name: 'Apply filters' }).click();
    await expect(page.getByText('Enter a positive whole execution ID.')).toBeVisible();
    expect(state.calls.length).toBe(callsBefore);
  });

  test('execution history filters by status and opens the trace detail', async ({ page }) => {
    await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/executions');
    await expect(page.getByRole('heading', { name: 'Execution History' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open execution 14' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open execution 7' })).toBeVisible();

    await page.getByLabel('Status').selectOption('PENDING_APPROVAL');
    await expect(page.getByRole('link', { name: 'Open execution 7' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open execution 14' })).toHaveCount(0);

    await page.getByRole('link', { name: 'Open execution 7' }).click();
    await expect(page).toHaveURL(/\/executions\/7$/);
    await expect(page.getByRole('heading', { name: 'Execution #7' })).toBeVisible();
    await expect(page.getByText('Paused for human approval').first()).toBeVisible();
    await expect(page.getByText('delete_record').first()).toBeVisible();
    await expect(page.getByText('Obsolete vendor draft').first()).toBeVisible();

    // The pending approval links back to the reviewer queue.
    await expect(page.getByRole('link', { name: /approval #42/i })).toBeVisible();
  });
});
