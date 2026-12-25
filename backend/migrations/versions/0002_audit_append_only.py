"""audit append-only enforcement

Revision ID: 0002_audit_append_only
Revises: 0001_initial
Create Date: 2026-12-25 12:20:00.000000
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0002_audit_append_only"
down_revision: str | Sequence[str] | None = "0001_initial"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

_POSTGRES_FUNCTION = """
CREATE OR REPLACE FUNCTION aegentix_audit_logs_append_only()
RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION 'audit_logs is append-only; % is not permitted', TG_OP
        USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
"""

_POSTGRES_TRIGGERS = (
    "DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON audit_logs",
    "CREATE TRIGGER audit_logs_no_update_delete "
    "BEFORE UPDATE OR DELETE ON audit_logs "
    "FOR EACH ROW EXECUTE FUNCTION aegentix_audit_logs_append_only()",
    "DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs",
    "CREATE TRIGGER audit_logs_no_truncate "
    "BEFORE TRUNCATE ON audit_logs "
    "FOR EACH STATEMENT EXECUTE FUNCTION aegentix_audit_logs_append_only()",
)

_SQLITE_TRIGGERS = (
    "CREATE TRIGGER IF NOT EXISTS audit_logs_no_update "
    "BEFORE UPDATE ON audit_logs BEGIN "
    "SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
    "CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete "
    "BEFORE DELETE ON audit_logs BEGIN "
    "SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
)


def _grant_app_role_audit_only(bind: sa.Connection) -> None:
    """When the least-privilege application role exists, restrict audit_logs to SELECT/INSERT.

    The trigger above enforces append-only even for the owner account; this adds
    defense in depth for deployments that connect as the dedicated app role.
    """
    exists = bind.execute(
        sa.text("SELECT 1 FROM pg_roles WHERE rolname = 'aegentix_app'")
    ).scalar_one_or_none()
    if exists:
        bind.execute(sa.text("REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM aegentix_app"))
        bind.execute(sa.text("GRANT SELECT, INSERT ON audit_logs TO aegentix_app"))


def upgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name
    if dialect == "postgresql":
        bind.execute(sa.text(_POSTGRES_FUNCTION))
        for statement in _POSTGRES_TRIGGERS:
            bind.execute(sa.text(statement))
        _grant_app_role_audit_only(bind)
    elif dialect == "sqlite":
        for statement in _SQLITE_TRIGGERS:
            bind.execute(sa.text(statement))


def downgrade() -> None:
    bind = op.get_bind()
    dialect = bind.dialect.name
    if dialect == "postgresql":
        bind.execute(sa.text("DROP TRIGGER IF EXISTS audit_logs_no_truncate ON audit_logs"))
        bind.execute(sa.text("DROP TRIGGER IF EXISTS audit_logs_no_update_delete ON audit_logs"))
        bind.execute(sa.text("DROP FUNCTION IF EXISTS aegentix_audit_logs_append_only()"))
    elif dialect == "sqlite":
        bind.execute(sa.text("DROP TRIGGER IF EXISTS audit_logs_no_delete"))
        bind.execute(sa.text("DROP TRIGGER IF EXISTS audit_logs_no_update"))
