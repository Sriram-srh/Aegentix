import { useEffect, useState } from 'react';
import { ArrowLeft, ShieldAlert, UserCog } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SelectInput } from '../common/Fields';
import { Toggle } from '../common/Toggle';
import { RoleBadge } from '../common/StatusBadge';
import { userService } from '../../services/users';
import type { Role, User, UserUpdateRequest } from '../../types/user';
import { ALL_ROLES } from '../../utils/roles';
import { ROLE_DESCRIPTIONS, roleLabel } from '../../utils/labels';
import { errorMessage } from '../../utils/errors';

export interface UserEditDialogProps {
  user: User;
  currentUserId: number;
  onClose: () => void;
  onSaved: (updated: User) => void;
}

export function UserEditDialog({ user, currentUserId, onClose, onSaved }: UserEditDialogProps) {
  const [role, setRole] = useState<Role>(user.role);
  const [active, setActive] = useState<boolean>(user.is_active);
  const [step, setStep] = useState<'edit' | 'confirm'>('edit');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset local form state whenever a different user is targeted.
  useEffect(() => {
    setRole(user.role);
    setActive(user.is_active);
    setStep('edit');
    setError(null);
    setSaving(false);
  }, [user]);

  const isSelf = user.id === currentUserId;
  const roleChanged = role !== user.role;
  const activeChanged = active !== user.is_active;
  const dirty = roleChanged || activeChanged;

  const buildPayload = (): UserUpdateRequest => {
    const payload: UserUpdateRequest = {};
    if (roleChanged) payload.role = role;
    if (activeChanged) payload.is_active = active;
    return payload;
  };

  const goConfirm = () => {
    if (!dirty || isSelf) return;
    setError(null);
    setStep('confirm');
  };

  const submit = async () => {
    if (!dirty || isSelf || saving) return;
    setSaving(true);
    setError(null);
    try {
      const updated = await userService.update(user.id, buildPayload());
      onSaved(updated);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const footer =
    step === 'edit' ? (
      <>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={goConfirm} disabled={!dirty || isSelf}>
          Review change
        </Button>
      </>
    ) : (
      <>
        <Button
          variant="ghost"
          onClick={() => setStep('edit')}
          disabled={saving}
          icon={<ArrowLeft aria-hidden="true" className="h-4 w-4" />}
        >
          Back
        </Button>
        <Button
          variant={activeChanged && !active ? 'danger-solid' : 'primary'}
          onClick={() => void submit()}
          loading={saving}
        >
          Confirm change
        </Button>
      </>
    );

  return (
    <Modal
      open
      onClose={saving ? () => undefined : onClose}
      title={step === 'edit' ? `Edit ${user.username}` : `Confirm changes to ${user.username}`}
      description={
        step === 'edit'
          ? 'Adjust the role or account status. Role changes take effect immediately.'
          : 'Review the exact changes before they are applied.'
      }
      busy={saving}
      footer={footer}
    >
      {step === 'edit' ? (
        <div className="space-y-5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 border border-danger/50 bg-danger-soft/60 px-3 py-2.5 text-sm leading-relaxed text-ink"
            >
              <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <span className="break-words">{error}</span>
            </div>
          ) : null}

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-xl border border-rule bg-paper-2/70 px-4 py-3 text-sm">
            <dt className="text-ink-3">Username</dt>
            <dd className="font-mono text-ink">{user.username}</dd>
            <dt className="text-ink-3">Email</dt>
            <dd className="break-all font-mono text-[13px] text-ink">{user.email}</dd>
            <dt className="text-ink-3">User ID</dt>
            <dd className="font-mono text-ink">#{user.id}</dd>
          </dl>

          {isSelf ? (
            <div
              role="note"
              className="flex items-start gap-2.5 rounded-xl border border-warn/45 bg-warn-soft/65 px-3.5 py-3 text-sm leading-relaxed text-ink"
            >
              <UserCog aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
              <span>
                This is your own account. You cannot change your own role or deactivate yourself —
                ask another administrator if a change is needed.
              </span>
            </div>
          ) : null}

          <SelectInput
            label="Role"
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
            disabled={isSelf}
            hint={ROLE_DESCRIPTIONS[role]}
          >
            {ALL_ROLES.map((option) => (
              <option key={option} value={option}>
                {roleLabel(option)} ({option})
              </option>
            ))}
          </SelectInput>

          <div className="flex items-start justify-between gap-4 rounded-xl border border-rule bg-paper-2/70 px-4 py-3.5">
            <div>
              <p
                id={`user-active-label-${user.id}`}
                className="font-display text-sm font-semibold text-ink"
              >
                Account active
              </p>
              <p className="mt-0.5 text-[13px] leading-snug text-ink-2">
                Inactive users are signed out immediately and cannot chat, review or manage
                anything.
              </p>
            </div>
            <Toggle
              checked={active}
              onChange={setActive}
              disabled={isSelf}
              label={`Account active for ${user.username}`}
              labelledBy={`user-active-label-${user.id}`}
            />
          </div>

          {!dirty ? (
            <p className="text-[13px] text-ink-3">
              No changes yet — adjust the role or status to continue.
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3.5">
          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 border border-danger/50 bg-danger-soft/60 px-3 py-2.5 text-sm leading-relaxed text-ink"
            >
              <ShieldAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
              <span className="break-words">{error}</span>
            </div>
          ) : null}

          <ul className="space-y-2.5 text-sm leading-relaxed">
            {roleChanged ? (
              <li className="rounded-xl border border-rule bg-paper-2/70 px-4 py-3">
                <p className="eyebrow mb-1.5">Role change</p>
                <div className="flex flex-wrap items-center gap-2">
                  <RoleBadge role={user.role} />
                  <span aria-hidden="true" className="text-ink-3">
                    →
                  </span>
                  <RoleBadge role={role} />
                </div>
                <p className="mt-2 text-ink-2">
                  {roleLabel(role)} permissions apply immediately, including to sessions that are
                  already signed in.
                </p>
              </li>
            ) : null}
            {activeChanged ? (
              <li className="rounded-xl border border-rule bg-paper-2/70 px-4 py-3">
                <p className="eyebrow mb-1.5">Account status</p>
                <p className="font-display font-semibold text-ink">
                  {active ? 'Reactivate account' : 'Deactivate account'}
                </p>
                <p className="mt-1 text-ink-2">
                  {active
                    ? `${user.username} will be able to sign in and use their role’s permissions again.`
                    : `${user.username} will be signed out immediately and blocked from signing in, chatting, reviewing approvals or managing resources.`}
                </p>
              </li>
            ) : null}
          </ul>
          <p className="text-[13px] text-ink-3">
            The change is recorded in the audit log. The backend may reject it — for example, the
            last active administrator cannot be demoted or deactivated.
          </p>
        </div>
      )}
    </Modal>
  );
}
