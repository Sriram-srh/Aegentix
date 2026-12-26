import { expect, test } from '@playwright/test';
import { installMockBackend } from './mock-backend';

test.describe('dashboard and settings', () => {
  test('the dashboard shows scoped metrics, recent activity and the reviewer queue', async ({
    page,
  }) => {
    await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByText('Signed in as').first()).toBeVisible();

    const metrics = page.getByRole('region', { name: 'Key metrics' });
    await expect(metrics).toContainText('My executions');
    await expect(metrics).toContainText('Completed');
    await expect(metrics).toContainText('Awaiting approval');
    await expect(metrics).toContainText('Blocked or failed');
    await expect(metrics).toContainText('Knowledge articles');

    // Recent executions and pending approval from the mock.
    await expect(page.getByText('Find onboarding notes.').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Awaiting your review' })).toBeVisible();
    await expect(page.getByText('delete_record').first()).toBeVisible();
    await expect(page.getByText('Obsolete vendor draft').first()).toBeVisible();

    // Capability panel reflects the admin role.
    await expect(page.getByText('What your role can do')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Review execution history' })).toBeVisible();

    // "Open queue" navigates to the approvals dossier for that request.
    await page.getByRole('link', { name: 'Open queue' }).click();
    await expect(page).toHaveURL(/\/approvals\?approval=42$/);
    await expect(page.getByRole('heading', { name: 'Pending Approvals' })).toBeVisible();
    await expect(page.getByTestId('approval-queue-item-42')).toBeVisible();
  });

  test('settings shows the non-secret AI runtime, platform health and access summary', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();

    // Platform and health card.
    await expect(page.getByText('Checkpoint backend')).toBeVisible();
    await expect(page.getByText('postgres', { exact: true })).toBeVisible();
    await expect(page.getByText('API health')).toBeVisible();
    await expect(page.getByText('Database', { exact: true })).toBeVisible();

    // AI runtime card reflects what the backend reports (no secrets).
    await expect(page.getByText('AI runtime')).toBeVisible();
    await expect(page.getByText('qwen3:4b')).toBeVisible();
    await expect(page.getByText('ollama', { exact: true })).toBeVisible();
    await expect(page.getByText('300 s')).toBeVisible();

    // Account posture and access list.
    await expect(page.getByText(/no auth tokens in local or session storage/)).toBeVisible();
    await expect(page.getByText('Your access')).toBeVisible();
    await expect(page.getByText('Available').first()).toBeVisible();

    // The page only ever asked for public endpoints.
    const paths = state.calls.map((call) => `${call.method} ${call.path}`);
    expect(paths).toContain('GET /settings');
    expect(paths).toContain('GET /health');
    expect(paths.some((entry) => /token|password|secret/i.test(entry))).toBe(false);
  });

  test('the theme toggle switches the document theme and persists it', async ({ page }) => {
    await installMockBackend(page, { as: 'VIEWER' });

    await page.goto('/');
    const html = page.locator('html');
    const wasDark = await html.evaluate((element) => element.classList.contains('dark'));

    await page
      .getByRole('button', { name: wasDark ? 'Switch to light theme' : 'Switch to dark theme' })
      .click();
    await expect(html).toHaveClass(wasDark ? /^(?!.*dark).*$/ : /\bdark\b/);

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(html).toHaveClass(wasDark ? /^(?!.*dark).*$/ : /\bdark\b/);
  });
});
