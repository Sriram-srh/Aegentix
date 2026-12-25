"""ORM-to-schema conversion helpers shared by services."""

from __future__ import annotations

from app.models.approval import ApprovalRequest
from app.models.execution import AgentExecution
from app.models.tool import ToolRegistry
from app.models.tool_execution import ToolExecution
from app.schemas.agent import ExecutionDetail, ExecutionSummary, ToolExecutionOut
from app.schemas.approval import ApprovalOut
from app.schemas.tool import ToolOut
from app.tools.registry import get_tool


def approval_to_out(approval: ApprovalRequest) -> ApprovalOut:
    requester = approval.requester
    reviewer = approval.reviewer
    return ApprovalOut(
        id=approval.id,
        execution_id=approval.execution_id,
        requested_by=approval.requested_by,
        requested_by_username=requester.username if requester is not None else None,
        action_type=approval.action_type,
        action_payload=approval.action_payload,
        payload_hash=approval.payload_hash,
        risk_level=approval.risk_level,
        reason=approval.reason,
        target_resource=approval.target_resource,
        status=approval.status,
        reviewed_by=approval.reviewed_by,
        reviewed_by_username=reviewer.username if reviewer is not None else None,
        reviewed_at=approval.reviewed_at,
        expires_at=approval.expires_at,
        executed_at=approval.executed_at,
        created_at=approval.created_at,
        updated_at=approval.updated_at,
    )


def tool_execution_to_out(row: ToolExecution) -> ToolExecutionOut:
    return ToolExecutionOut(
        id=row.id,
        execution_id=row.execution_id,
        approval_id=row.approval_id,
        tool_name=row.tool_name,
        arguments=row.arguments or {},
        result=row.result,
        status=row.status,
        risk_level=row.risk_level,
        requires_approval=row.requires_approval,
        error_code=row.error_code,
        error_message=row.error_message,
        started_at=row.started_at,
        completed_at=row.completed_at,
    )


def execution_to_summary(execution: AgentExecution) -> ExecutionSummary:
    return ExecutionSummary(
        id=execution.id,
        session_id=execution.session_id,
        request=execution.request,
        execution_status=execution.execution_status,
        error_code=execution.error_code,
        started_at=execution.started_at,
        completed_at=execution.completed_at,
    )


def execution_to_detail(execution: AgentExecution) -> ExecutionDetail:
    tool_rows = sorted(execution.tool_executions, key=lambda row: row.id)
    approval_rows = sorted(execution.approvals, key=lambda row: row.id)
    return ExecutionDetail(
        id=execution.id,
        session_id=execution.session_id,
        request=execution.request,
        execution_status=execution.execution_status,
        error_code=execution.error_code,
        started_at=execution.started_at,
        completed_at=execution.completed_at,
        response=execution.response,
        tool_executions=[tool_execution_to_out(row) for row in tool_rows],
        approvals=[approval_to_out(row) for row in approval_rows],
    )


def tool_to_out(row: ToolRegistry) -> ToolOut:
    tool = get_tool(row.tool_name)
    if tool is not None:
        spec = tool.spec()
        category = spec.category
        requires_approval = bool(spec.requires_approval or spec.category.value == "DELETE")
    else:  # pragma: no cover - unknown DB row should not happen; fail safe in UI
        from app.models.enums import ToolCategory

        category = ToolCategory.DELETE
        requires_approval = True
    return ToolOut(
        id=row.id,
        tool_name=row.tool_name,
        description=row.description,
        required_permission=row.required_permission,
        risk_level=row.risk_level,
        category=category,
        requires_approval=requires_approval,
        is_enabled=row.is_enabled,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )
