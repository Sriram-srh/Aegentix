"""Dashboard summary service.

All execution, record and approval counts are scoped to what the caller may
legitimately see. Admins do not receive other users' records or executions.
"""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.permissions import Permission, has_permission
from app.core.time import utcnow
from app.guardrails.permission_checker import role_can_review_approvals
from app.models.approval import ApprovalRequest
from app.models.enums import ApprovalStatus, ExecutionStatus
from app.models.execution import AgentExecution
from app.models.knowledge import KnowledgeArticle
from app.models.record import Record
from app.models.tool import ToolRegistry
from app.models.user import User
from app.schemas.dashboard import DashboardSummary
from app.services.approval_service import expire_stale_approvals
from app.services.serializers import approval_to_out, execution_to_summary


def get_dashboard_summary(db: Session, user: User) -> DashboardSummary:
    expire_stale_approvals(db)

    rows = db.execute(
        select(AgentExecution.execution_status, func.count())
        .where(AgentExecution.user_id == user.id)
        .group_by(AgentExecution.execution_status)
    ).all()
    counts = {status: int(count) for status, count in rows}
    total_executions = sum(counts.values())

    records_count = int(
        db.execute(
            select(func.count())
            .select_from(Record)
            .where(Record.owner_id == user.id, Record.deleted_at.is_(None))
        ).scalar_one()
    )
    knowledge_count = int(db.execute(select(func.count()).select_from(KnowledgeArticle)).scalar_one())
    tools_total = int(db.execute(select(func.count()).select_from(ToolRegistry)).scalar_one())
    tools_enabled = int(
        db.execute(
            select(func.count()).select_from(ToolRegistry).where(ToolRegistry.is_enabled.is_(True))
        ).scalar_one()
    )

    can_review = user.is_active and role_can_review_approvals(user.role)
    pending_for_me = 0
    pending_approvals_out = []
    if can_review:
        now = utcnow()
        pending_for_me = int(
            db.execute(
                select(func.count())
                .select_from(ApprovalRequest)
                .where(
                    ApprovalRequest.status == ApprovalStatus.PENDING,
                    ApprovalRequest.expires_at > now,
                    ApprovalRequest.requested_by != user.id,
                )
            ).scalar_one()
        )
        approval_rows = (
            db.execute(
                select(ApprovalRequest)
                .options(
                    selectinload(ApprovalRequest.requester),
                    selectinload(ApprovalRequest.reviewer),
                )
                .where(
                    ApprovalRequest.status == ApprovalStatus.PENDING,
                    ApprovalRequest.expires_at > now,
                    ApprovalRequest.requested_by != user.id,
                )
                .order_by(ApprovalRequest.expires_at.asc(), ApprovalRequest.id.asc())
                .limit(5)
            )
            .scalars()
            .all()
        )
        pending_approvals_out = [approval_to_out(row) for row in approval_rows]

    recent_rows = (
        db.execute(
            select(AgentExecution)
            .where(AgentExecution.user_id == user.id)
            .order_by(AgentExecution.started_at.desc(), AgentExecution.id.desc())
            .limit(5)
        )
        .scalars()
        .all()
    )

    return DashboardSummary(
        role=user.role,
        my_executions_total=total_executions,
        my_executions_completed=counts.get(ExecutionStatus.COMPLETED, 0),
        my_executions_pending_approval=counts.get(ExecutionStatus.PENDING_APPROVAL, 0),
        my_executions_blocked_or_failed=counts.get(ExecutionStatus.BLOCKED, 0)
        + counts.get(ExecutionStatus.FAILED, 0),
        my_executions_rejected=counts.get(ExecutionStatus.REJECTED, 0),
        my_executions_expired=counts.get(ExecutionStatus.EXPIRED, 0),
        my_records_count=records_count,
        pending_approvals_for_me=pending_for_me,
        knowledge_articles_count=knowledge_count,
        tools_enabled=tools_enabled,
        tools_total=tools_total,
        recent_executions=[execution_to_summary(row) for row in recent_rows],
        recent_pending_approvals=pending_approvals_out,
        can_review_approvals=can_review,
        can_manage_tools=has_permission(user.role, Permission.TOOLS_MANAGE),
        can_manage_users=has_permission(user.role, Permission.USERS_MANAGE),
        can_read_audit=has_permission(user.role, Permission.AUDIT_READ),
    )
