import { Badge } from './Badge';
import {
  approvalStatusLabel,
  approvalStatusTone,
  executionStatusLabel,
  executionStatusTone,
  outcomeTone,
  riskLabel,
  riskTone,
  roleLabel,
  toolStatusLabel,
  toolStatusTone,
} from '../../utils/labels';
import type { Role } from '../../types/user';

export function ExecutionStatusBadge({ status }: { status: string }) {
  return <Badge tone={executionStatusTone(status)}>{executionStatusLabel(status)}</Badge>;
}

export function ApprovalStatusBadge({ status }: { status: string }) {
  return <Badge tone={approvalStatusTone(status)}>{approvalStatusLabel(status)}</Badge>;
}

export function ToolStatusBadge({ status }: { status: string }) {
  return <Badge tone={toolStatusTone(status)}>{toolStatusLabel(status)}</Badge>;
}

export function OutcomeBadge({ outcome }: { outcome: string }) {
  return <Badge tone={outcomeTone(outcome)}>{outcome}</Badge>;
}

export function RiskBadge({ risk, showLabel = false }: { risk: string; showLabel?: boolean }) {
  return (
    <Badge tone={riskTone(risk)}>{showLabel ? `${riskLabel(risk)} risk` : riskLabel(risk)}</Badge>
  );
}

const ROLE_TONES: Record<Role, 'accent' | 'info' | 'neutral'> = {
  ADMIN: 'accent',
  OPERATOR: 'info',
  VIEWER: 'neutral',
};

export function RoleBadge({ role }: { role: Role }) {
  return <Badge tone={ROLE_TONES[role] ?? 'neutral'}>{roleLabel(role)}</Badge>;
}
