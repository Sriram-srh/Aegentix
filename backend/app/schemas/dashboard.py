"""Dashboard summary schema (all counts are scoped to what the caller may see)."""

from __future__ import annotations

from pydantic import BaseModel

from app.models.enums import Role
from app.schemas.agent import ExecutionSummary
from app.schemas.approval import ApprovalOut


class DashboardSummary(BaseModel):
    role: Role
    my_executions_total: int
    my_executions_completed: int
    my_executions_pending_approval: int
    my_executions_blocked_or_failed: int
    my_executions_rejected: int
    my_executions_expired: int
    my_records_count: int
    pending_approvals_for_me: int
    knowledge_articles_count: int
    tools_enabled: int
    tools_total: int
    recent_executions: list[ExecutionSummary]
    recent_pending_approvals: list[ApprovalOut]
    can_review_approvals: bool
    can_manage_tools: bool
    can_manage_users: bool
    can_read_audit: bool
