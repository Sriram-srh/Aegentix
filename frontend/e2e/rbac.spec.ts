import { expect, test } from '@playwright/test';
import { installMockBackend } from './mock-backend';

test.describe('role-based access in the console', () => {
  test('a viewer is denied the approval queue and sees no reviewer or admin navigation', async ({
    page,
  }) => {
    await installMockBackend(page, { as: 'VIEWER' });

    await page.goto('/approvals');
    await expect(page.getByRole('heading', { name: 'Reviewer access required' })).toBeVisible();
    await expect(
      page
        .getByText(/another reviewer must decide|reviewed by operators and administrators/i)
        .first(),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Approvals', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Audit Logs', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Executions', exact: true })).toBeVisible();

    // Direct navigation to admin-only pages is refused the same way.
    await page.goto('/audit');
    await expect(
      page.getByRole('heading', { name: 'Administrator access required' }),
    ).toBeVisible();
    await page.goto('/users');
    await expect(
      page.getByRole('heading', { name: 'Administrator access required' }),
    ).toBeVisible();
  });

  test('an operator can review approvals but cannot open admin-only pages', async ({ page }) => {
    await installMockBackend(page, { as: 'OPERATOR' });

    await page.goto('/approvals');
    await expect(page.getByRole('heading', { name: 'Pending Approvals' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Approvals', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit Logs', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);

    await page.goto('/audit');
    await expect(
      page.getByRole('heading', { name: 'Administrator access required' }),
    ).toBeVisible();
    await page.goto('/users');
    await expect(
      page.getByRole('heading', { name: 'Administrator access required' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
  });

  test('an administrator can open audit logs, users and settings', async ({ page }) => {
    await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Audit Logs', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Approvals', exact: true })).toBeVisible();

    await page.goto('/audit');
    await expect(page.getByRole('heading', { name: 'Audit Logs', exact: true })).toBeVisible();
    await page.goto('/users');
    await expect(page.getByRole('heading', { name: 'User & Role Management' })).toBeVisible();
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
  });

  test('the viewer dashboard explains why the approval queue is unavailable', async ({ page }) => {
    await installMockBackend(page, { as: 'VIEWER' });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByText('Reviewer access required')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Open queue' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'View my pending executions' })).toBeVisible();
  });

  test('unknown routes show the not-found page inside the shell', async ({ page }) => {
    await installMockBackend(page, { as: 'VIEWER' });

    await page.goto('/no-such-page');
    await expect(
      page.getByText(/not found|could not be found|page you requested/i).first(),
    ).toBeVisible();
  });
});
