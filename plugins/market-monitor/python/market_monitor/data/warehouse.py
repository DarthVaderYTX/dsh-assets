"""Canonical market/reference warehouse backed by JSONL files.

This module is the stable import surface for :class:`DataWarehouse`; the
implementation lives in :mod:`market_monitor.data.jsonl_warehouse`. Market bars
are stored at ``market/<CODE>/<YYYY-MM-DD>/`` as ``points.jsonl`` (daily) and
``realtime.jsonl`` (intraday and quote snapshots). There is no SQLite
dependency.
"""

from __future__ import annotations

from .jsonl_warehouse import (
    BAR_INTERVALS,
    SCHEMA_VERSION,
    TABLE_COLUMNS,
    JsonlWarehouse,
)

#: Backwards-compatible name used by the collection layer.
DataWarehouse = JsonlWarehouse

__all__ = [
    "BAR_INTERVALS",
    "DataWarehouse",
    "SCHEMA_VERSION",
    "TABLE_COLUMNS",
]
