import { expect, test } from '@playwright/test';
import { CSRF_TOKEN, PASSWORD, installMockBackend, uiLogin } from './mock-backend';

test.describe('authentication flow', () => {
  test('unauthenticated visitors are redirected to sign in and can sign in', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: null });

    await page.goto('/');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Sign in to the console' })).toBeVisible();

    await page.getByLabel('Username or email').fill('maya.operator');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    expect(state.authenticated).toBe(true);
    expect(state.user.username).toBe('maya.operator');

    await expect(page.getByRole('link', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Approvals', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit Logs', exact: true })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Users', exact: true })).toHaveCount(0);
  });

  test('shows a structured error for invalid credentials', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: null });
    state.loginError = 'Incorrect username or password.';

    await page.goto('/login');
    await page.getByLabel('Username or email').fill('maya.operator');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('alert')).toContainText('Incorrect username or password.');
    await expect(page).toHaveURL(/\/login$/);
    expect(state.authenticated).toBe(false);
  });

  test('session survives a reload and logout clears it with CSRF protection', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: 'ADMIN' });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect(state.authenticated).toBe(false);

    // The logout call must have carried the CSRF header from /auth/me.
    const meCall = state.calls.find((call) => call.method === 'GET' && call.path === '/auth/me');
    const logoutCall = state.calls.find(
      (call) => call.method === 'POST' && call.path === '/auth/logout',
    );
    expect(meCall).toBeTruthy();
    expect(logoutCall).toBeTruthy();
    expect(logoutCall?.csrf).toBe(CSRF_TOKEN);

    await page.reload();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('registration creates a viewer account and returns to sign in', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: null });

    await page.goto('/register');
    await page.getByLabel('Username').fill('new.viewer');
    await page.getByLabel('Email').fill('new.viewer@example.com');
    await page.getByLabel('Password', { exact: true }).fill('Correct-Horse-New-1!');
    await page.getByLabel('Confirm password').fill('Correct-Horse-New-1!');
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText('new.viewer', { exact: true })).toBeVisible();
    const created = state.users.find((user) => user.username === 'new.viewer');
    expect(created?.role).toBe('VIEWER');
    expect(state.authenticated).toBe(false);
  });
});

test.describe('authenticated helpers', () => {
  test('uiLogin signs in through the real form', async ({ page }) => {
    await installMockBackend(page, { as: null });
    await uiLogin(page, 'admin');
    await expect(page.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit Logs', exact: true })).toBeVisible();
  });
});
