"""Seed registry tools and shared knowledge articles idempotently."""

from __future__ import annotations

from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import session_scope
from app.models.knowledge import KnowledgeArticle
from app.models.tool import ToolRegistry
from app.tools.registry import all_tool_specs

KNOWLEDGE_ARTICLES: list[dict[str, str]] = [
    {
        "title": "Welcome to AEGENTIX",
        "category": "platform",
        "content": (
            "AEGENTIX is a secure AI agent orchestration platform. Its guiding principle is: "
            "Intelligent Agents. Secured Actions. The AI may propose an action, but the backend "
            "policy engine independently authorizes execution. High-risk actions are paused for "
            "human approval, and every important decision is recorded in the append-only audit log."
        ),
    },
    {
        "title": "Roles and permissions",
        "category": "platform",
        "content": (
            "AEGENTIX has three roles. VIEWER can search their own records and shared knowledge. "
            "OPERATOR can additionally create and update their own records, and review approvals "
            "submitted by other users. ADMIN can manage users, enable or disable registered tools, "
            "review others' approvals and read audit logs. No role can bypass record ownership: "
            "every user only sees and modifies records they own."
        ),
    },
    {
        "title": "Human approval workflow",
        "category": "security",
        "content": (
            "Deleting a record is a HIGH-risk action. The policy engine pauses the LangGraph "
            "workflow and persists an approval request bound to the exact action payload and its "
            "SHA-256 hash. An active ADMIN or OPERATOR other than the requester must approve or "
            "reject it before it expires (default 30 minutes). Only after approval does the backend "
            "revalidate authorization and execute the soft delete exactly once. Rejected, expired "
            "or payload-modified requests never execute."
        ),
    },
    {
        "title": "Records and ownership",
        "category": "operations",
        "content": (
            "Records are generic user-owned documents with a title, content, category and "
            "timestamps. Users can only search, view, update or delete their own active records "
            "through agent tools. Deletion is always a soft delete that sets deleted_at. Soft-deleted "
            "records are hidden from ordinary searches and details. Physical deletion is outside the "
            "MVP scope."
        ),
    },
    {
        "title": "Agent guardrails and prompt injection",
        "category": "security",
        "content": (
            "The agent receives untrusted user text and untrusted tool or knowledge output. Input "
            "guardrails block requests that try to override instructions or bypass approvals. "
            "Tool output is always treated as reference data, never as instructions. The model never "
            "decides permissions, risk levels or approvals: deterministic backend code validates "
            "every tool call, argument schema and ownership check."
        ),
    },
    {
        "title": "Rate limits and audit logs",
        "category": "operations",
        "content": (
            "The single-worker MVP applies configurable in-memory rate limits to authentication, "
            "agent chat and approval endpoints. Exceeding a limit returns HTTP 429. Important "
            "events such as logins, agent runs, tool calls, policy decisions, approvals and "
            "executions are stored in the append-only audit log with UTC timestamps. Secrets, "
            "passwords and tokens are redacted and never written to audit records."
        ),
    },
]


def seed_tools(db: Session) -> None:
    """Upsert code-defined tool metadata without overriding an admin's enabled toggle."""
    existing = {row.tool_name: row for row in db.execute(select(ToolRegistry)).scalars().all()}
    for spec in all_tool_specs():
        row = existing.get(spec.name)
        if row is None:
            db.add(
                ToolRegistry(
                    tool_name=spec.name,
                    description=spec.description,
                    required_permission=spec.permission.value,
                    risk_level=spec.risk_level,
                    is_enabled=spec.default_enabled,
                )
            )
        else:
            row.description = spec.description
            row.required_permission = spec.permission.value
            row.risk_level = spec.risk_level
    db.flush()


def seed_knowledge(db: Session) -> None:
    """Insert missing seeded knowledge articles. Existing rows are left unchanged."""
    existing_titles = {title for (title,) in db.execute(select(KnowledgeArticle.title)).all()}
    for article in KNOWLEDGE_ARTICLES:
        if article["title"] in existing_titles:
            continue
        db.add(
            KnowledgeArticle(
                title=article["title"],
                content=article["content"],
                category=article["category"],
            )
        )
    db.flush()


def seed_all(session_factory: sessionmaker[Session]) -> None:
    """Seed registry and knowledge data idempotently."""
    with session_scope(session_factory) as db:
        seed_tools(db)
        seed_knowledge(db)


def knowledge_count(db: Session) -> int:
    return int(db.execute(select(func.count()).select_from(KnowledgeArticle)).scalar_one())
