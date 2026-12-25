"""End-to-end smoke test: auth, cookie session, CSRF, agent tool loop and audit."""

from __future__ import annotations

from fastapi.testclient import TestClient

from tests.fakes import FakeLLMProvider, final, tool_call
from tests.helpers import API, DEFAULT_PASSWORD, login_cookie


def test_register_login_and_knowledge_search(client: TestClient, fake_llm: FakeLLMProvider) -> None:
    register = client.post(
        f"{API}/auth/register",
        json={
            "username": "alice",
            "email": "alice@example.com",
            "password": DEFAULT_PASSWORD,
        },
    )
    assert register.status_code == 201, register.text
    assert register.json()["role"] == "VIEWER"
    assert "password" not in register.text.lower()

    session = login_cookie(client, "alice")
    assert session.user["role"] == "VIEWER"
    assert client.cookies.get("aegentix_access_token")
    assert client.cookies.get("aegentix_csrf_token") == session.csrf_token

    fake_llm.enqueue(
        tool_call("search_knowledge", {"query": "approval"}),
        final("Approval is required before high-risk actions execute."),
    )
    chat = client.post(
        f"{API}/agent/chat",
        json={"message": "How does human approval work?"},
        headers=session.headers,
    )
    assert chat.status_code == 200, chat.text
    body = chat.json()
    assert body["status"] == "COMPLETED", body
    assert "Approval" in body["response"]
    assert body["execution_id"] > 0
    assert body["session_id"] > 0
    assert fake_llm.pending == 0
    # Two LLM calls: propose the tool, then produce the final answer.
    assert len(fake_llm.calls) == 2

    detail = client.get(f"{API}/agent/executions/{body['execution_id']}")
    assert detail.status_code == 200, detail.text
    detail_body = detail.json()
    assert detail_body["execution_status"] == "COMPLETED"
    assert len(detail_body["tool_executions"]) == 1
    tool_row = detail_body["tool_executions"][0]
    assert tool_row["tool_name"] == "search_knowledge"
    assert tool_row["status"] == "EXECUTED"
    assert tool_row["result"]["count"] >= 1
