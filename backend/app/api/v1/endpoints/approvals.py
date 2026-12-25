"""Human-in-the-loop approval endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query, Request
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_runtime
from app.core.rate_limit import enforce_limit
from app.core.runtime import Runtime
from app.models.user import User
from app.schemas.approval import ApprovalDecisionResponse, ApprovalOut
from app.schemas.common import Page
from app.services import approval_service

router = APIRouter(prefix="/approvals", tags=["approvals"])


def _pages(total: int, page_size: int) -> int:
    return (total + page_size - 1) // page_size if total > 0 else 0


@router.get("/pending", response_model=Page[ApprovalOut])
def list_pending_approvals(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Page[ApprovalOut]:
    rows, total = approval_service.list_pending_approvals(db, current_user, page=page, page_size=page_size)
    return Page[ApprovalOut](
        items=rows, total=total, page=page, page_size=page_size, pages=_pages(total, page_size)
    )


@router.get("/{approval_id}", response_model=ApprovalOut)
def get_approval(
    approval_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ApprovalOut:
    return approval_service.get_approval(db, current_user, approval_id)


@router.post("/{approval_id}/approve", response_model=ApprovalDecisionResponse)
def approve_approval(
    approval_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    runtime: Runtime = Depends(get_runtime),
) -> ApprovalDecisionResponse:
    enforce_limit(
        request,
        "approvals",
        f"user:{current_user.id}",
        runtime.settings.rate_limit_approvals_per_minute,
    )
    return approval_service.approve_approval(db, runtime, current_user, approval_id)


@router.post("/{approval_id}/reject", response_model=ApprovalDecisionResponse)
def reject_approval(
    approval_id: int,
    request: Request,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    runtime: Runtime = Depends(get_runtime),
) -> ApprovalDecisionResponse:
    enforce_limit(
        request,
        "approvals",
        f"user:{current_user.id}",
        runtime.settings.rate_limit_approvals_per_minute,
    )
    return approval_service.reject_approval(db, runtime, current_user, approval_id)
