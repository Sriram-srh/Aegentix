"""Integration tests for authentication, sessions, CSRF and rate limiting."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.core.runtime import Runtime
from app.core.security import create_access_token
from tests.helpers import API, DEFAULT_PASSWORD, ORIGIN, audit_events, bearer_headers, login_cookie


def register(
    client: TestClient, username: str = "alice", email: str | None = None, password: str = DEFAULT_PASSWORD
):
    return client.post(
        f"{API}/auth/register",
        json={
            "username": username,
            "email": email or f"{username}@example.com",
            "password": password,
        },
    )


class TestRegistration:
    def test_register_creates_active_viewer_and_never_returns_secrets(
        self, client: TestClient, runtime: Runtime
    ) -> None:
        response = register(client, "Alice", "Alice@Example.COM")
        assert response.status_code == 201, response.text
        body = response.json()
        assert body["username"] == "alice"
        assert body["email"] == "alice@example.com"
        assert body["role"] == "VIEWER"
        assert body["is_active"] is True
        assert "password" not in body
        assert "hash" not in response.text.lower()
        assert DEFAULT_PASSWORD not in response.text

        events = audit_events(runtime)
        assert any(
            e["event_type"] == "user_registered" and e["resource_id"] == str(body["id"]) for e in events
        )
        assert all(DEFAULT_PASSWORD not in str(e) for e in events)

    def test_register_rejects_role_injection(self, client: TestClient) -> None:
        response = client.post(
            f"{API}/auth/register",
            json={
                "username": "mallory",
                "email": "mallory@example.com",
                "password": DEFAULT_PASSWORD,
                "role": "ADMIN",
                "is_active": True,
            },
        )
        assert response.status_code == 422
        assert response.json()["error"]["code"] == "VALIDATION_ERROR"

    def test_register_duplicate_username_or_email_conflicts(self, client: TestClient) -> None:
        assert register(client, "alice", "alice@example.com").status_code == 201
        same_username = register(client, "ALICE", "other@example.com")
        assert same_username.status_code == 409
        assert same_username.json()["error"]["code"] == "ACCOUNT_EXISTS"
        same_email = register(client, "alice2", "ALICE@example.com")
        assert same_email.status_code == 409
        assert same_email.json()["error"]["code"] == "ACCOUNT_EXISTS"

    @pytest.mark.parametrize(
        ("username", "password"),
        [
            ("ab", DEFAULT_PASSWORD),
            ("bad name", DEFAULT_PASSWORD),
            ("bad/name", DEFAULT_PASSWORD),
            ("alice", "weak-pw-9"),
            ("alice", "x" * 129),
            ("alice", " padded-password-123 "),
        ],
    )
    def test_register_validation_does_not_echo_password(
        self, client: TestClient, username: str, password: str
    ) -> None:
        response = register(client, username, password=password)
        assert response.status_code == 422
        if password.strip():
            assert password.strip() not in response.text

    def test_register_rejects_invalid_email(self, client: TestClient) -> None:
        response = register(client, "alice", email="not-an-email")
        assert response.status_code == 422


class TestLoginAndSessions:
    def test_login_by_username_and_email(self, client: TestClient, user_factory) -> None:
        user_factory("alice", password=DEFAULT_PASSWORD)
        first = login_cookie(client, "alice")
        assert first.user["username"] == "alice"
        assert len(first.csrf_token) >= 32
        assert client.cookies.get("aegentix_access_token")
        cookie_header = first  # cookies should be HttpOnly for access token
        set_cookie_headers = []
        response = client.post(
            f"{API}/auth/login", json={"username": "alice@example.com", "password": DEFAULT_PASSWORD}
        )
        assert response.status_code == 200, response.text
        set_cookie_headers = response.headers.get_list("set-cookie")
        access_cookie = next(h for h in set_cookie_headers if h.startswith("aegentix_access_token="))
        csrf_cookie = next(h for h in set_cookie_headers if h.startswith("aegentix_csrf_token="))
        assert "HttpOnly" in access_cookie
        assert "HttpOnly" not in csrf_cookie
        assert "SameSite=lax" in access_cookie or "samesite=lax" in access_cookie.lower()
        assert cookie_header is not None

    def test_login_failure_is_generic_and_audited(
        self, client: TestClient, runtime: Runtime, user_factory
    ) -> None:
        user = user_factory("alice")
        wrong_password = client.post(
            f"{API}/auth/login", json={"username": "alice", "password": "definitely-wrong-password"}
        )
        unknown_user = client.post(
            f"{API}/auth/login", json={"username": "nobody", "password": "definitely-wrong-password"}
        )
        assert wrong_password.status_code == 401
        assert unknown_user.status_code == 401
        assert wrong_password.json()["error"]["code"] == "INVALID_CREDENTIALS"
        assert wrong_password.json()["error"]["message"] == unknown_user.json()["error"]["message"]
        assert "definitely-wrong-password" not in wrong_password.text
        assert "set-cookie" not in wrong_password.headers

        events = [e for e in audit_events(runtime) if e["event_type"] == "user_login_failed"]
        assert len(events) == 2
        assert all("definitely-wrong-password" not in str(e) for e in events)
        assert any(e["user_id"] == user.id for e in events)

    def test_inactive_account_cannot_login(self, client: TestClient, runtime: Runtime, user_factory) -> None:
        user_factory("frozen", is_active=False)
        response = client.post(f"{API}/auth/login", json={"username": "frozen", "password": DEFAULT_PASSWORD})
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "INVALID_CREDENTIALS"
        events = [e for e in audit_events(runtime) if e["event_type"] == "user_login_failed"]
        assert events and events[0]["event_details"]["reason"] == "inactive_account"

    def test_me_with_cookie_and_bearer(self, client: TestClient, runtime: Runtime, user_factory) -> None:
        user = user_factory("alice")
        assert client.get(f"{API}/auth/me").status_code == 401

        session = login_cookie(client, "alice")
        me = client.get(f"{API}/auth/me")
        assert me.status_code == 200
        body = me.json()
        assert body["user"]["id"] == user.id
        assert body["auth_method"] == "cookie"
        assert body["csrf_token"] == session.csrf_token

        # Bearer token authentication (API clients/tests): no CSRF token is handed back.
        bearer_client = TestClient(client.app, base_url="http://testserver")
        response = bearer_client.get(f"{API}/auth/me", headers=bearer_headers(runtime.settings, user.id))
        assert response.status_code == 200
        assert response.json()["auth_method"] == "bearer"
        assert response.json()["csrf_token"] is None
        bearer_client.close()

    def test_invalid_and_expired_tokens(self, client: TestClient, runtime: Runtime, user_factory) -> None:
        user = user_factory("alice")
        bad = client.get(f"{API}/auth/me", headers={"Authorization": "Bearer not.a.jwt"})
        assert bad.status_code == 401
        assert bad.json()["error"]["code"] == "INVALID_TOKEN"

        from datetime import timedelta

        from app.core.time import utcnow

        expired, _ = create_access_token(user.id, runtime.settings, now=utcnow() - timedelta(hours=3))
        response = client.get(f"{API}/auth/me", headers={"Authorization": f"Bearer {expired}"})
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "TOKEN_EXPIRED"

        malformed_header = client.get(f"{API}/auth/me", headers={"Authorization": "Basic abc"})
        assert malformed_header.status_code == 401
        assert malformed_header.json()["error"]["code"] == "INVALID_TOKEN"

    def test_deactivated_user_token_is_rejected(
        self, client: TestClient, runtime: Runtime, user_factory
    ) -> None:
        user = user_factory("alice", is_active=False)
        response = client.get(f"{API}/auth/me", headers=bearer_headers(runtime.settings, user.id))
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "ACCOUNT_DISABLED"

    def test_logout_clears_cookies_and_requires_csrf(
        self, client: TestClient, runtime: Runtime, user_factory
    ) -> None:
        user = user_factory("alice")
        session = login_cookie(client, "alice")

        missing_csrf = client.post(f"{API}/auth/logout")
        assert missing_csrf.status_code == 403
        assert missing_csrf.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"
        assert client.get(f"{API}/auth/me").status_code == 200  # still signed in

        response = client.post(f"{API}/auth/logout", headers=session.headers)
        assert response.status_code == 200
        assert response.json()["message"] == "Signed out."
        assert client.get(f"{API}/auth/me").status_code == 401
        events = [e for e in audit_events(runtime) if e["event_type"] == "user_logout"]
        assert len(events) == 1 and events[0]["user_id"] == user.id

    def test_security_headers_on_auth_responses(self, client: TestClient) -> None:
        response = client.post(f"{API}/auth/login", json={"username": "nobody", "password": "wrong-password"})
        assert response.headers["X-Content-Type-Options"] == "nosniff"
        assert response.headers["X-Frame-Options"] == "DENY"
        assert response.headers["Referrer-Policy"] == "no-referrer"
        assert response.headers["Cache-Control"] == "no-store"


class TestCsrfProtection:
    def test_cookie_mutations_require_origin_and_token(
        self, client: TestClient, runtime: Runtime, user_factory
    ) -> None:
        user_factory("alice")
        session = login_cookie(client, "alice")
        payload = {"message": "hello"}

        no_origin = client.post(
            f"{API}/agent/chat", json=payload, headers={"X-CSRF-Token": session.csrf_token}
        )
        bad_origin = client.post(
            f"{API}/agent/chat",
            json=payload,
            headers={"Origin": "https://evil.example", "X-CSRF-Token": session.csrf_token},
        )
        no_token = client.post(f"{API}/agent/chat", json=payload, headers={"Origin": ORIGIN})
        wrong_token = client.post(
            f"{API}/agent/chat",
            json=payload,
            headers={"Origin": ORIGIN, "X-CSRF-Token": session.csrf_token + "x"},
        )
        for response in (no_origin, bad_origin, no_token, wrong_token):
            assert response.status_code == 403
            assert response.json()["error"]["code"] == "CSRF_VALIDATION_FAILED"

        audit = [e for e in audit_events(runtime) if e["event_type"] == "csrf_validation_failed"]
        assert len(audit) == 4
        reasons = {e["event_details"]["reason"] for e in audit}
        assert reasons == {"missing_origin", "origin_not_allowed", "csrf_token_mismatch"}

    def test_bearer_requests_do_not_require_csrf(
        self, client: TestClient, runtime: Runtime, user_factory
    ) -> None:
        user_factory("alice")
        session = login_cookie(client, "alice")
        # Cookie present in the jar but Bearer header takes precedence and exempts CSRF.
        from app.core.security import create_access_token

        token, _ = create_access_token(session.user["id"], runtime.settings)
        response = client.post(
            f"{API}/agent/chat",
            json={"message": "hello"},
            headers={"Authorization": f"Bearer {token}"},
        )
        # Not a CSRF failure; the fake LLM has no scripted decision so the execution fails closed.
        assert response.status_code == 200
        assert response.json()["status"] == "FAILED"
        assert response.json()["error_code"] == "LLM_UNAVAILABLE"

    def test_reads_do_not_require_csrf(self, client: TestClient, user_factory) -> None:
        user_factory("alice")
        login_cookie(client, "alice")
        assert client.get(f"{API}/auth/me").status_code == 200
        assert client.get(f"{API}/tools").status_code == 200


class TestRateLimiting:
    def test_auth_rate_limit_returns_429_with_retry_after(
        self, client: TestClient, runtime: Runtime, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(runtime.settings, "rate_limit_auth_per_minute", 2)
        runtime.rate_limiter.reset()
        first = client.post(f"{API}/auth/login", json={"username": "nobody1", "password": "wrong-password"})
        second = client.post(f"{API}/auth/login", json={"username": "nobody2", "password": "wrong-password"})
        third = client.post(f"{API}/auth/login", json={"username": "nobody3", "password": "wrong-password"})
        assert first.status_code == 401
        assert second.status_code == 401
        assert third.status_code == 429
        assert third.json()["error"]["code"] == "RATE_LIMITED"
        assert int(third.headers["Retry-After"]) >= 1
