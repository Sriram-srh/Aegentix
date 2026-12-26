import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
import { toolService } from '../services/tools';
import { makeAuth, renderWithProviders } from '../test/render';
import { TOOLS, makeTool, pageOf } from '../test/fixtures';
import { ToolsPage } from './ToolsPage';

vi.mock('../services/tools', () => ({
  toolService: { list: vi.fn(), get: vi.fn(), update: vi.fn() },
}));

const mockedTools = vi.mocked(toolService);

describe('ToolsPage', () => {
  beforeEach(() => {
    mockedTools.list.mockReset();
    mockedTools.update.mockReset();
  });

  it('renders the registry and lets an administrator enable a tool after confirmation', async () => {
    mockedTools.list
      .mockResolvedValueOnce(pageOf(TOOLS))
      .mockResolvedValue(
        pageOf(TOOLS.map((tool) => (tool.id === 4 ? { ...tool, is_enabled: true } : tool))),
      );
    const enabledDelete = makeTool({
      id: 4,
      tool_name: 'delete_record',
      is_enabled: true,
      category: 'DELETE',
      risk_level: 'HIGH',
      required_permission: 'records:delete',
      requires_approval: true,
    });
    mockedTools.update.mockResolvedValue(enabledDelete);

    const { user, findAllByText, getAllByRole, findByRole, findByText } = renderWithProviders(
      <ToolsPage />,
      { auth: makeAuth({ role: 'ADMIN' }) },
    );

    expect(await findByText('delete_record')).toBeInTheDocument();
    const switches = getAllByRole('switch');
    expect(switches).toHaveLength(4);
    expect(switches[3]).toHaveAttribute('aria-checked', 'false');

    await user.click(switches[3]!);
    expect(await findByText('Enable delete_record?')).toBeInTheDocument();
    expect(
      await findByText(/Every invocation still pauses for human approval/),
    ).toBeInTheDocument();

    await user.click(await findByRole('button', { name: 'Enable tool' }));
    expect(mockedTools.update).toHaveBeenCalledWith(4, { is_enabled: true });
    expect((await findAllByText('Enabled')).length).toBe(4);
  });

  it('keeps the dialog open and shows the API error when the update fails', async () => {
    mockedTools.list.mockResolvedValue(pageOf(TOOLS));
    mockedTools.update.mockRejectedValue(
      new ApiError(403, 'FORBIDDEN', 'Administrator role required.'),
    );

    const { user, getAllByRole, findByRole, findByText } = renderWithProviders(<ToolsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    await findByText('create_record');
    await user.click(getAllByRole('switch')[2]!);
    await user.click(await findByRole('button', { name: 'Disable tool' }));

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('Administrator role required.');
    expect(mockedTools.update).toHaveBeenCalledWith(3, { is_enabled: false });
  });

  it('shows no toggles to non-administrators', async () => {
    mockedTools.list.mockResolvedValue(pageOf(TOOLS));

    const { findAllByText, queryAllByRole, findByText } = renderWithProviders(<ToolsPage />, {
      auth: makeAuth({ role: 'OPERATOR' }),
    });

    await findByText('delete_record');
    expect(queryAllByRole('switch')).toHaveLength(0);
    expect((await findAllByText('Only administrators can enable or disable tools.')).length).toBe(
      4,
    );
  });

  it('shows a safe error state with retry when the registry fails to load', async () => {
    mockedTools.list
      .mockRejectedValueOnce(
        new ApiError(500, 'INTERNAL_ERROR', 'The server could not complete the request.'),
      )
      .mockResolvedValueOnce(pageOf(TOOLS));

    const { user, findByRole, findAllByText } = renderWithProviders(<ToolsPage />, {
      auth: makeAuth({ role: 'ADMIN' }),
    });

    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent('The server could not complete the request.');
    await user.click(await findByRole('button', { name: 'Try again' }));
    expect((await findAllByText('delete_record')).length).toBeGreaterThanOrEqual(1);
  });
});
