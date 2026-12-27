"""Integration tests for end-to-end Password Management across ADMIN, OPERATOR, and VIEWER."""

from __future__ import annotations

import json
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.audit.events import AuditEvent
from app.core.time import utcnow
from app.models.audit import AuditLog
from app.models.enums import PasswordResetStatus, Role
from app.models.password_reset import PasswordResetRequest
from tests.helpers import DEFAULT_PASSWORD, ORIGIN, login_cookie


def _login_bearer(client, settings, username: str, password: str) -> tuple[str, dict[str, str]]:
    login_cookie(client, username, password)
    token = client.cookies.get(settings.cookie_name)
    assert token is not None
    client.cookies.clear()
    return token, {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize("role", [Role.ADMIN, Role.OPERATOR, Role.VIEWER])
def test_all_roles_can_change_own_password_and_invalidate_old_sessions(
    client, db, user_factory, test_settings, role: Role
) -> None:
    user = user_factory(username=f"pw_{role.value.lower()}", role=role)
    _, old_headers = _login_bearer(client, test_settings, user.username, DEFAULT_PASSWORD)

    # Wrong current password fails and is audited.
    bad = client.post(
        "/api/v1/auth/change-password",
        json={
            "current_password": "WrongPassword@999",
            "new_password": "NewPassword@2026!",
        },
        headers=old_headers,
    )
    assert bad.status_code == 401

    # Valid password change succeeds.
    new_pw = "NewPassword@2026!"
    ok = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": DEFAULT_PASSWORD, "new_password": new_pw},
        headers=old_headers,
    )
    assert ok.status_code == 200

    # Existing JWT is immediately invalidated.
    me_old = client.get("/api/v1/auth/me", headers=old_headers)
    assert me_old.status_code == 401

    # Old password no longer logs in; new password succeeds.
    old_login = client.post(
        "/api/v1/auth/login",
        json={"username": user.username, "password": DEFAULT_PASSWORD},
        headers={"Origin": ORIGIN},
    )
    assert old_login.status_code == 401

    _, new_headers = _login_bearer(client, test_settings, user.username, new_pw)
    me_new = client.get("/api/v1/auth/me", headers=new_headers)
    assert me_new.status_code == 200
    assert me_new.json()["user"]["username"] == user.username

    # Audit log recorded change without leaking passwords.
    events = db.execute(
        select(AuditLog).where(
            AuditLog.user_id == user.id,
            AuditLog.event_type.in_(
                [AuditEvent.PASSWORD_CHANGED.value, AuditEvent.PASSWORD_CHANGE_FAILED.value]
            ),
        )
    ).scalars().all()
    assert len(events) == 2
    serialized = json.dumps([e.event_details for e in events])
    assert DEFAULT_PASSWORD not in serialized
    assert new_pw not in serialized


def test_forgot_password_admin_approval_single_use_and_session_invalidation(
    client, db, user_factory, test_settings
) -> None:
    admin = user_factory(username="pw_admin", role=Role.ADMIN)
    operator = user_factory(username="pw_operator", role=Role.OPERATOR)
    viewer = user_factory(username="pw_viewer", role=Role.VIEWER)

    # Operator logs in before reset (existing session).
    _, op_old_headers = _login_bearer(client, test_settings, operator.username, DEFAULT_PASSWORD)

    # Operator submits forgot-password request.
    req_resp = client.post(
        "/api/v1/auth/forgot-password",
        json={"identifier": operator.username, "reason": "Locked out"},
    )
    assert req_resp.status_code == 200

    # Duplicate request is blocked silently (same generic response, only 1 DB row).
    dup_resp = client.post(
        "/api/v1/auth/forgot-password",
        json={"identifier": operator.email},
    )
    assert dup_resp.status_code == 200
    rows = db.execute(
        select(PasswordResetRequest).where(PasswordResetRequest.user_id == operator.id)
    ).scalars().all()
    assert len(rows) == 1

    # Non-admins cannot list or approve password reset requests.
    _, vw_headers = _login_bearer(client, test_settings, viewer.username, DEFAULT_PASSWORD)
    assert (
        client.get(
            "/api/v1/password-resets",
            headers=vw_headers,
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/password-resets/{rows[0].id}/approve",
            headers=op_old_headers,
        ).status_code
        == 403
    )

    # Admin sees in-app notification.
    _, admin_headers = _login_bearer(client, test_settings, admin.username, DEFAULT_PASSWORD)
    notif_resp = client.get("/api/v1/notifications", headers=admin_headers)
    assert notif_resp.status_code == 200
    notif_data = notif_resp.json()
    assert notif_data["unread_count"] >= 1
    assert any(operator.username in item["message"] for item in notif_data["items"])

    # Admin approves request and gets single-use reset token.
    approve_resp = client.post(
        f"/api/v1/password-resets/{rows[0].id}/approve",
        headers=admin_headers,
    )
    assert approve_resp.status_code == 200
    reset_token = approve_resp.json()["reset_token"]
    assert len(reset_token) >= 16

    # User sets new password via reset token.
    new_pw = "ResetOperator@2026!"
    reset_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": new_pw},
    )
    assert reset_resp.status_code == 200

    # Single-use: reusing the token fails.
    reuse_resp = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": "AnotherPassword@2026!"},
    )
    assert reuse_resp.status_code == 401

    # Old JWT for operator is invalidated.
    assert client.get("/api/v1/auth/me", headers=op_old_headers).status_code == 401

    # New password logs in.
    _, op_new_headers = _login_bearer(client, test_settings, operator.username, new_pw)
    assert (
        client.get(
            "/api/v1/auth/me",
            headers=op_new_headers,
        ).status_code
        == 200
    )

    # Audit log contains no raw reset token or password.
    all_audits = db.execute(select(AuditLog)).scalars().all()
    serialized = json.dumps([a.event_details for a in all_audits])
    assert reset_token not in serialized
    assert new_pw not in serialized


def test_admin_rejection_notifies_user_and_keeps_password_unchanged(
    client, db, user_factory, test_settings
) -> None:
    admin = user_factory(username="rej_admin", role=Role.ADMIN)
    viewer = user_factory(username="rej_viewer", role=Role.VIEWER)

    client.post(
        "/api/v1/auth/forgot-password",
        json={"identifier": viewer.username},
    )
    req_row = db.execute(
        select(PasswordResetRequest).where(PasswordResetRequest.user_id == viewer.id)
    ).scalar_one()

    _, admin_headers = _login_bearer(client, test_settings, admin.username, DEFAULT_PASSWORD)
    rej = client.post(
        f"/api/v1/password-resets/{req_row.id}/reject",
        json={"note": "Could not verify identity."},
        headers=admin_headers,
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == PasswordResetStatus.REJECTED.value

    # Viewer still signs in with original password and sees rejection notification.
    _, vw_headers = _login_bearer(client, test_settings, viewer.username, DEFAULT_PASSWORD)
    notif = client.get(
        "/api/v1/notifications",
        headers=vw_headers,
    )
    assert notif.status_code == 200
    assert any(item["type"] == "password_reset_rejected" for item in notif.json()["items"])


def test_expired_reset_token_is_rejected(client, db, user_factory, test_settings) -> None:
    admin = user_factory(username="exp_admin", role=Role.ADMIN)
    viewer = user_factory(username="exp_viewer", role=Role.VIEWER)

    client.post("/api/v1/auth/forgot-password", json={"identifier": viewer.username})
    req_row = db.execute(
        select(PasswordResetRequest).where(PasswordResetRequest.user_id == viewer.id)
    ).scalar_one()

    _, admin_headers = _login_bearer(client, test_settings, admin.username, DEFAULT_PASSWORD)
    approve_resp = client.post(
        f"/api/v1/password-resets/{req_row.id}/approve",
        headers=admin_headers,
    )
    reset_token = approve_resp.json()["reset_token"]

    # Force expiry in DB.
    db_row = db.get(PasswordResetRequest, req_row.id)
    assert db_row is not None
    db_row.token_expires_at = utcnow() - timedelta(minutes=5)
    db.commit()

    res = client.post(
        "/api/v1/auth/reset-password",
        json={"token": reset_token, "new_password": "ValidNewPassword@2026!"},
    )
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "RESET_TOKEN_EXPIRED"
