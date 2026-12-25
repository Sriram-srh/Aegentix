"""Command-line utilities for AEGENTIX operations.

Usage:
    python -m app.cli seed
    python -m app.cli create-admin --username admin --email admin@example.com
    python -m app.cli expire-approvals
"""

from __future__ import annotations

import argparse
import getpass
import sys
from collections.abc import Sequence

from sqlalchemy import or_, select

from app.audit.events import AuditEvent
from app.audit.writer import write_audit
from app.core.config import Settings, get_settings
from app.core.database import create_db_engine, create_session_factory, session_scope
from app.core.security import hash_password
from app.db.seed import seed_all
from app.models.enums import AuditOutcome, Role
from app.models.user import User
from app.schemas.auth import RegisterRequest
from app.services.approval_service import expire_stale_approvals


def _read_password(args: argparse.Namespace) -> str:
    if getattr(args, "password_stdin", False):
        return sys.stdin.readline().rstrip("\r\n")
    if getattr(args, "password", None):
        return str(args.password)
    first = getpass.getpass("Admin password: ")
    second = getpass.getpass("Confirm password: ")
    if first != second:
        raise SystemExit("Passwords did not match.")
    return first


def _create_admin(settings: Settings, args: argparse.Namespace) -> int:
    try:
        validated = RegisterRequest(
            username=args.username,
            email=args.email,
            password=_read_password(args),
        )
    except Exception as exc:  # pydantic ValidationError: never print the password value
        print(f"Invalid administrator details: {type(exc).__name__}", file=sys.stderr)
        return 2

    engine = create_db_engine(settings)
    factory = create_session_factory(engine)
    try:
        with session_scope(factory) as db:
            existing = (
                db.execute(
                    select(User).where(
                        or_(User.username == validated.username, User.email == str(validated.email).lower())
                    )
                )
                .scalars()
                .first()
            )
            if existing is not None:
                print(
                    "A user with that username or email already exists. Use the Users page to change roles.",
                    file=sys.stderr,
                )
                return 1
            user = User(
                username=validated.username,
                email=str(validated.email).lower(),
                password_hash=hash_password(validated.password),
                role=Role.ADMIN,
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
                details={"username": user.username, "role": "ADMIN", "provisioned_by": "cli"},
            )
            print(f"Created ADMIN user '{user.username}' (id={user.id}).")
            return 0
    finally:
        engine.dispose()


def _seed(settings: Settings) -> int:
    engine = create_db_engine(settings)
    factory = create_session_factory(engine)
    try:
        seed_all(factory)
        print("Seeded tool registry and knowledge articles.")
        return 0
    finally:
        engine.dispose()


def _expire(settings: Settings) -> int:
    engine = create_db_engine(settings)
    factory = create_session_factory(engine)
    try:
        with session_scope(factory) as db:
            count = expire_stale_approvals(db)
        print(f"Expired {count} overdue approval request(s).")
        return 0
    finally:
        engine.dispose()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="AEGENTIX operations CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("seed", help="Seed the tool registry and shared knowledge articles")

    admin = sub.add_parser("create-admin", help="Provision an ADMIN user (no public admin signup)")
    admin.add_argument("--username", required=True)
    admin.add_argument("--email", required=True)
    admin.add_argument("--password", help="Optional non-interactive password (prefer the prompt)")
    admin.add_argument(
        "--password-stdin",
        action="store_true",
        help="Read the password from the first line of standard input",
    )

    sub.add_parser("expire-approvals", help="Expire overdue approval requests and audit them")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    settings = get_settings()
    if args.command == "create-admin":
        return _create_admin(settings, args)
    if args.command == "seed":
        return _seed(settings)
    if args.command == "expire-approvals":
        return _expire(settings)
    parser.print_help()
    return 2


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
