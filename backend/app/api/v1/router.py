"""API v1 router aggregation."""

from fastapi import APIRouter

from app.api.v1.endpoints import (
    agent,
    approvals,
    audit,
    auth,
    dashboard,
    health,
    notifications,
    password_resets,
    settings,
    tools,
    users,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(users.router)
api_router.include_router(tools.router)
api_router.include_router(agent.router)
api_router.include_router(approvals.router)
api_router.include_router(audit.router)
api_router.include_router(dashboard.router)
api_router.include_router(notifications.router)
api_router.include_router(password_resets.router)
api_router.include_router(settings.router)
