"""JSONL-backed warehouse compatible with :class:`~.warehouse.DataWarehouse`.

This module is the file-backed replacement for the SQLite warehouse. It keeps
the same public API, row shapes and semantics while persisting every fact as
UTF-8 JSON Lines and delegating market series to the shared
:mod:`~market_monitor.market_repository` layout::

    <data-root>/state/warehouse/<table>.jsonl   reference/state tables
    <data-root>/market/<CODE>/<YYYY-MM-DD>/points.jsonl     daily bars
    <data-root>/market/<CODE>/<YYYY-MM-DD>/realtime.jsonl   intraday bars/quotes

Non-market tables use :class:`~market_monitor.jsonl_io.JsonlTable`, which
appends updates and tombstones so it can keep a compact in-memory index without
rewriting whole files. Market bars and latest quotes are written through the
shared repository so the analysis cache and the collection layer see one copy
of the data.

The module never imports :mod:`sqlite3`; the schema constants below mirror the
SQLite warehouse during the storage migration and are intentionally local.
"""

from __future__ import annotations

import json
import logging
import os
import re
import threading
import time
from collections.abc import Iterable, Mapping, Sequence
from pathlib import Path
from typing import Any, Callable

from ..jsonl_io import (
    JsonlTable,
    append_many_jsonl,
    delete_file,
    market_code_dir,
    read_jsonl,
    realtime_path,
    safe_code,
    state_path,
    write_jsonl_atomic,
)
from ..market_repository import JsonlMarketRepository, market_repository
from .models import IngestResult, SourceSpec, to_iso, utc_now_iso

LOGGER = logging.getLogger("market_monitor.data.jsonl_warehouse")

#: Warehouse schema version recorded by :meth:`JsonlWarehouse.schema_version`.
SCHEMA_VERSION = 2

#: Intervals the collectors write; used for aggregate coverage queries.
BAR_INTERVALS: tuple[str, ...] = ("1d", "5m", "30m")

#: Columns accepted for each reference table. Rows are filtered to these keys so
#: a collector cannot break a write by adding an unknown field. This mirrors
#: ``warehouse.TABLE_COLUMNS`` while the SQLite implementation is retired.
TABLE_COLUMNS: dict[str, tuple[str, ...]] = {
    "ref_exchange": (
        "mic", "code", "name", "country", "city", "timezone", "currency",
        "calendar", "website", "source_id", "observed_at", "updated_at",
    ),
    "ref_instrument": (
        "instrument_id", "symbol", "mic", "name", "short_name", "type",
        "currency", "country", "sector", "industry", "listing_status", "isin",
        "provider_symbol", "source_id", "valid_from", "valid_to",
        "first_seen_at", "updated_at",
    ),
    "ref_index": (
        "index_id", "code", "name", "region", "currency", "type", "venue",
        "provider_symbol", "constituents_count", "source_id", "valid_from",
        "valid_to", "updated_at",
    ),
    "ref_index_constituent": (
        "index_id", "instrument_id", "constituent_symbol", "name",
        "weight_pct", "valid_from", "valid_to", "source_id",
    ),
    "ref_commodity_root": (
        "root_id", "venue", "root", "name", "category", "unit", "currency",
        "provider_symbol", "source_id", "updated_at",
    ),
    "ref_commodity_contract": (
        "contract_id", "root_id", "venue", "root", "contract_month",
        "first_trade_date", "last_trade_date", "provider_symbol", "source_id",
        "updated_at",
    ),
    "ref_alias": (
        "alias", "entity_type", "entity_id", "alias_type", "language",
        "source_id",
    ),
    "market_bar": (
        "series_id", "interval", "ts", "open", "high", "low", "close",
        "volume", "source_id", "observed_at", "ingested_at", "quality",
    ),
    "market_quote_latest": (
        "series_id", "ts", "price", "prev_close", "change_pct", "change_type",
        "volume", "currency", "source_id", "observed_at", "updated_at",
    ),
    "news_source": (
        "source_id", "name", "kind", "language", "country", "homepage",
        "feed_url", "license_note", "enabled", "updated_at",
    ),
}

_SOURCE_COLUMNS: tuple[str, ...] = (
    "source_id", "domain", "kind", "provider", "enabled", "min_interval_s",
    "max_per_hour", "max_per_day", "used_hour", "hour_window", "used_day",
    "budget_date", "next_allowed_at", "consecutive_blocks", "circuit_open_until",
    "etag", "last_modified", "last_run_at", "last_success_at", "last_error",
)

_JOB_COLUMNS: tuple[str, ...] = (
    "job_id", "description", "domain", "interval_s", "enabled", "last_run_at",
    "last_status", "next_due_at", "last_summary",
)

_RUN_COLUMNS: tuple[str, ...] = (
    "run_id", "job_id", "source_id", "started_at", "finished_at", "status",
    "requests", "stored", "updated", "duplicates", "skipped", "error", "details",
)

_RAW_DOCUMENT_COLUMNS: tuple[str, ...] = (
    "doc_id", "source_id", "url", "status", "content_type", "etag",
    "last_modified", "sha256", "body_text", "bytes", "fetched_at",
)

_NEWS_ARTICLE_COLUMNS: tuple[str, ...] = (
    "article_id", "source_id", "url", "canonical_url", "title", "summary",
    "body", "language", "author", "published_at", "updated_at", "fetched_at",
    "topics", "content_hash", "duplicate_of",
)

_NEWS_ENTITY_COLUMNS: tuple[str, ...] = (
    "article_id", "entity_type", "entity_id", "confidence", "method",
)

_INDEX_DEF_COLUMNS: tuple[str, ...] = (
    "index_id", "name", "kind", "description", "markets", "source_ids",
    "refresh_interval_s", "enabled", "revision", "entries", "active", "missing",
    "delisted", "pending_profiles", "last_refresh_at", "next_refresh_at",
    "last_status", "last_summary", "created_at", "updated_at",
)

_INDEX_ENTRY_COLUMNS: tuple[str, ...] = (
    "index_id", "entry_key", "entity_type", "entity_id", "market", "status",
    "revision", "misses", "first_seen_at", "last_seen_at", "valid_from",
    "valid_to", "source_id", "payload", "profile_status", "profile_synced_at",
    "profile_attempts", "profile_error", "updated_at",
)

_INDEX_CHANGE_COLUMNS: tuple[str, ...] = (
    "change_id", "index_id", "entry_key", "entity_id", "market", "change_type",
    "changed_fields", "observed_at", "revision", "source_id",
)

_INDEX_REFRESH_COLUMNS: tuple[str, ...] = (
    "refresh_id", "index_id", "started_at", "finished_at", "status",
    "entries_seen", "added", "updated", "removed", "restored", "delisted",
    "profiles_queued", "requests", "error", "details",
)

_COMPANY_PROFILE_COLUMNS: tuple[str, ...] = (
    "entity_id", "market", "legal_name", "sic", "sic_description",
    "state_of_incorporation", "fiscal_year_end", "website", "address",
    "former_names", "tickers", "exchanges", "source_id", "observed_at",
    "fetched_at",
)

_QUOTE_OBSERVATION_COLUMNS: tuple[str, ...] = (
    "series_id", "ts", "price", "change_pct", "volume", "source_id",
)

#: Logical table -> (JSONL file stem, key fields, extra columns). The key fields
#: define latest-record-wins identity inside :class:`JsonlTable`.
_TABLE_SPECS: dict[str, tuple[str, tuple[str, ...]]] = {
    "ingest_source": ("ingest_source", ("source_id",)),
    "raw_document": ("raw_document", ("source_id", "url")),
    "ingest_job": ("ingest_job", ("job_id",)),
    "ingest_run": ("ingest_run", ("run_id",)),
    "ref_exchange": ("ref_exchange", ("mic",)),
    "ref_instrument": ("ref_instrument", ("instrument_id",)),
    "ref_index": ("ref_index", ("index_id",)),
    "ref_index_constituent": (
        "ref_index_constituent", ("index_id", "instrument_id", "valid_from"),
    ),
    "ref_commodity_root": ("ref_commodity_root", ("root_id",)),
    "ref_commodity_contract": ("ref_commodity_contract", ("contract_id",)),
    "ref_alias": ("ref_alias", ("alias", "entity_type", "entity_id", "alias_type")),
    "news_source": ("news_source", ("source_id",)),
    "news_article": ("news_article", ("article_id",)),
    "news_entity": ("news_entity", ("article_id", "entity_type", "entity_id")),
    "index_def": ("index_def", ("index_id",)),
    "index_entry": ("index_entry", ("index_id", "entry_key")),
    "index_change": ("index_change", ("change_id",)),
    "index_refresh": ("index_refresh", ("refresh_id",)),
    "company_profile": ("company_profile", ("entity_id",)),
    "market_quote_observation": (
        "market_quote_observation", ("series_id", "ts"),
    ),
}

#: Stable labels used by the Data API for warehouse row counts.
_TABLE_COUNT_LABELS: dict[str, str] = {
    "ref_exchange": "exchanges",
    "ref_instrument": "instruments",
    "ref_index": "indices",
    "ref_index_constituent": "index_constituents",
    "ref_commodity_root": "commodity_roots",
    "ref_commodity_contract": "commodity_contracts",
    "ref_alias": "aliases",
    "news_source": "news_sources",
    "news_article": "news_articles",
    "news_entity": "news_entities",
    "index_def": "indices_defined",
    "index_entry": "index_entries",
    "index_change": "index_changes",
    "index_refresh": "index_refreshes",
    "company_profile": "company_profiles",
    "market_quote_observation": "quote_observations",
}

#: Minimum number of appended rows before a table is compacted in place.
_COMPACT_MIN_APPENDS = 2000


class _SchemaVersion(int):
    """Integer schema version that also supports method-style access.

    ``DataWarehouse`` exposes ``schema_version`` as an attribute, while callers
    migrating to the JSONL store may use ``schema_version()``. Keeping an
    integer subclass satisfies both without duplicating the API.
    """

    def __call__(self) -> int:
        return int(self)


class _MemoryTable:
    """In-memory stand-in for :class:`~market_monitor.jsonl_io.JsonlTable`.

    Used for ``:memory:`` warehouses so no file is ever created, while keeping
    the subset of the table API this module relies on.
    """

    def __init__(self, key_fields: Sequence[str]) -> None:
        self.key_fields = tuple(key_fields)
        self._rows: dict[tuple[Any, ...], dict[str, Any]] = {}

    def _key(self, record: Mapping[str, Any]) -> tuple[Any, ...]:
        return tuple(record.get(field) for field in self.key_fields)

    def get(self, key: Mapping[str, Any] | Sequence[Any]) -> dict[str, Any] | None:
        """Return a copy of one row by key."""
        values = self._values(key)
        row = self._rows.get(values)
        return dict(row) if row is not None else None

    def _values(self, key: Mapping[str, Any] | Sequence[Any]) -> tuple[Any, ...]:
        if isinstance(key, Mapping):
            return tuple(key.get(field) for field in self.key_fields)
        return tuple(key)

    def all(self) -> list[dict[str, Any]]:
        """Return copies of all live rows in insertion order."""
        return [dict(row) for row in self._rows.values()]

    def values(self) -> Iterable[dict[str, Any]]:
        """Iterate live rows without copying them."""
        return self._rows.values()

    def count(self) -> int:
        """Number of live rows."""
        return len(self._rows)

    def put(
        self, record: Mapping[str, Any], *, write: bool = True,
    ) -> dict[str, Any]:
        """Store one record, replacing any row with the same key."""
        row = dict(record)
        self._rows[self._key(row)] = row
        return row

    def put_many(
        self, records: Iterable[Mapping[str, Any]], *, write: bool = True,
    ) -> int:
        """Store several records."""
        count = 0
        for record in records:
            self.put(record, write=write)
            count += 1
        return count

    def delete(
        self, key: Mapping[str, Any] | Sequence[Any], *, write: bool = True,
    ) -> bool:
        """Remove one row, returning whether it existed."""
        return self._rows.pop(self._values(key), None) is not None

    def replace_all(self, records: Iterable[Mapping[str, Any]]) -> int:
        """Replace every row."""
        rows = {self._key(record): dict(record) for record in records}
        self._rows = rows
        return len(rows)

    def compact(self) -> int:
        """No-op maintained for table API compatibility."""
        return len(self._rows)

    def __len__(self) -> int:
        return len(self._rows)


def _row_columns(columns: Sequence[str], values: Mapping[str, Any]) -> dict[str, Any]:
    """Build a row with ``columns`` as its ordered keys."""
    return {column: values.get(column) for column in columns}


def _decode(value: Any, fallback: Any) -> Any:
    """Decode a JSON text column, mirroring ``json.loads(value or fallback)``."""
    if not value:
        return fallback
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return fallback


def _payload_name(value: Any) -> Any:
    """Read ``$.name`` from an index-entry payload text column."""
    payload = _decode(value, {})
    if isinstance(payload, Mapping):
        return payload.get("name")
    return None


def _payload_object(value: Any) -> dict[str, Any]:
    """Decode an index-entry payload, falling back to an empty object."""
    payload = _decode(value, {})
    return dict(payload) if isinstance(payload, Mapping) else {}


def _like_regex(pattern: str) -> re.Pattern[str]:
    """Compile a SQL ``LIKE`` pattern (``%``/``_`` wildcards) to a regex."""
    parts: list[str] = []
    for character in str(pattern):
        if character == "%":
            parts.append(".*")
        elif character == "_":
            parts.append(".")
        else:
            parts.append(re.escape(character))
    return re.compile("".join(parts), re.IGNORECASE | re.DOTALL)


def _like_match(value: Any, pattern: str) -> bool:
    """Case-insensitive SQL ``LIKE`` match for one text value."""
    if value is None:
        return False
    return _like_regex(pattern).fullmatch(str(value)) is not None


def _number_text(value: Any) -> str:
    """Stable text form of a timestamp-like value for comparisons."""
    return "" if value is None else str(value)


class _TableStore:
    """Open warehouse tables lazily on first access.

    Large optional tables (notably ``raw_document``, which can hold full
    fetched news bodies) must not be parsed just to start the API.  The
    warehouse still presents the same mapping interface; each table is opened
    exactly once, on the first access that needs it.
    """

    def __init__(self, warehouse: "JsonlWarehouse") -> None:
        self._warehouse = warehouse
        self._tables: dict[str, JsonlTable | _MemoryTable] = {}
        self._lock = threading.RLock()

    def __getitem__(self, name: str) -> JsonlTable | _MemoryTable:
        with self._lock:
            table = self._tables.get(name)
            if table is None:
                spec = _TABLE_SPECS.get(name)
                if spec is None:
                    raise KeyError(name)
                file_stem, key_fields = spec
                root = self._warehouse._root
                if root is None:
                    table = _MemoryTable(key_fields)
                else:
                    table = JsonlTable(
                        state_path(root, "warehouse", file_stem), key_fields,
                    )
                self._tables[name] = table
            return table

    def __contains__(self, name: object) -> bool:
        return isinstance(name, str) and name in _TABLE_SPECS

    def __iter__(self):
        return iter(_TABLE_SPECS)

    def keys(self):
        return _TABLE_SPECS.keys()

    def loaded(self) -> list[str]:
        """Names of tables opened so far (diagnostics and tests)."""
        with self._lock:
            return sorted(self._tables)

    def is_loaded(self, name: str) -> bool:
        """Whether ``name`` has already been opened."""
        with self._lock:
            return name in self._tables


class JsonlWarehouse:
    """Thread-safe JSONL warehouse with the ``DataWarehouse`` public API.

    ``path`` may be ``None``/``":memory:"`` for a process-local in-memory store,
    the usual ``<data-root>/warehouse.db`` path, or a data-root directory. The
    data root is the file's parent (or the directory itself); state tables live
    under ``<data-root>/state/warehouse`` and market series under
    ``<data-root>/market``.
    """

    def __init__(
        self,
        path: str | Path | None = None,
        now_fn: Callable[[], float] | None = None,
    ) -> None:
        self._now_fn = now_fn or time.time
        self._lock = threading.RLock()
        self._root: Path | None
        if path is None or str(path).strip() in ("", ":memory:"):
            self._root = None
            self.path = ":memory:"
        else:
            candidate = Path(path)
            if candidate.name.lower().endswith(".db"):
                root = candidate.parent
                self.path = str(candidate)
            else:
                root = candidate
                self.path = str(candidate / "warehouse.db")
            root.mkdir(parents=True, exist_ok=True)
            self._root = root
        self._repository: JsonlMarketRepository = market_repository(
            None if self._root is None else self._root,
            memory=self._root is None,
        )
        self._tables = self._open_tables()
        self._appended: dict[str, int] = {}
        self._counters: dict[str, int] = {}
        self._article_urls: dict[str, str] = {}
        self._bar_provenance: dict[tuple[str, str, str], tuple[Any, Any]] = {}
        self._bar_intervals: set[str] = set(BAR_INTERVALS)
        self._bar_count_cache: int | None = None
        self._quote_rows: dict[str, dict[str, Any]] = {}
        self._quote_index_loaded = self._root is None
        self._counts_cache: dict[str, int] = {}
        self._latest_bar_cache: str | None = None
        self._load_counts_cache()
        self._load_article_urls()

    # ------------------------------------------------------------- lifecycle

    @property
    def data_root(self) -> Path | None:
        """Data root holding ``state``/``market``, or ``None`` in memory mode."""
        return self._root

    @property
    def schema_version(self) -> int:
        """Schema version (an int that may also be called like a method)."""
        return _SchemaVersion(SCHEMA_VERSION)

    def close(self) -> None:
        """Release nothing; every write is already durable.

        Kept for API symmetry with :class:`DataWarehouse.close`, and safe to
        call more than once or after the owning manager has stopped.
        """

    def _open_tables(self) -> _TableStore:
        """Return the lazy logical-table store for this data root."""
        return _TableStore(self)

    def _counts_cache_path(self) -> Path | None:
        if self._root is None:
            return None
        return state_path(self._root, "warehouse", "table_counts")

    def _load_counts_cache(self) -> None:
        path = self._counts_cache_path()
        if path is None or not path.is_file():
            return
        rows = read_jsonl(path)
        if not rows:
            return
        record = rows[-1]
        cached = record.get("counts")
        if isinstance(cached, Mapping):
            self._counts_cache = {
                str(key): int(value or 0)
                for key, value in cached.items()
            }
        latest = record.get("latest_bar")
        if isinstance(latest, str):
            self._latest_bar_cache = latest

    def _save_counts_cache(self) -> None:
        path = self._counts_cache_path()
        if path is None:
            return
        write_jsonl_atomic(path, [{
            "counts": dict(self._counts_cache),
            "latest_bar": self._latest_bar_cache or "",
        }], durable=False)

    def _update_count_cache(self, table_name: str) -> None:
        """Refresh one cached count after a table write, if it is tracked."""
        label = _TABLE_COUNT_LABELS.get(table_name)
        if label is None:
            return
        self._counts_cache[label] = self._table(table_name).count()
        self._save_counts_cache()

    def _load_article_urls(self) -> None:
        """Index canonical article URLs for de-duplication."""
        self._article_urls = {}
        for row in self._table("news_article").all():
            canonical = str(row.get("canonical_url") or "")
            article_id = str(row.get("article_id") or "")
            if canonical and article_id:
                self._article_urls[canonical] = article_id

    def _table(self, name: str) -> JsonlTable | _MemoryTable:
        """Return one logical table by name."""
        return self._tables[name]

    def _now_iso(self) -> str:
        """Warehouse-clock ISO timestamp."""
        return utc_now_iso(self._now_fn)

    def _days_ago_iso(self, days: float) -> str:
        """ISO timestamp ``days`` before the warehouse clock."""
        return to_iso(float(self._now_fn()) - float(days) * 86400.0)

    # ---------------------------------------------------------- table writes

    def _append_records(
        self, table_name: str, records: Iterable[Mapping[str, Any]],
    ) -> int:
        """Persist records in one file open and update the in-memory table."""
        rows = [dict(record) for record in records]
        if not rows:
            return 0
        table = self._table(table_name)
        if self._root is None:
            table.put_many(rows)
            return len(rows)
        append_many_jsonl(table.path, rows)
        for row in rows:
            table.put(row, write=False)
        self._appended[table_name] = self._appended.get(table_name, 0) + len(rows)
        self._compact_if_needed(table_name)
        self._update_count_cache(table_name)
        return len(rows)

    def _delete_many(
        self, table_name: str, keys: Iterable[Any],
    ) -> int:
        """Delete rows by key, writing tombstones in one file open."""
        table = self._table(table_name)
        tombstones: list[dict[str, Any]] = []
        values_list: list[tuple[Any, ...]] = []
        for key in keys:
            if isinstance(key, Mapping):
                values = tuple(key.get(field) for field in table.key_fields)
            else:
                values = tuple(key)
            if table.get(values) is None:
                continue
            tombstone = {
                field: value for field, value in zip(table.key_fields, values)
            }
            tombstone["_deleted"] = True
            tombstones.append(tombstone)
            values_list.append(values)
        if not tombstones:
            return 0
        if self._root is not None:
            append_many_jsonl(table.path, tombstones)
        for values in values_list:
            table.delete(values, write=False)
        if self._root is not None:
            self._appended[table_name] = (
                self._appended.get(table_name, 0) + len(tombstones)
            )
            self._compact_if_needed(table_name)
            self._update_count_cache(table_name)
        return len(tombstones)

    def _compact_if_needed(self, table_name: str) -> None:
        """Compact a table once its append log clearly outweighs live rows."""
        if self._root is None:
            return
        table = self._table(table_name)
        appended = self._appended.get(table_name, 0)
        live = table.count()
        if live and appended > max(_COMPACT_MIN_APPENDS, live):
            table.compact()
            self._appended[table_name] = 0

    def _next_id(self, table_name: str, column: str) -> int:
        """Allocate the next integer id for an append-only table."""
        cache_key = f"{table_name}.{column}"
        if cache_key not in self._counters:
            existing = [
                int(row.get(column) or 0)
                for row in self._table(table_name).all()
            ]
            self._counters[cache_key] = max(existing or [0])
        self._counters[cache_key] += 1
        return self._counters[cache_key]

    def _upsert(
        self,
        table_name: str,
        rows: list[dict[str, Any]],
        conflict_columns: tuple[str, ...],
        update_columns: Iterable[str] | None = None,
    ) -> int:
        """Upsert rows into a column-filtered table.

        Returns ``len(rows)`` like the SQLite implementation, even when a row
        only refreshed an existing record.
        """
        if not rows:
            return 0
        allowed = TABLE_COLUMNS[table_name]
        update = [column for column in allowed if column not in conflict_columns]
        if update_columns is not None:
            wanted = set(update_columns)
            update = [column for column in update if column in wanted]
        table = self._table(table_name)
        pending: dict[tuple[Any, ...], dict[str, Any]] = {}
        for row in rows:
            record = {column: row.get(column) for column in allowed}
            key = tuple(record[column] for column in conflict_columns)
            existing = pending.get(key)
            if existing is None:
                existing = table.get(key)
            if existing is None:
                merged = record
            else:
                merged = dict(existing)
                for column in update:
                    merged[column] = record[column]
            pending[key] = merged
        self._append_records(table_name, pending.values())
        return len(rows)

    # -------------------------------------------------------- source registry

    def ensure_source(self, spec: SourceSpec | dict[str, Any]) -> dict[str, Any]:
        """Register a source without clobbering runtime counters."""
        record = spec.to_dict() if isinstance(spec, SourceSpec) else dict(spec)
        source_id = record["source_id"]
        table = self._table("ingest_source")
        existing = table.get((source_id,))
        row = dict(existing) if existing is not None else _row_columns(
            _SOURCE_COLUMNS, {"source_id": source_id},
        )
        row.update({
            "domain": record.get("domain", "reference"),
            "kind": record.get("kind", ""),
            "provider": record.get("provider", ""),
            "enabled": int(record.get("enabled", 1)),
            "min_interval_s": float(record.get("min_interval_s", 3.0)),
            "max_per_hour": int(record.get("max_per_hour", 60)),
            "max_per_day": int(record.get("max_per_day", 600)),
        })
        if existing is None:
            row.update({
                "used_hour": 0,
                "hour_window": None,
                "used_day": 0,
                "budget_date": None,
                "next_allowed_at": None,
                "consecutive_blocks": 0,
                "circuit_open_until": None,
                "etag": None,
                "last_modified": None,
                "last_run_at": None,
                "last_success_at": None,
                "last_error": None,
            })
        with self._lock:
            self._append_records("ingest_source", [row])
            state = self.get_source(source_id)
        assert state is not None
        return state

    def get_source(self, source_id: str) -> dict[str, Any] | None:
        """Read one source state."""
        with self._lock:
            row = self._table("ingest_source").get((source_id,))
        return dict(row) if row is not None else None

    def update_source(self, source_id: str, **fields: Any) -> None:
        """Update whitelisted runtime fields of one source."""
        allowed = {
            "enabled", "used_hour", "hour_window", "used_day", "budget_date",
            "next_allowed_at", "consecutive_blocks", "circuit_open_until", "etag",
            "last_modified", "last_run_at", "last_success_at", "last_error",
        }
        updates = {key: value for key, value in fields.items() if key in allowed}
        if not updates:
            return
        with self._lock:
            row = self._table("ingest_source").get((source_id,))
            if row is None:
                return
            row.update(updates)
            self._append_records("ingest_source", [row])

    def list_sources(self, domain: str | None = None) -> list[dict[str, Any]]:
        """List registered sources, optionally for one domain."""
        with self._lock:
            rows = self._table("ingest_source").all()
        if domain:
            rows = [row for row in rows if row.get("domain") == domain]
            rows.sort(key=lambda row: _number_text(row.get("source_id")))
            return rows
        rows.sort(key=lambda row: (
            _number_text(row.get("domain")), _number_text(row.get("source_id")),
        ))
        return rows

    # ---------------------------------------------------------- raw documents

    def record_raw_document(self, document: dict[str, Any]) -> None:
        """Store a fetched document for conditional requests and re-parsing."""
        record = _row_columns(_RAW_DOCUMENT_COLUMNS, {
            "doc_id": document["doc_id"],
            "source_id": document["source_id"],
            "url": document["url"],
            "status": int(document.get("status") or 0),
            "content_type": document.get("content_type") or "",
            "etag": document.get("etag") or "",
            "last_modified": document.get("last_modified") or "",
            "sha256": document.get("sha256") or "",
            "body_text": document.get("body_text") or "",
            "bytes": int(document.get("bytes") or 0),
            "fetched_at": document.get("fetched_at") or self._now_iso(),
        })
        key = (record["source_id"], record["url"])
        with self._lock:
            existing = self._table("raw_document").get(key)
            if existing is not None:
                record["doc_id"] = existing.get("doc_id")
            self._append_records("raw_document", [record])

    def get_raw_document(self, source_id: str, url: str) -> dict[str, Any] | None:
        """Read the cached document descriptor (and body) for a URL."""
        with self._lock:
            row = self._table("raw_document").get((source_id, url))
        return dict(row) if row is not None else None

    def prune_raw_documents(self, keep_days: float = 7, max_rows: int = 2000) -> int:
        """Drop old or excess raw documents; returns expired-row count.

        The on-disk table can hold hundreds of megabytes of fetched bodies.
        Stream the append log twice (metadata pass, compaction pass) instead of
        materializing every body in memory. In-memory warehouses retain the
        small table implementation below.
        """
        cutoff = self._days_ago_iso(keep_days)
        if self._root is not None:
            return self._prune_raw_documents_stream(keep_days, max_rows, cutoff)
        with self._lock:
            table = self._table("raw_document")
            rows = table.all()
            expired = []
            remaining = []
            for row in rows:
                fetched_at = row.get("fetched_at")
                if isinstance(fetched_at, str) and fetched_at < cutoff:
                    expired.append((row["source_id"], row["url"]))
                else:
                    remaining.append(row)
            removed = len(expired)
            if expired:
                self._delete_many("raw_document", expired)
            limit = int(max_rows)
            excess_removed = 0
            if limit >= 0:
                remaining.sort(
                    key=lambda row: _number_text(row.get("fetched_at")), reverse=True,
                )
                excess = [
                    (row["source_id"], row["url"]) for row in remaining[limit:]
                ]
                excess_removed = len(excess)
                if excess:
                    self._delete_many("raw_document", excess)
            if removed or excess_removed:
                table.compact()
        return removed

    def _prune_raw_documents_stream(
        self, keep_days: float, max_rows: int, cutoff: str,
    ) -> int:
        path = state_path(self._root, "warehouse", "raw_document")  # type: ignore[arg-type]
        if not path.is_file():
            return 0
        with self._lock:
            latest_line: dict[tuple[Any, Any], int] = {}
            latest_ts: dict[tuple[Any, Any], str] = {}
            deleted: set[tuple[Any, Any]] = set()
            try:
                with path.open("r", encoding="utf-8") as handle:
                    for line_no, line in enumerate(handle):
                        if line_no and line_no % 200 == 0:
                            time.sleep(0)
                        line = line.strip()
                        if not line:
                            continue
                        try:
                            record = json.loads(line)
                        except ValueError:
                            continue
                        key = (record.get("source_id"), record.get("url"))
                        if record.get("_deleted"):
                            latest_line.pop(key, None)
                            latest_ts.pop(key, None)
                            deleted.add(key)
                            continue
                        deleted.discard(key)
                        latest_line[key] = line_no
                        fetched = record.get("fetched_at")
                        latest_ts[key] = str(fetched) if isinstance(fetched, str) else ""
            except OSError:
                return 0
            live = {key: ts for key, ts in latest_ts.items() if key not in deleted}
            expired = {key for key, ts in live.items() if ts and ts < cutoff}
            remaining = {key: ts for key, ts in live.items() if key not in expired}
            excess: set[tuple[Any, Any]] = set()
            limit = int(max_rows)
            if limit >= 0:
                ordered = sorted(
                    remaining, key=lambda key: _number_text(remaining[key]), reverse=True,
                )
                excess = set(ordered[limit:])
            removed = len(expired)
            drop = expired | excess
            if not drop and not deleted:
                return removed
            temp = path.with_name(path.name + ".prune.tmp")
            try:
                with path.open("r", encoding="utf-8") as source, temp.open(
                    "w", encoding="utf-8",
                ) as target:
                    for line_no, line in enumerate(source):
                        if line_no and line_no % 200 == 0:
                            time.sleep(0)
                        stripped = line.strip()
                        if not stripped:
                            continue
                        try:
                            record = json.loads(stripped)
                        except ValueError:
                            continue
                        key = (record.get("source_id"), record.get("url"))
                        if latest_line.get(key) != line_no or key in drop:
                            continue
                        target.write(stripped + "\n")
                os.replace(temp, path)
            except OSError:
                try:
                    temp.unlink(missing_ok=True)
                except OSError:
                    pass
                return removed
            if self._tables.is_loaded("raw_document"):
                self._table("raw_document").reload()
        return removed

    # ------------------------------------------------------------------ jobs

    def ensure_job(
        self, job_id: str, description: str, domain: str, interval_s: int,
    ) -> None:
        """Register a job without overwriting its schedule state."""
        with self._lock:
            existing = self._table("ingest_job").get((job_id,))
            row = dict(existing) if existing is not None else _row_columns(
                _JOB_COLUMNS, {
                    "job_id": job_id,
                    "enabled": 1,
                    "last_run_at": None,
                    "last_status": None,
                    "next_due_at": None,
                    "last_summary": None,
                },
            )
            row["description"] = description
            row["domain"] = domain
            row["interval_s"] = int(interval_s)
            self._append_records("ingest_job", [row])

    def get_job(self, job_id: str) -> dict[str, Any] | None:
        """Read one job row."""
        with self._lock:
            row = self._table("ingest_job").get((job_id,))
        return dict(row) if row is not None else None

    def list_jobs(self) -> list[dict[str, Any]]:
        """List every registered job ordered by id."""
        with self._lock:
            rows = self._table("ingest_job").all()
        rows.sort(key=lambda row: _number_text(row.get("job_id")))
        return rows

    def update_job(self, job_id: str, **fields: Any) -> None:
        """Update schedule/state fields of one job."""
        allowed = {"enabled", "last_run_at", "last_status", "next_due_at", "last_summary"}
        updates = {key: value for key, value in fields.items() if key in allowed}
        if not updates:
            return
        with self._lock:
            row = self._table("ingest_job").get((job_id,))
            if row is None:
                return
            row.update(updates)
            self._append_records("ingest_job", [row])

    def record_run(self, result: IngestResult) -> int:
        """Persist one ingestion run and return its row id."""
        with self._lock:
            run_id = self._next_id("ingest_run", "run_id")
            row = _row_columns(_RUN_COLUMNS, {
                "run_id": run_id,
                "job_id": result.job_id,
                "source_id": ",".join(result.source_ids)[:255],
                "started_at": result.started_at,
                "finished_at": result.finished_at,
                "status": result.status,
                "requests": int(result.requests),
                "stored": int(result.stored),
                "updated": int(result.updated),
                "duplicates": int(result.duplicates),
                "skipped": int(result.skipped),
                "error": result.error,
                "details": json.dumps(
                    result.details, ensure_ascii=False, sort_keys=True,
                ),
            })
            self._append_records("ingest_run", [row])
        return run_id

    def list_runs(self, limit: int = 20) -> list[dict[str, Any]]:
        """Most recent ingestion runs, newest first."""
        with self._lock:
            rows = self._table("ingest_run").all()
        rows.sort(key=lambda row: int(row.get("run_id") or 0), reverse=True)
        rows = rows[:max(1, int(limit))]
        for row in rows:
            row["details"] = _decode(row.get("details"), {})
        return rows

    # -------------------------------------------------------------- reference

    def upsert_exchanges(self, rows: list[dict[str, Any]]) -> int:
        """Upsert exchange reference rows."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("observed_at", now)
            record.setdefault("updated_at", now)
            prepared.append(record)
        with self._lock:
            return self._upsert("ref_exchange", prepared, ("mic",))

    def upsert_instruments(self, rows: list[dict[str, Any]]) -> int:
        """Upsert instrument reference rows, filling provenance defaults."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("updated_at", now)
            record.setdefault("first_seen_at", now)
            record.setdefault("valid_from", now)
            prepared.append(record)
        with self._lock:
            return self._upsert(
                "ref_instrument",
                prepared,
                ("instrument_id",),
                update_columns=(
                    "symbol", "mic", "name", "short_name", "type", "currency",
                    "country", "sector", "industry", "listing_status", "isin",
                    "provider_symbol", "source_id", "updated_at", "valid_from",
                ),
            )

    def upsert_indices(self, rows: list[dict[str, Any]]) -> int:
        """Upsert index reference rows."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("updated_at", now)
            record.setdefault("valid_from", now)
            prepared.append(record)
        with self._lock:
            return self._upsert("ref_index", prepared, ("index_id",))

    def upsert_index_constituents(self, rows: list[dict[str, Any]]) -> int:
        """Upsert index constituents (snapshot semantics per valid_from)."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("valid_from", now[:10])
            prepared.append(record)
        with self._lock:
            return self._upsert(
                "ref_index_constituent",
                prepared,
                ("index_id", "instrument_id", "valid_from"),
            )

    def upsert_commodity_roots(self, rows: list[dict[str, Any]]) -> int:
        """Upsert commodity root definitions."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("updated_at", now)
            prepared.append(record)
        with self._lock:
            return self._upsert("ref_commodity_root", prepared, ("root_id",))

    def upsert_commodity_contracts(self, rows: list[dict[str, Any]]) -> int:
        """Upsert commodity contract definitions."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("updated_at", now)
            prepared.append(record)
        with self._lock:
            return self._upsert("ref_commodity_contract", prepared, ("contract_id",))

    def upsert_aliases(self, rows: list[dict[str, Any]]) -> int:
        """Upsert alias rows used by the news linker and fusion queries."""
        clean = []
        for row in rows:
            alias = str(row.get("alias") or "").strip()
            if not alias:
                continue
            clean.append({
                "alias": alias[:160],
                "entity_type": row.get("entity_type", ""),
                "entity_id": row.get("entity_id", ""),
                "alias_type": row.get("alias_type", ""),
                "language": row.get("language", "en"),
                "source_id": row.get("source_id", ""),
            })
        with self._lock:
            return self._upsert(
                "ref_alias",
                clean,
                ("alias", "entity_type", "entity_id", "alias_type"),
            )

    def list_exchanges(self) -> list[dict[str, Any]]:
        """List exchange reference rows."""
        with self._lock:
            rows = self._table("ref_exchange").all()
        rows.sort(key=lambda row: _number_text(row.get("mic")))
        return rows

    def list_instruments(
        self,
        mic: str | None = None,
        query: str | None = None,
        instrument_type: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> list[dict[str, Any]]:
        """Search instruments by exchange, name or ticker."""
        with self._lock:
            rows = self._table("ref_instrument").all()
        if mic:
            wanted = mic.upper()
            rows = [row for row in rows if row.get("mic") == wanted]
        if instrument_type:
            rows = [row for row in rows if row.get("type") == instrument_type]
        if query:
            pattern = f"%{query.strip()}%"
            rows = [
                row for row in rows
                if _like_match(row.get("symbol"), pattern)
                or _like_match(row.get("name"), pattern)
                or _like_match(row.get("instrument_id"), pattern)
            ]
        rows.sort(key=lambda row: (
            _number_text(row.get("mic")), _number_text(row.get("symbol")),
        ))
        start = max(0, int(offset))
        end = start + max(1, int(limit))
        return rows[start:end]

    def count_instruments(self, mic: str | None = None) -> int:
        """Count instruments, optionally for one exchange."""
        with self._lock:
            rows = self._table("ref_instrument").all()
        if mic:
            wanted = mic.upper()
            return sum(1 for row in rows if row.get("mic") == wanted)
        return len(rows)

    def get_instrument(self, instrument_id_value: str) -> dict[str, Any] | None:
        """Read one instrument by canonical id."""
        with self._lock:
            row = self._table("ref_instrument").get((instrument_id_value,))
        return dict(row) if row is not None else None

    def find_instrument_by_provider_symbol(self, symbol: str) -> dict[str, Any] | None:
        """Look up an instrument by the provider symbol (for example ``AAPL``)."""
        value = str(symbol or "").strip().upper()
        if not value:
            return None
        with self._lock:
            rows = self._table("ref_instrument").all()
        matches = [
            row for row in rows
            if row.get("provider_symbol") == value or row.get("symbol") == value
        ]
        if not matches:
            return None
        matches.sort(key=lambda row: 0 if row.get("provider_symbol") == value else 1)
        return dict(matches[0])

    def find_commodity_root_by_provider_symbol(
        self, symbol: str,
    ) -> dict[str, Any] | None:
        """Look up a continuous commodity root by its provider symbol (``AU0``)."""
        value = str(symbol or "").strip().upper()
        if not value:
            return None
        with self._lock:
            rows = self._table("ref_commodity_root").all()
        matches = [
            row for row in rows
            if str(row.get("provider_symbol") or "").upper() == value
        ]
        if not matches:
            return None
        best = matches[0]
        for row in matches[1:]:
            if _number_text(row.get("updated_at")) > _number_text(best.get("updated_at")):
                best = row
        return dict(best)

    def set_instrument_status(
        self, instrument_id: str, listing_status: str, valid_to: str | None = None,
    ) -> int:
        """Update lifecycle columns on an instrument without deleting its row."""
        with self._lock:
            row = self._table("ref_instrument").get((instrument_id,))
            if row is None:
                return 0
            row["listing_status"] = listing_status
            row["valid_to"] = valid_to
            row["updated_at"] = self._now_iso()
            self._append_records("ref_instrument", [row])
        return 1

    def set_instrument_valid_to(
        self, instrument_id: str, valid_to: str | None,
    ) -> bool:
        """Persist only ``ref_instrument.valid_to`` for one instrument.

        ``upsert_instruments`` deliberately does not update ``valid_to`` on
        refresh, so the index projection helpers call this narrow setter. It is
        an extension point already probed by the collectors and is safe to call
        when the row is absent.
        """
        with self._lock:
            row = self._table("ref_instrument").get((instrument_id,))
            if row is None:
                return False
            row["valid_to"] = valid_to
            self._append_records("ref_instrument", [row])
        return True

    def list_indices(self, query: str | None = None, limit: int = 100) -> list[dict[str, Any]]:
        """List or search index definitions."""
        with self._lock:
            rows = self._table("ref_index").all()
        if query:
            pattern = f"%{query.strip()}%"
            rows = [
                row for row in rows
                if _like_match(row.get("code"), pattern)
                or _like_match(row.get("name"), pattern)
            ]
        rows.sort(key=lambda row: _number_text(row.get("index_id")))
        return rows[:max(1, int(limit))]

    def get_index(self, index_id_value: str) -> dict[str, Any] | None:
        """Read one index by canonical id."""
        with self._lock:
            row = self._table("ref_index").get((index_id_value,))
        return dict(row) if row is not None else None

    def list_commodity_roots(self) -> list[dict[str, Any]]:
        """List commodity root definitions."""
        with self._lock:
            rows = self._table("ref_commodity_root").all()
        rows.sort(key=lambda row: (
            _number_text(row.get("venue")), _number_text(row.get("root")),
        ))
        return rows

    def list_commodity_contracts(self, root_id: str | None = None) -> list[dict[str, Any]]:
        """List commodity contracts, optionally for one root."""
        with self._lock:
            rows = self._table("ref_commodity_contract").all()
        if root_id:
            rows = [row for row in rows if row.get("root_id") == root_id]
            rows.sort(key=lambda row: _number_text(row.get("contract_month")))
            return rows
        rows.sort(key=lambda row: (
            _number_text(row.get("root_id")),
            _number_text(row.get("contract_month")),
        ))
        return rows

    def list_aliases(self, limit: int = 20000) -> list[dict[str, Any]]:
        """List alias rows for the news linker dictionary."""
        with self._lock:
            rows = self._table("ref_alias").all()
        return rows[:max(1, int(limit))]

    # ------------------------------------------------------------ market data

    def _bar_provenance_for(
        self, series_id: str, interval: str, ts: str,
    ) -> tuple[Any, Any]:
        """Return ``(observed_at, ingested_at)`` for one stored bar."""
        return self._bar_provenance.get((series_id, interval, ts), (None, None))

    def _bar_row(self, record: Mapping[str, Any]) -> dict[str, Any]:
        """Adapt one canonical repository bar to the warehouse row shape."""
        series_id = str(record.get("series_id") or "")
        interval = str(record.get("interval") or "1d")
        ts = str(record.get("ts") or "")
        observed_at, ingested_at = self._bar_provenance_for(series_id, interval, ts)
        return _row_columns(TABLE_COLUMNS["market_bar"], {
            "series_id": series_id,
            "interval": interval,
            "ts": ts,
            "open": record.get("open"),
            "high": record.get("high"),
            "low": record.get("low"),
            "close": record.get("close"),
            "volume": record.get("volume"),
            "source_id": record.get("source_id") or "",
            "observed_at": observed_at or record.get("observed_at") or ts,
            "ingested_at": ingested_at or record.get("ingested_at") or ts,
            "quality": record.get("quality") or "final",
        })

    def upsert_bars(
        self,
        rows: list[dict[str, Any]],
        source_id: str,
        quality: str = "final",
    ) -> int:
        """Upsert OHLCV bars keyed by ``(series_id, interval, ts)``."""
        if not rows:
            return 0
        now = self._now_iso()
        grouped: dict[tuple[str, str], list[dict[str, Any]]] = {}
        for row in rows:
            series_id = str(row["series_id"])
            interval = str(row.get("interval", "1d"))
            ts = str(row["ts"])
            prepared = {
                "series_id": series_id,
                "interval": interval,
                "ts": ts,
                "open": row.get("open", row.get("o")),
                "high": row.get("high", row.get("h")),
                "low": row.get("low", row.get("l")),
                "close": row.get("close", row.get("c")),
                "volume": row.get("volume", row.get("v")),
                "source_id": row.get("source_id", source_id),
                "quality": row.get("quality", quality),
            }
            observed_at = row.get("observed_at", now)
            self._bar_provenance[(series_id, interval, ts)] = (observed_at, now)
            self._bar_intervals.add(interval)
            grouped.setdefault((series_id, interval), []).append(prepared)
        stored = 0
        with self._lock:
            for (series_id, interval), group in grouped.items():
                stored += int(self._repository.upsert_bars(
                    series_id, interval, group, code=safe_code(series_id),
                ))
            self._bar_count_cache = None
        if stored < len(rows):
            LOGGER.warning(
                "shared repository skipped %s bar row(s) without usable OHLC values",
                len(rows) - stored,
            )
        return stored

    def get_bars(
        self,
        series_id_value: str,
        interval: str = "1d",
        start: str | None = None,
        end: str | None = None,
        limit: int = 500,
    ) -> list[dict[str, Any]]:
        """Read bars ascending by timestamp."""
        with self._lock:
            rows = self._repository.get_bars(series_id_value, interval)
        if start:
            rows = [row for row in rows if _number_text(row.get("ts")) >= str(start)]
        if end:
            rows = [row for row in rows if _number_text(row.get("ts")) <= str(end)]
        if limit is not None and int(limit) > 0:
            rows = rows[-int(limit):]
        return [self._bar_row(row) for row in rows]

    def latest_bar(
        self, series_id_value: str, interval: str = "1d",
    ) -> dict[str, Any] | None:
        """Most recent bar for a series."""
        with self._lock:
            row = self._repository.latest_bar(series_id_value, interval)
        return self._bar_row(row) if row is not None else None

    def latest_bar_ts(
        self, series_id_value: str, interval: str = "1d",
    ) -> str | None:
        """Timestamp of the most recent bar, or ``None``."""
        with self._lock:
            return self._repository.latest_bar_ts(series_id_value, interval)

    def series_bar_span(
        self, series_id_value: str, interval: str = "1d",
    ) -> dict[str, Any] | None:
        """Return ``{count, first_ts, last_ts}`` for one series/interval."""
        with self._lock:
            return self._repository.series_bar_span(series_id_value, interval)

    def bar_coverage_since(
        self, since: str, interval: str = "1d",
    ) -> dict[str, dict[str, Any]]:
        """Per-series bar count since ``since`` for one interval.

        Returns ``{series_id: {"count": n, "last_ts": <max ts in window>}}``.
        Series ids are upper-cased, matching the shared repository identity.
        """
        with self._lock:
            return self._repository.bar_coverage_since(since, interval or "1d")

    def latest_bar_map(self, interval: str = "1d") -> dict[str, str]:
        """Map every series with stored bars to its latest bar timestamp."""
        with self._lock:
            return self._repository.latest_bar_map(interval or "1d")

    def ensure_market_index(self) -> None:
        """Load the full bar manifest for the collection layer's bulk queries."""
        self._repository.ensure_all_loaded()

    def delete_bar(
        self,
        series_id_value: str,
        interval: str,
        ts: str,
        quality: str | None = None,
    ) -> int:
        """Delete one bar row, optionally only when it has a given quality."""
        with self._lock:
            rows = self._repository.get_bars(series_id_value, interval)
            matches = [row for row in rows if str(row.get("ts")) == str(ts)]
            if matches and quality is not None:
                if str(matches[-1].get("quality") or "") != quality:
                    return 0
            if not matches:
                return 0
            removed = int(self._repository.delete_bar(series_id_value, interval, ts))
            self._bar_provenance.pop(
                (str(matches[-1].get("series_id") or ""), interval, str(ts)), None,
            )
            self._bar_provenance.pop((series_id_value, interval, str(ts)), None)
            if removed:
                self._bar_count_cache = None
        return removed

    # ------------------------------------------------------------- quotes

    def _quote_row(
        self, record: Mapping[str, Any], fallback_series_id: str = "",
    ) -> dict[str, Any]:
        """Adapt one repository quote record to the warehouse row shape."""
        series_id = str(
            record.get("series_id") or record.get("code") or fallback_series_id
        )
        ts = str(
            record.get("ts") or record.get("as_of")
            or record.get("observed_at") or ""
        )
        observed_at = record.get("observed_at") or ts
        return _row_columns(TABLE_COLUMNS["market_quote_latest"], {
            "series_id": series_id,
            "ts": ts,
            "price": record.get("price"),
            "prev_close": record.get("prev_close"),
            "change_pct": record.get("change_pct"),
            "change_type": record.get("change_type", "percent"),
            "volume": record.get("volume"),
            "currency": record.get("currency"),
            "source_id": record.get("source_id", ""),
            "observed_at": observed_at,
            "updated_at": record.get("updated_at") or observed_at,
        })

    def _load_quote_index(self) -> None:
        """Build the quote-count index from the shared latest-quote manifest."""
        if self._quote_index_loaded:
            return
        self._quote_index_loaded = True
        if self._root is None:
            return
        for (market, code), record in self._repository.latest_quotes().items():
            row = dict(record)
            row.setdefault("market", market)
            row.setdefault("code", code)
            self._quote_rows[safe_code(code)] = self._quote_row(row)

    def _purge_historical_quotes(self, series_id: str, code: str) -> None:
        """Remove older quote snapshots for ``series_id`` after a delete.

        The shared repository rewrites only the day file of the quote it
        deletes; removing matching historical snapshots keeps a restart from
        resurrecting a deleted quote.
        """
        if self._root is None:
            return
        market = self._repository.market_for(series_id)
        code_dir = market_code_dir(self._root, market, code)
        if not code_dir.is_dir():
            return
        for day_dir in sorted(code_dir.iterdir(), key=lambda item: item.name):
            if not day_dir.is_dir():
                continue
            path = realtime_path(self._root, market, code, day_dir.name)
            if not path.is_file():
                continue
            records = read_jsonl(path)
            kept = [
                record for record in records
                if not (
                    record.get("type") == "quote"
                    and safe_code(record.get("code") or record.get("series_id")) == code
                )
            ]
            if len(kept) == len(records):
                continue
            if kept:
                write_jsonl_atomic(path, kept)
            else:
                delete_file(path)

    def upsert_quote_latest(self, rows: list[dict[str, Any]]) -> int:
        """Upsert the latest quote per series."""
        if not rows:
            return 0
        now = self._now_iso()
        prepared = []
        for row in rows:
            prepared.append(_row_columns(TABLE_COLUMNS["market_quote_latest"], {
                "series_id": row["series_id"],
                "ts": row.get("ts", now),
                "price": row.get("price"),
                "prev_close": row.get("prev_close"),
                "change_pct": row.get("change_pct"),
                "change_type": row.get("change_type", "percent"),
                "volume": row.get("volume"),
                "currency": row.get("currency"),
                "source_id": row.get("source_id", ""),
                "observed_at": row.get("observed_at", now),
                "updated_at": now,
            }))
        with self._lock:
            for record in prepared:
                series_id = str(record["series_id"])
                repository_record = dict(record)
                repository_record["as_of"] = record.get("ts") or record.get(
                    "observed_at",
                )
                stored = self._repository.upsert_quote(
                    series_id, repository_record, code=safe_code(series_id),
                )
                self._quote_rows[safe_code(series_id)] = self._quote_row(
                    stored, fallback_series_id=series_id,
                )
        return len(prepared)

    def get_quote_latest(self, series_id_value: str) -> dict[str, Any] | None:
        """Read the latest quote for one series."""
        with self._lock:
            stored = self._repository.get_quote(series_id_value)
            if stored is not None:
                return self._quote_row(stored, fallback_series_id=series_id_value)
            self._load_quote_index()
            row = self._quote_rows.get(safe_code(series_id_value))
        return dict(row) if row is not None else None

    def delete_quote_latest(self, series_id_value: str) -> int:
        """Remove a persisted latest quote (used when a source snapshot is stale)."""
        with self._lock:
            removed = int(self._repository.delete_quote(series_id_value))
            code = safe_code(series_id_value)
            existed = self._quote_rows.pop(code, None) is not None
            if removed:
                self._purge_historical_quotes(series_id_value, code)
            return removed if removed else (1 if existed else 0)

    def insert_quote_observations(self, rows: list[dict[str, Any]]) -> int:
        """Append quote observations, ignoring same-series/time duplicates."""
        if not rows:
            return 0
        table = self._table("market_quote_observation")
        pending: list[dict[str, Any]] = []
        seen: set[tuple[Any, ...]] = set()
        with self._lock:
            for row in rows:
                key = (row["series_id"], row["ts"])
                if key in seen or table.get(key) is not None:
                    continue
                seen.add(key)
                pending.append(_row_columns(_QUOTE_OBSERVATION_COLUMNS, {
                    "series_id": row["series_id"],
                    "ts": row["ts"],
                    "price": row.get("price"),
                    "change_pct": row.get("change_pct"),
                    "volume": row.get("volume"),
                    "source_id": row.get("source_id", ""),
                }))
            self._append_records("market_quote_observation", pending)
        return len(pending)

    def prune_quote_observations(self, keep_days: float = 14) -> int:
        """Drop quote observations older than the retention window."""
        cutoff = self._days_ago_iso(keep_days)
        with self._lock:
            table = self._table("market_quote_observation")
            expired = [
                (row["series_id"], row["ts"])
                for row in table.all()
                if str(row.get("ts")) < cutoff
            ]
            if expired:
                self._delete_many("market_quote_observation", expired)
                table.compact()
        return len(expired)

    # ------------------------------------------------------------------ news

    def upsert_news_sources(self, rows: list[dict[str, Any]]) -> int:
        """Upsert news source registry rows."""
        now = self._now_iso()
        prepared = []
        for row in rows:
            record = dict(row)
            record.setdefault("updated_at", now)
            prepared.append(record)
        with self._lock:
            return self._upsert("news_source", prepared, ("source_id",))

    def list_news_sources(self) -> list[dict[str, Any]]:
        """List news source registry rows."""
        with self._lock:
            rows = self._table("news_source").all()
        rows.sort(key=lambda row: _number_text(row.get("source_id")))
        return rows

    def insert_news_articles(self, rows: list[dict[str, Any]]) -> dict[str, Any]:
        """Insert articles with de-duplication by id and canonical URL."""
        if not rows:
            return {"stored": 0, "duplicates": 0, "article_ids": []}
        now = self._now_iso()
        table = self._table("news_article")
        stored: list[dict[str, Any]] = []
        article_ids: list[str] = []
        duplicates = 0
        pending_urls: set[str] = set()
        with self._lock:
            for row in rows:
                article_id = str(row["article_id"])
                canonical = str(row["canonical_url"])
                if (
                    table.get((article_id,)) is not None
                    or canonical in self._article_urls
                    or canonical in pending_urls
                ):
                    duplicates += 1
                    continue
                stored.append(_row_columns(_NEWS_ARTICLE_COLUMNS, {
                    "article_id": article_id,
                    "source_id": row["source_id"],
                    "url": row["url"],
                    "canonical_url": canonical,
                    "title": row["title"],
                    "summary": row.get("summary", ""),
                    "body": row.get("body", ""),
                    "language": row.get("language", "en"),
                    "author": row.get("author", ""),
                    "published_at": row.get("published_at", ""),
                    "updated_at": row.get("updated_at", ""),
                    "fetched_at": row.get("fetched_at", now),
                    "topics": json.dumps(row.get("topics", []), ensure_ascii=False),
                    "content_hash": row.get("content_hash", ""),
                    "duplicate_of": row.get("duplicate_of", ""),
                }))
                article_ids.append(article_id)
                pending_urls.add(canonical)
            self._append_records("news_article", stored)
            for row in stored:
                self._article_urls[str(row["canonical_url"])] = str(row["article_id"])
        return {"stored": len(stored), "duplicates": duplicates, "article_ids": article_ids}

    def update_news_content(self, article_id: str, content: str) -> bool:
        """Replace one article's readable content (``body``) after extraction."""
        if not article_id:
            return False
        with self._lock:
            row = self._table("news_article").get((article_id,))
            if row is None:
                return False
            row["body"] = str(content or "")
            self._append_records("news_article", [row])
        return True

    def list_news_needing_content(self, limit: int = 20) -> list[dict[str, Any]]:
        """Recent stored articles whose content is still short or summary-only."""
        wanted = max(1, min(200, int(limit)))
        fields = ("article_id", "source_id", "url", "title", "summary", "body")
        with self._lock:
            rows = self._table("news_article").all()
        rows = [
            row for row in rows
            if len(str(row.get("body") or "").strip()) < 1200
        ]
        rows.sort(key=lambda row: _number_text(row.get("published_at")), reverse=True)
        return [
            {field: row.get(field) for field in fields} for row in rows[:wanted]
        ]

    def link_news_entities(self, article_id: str, links: list[dict[str, Any]]) -> int:
        """Insert entity links for one article (idempotent)."""
        if not links:
            return 0
        table = self._table("news_entity")
        pending: list[dict[str, Any]] = []
        seen: set[tuple[Any, ...]] = set()
        with self._lock:
            for link in links:
                key = (article_id, link["entity_type"], link["entity_id"])
                if key in seen or table.get(key) is not None:
                    continue
                seen.add(key)
                pending.append(_row_columns(_NEWS_ENTITY_COLUMNS, {
                    "article_id": article_id,
                    "entity_type": link["entity_type"],
                    "entity_id": link["entity_id"],
                    "confidence": float(link.get("confidence", 0.5)),
                    "method": link.get("method", "mention"),
                }))
            self._append_records("news_entity", pending)
        return len(pending)

    def replace_news_entities(self, article_id: str, links: list[dict[str, Any]]) -> int:
        """Replace all entity links of one article with a re-computed set."""
        with self._lock:
            table = self._table("news_entity")
            existing = [
                (row["article_id"], row["entity_type"], row["entity_id"])
                for row in table.all()
                if row.get("article_id") == article_id
            ]
            if existing:
                self._delete_many("news_entity", existing)
            return self.link_news_entities(article_id, links)

    def list_news(
        self,
        entity_id_value: str | None = None,
        source_id: str | None = None,
        since: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        """List news articles with their linked entities, newest first."""
        with self._lock:
            articles = self._table("news_article").all()
            links = self._table("news_entity").all()
        if entity_id_value:
            article_ids = {
                str(link.get("article_id")) for link in links
                if link.get("entity_id") == entity_id_value
            }
            articles = [
                article for article in articles
                if str(article.get("article_id")) in article_ids
            ]
        if source_id:
            articles = [
                article for article in articles
                if article.get("source_id") == source_id
            ]
        if since:
            articles = [
                article for article in articles
                if _number_text(article.get("published_at")) >= str(since)
            ]
        articles.sort(
            key=lambda article: _number_text(article.get("published_at")), reverse=True,
        )
        articles = articles[:max(1, min(200, int(limit)))]
        selected = {str(article.get("article_id")) for article in articles}
        by_article: dict[str, list[dict[str, Any]]] = {}
        for link in links:
            article_id = str(link.get("article_id"))
            if article_id in selected:
                by_article.setdefault(article_id, []).append(dict(link))
        for link_rows in by_article.values():
            link_rows.sort(key=lambda link: (
                _number_text(link.get("entity_type")),
                _number_text(link.get("entity_id")),
            ))
        for article in articles:
            article["entities"] = by_article.get(
                str(article.get("article_id")), [],
            )
            article["topics"] = _decode(article.get("topics"), [])
        return articles

    def get_news(self, article_id_value: str) -> dict[str, Any] | None:
        """Read one article with its entity links."""
        with self._lock:
            article = self._table("news_article").get((article_id_value,))
            if article is None:
                return None
            links = [
                dict(link) for link in self._table("news_entity").all()
                if link.get("article_id") == article_id_value
            ]
        links.sort(key=lambda link: (
            _number_text(link.get("entity_type")),
            _number_text(link.get("entity_id")),
        ))
        article["entities"] = links
        article["topics"] = _decode(article.get("topics"), [])
        return article

    def all_news_entities(self, limit: int = 50) -> list[dict[str, Any]]:
        """Return recent article ids for re-linking jobs."""
        with self._lock:
            rows = self._table("news_article").all()
        rows.sort(key=lambda row: _number_text(row.get("published_at")), reverse=True)
        return [
            {"article_id": row.get("article_id")} for row in rows[:max(1, int(limit))]
        ]

    # ---------------------------------------------------------------- indices

    def register_index(self, record: dict[str, Any]) -> dict[str, Any]:
        """Insert or update an index definition without losing its revision."""
        now = self._now_iso()
        index_id_value = str(record["index_id"])
        with self._lock:
            table = self._table("index_def")
            existing = table.get((index_id_value,))
            row = dict(existing) if existing is not None else _row_columns(
                _INDEX_DEF_COLUMNS, {
                    "index_id": index_id_value,
                    "revision": 0,
                    "entries": 0,
                    "active": 0,
                    "missing": 0,
                    "delisted": 0,
                    "pending_profiles": 0,
                    "last_refresh_at": None,
                    "next_refresh_at": None,
                    "last_status": None,
                    "last_summary": None,
                    "created_at": now,
                },
            )
            row.update({
                "name": record.get("name") or index_id_value,
                "kind": record.get("kind") or "generic",
                "description": record.get("description") or "",
                "markets": json.dumps(
                    record.get("markets") or [], separators=(",", ":"),
                ),
                "source_ids": json.dumps(
                    record.get("source_ids") or [], separators=(",", ":"),
                ),
                "refresh_interval_s": int(record.get("refresh_interval_s") or 86400),
                "enabled": 1 if record.get("enabled", True) else 0,
                "updated_at": now,
            })
            self._append_records("index_def", [row])
            definition = self.get_index_definition(index_id_value)
        return definition or {}

    def get_index_definition(self, index_id: str) -> dict[str, Any] | None:
        """Read one index definition with decoded metadata."""
        with self._lock:
            row = self._table("index_def").get((index_id,))
        if row is None:
            return None
        for key in ("markets", "source_ids"):
            row[key] = _decode(row.get(key), [])
        row["last_summary"] = _decode(row.get("last_summary"), {})
        return row

    def list_index_definitions(self) -> list[dict[str, Any]]:
        """Return every index definition ordered by id."""
        with self._lock:
            ids = sorted(
                str(row.get("index_id")) for row in self._table("index_def").all()
            )
        return [self.get_index_definition(index_id) or {} for index_id in ids]

    def set_index_next_refresh(self, index_id: str, next_refresh_at: str) -> None:
        """Persist the next scheduled refresh for an index."""
        with self._lock:
            row = self._table("index_def").get((index_id,))
            if row is None:
                return
            row["next_refresh_at"] = next_refresh_at
            row["updated_at"] = self._now_iso()
            self._append_records("index_def", [row])

    def apply_index_snapshot(
        self,
        index_id: str,
        entries: list[dict[str, Any]],
        *,
        source_id: str,
        full_snapshot: bool = True,
        delist_confirmations: int = 2,
        observed_at: str | None = None,
    ) -> dict[str, Any]:
        """Diff a provider snapshot against an index and persist the changes.

        Missing entries move ``active -> missing -> delisted``; a returning
        entry is restored. The return value carries changed entries so callers
        can project them into reference tables and queue downstream collection.
        """
        with self._lock:
            definition = self.get_index_definition(index_id)
            if definition is None:
                raise KeyError(f"Unknown index: {index_id}")
            now = observed_at or self._now_iso()
            revision = int(definition.get("revision") or 0) + 1
            entry_table = self._table("index_entry")
            existing = {
                str(row.get("entry_key")): row
                for row in entry_table.all()
                if row.get("index_id") == index_id
            }
            snapshot: dict[str, dict[str, Any]] = {}
            for raw in entries:
                entry_key = str(raw.get("entry_key") or "").strip()
                entity_id = str(raw.get("entity_id") or "").strip()
                if not entry_key or not entity_id:
                    continue
                snapshot[entry_key] = {
                    "entry_key": entry_key,
                    "entity_type": str(raw.get("entity_type") or "instrument"),
                    "entity_id": entity_id,
                    "market": str(raw.get("market") or "").strip().upper() or "UNKNOWN",
                    "source_id": str(raw.get("source_id") or source_id),
                    "payload": raw.get("payload") or {},
                    "profile_status": raw.get("profile_status"),
                }

            added: list[dict[str, Any]] = []
            updated: list[dict[str, Any]] = []
            restored: list[dict[str, Any]] = []
            unchanged = 0
            changes: list[dict[str, Any]] = []
            pending: dict[tuple[Any, ...], dict[str, Any]] = {}

            def payload_text(entry: dict[str, Any]) -> str:
                """Serialise a snapshot payload deterministically."""
                return json.dumps(
                    entry.get("payload") or {}, sort_keys=True,
                    separators=(",", ":"), default=str,
                )

            def field_diff(old_row: dict[str, Any], new: dict[str, Any]) -> list[str]:
                """Changed field names between a stored row and a snapshot entry."""
                fields: list[str] = []
                if str(old_row.get("entity_type") or "") != new["entity_type"]:
                    fields.append("entity_type")
                if str(old_row.get("entity_id") or "") != new["entity_id"]:
                    fields.append("entity_id")
                if str(old_row.get("market") or "") != new["market"]:
                    fields.append("market")
                old_payload = _payload_object(old_row.get("payload"))
                new_payload = new.get("payload") or {}
                for key in sorted(set(old_payload) | set(new_payload)):
                    if old_payload.get(key) != new_payload.get(key):
                        fields.append(f"payload.{key}")
                return fields

            for entry_key, entry in snapshot.items():
                previous = existing.get(entry_key)
                payload = payload_text(entry)
                if previous is None:
                    profile_status = entry.get("profile_status") or "pending"
                    pending[(index_id, entry_key)] = _row_columns(
                        _INDEX_ENTRY_COLUMNS, {
                            "index_id": index_id,
                            "entry_key": entry_key,
                            "entity_type": entry["entity_type"],
                            "entity_id": entry["entity_id"],
                            "market": entry["market"],
                            "status": "active",
                            "revision": revision,
                            "misses": 0,
                            "first_seen_at": now,
                            "last_seen_at": now,
                            "valid_from": now,
                            "valid_to": None,
                            "source_id": entry["source_id"],
                            "payload": payload,
                            "profile_status": profile_status,
                            "profile_synced_at": None,
                            "profile_attempts": 0,
                            "profile_error": None,
                            "updated_at": now,
                        },
                    )
                    added.append(entry)
                    changes.append({
                        "index_id": index_id,
                        "entry_key": entry_key,
                        "entity_id": entry["entity_id"],
                        "market": entry["market"],
                        "change_type": "added",
                        "changed_fields": json.dumps(["entry"], separators=(",", ":")),
                        "observed_at": now,
                        "revision": revision,
                        "source_id": entry["source_id"],
                    })
                    continue
                previous_status = str(previous.get("status") or "active")
                previous_payload = previous.get("payload") or "{}"
                if not isinstance(previous_payload, str):
                    previous_payload = json.dumps(
                        previous_payload, sort_keys=True, separators=(",", ":"),
                        default=str,
                    )
                if previous_status in ("missing", "delisted"):
                    profile_status = (
                        entry.get("profile_status")
                        or previous.get("profile_status") or "pending"
                    )
                    row = dict(previous)
                    row.update({
                        "entity_type": entry["entity_type"],
                        "entity_id": entry["entity_id"],
                        "market": entry["market"],
                        "status": "active",
                        "revision": int(previous.get("revision") or 1) + 1,
                        "misses": 0,
                        "last_seen_at": now,
                        "valid_to": None,
                        "source_id": entry["source_id"],
                        "payload": payload,
                        "profile_status": profile_status,
                        "updated_at": now,
                    })
                    pending[(index_id, entry_key)] = row
                    restored.append(entry)
                    changes.append({
                        "index_id": index_id,
                        "entry_key": entry_key,
                        "entity_id": entry["entity_id"],
                        "market": entry["market"],
                        "change_type": "restored",
                        "changed_fields": json.dumps(["status"], separators=(",", ":")),
                        "observed_at": now,
                        "revision": revision,
                        "source_id": entry["source_id"],
                    })
                    continue
                fields = field_diff(previous, entry)
                if fields:
                    profile_status = (
                        entry.get("profile_status")
                        or previous.get("profile_status") or "pending"
                    )
                    row = dict(previous)
                    row.update({
                        "entity_type": entry["entity_type"],
                        "entity_id": entry["entity_id"],
                        "market": entry["market"],
                        "status": "active",
                        "revision": int(previous.get("revision") or 1) + 1,
                        "misses": 0,
                        "last_seen_at": now,
                        "valid_to": None,
                        "source_id": entry["source_id"],
                        "payload": payload,
                        "profile_status": profile_status,
                        "updated_at": now,
                    })
                    pending[(index_id, entry_key)] = row
                    updated.append(entry)
                    changes.append({
                        "index_id": index_id,
                        "entry_key": entry_key,
                        "entity_id": entry["entity_id"],
                        "market": entry["market"],
                        "change_type": "updated",
                        "changed_fields": json.dumps(fields, separators=(",", ":")),
                        "observed_at": now,
                        "revision": revision,
                        "source_id": entry["source_id"],
                    })
                else:
                    unchanged += 1
                    row = dict(previous)
                    row.update({
                        "status": "active",
                        "misses": 0,
                        "last_seen_at": now,
                        "valid_to": None,
                        "payload": previous_payload,
                        "updated_at": now,
                    })
                    pending[(index_id, entry_key)] = row

            missing: list[dict[str, Any]] = []
            delisted: list[dict[str, Any]] = []
            if full_snapshot:
                for entry_key, previous in existing.items():
                    if entry_key in snapshot:
                        continue
                    previous_status = str(previous.get("status") or "active")
                    if previous_status == "active":
                        missing.append(previous)
                        row = dict(previous)
                        row.update({
                            "status": "missing",
                            "revision": int(previous.get("revision") or 1) + 1,
                            "misses": int(previous.get("misses") or 0) + 1,
                            "last_seen_at": now,
                            "valid_to": None,
                            "updated_at": now,
                        })
                        pending[(index_id, entry_key)] = row
                        changes.append({
                            "index_id": index_id,
                            "entry_key": entry_key,
                            "entity_id": previous.get("entity_id"),
                            "market": previous.get("market"),
                            "change_type": "removed",
                            "changed_fields": json.dumps(
                                ["presence"], separators=(",", ":"),
                            ),
                            "observed_at": now,
                            "revision": revision,
                            "source_id": previous.get("source_id"),
                        })
                    elif previous_status == "missing":
                        misses = int(previous.get("misses") or 0) + 1
                        if misses >= max(1, int(delist_confirmations)):
                            delisted.append(previous)
                            row = dict(previous)
                            row.update({
                                "status": "delisted",
                                "revision": int(previous.get("revision") or 1) + 1,
                                "misses": misses,
                                "last_seen_at": now,
                                "valid_to": now,
                                "updated_at": now,
                            })
                            pending[(index_id, entry_key)] = row
                            changes.append({
                                "index_id": index_id,
                                "entry_key": entry_key,
                                "entity_id": previous.get("entity_id"),
                                "market": previous.get("market"),
                                "change_type": "delisted",
                                "changed_fields": json.dumps(
                                    ["status"], separators=(",", ":"),
                                ),
                                "observed_at": now,
                                "revision": revision,
                                "source_id": previous.get("source_id"),
                            })
                        else:
                            row = dict(previous)
                            row.update({
                                "status": "missing",
                                "misses": misses,
                                "last_seen_at": now,
                                "valid_to": None,
                                "updated_at": now,
                            })
                            pending[(index_id, entry_key)] = row

            self._append_records("index_entry", pending.values())
            for change in changes:
                change["change_id"] = self._next_id("index_change", "change_id")
            self._append_records("index_change", changes)

            stats = self.index_entry_stats(index_id)
            summary = {
                "revision": revision,
                "entries_seen": len(snapshot),
                "added": len(added),
                "updated": len(updated),
                "restored": len(restored),
                "removed": len(missing),
                "delisted": len(delisted),
                "unchanged": unchanged,
                "profiles_queued": sum(
                    1 for entry in added
                    if (entry.get("profile_status") or "pending") == "pending"
                ),
                "entries_total": stats["total"],
                "active": stats["active"],
                "missing_total": stats["missing"],
                "delisted_total": stats["delisted"],
            }
            definition_row = self._table("index_def").get((index_id,)) or {}
            definition_row.update({
                "revision": revision,
                "entries": stats["total"],
                "active": stats["active"],
                "missing": stats["missing"],
                "delisted": stats["delisted"],
                "pending_profiles": stats["pending_profiles"],
                "last_refresh_at": now,
                "last_status": "ok",
                "last_summary": json.dumps(summary, separators=(",", ":")),
                "updated_at": now,
            })
            self._append_records("index_def", [definition_row])
        return {
            **summary,
            "added_entries": added,
            "updated_entries": updated,
            "restored_entries": restored,
            "missing_entries": missing,
            "delisted_entries": delisted,
        }

    def record_index_refresh(
        self,
        index_id: str,
        *,
        started_at: str,
        status: str,
        counts: dict[str, Any] | None = None,
        requests: int = 0,
        error: str = "",
        details: dict[str, Any] | None = None,
    ) -> int:
        """Persist one index-refresh audit row."""
        counts = counts or {}
        with self._lock:
            refresh_id = self._next_id("index_refresh", "refresh_id")
            row = _row_columns(_INDEX_REFRESH_COLUMNS, {
                "refresh_id": refresh_id,
                "index_id": index_id,
                "started_at": started_at,
                "finished_at": self._now_iso(),
                "status": status,
                "entries_seen": int(counts.get("entries_seen") or 0),
                "added": int(counts.get("added") or 0),
                "updated": int(counts.get("updated") or 0),
                "removed": int(counts.get("removed") or 0),
                "restored": int(counts.get("restored") or 0),
                "delisted": int(counts.get("delisted") or 0),
                "profiles_queued": int(counts.get("profiles_queued") or 0),
                "requests": int(requests),
                "error": str(error or "")[:800],
                "details": json.dumps(
                    details or {}, separators=(",", ":"), default=str,
                ),
            })
            self._append_records("index_refresh", [row])
        return refresh_id

    def list_index_refreshes(self, index_id: str, limit: int = 10) -> list[dict[str, Any]]:
        """Recent refresh runs for one index, newest first."""
        with self._lock:
            rows = [
                dict(row) for row in self._table("index_refresh").all()
                if row.get("index_id") == index_id
            ]
        rows.sort(key=lambda row: int(row.get("refresh_id") or 0), reverse=True)
        rows = rows[:max(1, int(limit))]
        for row in rows:
            row["details"] = _decode(row.get("details"), {})
        return rows

    def index_entry_stats(self, index_id: str) -> dict[str, Any]:
        """Aggregate entry counts by status and market for one index."""
        with self._lock:
            rows = [
                row for row in self._table("index_entry").all()
                if row.get("index_id") == index_id
            ]
        by_status: dict[str, int] = {}
        for row in rows:
            status = str(row.get("status"))
            by_status[status] = by_status.get(status, 0) + 1
        active_markets: dict[str, int] = {}
        for row in rows:
            if str(row.get("status")) != "active":
                continue
            market = str(row.get("market"))
            active_markets[market] = active_markets.get(market, 0) + 1
        by_market = {
            market: active_markets[market]
            for market in sorted(active_markets, key=lambda key: (-active_markets[key], key))
        }
        pending = sum(
            1 for row in rows
            if str(row.get("status")) == "active"
            and str(row.get("profile_status")) == "pending"
        )
        return {
            "total": sum(by_status.values()),
            "active": by_status.get("active", 0),
            "missing": by_status.get("missing", 0),
            "delisted": by_status.get("delisted", 0),
            "pending_profiles": pending,
            "by_status": by_status,
            "by_market": by_market,
        }

    def list_index_entries(
        self,
        index_id: str,
        *,
        market: str | None = None,
        status: str | None = None,
        profile_status: str | None = None,
        query: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> dict[str, Any]:
        """Page through one index's entries with optional filters."""
        with self._lock:
            rows = [
                dict(row) for row in self._table("index_entry").all()
                if row.get("index_id") == index_id
            ]
        if market:
            wanted = str(market).strip().upper()
            rows = [row for row in rows if str(row.get("market") or "").upper() == wanted]
        if status:
            wanted = str(status).strip().lower()
            rows = [row for row in rows if row.get("status") == wanted]
        if profile_status:
            wanted = str(profile_status).strip().lower()
            rows = [row for row in rows if row.get("profile_status") == wanted]
        if query:
            pattern = f"%{query.strip()}%"
            rows = [
                row for row in rows
                if _like_match(row.get("entity_id"), pattern)
                or _like_match(_payload_name(row.get("payload")), pattern)
            ]
        total = len(rows)
        rows.sort(key=lambda row: (
            _number_text(row.get("market")), _number_text(row.get("entity_id")),
        ))
        start = max(0, int(offset))
        end = start + max(1, min(10000, int(limit)))
        entries = []
        for row in rows[start:end]:
            row["payload"] = _decode(row.get("payload"), {})
            entries.append(row)
        return {"entries": entries, "total": total}

    def get_index_entry(self, index_id: str, entry_key: str) -> dict[str, Any] | None:
        """Read one index entry by its stable key."""
        with self._lock:
            row = self._table("index_entry").get((index_id, entry_key))
        if row is None:
            return None
        row["payload"] = _decode(row.get("payload"), {})
        return row

    def list_index_changes(
        self, index_id: str, *, limit: int = 50, since_change_id: int | None = None,
    ) -> list[dict[str, Any]]:
        """Recent change-log rows for one index, newest first."""
        with self._lock:
            rows = [
                dict(row) for row in self._table("index_change").all()
                if row.get("index_id") == index_id
            ]
        if since_change_id is not None:
            threshold = int(since_change_id)
            rows = [row for row in rows if int(row.get("change_id") or 0) > threshold]
        rows.sort(key=lambda row: int(row.get("change_id") or 0), reverse=True)
        rows = rows[:max(1, min(500, int(limit)))]
        for row in rows:
            row["changed_fields"] = _decode(row.get("changed_fields"), [])
        return rows

    def entries_needing_profiles(self, index_id: str, limit: int = 20) -> list[dict[str, Any]]:
        """Active entries whose company profile still needs collection."""
        wanted = max(1, int(limit))
        with self._lock:
            rows = [
                dict(row) for row in self._table("index_entry").all()
                if row.get("index_id") == index_id
                and row.get("status") == "active"
                and row.get("profile_status") == "pending"
            ]
        rows.sort(key=lambda row: (
            int(row.get("profile_attempts") or 0),
            _number_text(row.get("market")),
            _number_text(row.get("entity_id")),
        ))
        rows = rows[:max(1, min(500, wanted * 4))]
        entries = []
        for row in rows[:wanted]:
            row["payload"] = _decode(row.get("payload"), {})
            entries.append(row)
        return entries

    def update_index_profile(
        self,
        index_id: str,
        entry_key: str,
        *,
        profile_status: str,
        synced_at: str | None = None,
        error: str | None = None,
        increment_attempt: bool = False,
    ) -> None:
        """Mark one index entry's profile collection state."""
        with self._lock:
            row = self._table("index_entry").get((index_id, entry_key))
            if row is None:
                return
            row["profile_status"] = profile_status
            if synced_at is not None:
                row["profile_synced_at"] = synced_at
            row["profile_error"] = (error or "")[:500]
            row["profile_attempts"] = int(row.get("profile_attempts") or 0) + (
                1 if increment_attempt else 0
            )
            row["updated_at"] = self._now_iso()
            self._append_records("index_entry", [row])

    # ------------------------------------------------------- company profiles

    def upsert_company_profile(self, row: dict[str, Any]) -> None:
        """Insert or replace one collected company profile."""
        payload = {
            column: row.get(column) for column in _COMPANY_PROFILE_COLUMNS
        }
        for json_column in ("former_names", "tickers", "exchanges"):
            payload[json_column] = json.dumps(
                payload.get(json_column) or [], separators=(",", ":"), default=str,
            )
        payload["fetched_at"] = payload.get("fetched_at") or self._now_iso()
        with self._lock:
            existing = self._table("company_profile").get(
                (payload.get("entity_id"),),
            )
            if existing is not None:
                merged = dict(existing)
                merged.update(payload)
                payload = merged
            self._append_records("company_profile", [payload])

    def get_company_profile(self, entity_id: str) -> dict[str, Any] | None:
        """Read one collected company profile with decoded JSON columns."""
        with self._lock:
            row = self._table("company_profile").get((entity_id,))
        if row is None:
            return None
        for key in ("former_names", "tickers", "exchanges"):
            row[key] = _decode(row.get(key), [])
        return row

    def list_company_profiles(self, limit: int = 50, offset: int = 0) -> list[dict[str, Any]]:
        """Page through collected company profiles."""
        with self._lock:
            rows = self._table("company_profile").all()
        rows.sort(key=lambda row: _number_text(row.get("fetched_at")), reverse=True)
        start = max(0, int(offset))
        end = start + max(1, min(500, int(limit)))
        selected = rows[start:end]
        for row in selected:
            for key in ("former_names", "tickers", "exchanges"):
                row[key] = _decode(row.get(key), [])
        return selected

    # --------------------------------------------------------------- coverage

    def _bar_count(self) -> int:
        """Total stored bars across the intervals the collectors write."""
        if self._bar_count_cache is not None:
            return self._bar_count_cache
        if (
            not self._repository._bars_loaded_all
            and "bars" in self._counts_cache
        ):
            self._bar_count_cache = self._counts_cache["bars"]
            return self._bar_count_cache
        total = 0
        for interval in sorted(self._bar_intervals):
            coverage = self._repository.bar_coverage_since("0000-01-01", interval)
            total += sum(int(entry.get("count") or 0) for entry in coverage.values())
        self._bar_count_cache = total
        return total

    def _latest_bar_ts(self) -> str | None:
        """Latest stored bar timestamp across all known intervals."""
        if not self._repository._bars_loaded_all and self._latest_bar_cache:
            return self._latest_bar_cache
        latest: str | None = None
        for interval in sorted(self._bar_intervals):
            for ts in self._repository.latest_bar_map(interval).values():
                text = _number_text(ts)
                if latest is None or text > latest:
                    latest = text
        if latest:
            self._latest_bar_cache = latest
            self._save_counts_cache()
        return latest

    def table_counts(self) -> dict[str, int]:
        """Row counts for the tables the coverage UI reports."""
        tables = {
            "exchanges": "ref_exchange",
            "instruments": "ref_instrument",
            "indices": "ref_index",
            "index_constituents": "ref_index_constituent",
            "commodity_roots": "ref_commodity_root",
            "commodity_contracts": "ref_commodity_contract",
            "aliases": "ref_alias",
            "news_sources": "news_source",
            "news_articles": "news_article",
            "news_entities": "news_entity",
            "indices_defined": "index_def",
            "index_entries": "index_entry",
            "index_changes": "index_change",
            "index_refreshes": "index_refresh",
            "company_profiles": "company_profile",
        }
        with self._lock:
            counts: dict[str, int] = {}
            for label, table_name in tables.items():
                if self._tables.is_loaded(table_name):
                    value = self._table(table_name).count()
                elif label in self._counts_cache:
                    value = self._counts_cache[label]
                else:
                    value = self._table(table_name).count()
                counts[label] = value
            observations = "market_quote_observation"
            if self._tables.is_loaded(observations):
                counts["quote_observations"] = self._table(observations).count()
            elif "quote_observations" in self._counts_cache:
                counts["quote_observations"] = self._counts_cache[
                    "quote_observations"
                ]
            else:
                counts["quote_observations"] = self._table(observations).count()
            self._load_quote_index()
            counts["quote_latest"] = len(self._quote_rows)
            if self._repository._bars_loaded_all:
                counts["bars"] = self._bar_count()
            elif "bars" in self._counts_cache:
                counts["bars"] = self._counts_cache["bars"]
            else:
                counts["bars"] = self._bar_count()
            self._counts_cache.update(counts)
            self._save_counts_cache()
        return counts

    def coverage(self) -> dict[str, Any]:
        """Domain coverage with freshness and source health for the Data tab."""
        with self._lock:
            counts = self.table_counts()
            latest_bar = self._latest_bar_ts()
            news_rows = self._table("news_article").all()
            latest_news = max(
                (_number_text(row.get("published_at")) for row in news_rows),
                default=None,
            )
            self._load_quote_index()
            latest_quote = max(
                (_number_text(row.get("ts")) for row in self._quote_rows.values()),
                default=None,
            )
            sources = self.list_sources()
            runs = self.list_runs(limit=5)
            index_rows = self._table("index_def").all()
            index_entries = sum(int(row.get("entries") or 0) for row in index_rows)
            index_active = sum(int(row.get("active") or 0) for row in index_rows)
            index_pending = sum(
                int(row.get("pending_profiles") or 0) for row in index_rows
            )
        return {
            "domains": {
                "reference": {
                    "exchanges": counts["exchanges"],
                    "instruments": counts["instruments"],
                    "indices": counts["indices"],
                    "index_constituents": counts["index_constituents"],
                    "commodity_roots": counts["commodity_roots"],
                    "commodity_contracts": counts["commodity_contracts"],
                    "aliases": counts["aliases"],
                    "instruments_by_mic": self.instrument_counts_by_mic(),
                },
                "market": {
                    "bars": counts["bars"],
                    "series": counts["quote_latest"],
                    "quote_observations": counts["quote_observations"],
                    "latest_bar_ts": latest_bar,
                    "latest_quote_ts": latest_quote,
                },
                "news": {
                    "sources": counts["news_sources"],
                    "articles": counts["news_articles"],
                    "entity_links": counts["news_entities"],
                    "latest_published_at": latest_news,
                },
                "index": {
                    "indices": counts["indices_defined"],
                    "entries": index_entries,
                    "active_entries": index_active,
                    "pending_profiles": index_pending,
                    "changes": counts["index_changes"],
                    "company_profiles": counts["company_profiles"],
                    "refreshes": counts["index_refreshes"],
                },
            },
            "sources": [
                {
                    "source_id": source.get("source_id"),
                    "domain": source.get("domain"),
                    "kind": source.get("kind"),
                    "enabled": bool(source.get("enabled")),
                    "used_day": source.get("used_day"),
                    "max_per_day": source.get("max_per_day"),
                    "used_hour": source.get("used_hour"),
                    "max_per_hour": source.get("max_per_hour"),
                    "circuit_open_until": source.get("circuit_open_until"),
                    "last_success_at": source.get("last_success_at"),
                    "last_error": source.get("last_error"),
                }
                for source in sources
            ],
            "runs": runs,
            "schema_version": self.schema_version,
        }

    def instrument_counts_by_mic(self) -> dict[str, int]:
        """Instrument totals grouped by exchange MIC."""
        with self._lock:
            rows = self._table("ref_instrument").all()
        counts: dict[str, int] = {}
        for row in rows:
            mic = str(row.get("mic"))
            counts[mic] = counts.get(mic, 0) + 1
        return {
            mic: counts[mic]
            for mic in sorted(counts, key=lambda key: (-counts[key], key))
        }

    def prune(self, raw_days: float = 7, observation_days: float = 14) -> dict[str, int]:
        """Apply retention policies and return removed counts."""
        return {
            "raw_documents": self.prune_raw_documents(keep_days=raw_days),
            "quote_observations": self.prune_quote_observations(keep_days=observation_days),
        }


__all__ = ["BAR_INTERVALS", "JsonlWarehouse", "SCHEMA_VERSION", "TABLE_COLUMNS"]
