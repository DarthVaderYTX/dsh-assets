"""Application-state store backed by JSONL files.

This module is the stable import surface for :class:`Store`; the implementation
lives in :mod:`market_monitor.jsonl_store`. All durable state is UTF-8 JSONL;
there is no SQLite dependency.
"""

from __future__ import annotations

from .jsonl_store import (
    DEFAULT_SETTINGS,
    SCHEMA_VERSION,
    JsonlStore,
    iso_to_epoch,
    new_id,
    utc_now_iso,
)

#: Backwards-compatible name used throughout the service.
Store = JsonlStore

__all__ = [
    "DEFAULT_SETTINGS",
    "SCHEMA_VERSION",
    "Store",
    "iso_to_epoch",
    "new_id",
    "utc_now_iso",
]
