"""Opt-in mock/demo data for local testing.

This module is intentionally separate from the normal seed (``seed_all``):
tools and the six platform knowledge articles are seeded on startup, while
demo accounts, sample records and extra sample knowledge articles are created
only when an operator runs ``python -m app.cli seed-demo``. The command refuses
to run with ``ENVIRONMENT=production`` and never stores a hardcoded password.
"""

from __future__ import annotations

from dataclasses import dataclass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.database import session_scope
from app.core.security import hash_password
from app.models.enums import AuditOutcome, Role
from app.models.knowledge import KnowledgeArticle
from app.models.record import Record
from app.models.user import User
from app.schemas.auth import RegisterRequest

# One shared password for the demo accounts is supplied at runtime through the
# CLI prompt, ``--password-stdin`` or ``--password`` (discouraged). It is never
# committed or printed. These usernames/emails are reserved for local testing.
DEMO_USERS: tuple[dict[str, str], ...] = (
    {
        "username": "demo_admin",
        "email": "demo.admin@example.com",
        "role": Role.ADMIN.value,
    },
    {
        "username": "demo_operator",
        "email": "demo.operator@example.com",
        "role": Role.OPERATOR.value,
    },
    {
        "username": "demo_viewer",
        "email": "demo.viewer@example.com",
        "role": Role.VIEWER.value,
    },
)

DEMO_RECORDS: tuple[dict[str, str], ...] = (
    {
        "owner": "demo_admin",
        "title": "Platform Release Notes - v0.1",
        "category": "Engineering",
        "content": (
            "AEGENTIX v0.1 includes authenticated agent chat, six registered tools, "
            "policy-controlled execution, persistent human approval for record deletion "
            "and append-only audit logging. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_admin",
        "title": "Access Review - Q4",
        "category": "Security",
        "content": (
            "Quarterly access review notes: confirm least-privilege roles for all demo "
            "accounts, remove unused accounts within five business days and record every "
            "role change in the audit log. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_admin",
        "title": "Vendor Renewal Notes",
        "category": "Procurement",
        "content": (
            "The office supplies contract renews on 2027-03-31. Request three quotes by "
            "2027-02-15 and confirm approval with finance before signing. Mock record "
            "for local testing."
        ),
    },
    {
        "owner": "demo_operator",
        "title": "Quarterly Notes",
        "category": "Planning",
        "content": (
            "Q1 priorities: refresh the onboarding checklist, keep ticket triage within "
            "one business day and publish the weekly status report every Friday. Mock "
            "record for local testing."
        ),
    },
    {
        "owner": "demo_operator",
        "title": "Customer Onboarding Checklist",
        "category": "Operations",
        "content": (
            "1. Send welcome note. 2. Confirm primary contact and billing details. "
            "3. Schedule kickoff within five business days. 4. Share support hours and "
            "escalation path. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_operator",
        "title": "Weekly Status Report - Week 51",
        "category": "Reports",
        "content": (
            "Completed: onboarding refresh draft and vendor follow-up. In progress: "
            "knowledge base cleanup. Risks: none. Next week: test the leave request "
            "workflow. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_operator",
        "title": "Launch Announcement Draft",
        "category": "Marketing",
        "content": (
            "Subject: AEGENTIX local demo is ready. Body: The local AEGENTIX stack now "
            "ships mock records and knowledge articles so teams can try secure agent "
            "workflows. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_viewer",
        "title": "Team Offsite Agenda",
        "category": "Meetings",
        "content": (
            "09:30 Welcome and goals. 10:00 Roadmap review. 11:30 Security and approvals "
            "walkthrough. 13:00 Lunch. 14:00 Team breakout. 15:30 Action items and "
            "close. Mock record for local testing."
        ),
    },
    {
        "owner": "demo_viewer",
        "title": "Reading List",
        "category": "Personal",
        "content": (
            "Items to review: secure tool design, human-in-the-loop approvals, audit "
            "logging practices and plain-language incident response checklists. Mock "
            "record for local testing."
        ),
    },
    {
        "owner": "demo_viewer",
        "title": "Expense Policy Summary",
        "category": "Finance",
        "content": (
            "Submit receipts within 30 days. Meals are reimbursed up to 60 USD per day "
            "while travelling for work. Economy fares are required for flights under six "
            "hours. Mock record for local testing."
        ),
    },
)

DEMO_KNOWLEDGE_ARTICLES: tuple[dict[str, str], ...] = (
    {
        "title": "Leave and attendance policy",
        "category": "people",
        "content": (
            "Demo article for local testing. Request planned leave at least five working "
            "days in advance through your manager. For unexpected sick leave, notify your "
            "manager on the first day; provide a medical note for absences longer than "
            "three working days. AEGENTIX can draft leave emails, but sending email is "
            "not a registered tool and remains outside the platform."
        ),
    },
    {
        "title": "Travel and expense guidelines",
        "category": "finance",
        "content": (
            "Demo article for local testing. Book economy travel at least 14 days in "
            "advance when practical. Keep itemized receipts for all expenses and submit "
            "claims within 30 days. Meals while travelling are reimbursed up to 60 USD "
            "per day. Contact finance before booking anything above 1,000 USD."
        ),
    },
    {
        "title": "Remote work and equipment",
        "category": "it",
        "content": (
            "Demo article for local testing. Eligible staff may work remotely up to two "
            "days per week with manager approval. Standard equipment is a laptop, headset "
            "and external monitor. Report lost, stolen or faulty equipment to the IT "
            "service desk the same day; never ship company devices without a ticket."
        ),
    },
    {
        "title": "Security incident reporting",
        "category": "security",
        "content": (
            "Demo article for local testing. Report suspected phishing, a lost device or "
            "a leaked credential to the security team within one hour. Do not open "
            "unexpected attachments or enter credentials from an unsolicited link. "
            "Include the time noticed, affected accounts and any files or links involved "
            "in the report."
        ),
    },
    {
        "title": "New hire onboarding checklist",
        "category": "people",
        "content": (
            "Demo article for local testing. Before day one, confirm the role, equipment "
            "and buddy assignment. During week one, complete account setup, security "
            "awareness training and a team introduction. By day 30, agree on first "
            "quarter goals with the manager and schedule a check-in."
        ),
    },
)


@dataclass(frozen=True)
class DemoSeedResult:
    """Counts returned by one idempotent demo-seed run."""

    users_created: int
    records_created: int
    knowledge_created: int
    users_skipped: int
    records_skipped: int
    knowledge_skipped: int


def validate_demo_password(password: str) -> str:
    """Validate the shared demo password using the same rules as registration."""
    sample = DEMO_USERS[0]
    try:
        RegisterRequest(
            username=sample["username"],
            email=sample["email"],
            password=password,
        )
    except ValidationError:
        raise ValueError(
            "Demo password must be 12-128 characters, not blank, and must not start or "
            "end with whitespace."
        ) from None
    return password


def seed_demo(session_factory: sessionmaker[Session], *, password: str) -> DemoSeedResult:
    """Idempotently create mock users, records and knowledge articles.

    Existing demo usernames are left completely unchanged (password, role and
    active status are never reset). Records and articles are matched by owner
    and title, including soft-deleted records, so reruns never duplicate them
    or bring deleted sample records back.
    """
    validated_password = validate_demo_password(password)
    with session_scope(session_factory) as db:
        return _seed_demo_rows(db, validated_password)


def _seed_demo_rows(db: Session, password: str) -> DemoSeedResult:
    usernames = [item["username"] for item in DEMO_USERS]
    emails = [item["email"] for item in DEMO_USERS]
    existing_by_username = {
        user.username: user
        for user in db.execute(select(User).where(User.username.in_(usernames))).scalars().all()
    }
    existing_by_email = {
        user.email: user
        for user in db.execute(select(User).where(User.email.in_(emails))).scalars().all()
    }
    for item in DEMO_USERS:
        email_owner = existing_by_email.get(item["email"])
        if email_owner is not None and email_owner.username != item["username"]:
            raise ValueError(
                "Cannot seed demo users: a demo email address is already used by another account."
            )

    users_created = 0
    users_skipped = 0
    demo_users: dict[str, User] = {}
    for item in DEMO_USERS:
        existing = existing_by_username.get(item["username"])
        if existing is not None:
            demo_users[item["username"]] = existing
            users_skipped += 1
            continue
        user = User(
            username=item["username"],
            email=item["email"],
            password_hash=hash_password(password),
            role=Role(item["role"]),
            is_active=True,
        )
        db.add(user)
        db.flush()
        write_audit(
            db,
            AuditEvent.USER_REGISTERED,
            user_id=user.id,
            outcome=AuditOutcome.SUCCESS,
            resource_type="user",
            resource_id=str(user.id),
            details={
                "username": user.username,
                "role": user.role.value,
                "provisioned_by": "demo_seed",
            },
        )
        demo_users[user.username] = user
        users_created += 1

    owner_ids = [user.id for user in demo_users.values()]
    existing_records = {
        (owner_id, title)
        for owner_id, title in db.execute(
            select(Record.owner_id, Record.title).where(Record.owner_id.in_(owner_ids))
        ).all()
    }
    records_created = 0
    records_skipped = 0
    for item in DEMO_RECORDS:
        owner = demo_users[item["owner"]]
        key = (owner.id, item["title"])
        if key in existing_records:
            records_skipped += 1
            continue
        db.add(
            Record(
                owner_id=owner.id,
                title=item["title"],
                content=item["content"],
                category=item["category"],
            )
        )
        records_created += 1
    db.flush()

    demo_titles = [item["title"] for item in DEMO_KNOWLEDGE_ARTICLES]
    existing_titles = set(
        db.execute(select(KnowledgeArticle.title).where(KnowledgeArticle.title.in_(demo_titles)))
        .scalars()
        .all()
    )
    knowledge_created = 0
    knowledge_skipped = 0
    for item in DEMO_KNOWLEDGE_ARTICLES:
        if item["title"] in existing_titles:
            knowledge_skipped += 1
            continue
        db.add(
            KnowledgeArticle(
                title=item["title"],
                content=item["content"],
                category=item["category"],
            )
        )
        knowledge_created += 1
    db.flush()

    return DemoSeedResult(
        users_created=users_created,
        records_created=records_created,
        knowledge_created=knowledge_created,
        users_skipped=users_skipped,
        records_skipped=records_skipped,
        knowledge_skipped=knowledge_skipped,
    )
