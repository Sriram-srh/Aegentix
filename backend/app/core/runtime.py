"""Process-wide runtime container (settings, DB, checkpointer, graph, services)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field

from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.agents.checkpointer import CheckpointerHandle, create_checkpointer
from app.agents.graph import AgentGraphRunner
from app.agents.provider import LLMProvider, build_llm_provider
from app.core.config import Settings
from app.core.database import create_db_engine, create_session_factory
from app.core.rate_limit import InMemoryRateLimiter
from app.tools.executor import ToolExecutor

logger = logging.getLogger("aegentix.runtime")


@dataclass
class Runtime:
    settings: Settings
    engine: Engine
    session_factory: sessionmaker[Session]
    rate_limiter: InMemoryRateLimiter
    llm_provider: LLMProvider
    tool_executor: ToolExecutor
    checkpointer_handle: CheckpointerHandle
    checkpointer: object
    agent_runner: AgentGraphRunner = field(init=False)

    def __post_init__(self) -> None:
        self.agent_runner = AgentGraphRunner(self)

    @classmethod
    def create(
        cls,
        settings: Settings,
        *,
        llm_provider: LLMProvider | None = None,
        checkpointer_handle: CheckpointerHandle | None = None,
    ) -> Runtime:
        engine = create_db_engine(settings)
        session_factory = create_session_factory(engine)
        handle = checkpointer_handle or create_checkpointer(settings)
        provider = llm_provider or build_llm_provider(settings)
        return cls(
            settings=settings,
            engine=engine,
            session_factory=session_factory,
            rate_limiter=InMemoryRateLimiter(),
            llm_provider=provider,
            tool_executor=ToolExecutor(settings),
            checkpointer_handle=handle,
            checkpointer=handle.saver,
        )

    def close(self) -> None:
        try:
            self.checkpointer_handle.close()
        finally:
            self.engine.dispose()
