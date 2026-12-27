import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, RefreshCw, Search, Users as UsersIcon, X } from 'lucide-react';
import { userService } from '../services/users';
import { useAuth } from '../hooks/useAuth';
import { useToast } from '../hooks/useToast';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { TextInput, SelectInput } from '../components/common/Fields';
import { Badge } from '../components/common/Badge';
import { RoleBadge } from '../components/common/StatusBadge';
import { Pagination } from '../components/common/Pagination';
import { EmptyState, ErrorState, LoadingState } from '../components/common/States';
import { UserEditDialog } from '../components/users/UserEditDialog';
import type { Page } from '../types/api';
import type { Role, User } from '../types/user';
import { ALL_ROLES } from '../utils/roles';
import { roleLabel } from '../utils/labels';
import { formatDateTime } from '../utils/format';

const PAGE_SIZE = 10;

type ActiveFilter = '' | 'active' | 'inactive';

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const toast = useToast();

  const [queryInput, setQueryInput] = useState('');
  const debouncedQuery = useDebouncedValue(queryInput, 350);
  const [roleFilter, setRoleFilter] = useState<Role | ''>('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('');
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);

  const [data, setData] = useState<Page<User> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const requestSeq = useRef(0);

  useEffect(() => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const result = await userService.list({
          page,
          page_size: PAGE_SIZE,
          query: debouncedQuery.trim() || undefined,
          role: roleFilter || undefined,
          is_active: activeFilter === '' ? undefined : activeFilter === 'active',
        });
        if (requestSeq.current !== seq) return;
        setData(result);
        // If the current page emptied (e.g. after filtering), step back to the last valid page.
        if (result.items.length === 0 && result.total > 0 && page > 1) {
          setPage(Math.max(1, result.pages));
        }
      } catch (err) {
        if (requestSeq.current !== seq) return;
        setError(err);
      } finally {
        if (requestSeq.current === seq) setLoading(false);
      }
    })();
  }, [page, debouncedQuery, roleFilter, activeFilter, reloadKey]);

  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);

  const hasFilters = queryInput.trim() !== '' || roleFilter !== '' || activeFilter !== '';

  const clearFilters = () => {
    setQueryInput('');
    setRoleFilter('');
    setActiveFilter('');
    setPage(1);
  };

  const onSaved = (updated: User) => {
    setEditingUser(null);
    toast.success(
      'User updated',
      `${updated.username} is now ${roleLabel(updated.role)} and ${updated.is_active ? 'active' : 'inactive'}. Changes apply immediately.`,
    );
    refresh();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="User & Role Management"
        description="Review accounts, assign roles and deactivate access. Role changes take effect immediately on the backend — including for users who are already signed in."
        actions={
          <Button
            variant="secondary"
            size="sm"
            onClick={refresh}
            loading={loading && data !== null}
            icon={<RefreshCw aria-hidden="true" className="h-3.5 w-3.5" />}
          >
            Refresh
          </Button>
        }
      />

      <div className="glass-primary mb-5 flex items-start gap-3 px-5 py-4 text-sm leading-relaxed text-ink-2">
        <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
          <UsersIcon aria-hidden="true" className="h-4 w-4" />
        </span>
        <p>
          <span className="font-semibold text-ink">Safeguards enforced by the server:</span> you
          cannot change your own role or deactivate your own account, and the platform always keeps
          at least one active administrator.
        </p>
      </div>

      {/* Filters */}
      <div className="glass-primary mb-5 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
        <TextInput
          label="Search users"
          type="search"
          placeholder="Username or email"
          value={queryInput}
          onChange={(event) => {
            setQueryInput(event.target.value);
            setPage(1);
          }}
          trailing={<Search aria-hidden="true" className="mr-2 h-4 w-4 text-ink-3" />}
        />
        <SelectInput
          label="Role"
          value={roleFilter}
          onChange={(event) => {
            setRoleFilter(event.target.value as Role | '');
            setPage(1);
          }}
        >
          <option value="">All roles</option>
          {ALL_ROLES.map((role) => (
            <option key={role} value={role}>
              {roleLabel(role)}
            </option>
          ))}
        </SelectInput>
        <SelectInput
          label="Account status"
          value={activeFilter}
          onChange={(event) => {
            setActiveFilter(event.target.value as ActiveFilter);
            setPage(1);
          }}
        >
          <option value="">All accounts</option>
          <option value="active">Active only</option>
          <option value="inactive">Inactive only</option>
        </SelectInput>
        <Button
          variant="ghost"
          onClick={clearFilters}
          disabled={!hasFilters}
          icon={<X aria-hidden="true" className="h-4 w-4" />}
          className="justify-start lg:mb-0.5"
        >
          Clear
        </Button>
      </div>

      <section aria-label="Users" className="glass-primary overflow-hidden">
        {loading && !data ? (
          <div className="p-5">
            <LoadingState label="Loading users…" rows={5} />
          </div>
        ) : error ? (
          <div className="p-5">
            <ErrorState error={error} title="Users could not be loaded" onRetry={refresh} />
          </div>
        ) : data && data.items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={UsersIcon}
              title={hasFilters ? 'No users match these filters' : 'No users found'}
              description={
                hasFilters
                  ? 'Try a different search term, role or account status.'
                  : 'Registered accounts will appear here.'
              }
              action={
                hasFilters ? (
                  <Button variant="secondary" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : data ? (
          <>
            <div className="overflow-x-auto">
              <table className="data-table min-w-[760px]">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Status</th>
                    <th scope="col">Created</th>
                    <th scope="col">Updated</th>
                    <th scope="col" className="text-right">
                      Action
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((row) => {
                    const isSelf = row.id === currentUser?.id;
                    return (
                      <tr key={row.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className="font-display font-semibold text-ink">
                              {row.username}
                            </span>
                            {isSelf ? <Badge tone="info">You</Badge> : null}
                          </div>
                          <p className="break-all font-mono text-[12px] text-ink-3">{row.email}</p>
                          <p className="num font-mono text-[11px] text-ink-3">#{row.id}</p>
                        </td>
                        <td>
                          <RoleBadge role={row.role} />
                        </td>
                        <td>
                          <Badge tone={row.is_active ? 'ok' : 'neutral'} dot>
                            {row.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                        </td>
                        <td className="num whitespace-nowrap font-mono text-[12px] text-ink-2">
                          {formatDateTime(row.created_at)}
                        </td>
                        <td className="num whitespace-nowrap font-mono text-[12px] text-ink-2">
                          {formatDateTime(row.updated_at)}
                        </td>
                        <td className="text-right">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setEditingUser(row)}
                            icon={<Pencil aria-hidden="true" className="h-3.5 w-3.5" />}
                            aria-label={`Edit ${row.username}`}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={data.page}
              pages={data.pages}
              total={data.total}
              pageSize={data.page_size}
              itemLabel="users"
              onPageChange={setPage}
              disabled={loading}
            />
          </>
        ) : null}
      </section>

      {loading && data ? (
        <p className="mt-2 text-right text-xs text-ink-3" role="status">
          Updating list…
        </p>
      ) : null}

      {editingUser ? (
        <UserEditDialog
          key={editingUser.id}
          user={editingUser}
          currentUserId={currentUser?.id ?? -1}
          onClose={() => setEditingUser(null)}
          onSaved={onSaved}
        />
      ) : null}
    </div>
  );
}
