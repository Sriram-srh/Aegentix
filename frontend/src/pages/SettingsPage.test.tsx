import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { settingsService } from '../services/settings';
import { SETTINGS } from '../test/fixtures';
import { makeAuth, renderWithProviders } from '../test/render';
import { SettingsPage } from './SettingsPage';

vi.mock('../services/settings', () => ({
  settingsService: { get: vi.fn(), health: vi.fn() },
}));

const mocked = vi.mocked(settingsService);

const HEALTH = { status: 'ok', app: 'AEGENTIX', version: '0.1.0', database: 'ok' };

describe('SettingsPage', () => {
  beforeEach(() => {
    mocked.get.mockReset();
    mocked.health.mockReset();
  });

  it('shows non-secret runtime settings, model identity and health', async () => {
    mocked.get.mockResolvedValue({ ...SETTINGS, llm_model: 'qwen3-aegentix:4b' });
    mocked.health.mockResolvedValue(HEALTH);

    const { findByText, findAllByText } = renderWithProviders(<SettingsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    expect(await findByText('qwen3-aegentix:4b')).toBeInTheDocument();
    expect(await findByText('postgres')).toBeInTheDocument();
    expect((await findAllByText('ok')).length).toBeGreaterThanOrEqual(2);
    expect(await findByText('Read-only by design.', { exact: false })).toBeInTheDocument();
    expect(await findByText(/no auth tokens in local or session storage/)).toBeInTheDocument();
  });

  it('reports health check failure without hiding the settings', async () => {
    mocked.get.mockResolvedValue(SETTINGS);
    mocked.health.mockRejectedValue(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'Database check failed.'),
    );

    const { findByText, findAllByText } = renderWithProviders(<SettingsPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByText('qwen3:4b')).toBeInTheDocument();
    expect(await findByText('Unavailable')).toBeInTheDocument();
    expect(await findByText('Database check failed.')).toBeInTheDocument();
    // Viewers still see their own role capability summary.
    expect((await findAllByText('Not available')).length).toBeGreaterThanOrEqual(1);
  });

  it('shows an error state with retry when settings cannot be loaded', async () => {
    mocked.get
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Settings unavailable.'))
      .mockResolvedValueOnce(SETTINGS);
    mocked.health.mockResolvedValue(HEALTH);

    const { user, findByRole, findByText } = renderWithProviders(<SettingsPage />, {
      auth: makeAuth({ role: 'VIEWER' }),
    });

    expect(await findByRole('alert')).toHaveTextContent('Settings unavailable.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect(await findByText('qwen3:4b')).toBeInTheDocument();
  });
});
