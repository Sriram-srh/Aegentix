"""Shared query helpers for the built-in tools."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import ColumnElement, and_, or_

from app.models.record import Record


def escape_like(value: str) -> str:
    """Escape LIKE wildcards so user input is always matched literally."""
    return value.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def text_search_clause(query: str, columns: list[Any], max_terms: int = 6) -> ColumnElement[bool]:
    """Build a literal, parameterized substring search over the given columns.

    Every whitespace-separated term must match at least one column. Terms are
    bounded to avoid pathological queries, and all values are bound parameters.
    """
    terms = [term for term in query.strip().split() if term][:max_terms]
    if not terms:
        return columns[0].ilike("%")  # type: ignore[no-any-return]
    term_clauses = []
    for term in terms:
        pattern = f"%{escape_like(term)}%"
        term_clauses.append(or_(*(column.ilike(pattern, escape="\\") for column in columns)))
    return and_(*term_clauses)


def iso(value: datetime | None) -> str | None:
    return value.isoformat() if value is not None else None


def record_summary(record: Record) -> dict[str, Any]:
    return {
        "id": record.id,
        "title": record.title,
        "category": record.category,
        "created_at": iso(record.created_at),
        "updated_at": iso(record.updated_at),
    }


def record_detail(record: Record) -> dict[str, Any]:
    return {
        "id": record.id,
        "title": record.title,
        "content": record.content,
        "category": record.category,
        "created_at": iso(record.created_at),
        "updated_at": iso(record.updated_at),
    }
