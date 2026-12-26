import { expect, test } from '@playwright/test';
import { CSRF_TOKEN, installMockBackend } from './mock-backend';

test.describe('agent chat', () => {
  test('sends a message, renders the completed exchange and starts a new chat', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'VIEWER' });
    const request = 'What does the knowledge base say about human approval?';

    await page.goto('/agent');
    await expect(page.getByRole('heading', { name: 'Agent Chat' })).toBeVisible();
    const composer = page.getByLabel('Message the agent');
    await expect(composer).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();

    await composer.fill(request);
    await page.getByRole('button', { name: 'Send request' }).click();

    const thread = page.getByRole('region', { name: 'Conversation thread' });
    await expect(thread).toContainText(request);
    await expect(thread).toContainText(state.chatReply);
    await expect(composer).toHaveValue('');

    const chatCall = state.calls.find(
      (call) => call.method === 'POST' && call.path === '/agent/chat',
    );
    expect(chatCall).toBeTruthy();
    expect(chatCall?.csrf).toBe(CSRF_TOKEN);
    expect(chatCall?.body).toEqual({ message: request, session_id: null });

    // The new session appears in the session rail.
    const createdSession = state.sessions[state.sessions.length - 1];
    expect(createdSession?.session_name).toBe(request.slice(0, 47) + '…');
    await expect(page.getByRole('list', { name: 'Chat sessions' })).toContainText(
      request.slice(0, 47),
    );

    await page.getByRole('button', { name: 'New chat' }).click();
    await expect(page.getByRole('heading', { name: 'Ask under guardrails' })).toBeVisible();
  });

  test('parks a deletion request for human approval and locks the composer', async ({ page }) => {
    const { state } = await installMockBackend(page, { as: 'OPERATOR' });
    const request = 'Delete my obsolete vendor draft.';

    await page.goto('/agent');
    await page.getByLabel('Message the agent').fill(request);
    await page.getByRole('button', { name: 'Send request' }).click();

    const banner = page.getByTestId('chat-parked-banner');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Workflow parked');
    await expect(page.getByLabel('Message the agent')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Send request' })).toBeDisabled();

    const parked = state.executions.find((row) => row.request === request);
    expect(parked?.execution_status).toBe('PENDING_APPROVAL');
    const approval = state.approvals.find((row) => row.execution_id === parked?.id);
    expect(approval?.status).toBe('PENDING');
    expect(approval?.requested_by_username).toBe('maya.operator');
  });

  test('keeps the draft and shows a structured error when chat is rate limited', async ({
    page,
  }) => {
    const { state } = await installMockBackend(page, { as: 'VIEWER' });
    state.chatError = {
      status: 429,
      code: 'RATE_LIMITED',
      message: 'Too many agent requests. Wait a moment and try again.',
    };
    const draft = 'Search my records for onboarding notes';

    await page.goto('/agent');
    const composer = page.getByLabel('Message the agent');
    await composer.fill(draft);
    await page.getByRole('button', { name: 'Send request' }).click();

    await expect(page.getByRole('alert')).toContainText('Too many agent requests.');
    await expect(composer).toHaveValue(draft);
    expect(state.executions.some((row) => row.request === draft)).toBe(false);

    // A retry succeeds and clears the error.
    await page.getByRole('button', { name: 'Send request' }).click();
    await expect(page.getByRole('region', { name: 'Conversation thread' })).toContainText(
      state.chatReply,
    );
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('shows session history from the backend and loads a selected session', async ({ page }) => {
    await installMockBackend(page, { as: 'OPERATOR' });

    await page.goto('/agent');
    const rail = page.getByRole('list', { name: 'Chat sessions' });
    await expect(rail).toContainText('Vendor cleanup');
    await expect(rail).toContainText('Onboarding notes');

    await rail.getByRole('button', { name: /Onboarding notes/ }).click();
    await expect(page.getByRole('region', { name: 'Conversation thread' })).toContainText(
      'Find onboarding notes.',
    );
    await expect(page.getByRole('region', { name: 'Conversation thread' })).toContainText(
      'Onboarding checklist and Welcome guide.',
    );
  });
});
