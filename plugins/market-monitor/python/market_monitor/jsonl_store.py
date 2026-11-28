"""JSONL-backed application state store for the market monitor.

:class:`JsonlStore` is a drop-in replacement for
:class:`market_monitor.store.Store` that never touches SQLite.  The constructor
keeps the old calling convention (a path such as ``market-monitor.db``), but the
path only identifies the data root: the parent directory holds the durable
state.

Application state lives under ``<data-root>/state/cache`` as append-only JSONL
tables with latest-record-wins semantics (see :mod:`market_monitor.jsonl_io`)::

    state/cache/instruments.jsonl
    state/cache/watchlist.jsonl
    state/cache/settings.jsonl
    state/cache/quote_cache.jsonl
    state/cache/alerts.jsonl
    state/cache/alert_events.jsonl
    state/cache/positions.jsonl
    state/cache/meta.jsonl

Market bars and real-time quote snapshots live in the shared repository at
``<data-root>/market/<CODE>/<date>/``.  Bars are read and written through
:func:`market_monitor.market_repository.market_repository`; quote snapshots are
mirrored there so a new store instance on the same root (or any other reader of
the repository) sees the same real-time data.

The class is thread-safe (one re-entrant lock) and every write is appended or
atomically replaced by :mod:`market_monitor.jsonl_io`.  No network access and no
third-party packages are used.
"""

from __future__ import annotations

import json
import os
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

from .jsonl_io import JsonlTable, state_path
from .market_repository import market_repository

#: Schema version stored in ``meta`` (mirrors ``store.SCHEMA_VERSION``).
SCHEMA_VERSION = 2

#: Persisted settings defaults (mirrors ``store.DEFAULT_SETTINGS``).
DEFAULT_SETTINGS: dict[str, Any] = {
    "provider": "auto",
    "poll_seconds": 15,
    "benchmark": "^GSPC",
    "base_currency": "USD",
    "auto_refresh": True,
}

#: Logical scope below the data root that holds application-state tables.
_STATE_SCOPE = "cache"

#: Intervals written by the engine (mirrors ``providers.base.VALID_INTERVALS``).
_MARKET_INTERVALS: tuple[str, ...] = ("1d", "5m", "30m")

#: Whitelisted alert-rule fields accepted by :meth:`JsonlStore.update_rule`.
_RULE_UPDATE_FIELDS: tuple[str, ...] = (
    "threshold",
    "note",
    "enabled",
    "cooldown_s",
    "params",
)


def utc_now_iso() -> str:
    """Return the current UTC time as an ISO-8601 string ending in ``Z``."""
    return datetime.now(tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def iso_to_epoch(value: Any) -> float | None:
    """Parse an ISO-8601 UTC timestamp into epoch seconds (``None`` if invalid)."""
    if not isinstance(value, str) or not value:
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        moment = datetime.fromisoformat(text)
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment.timestamp()


def new_id() -> str:
    """Return a 12-character lowercase hex identifier."""
    return uuid.uuid4().hex[:12]


def _text(value: Any) -> str:
    """Return ``value`` as text, mapping ``None`` to an empty string."""
    return "" if value is None else str(value)


def _json_value(value: Any, *, stringify: bool = False) -> Any:
    """Round-trip ``value`` through JSON, mirroring the old TEXT columns.

    ``stringify`` maps non-JSON values to strings, matching the old quote-cache
    payload serialization (``json.dumps(..., default=str)``); table values use
    the strict mode so an unserializable value raises like the old SQL binding.
    """
    if stringify:
        return json.loads(json.dumps(value, default=str))
    return json.loads(json.dumps(value))


def _contains_synthetic(value: Any) -> bool:
    """Return ``True`` when ``value`` names the synthetic simulator."""
    return "synthetic" in _text(value).lower()


class _MemoryTable:
    """In-memory equivalent of :class:`~.jsonl_io.JsonlTable` for ``:memory:``.

    It exposes the subset of the ``JsonlTable`` API used by :class:`JsonlStore`
    with the same latest-record-wins semantics, but never touches the file
    system.
    """

    def __init__(self, key_fields: Sequence[str]) -> None:
        self.key_fields = tuple(key_fields)
        self._rows: dict[tuple[Any, ...], dict[str, Any]] = {}

    def _key(self, record: Mapping[str, Any]) -> tuple[Any, ...]:
        return tuple(record.get(field) for field in self.key_fields)

    def get(self, key: Mapping[str, Any] | Sequence[Any]) -> dict[str, Any] | None:
        values = (
            tuple(key.get(field) for field in self.key_fields)
            if isinstance(key, Mapping)
            else tuple(key)
        )
        row = self._rows.get(values)
        return dict(row) if row is not None else None

    def all(self) -> list[dict[str, Any]]:
        return [dict(row) for row in self._rows.values()]

    def values(self) -> Iterable[dict[str, Any]]:
        return self._rows.values()

    def count(self) -> int:
        return len(self._rows)

    def put(
        self, record: Mapping[str, Any], *, write: bool = True
    ) -> dict[str, Any]:
        row = dict(record)
        self._rows[self._key(row)] = row
        return row

    def put_many(
        self, records: Iterable[Mapping[str, Any]], *, write: bool = True
    ) -> int:
        count = 0
        for record in records:
            self.put(record)
            count += 1
        return count

    def delete(
        self, key: Mapping[str, Any] | Sequence[Any], *, write: bool = True
    ) -> bool:
        values = (
            tuple(key.get(field) for field in self.key_fields)
            if isinstance(key, Mapping)
            else tuple(key)
        )
        return self._rows.pop(values, None) is not None

    def replace_all(self, records: Iterable[Mapping[str, Any]]) -> int:
        self._rows = {self._key(record): dict(record) for record in records}
        return len(self._rows)

    def reload(self) -> None:
        """No-op: an in-memory table has no durable source to reload."""

    def compact(self) -> int:
        """No-op: an in-memory table has no duplicate records to compact."""
        return len(self._rows)

    def clear(self) -> None:
        """Drop every row (used when a ``:memory:`` store is closed)."""
        self._rows.clear()

    def __len__(self) -> int:
        return len(self._rows)


class JsonlStore:
    """JSONL-backed state store (instruments, bars, alerts, portfolio).

    The constructor accepts the same database path as
    :class:`market_monitor.store.Store`.  The file itself is not created; its
    parent directory becomes the data root for the JSONL layout.  Pass
    ``":memory:"`` to keep all tables and market data in memory.
    """

    def __init__(self, database_path: str | os.PathLike[str]) -> None:
        self.path = Path(database_path)
        self._memory = str(database_path).strip() == ":memory:"
        self._lock = threading.RLock()
        self._closed = False
        self.root: Path | None = None
        if self._memory:
            self._repo = market_repository(None, memory=True)
        else:
            raw_path = Path(database_path)
            if raw_path.name.lower().endswith(".db"):
                self.root = raw_path.parent
            else:
                self.root = raw_path
            self.root.mkdir(parents=True, exist_ok=True)
            self._repo = market_repository(self.root)
        self._instruments = self._open_table("instruments", ("symbol",))
        self._watchlist = self._open_table("watchlist", ("symbol",))
        self._settings = self._open_table("settings", ("key",))
        self._quote_cache = self._open_table("quote_cache", ("symbol",))
        self._alerts = self._open_table("alerts", ("id",))
        self._alert_events = self._open_table("alert_events", ("id",))
        self._positions = self._open_table("positions", ("symbol",))
        self._meta = self._open_table("meta", ("key",))
        self._tables: tuple[JsonlTable | _MemoryTable, ...] = (
            self._instruments,
            self._watchlist,
            self._settings,
            self._quote_cache,
            self._alerts,
            self._alert_events,
            self._positions,
            self._meta,
        )
        if self.get_meta("schema_version") != SCHEMA_VERSION:
            self.set_meta("schema_version", SCHEMA_VERSION)

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------
    def close(self) -> None:
        """Release resources and clear in-memory state (idempotent)."""
        with self._lock:
            if self._closed:
                return
            self._closed = True
            if self._memory:
                for table in self._tables:
                    if isinstance(table, _MemoryTable):
                        table.clear()
                # Drop the in-memory market repository as well: a closed
                # ``:memory:`` store must not keep a second copy of its rows.
                self._repo = market_repository(None, memory=True)
            else:
                self._repo.close()

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------
    def _open_table(
        self, name: str, key_fields: Sequence[str]
    ) -> JsonlTable | _MemoryTable:
        """Open one application-state table, in memory or under the cache."""
        if self._memory:
            return _MemoryTable(key_fields)
        assert self.root is not None  # noqa: S101 - set for file-backed stores
        return JsonlTable(state_path(self.root, _STATE_SCOPE, name), key_fields)

    @staticmethod
    def _put(
        table: JsonlTable | _MemoryTable, record: Mapping[str, Any]
    ) -> dict[str, Any]:
        """Write one record and restore the in-memory index on failure."""
        try:
            return table.put(record)
        except Exception:
            table.reload()
            raise

    @staticmethod
    def _delete(
        table: JsonlTable | _MemoryTable,
        key: Mapping[str, Any] | Sequence[Any],
    ) -> bool:
        """Delete one record and restore the in-memory index on failure."""
        try:
            return table.delete(key)
        except Exception:
            table.reload()
            raise

    @staticmethod
    def _instrument_payload(record: Mapping[str, Any]) -> dict[str, Any]:
        """Return one instrument row in the old Store shape."""
        return {
            "symbol": _text(record.get("symbol")),
            "name": _text(record.get("name")),
            "exchange": _text(record.get("exchange")),
            "type": _text(record.get("type")),
            "sector": _text(record.get("sector")),
            "currency": _text(record.get("currency")),
        }

    def _watch_item(
        self, record: Mapping[str, Any], *, fallback_name: bool = True
    ) -> dict[str, Any]:
        """Return one watchlist row in the old Store shape."""
        symbol = _text(record.get("symbol"))
        instrument = self._instruments.get((symbol,))
        name = symbol
        if instrument is not None:
            name = _text(instrument.get("name"))
            if fallback_name and not name:
                name = symbol
        return {
            "symbol": symbol,
            "name": name,
            "order": int(record.get("order_index") or 0),
            "note": _text(record.get("note")),
            "added_at": _text(record.get("added_at")),
        }

    @staticmethod
    def _watch_sort_key(record: Mapping[str, Any]) -> tuple[int, str]:
        """Order watchlist rows by stored position, then symbol."""
        return (int(record.get("order_index") or 0), _text(record.get("symbol")))

    @staticmethod
    def _rule_payload(record: Mapping[str, Any]) -> dict[str, Any]:
        """Return one alert-rule row in the old Store shape."""
        params = record.get("params")
        if not isinstance(params, dict):
            params = {}
        cooldown = record.get("cooldown_s")
        return {
            "id": _text(record.get("id")),
            "symbol": _text(record.get("symbol")),
            "kind": _text(record.get("kind")),
            "threshold": record.get("threshold"),
            "params": params,
            "note": _text(record.get("note")),
            "enabled": bool(record.get("enabled", True)),
            "cooldown_s": 3600 if cooldown is None else int(cooldown),
            "created_at": _text(record.get("created_at")),
            "last_triggered_at": record.get("last_triggered_at"),
        }

    @staticmethod
    def _event_payload(record: Mapping[str, Any]) -> dict[str, Any]:
        """Return one alert-event row in the old Store shape."""
        severity = record.get("severity", "info")
        return {
            "id": _text(record.get("id")),
            "rule_id": record.get("rule_id"),
            "symbol": _text(record.get("symbol")),
            "kind": _text(record.get("kind")),
            "severity": "info" if severity is None else _text(severity),
            "message": _text(record.get("message")),
            "value": record.get("value"),
            "threshold": record.get("threshold"),
            "ts": _text(record.get("ts")),
            "acknowledged": bool(record.get("acknowledged")),
        }

    @staticmethod
    def _position_payload(record: Mapping[str, Any]) -> dict[str, Any]:
        """Return one portfolio position in the old Store shape."""
        return {
            "symbol": _text(record.get("symbol")),
            "quantity": float(record.get("quantity") or 0.0),
            "avg_cost": float(record.get("avg_cost") or 0.0),
            "updated_at": _text(record.get("updated_at")),
        }

    @staticmethod
    def _store_bar(
        record: Mapping[str, Any], *, include_source: bool = False
    ) -> dict[str, Any]:
        """Adapt a canonical repository bar to the old Store bar shape."""
        bar = {
            "t": _text(record.get("ts")),
            "o": record.get("open"),
            "h": record.get("high"),
            "l": record.get("low"),
            "c": record.get("close"),
            "v": record.get("volume"),
        }
        if include_source:
            bar["source"] = _text(
                record.get("source_id") or record.get("source")
            )
        return bar

    @staticmethod
    def _canonical_bar(bar: Mapping[str, Any], source: str) -> dict[str, Any]:
        """Adapt an old-style bar (``t``/``o``/...) to repository column names."""
        ts = bar.get("ts")
        if ts is None:
            ts = bar.get("t")
        open_price = bar.get("open")
        if open_price is None:
            open_price = bar.get("o")
        high = bar.get("high")
        if high is None:
            high = bar.get("h")
        low = bar.get("low")
        if low is None:
            low = bar.get("l")
        close = bar.get("close")
        if close is None:
            close = bar.get("c")
        volume = bar.get("volume")
        if volume is None and "v" in bar:
            volume = bar.get("v")
        if volume is None and "volume" not in bar and "v" not in bar:
            volume = 0.0
        return {
            "ts": _text(ts),
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": volume,
            "source_id": _text(source),
        }

    # ------------------------------------------------------------------
    # Instruments
    # ------------------------------------------------------------------
    def seed_instruments(self, instruments: Iterable[Mapping[str, Any]]) -> None:
        """Insert catalog instruments that are not stored yet."""
        records: list[dict[str, Any]] = []
        for item in instruments:
            records.append(
                {
                    "symbol": _text(item["symbol"]),
                    "name": _text(item.get("name")),
                    "exchange": _text(item.get("exchange")),
                    "type": _text(item.get("type")),
                    "sector": _text(item.get("sector")),
                    "currency": _text(item.get("currency", "USD")),
                }
            )
        if not records:
            return
        with self._lock:
            for record in records:
                if self._instruments.get((record["symbol"],)) is not None:
                    continue
                self._put(self._instruments, record)

    def ensure_instrument(
        self,
        symbol: str,
        name: str | None = None,
        exchange: str = "",
        type_: str = "stock",
        sector: str = "Unknown",
        currency: str = "USD",
    ) -> None:
        """Insert a minimal instrument row for ``symbol`` when unknown."""
        key = (_text(symbol),)
        with self._lock:
            if self._instruments.get(key) is not None:
                return
            self._put(
                self._instruments,
                {
                    "symbol": key[0],
                    "name": _text(name or symbol),
                    "exchange": _text(exchange),
                    "type": _text(type_),
                    "sector": _text(sector),
                    "currency": _text(currency),
                },
            )

    def get_instrument(self, symbol: str) -> dict[str, Any] | None:
        """Return stored instrument metadata (or ``None``)."""
        with self._lock:
            record = self._instruments.get((_text(symbol),))
        return self._instrument_payload(record) if record is not None else None

    def has_instrument(self, symbol: str) -> bool:
        """Return ``True`` when instrument metadata exists for ``symbol``."""
        with self._lock:
            return self._instruments.get((_text(symbol),)) is not None

    def list_instruments(self) -> list[dict[str, Any]]:
        """Return all stored instrument rows ordered by symbol."""
        with self._lock:
            records = self._instruments.all()
        records.sort(key=lambda record: _text(record.get("symbol")))
        return [self._instrument_payload(record) for record in records]

    # ------------------------------------------------------------------
    # Watchlist
    # ------------------------------------------------------------------
    def list_watchlist(self) -> list[dict[str, Any]]:
        """Return watch items ordered by their stored position."""
        with self._lock:
            records = self._watchlist.all()
            records.sort(key=self._watch_sort_key)
            return [self._watch_item(record) for record in records]

    def watchlist_symbols(self) -> list[str]:
        """Return watchlist symbols in display order."""
        with self._lock:
            records = self._watchlist.all()
        records.sort(key=self._watch_sort_key)
        return [_text(record.get("symbol")) for record in records]

    def is_watched(self, symbol: str) -> bool:
        """Return ``True`` when ``symbol`` is on the watchlist."""
        with self._lock:
            return self._watchlist.get((_text(symbol),)) is not None

    def add_watch(self, symbol: str, note: str = "") -> tuple[dict[str, Any], bool]:
        """Add ``symbol`` to the watchlist, returning ``(item, created)``."""
        key = (_text(symbol),)
        with self._lock:
            existing = self._watchlist.get(key)
            if existing is not None:
                return self._watch_item(existing), False
            order_index = max(
                (
                    int(record.get("order_index") or 0)
                    for record in self._watchlist.values()
                ),
                default=-1,
            ) + 1
            record = {
                "symbol": key[0],
                "order_index": order_index,
                "note": _text(note),
                "added_at": utc_now_iso(),
            }
            self._put(self._watchlist, record)
            return self._watch_item(record, fallback_name=False), True

    def remove_watch(self, symbol: str) -> bool:
        """Remove ``symbol`` from the watchlist, returning whether it existed."""
        with self._lock:
            return self._delete(self._watchlist, (_text(symbol),))

    def set_watch_note(self, symbol: str, note: str) -> dict[str, Any] | None:
        """Update the note of a watched symbol (``None`` when not watched)."""
        key = (_text(symbol),)
        with self._lock:
            existing = self._watchlist.get(key)
            if existing is None:
                return None
            record = dict(existing)
            record["note"] = _text(note)
            self._put(self._watchlist, record)
            return self._watch_item(record)

    # ------------------------------------------------------------------
    # Bars (delegated to the shared market repository)
    # ------------------------------------------------------------------
    def upsert_bars(
        self,
        symbol: str,
        interval: str,
        bars: Iterable[Mapping[str, Any]],
        source: str,
    ) -> int:
        """Insert or update bar rows, returning the number of rows written."""
        prepared = [
            self._canonical_bar(bar, source)
            for bar in bars
        ]
        if not prepared:
            return 0
        with self._lock:
            return int(self._repo.upsert_bars(symbol, interval, prepared))

    def replace_bars(
        self,
        symbol: str,
        interval: str,
        bars: Iterable[Mapping[str, Any]],
        source: str,
    ) -> int:
        """Replace every stored bar for ``symbol``/``interval`` only."""
        prepared = [
            self._canonical_bar(bar, source)
            for bar in bars
        ]
        with self._lock:
            return int(self._repo.replace_bars(symbol, interval, prepared))

    def get_bars(
        self,
        symbol: str,
        interval: str,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        """Return bars for ``symbol``/``interval`` in ascending time order."""
        with self._lock:
            rows = self._repo.get_bars(symbol, interval, limit)
            return [self._store_bar(row) for row in rows]

    def read_bars_from_disk(
        self,
        symbol: str,
        interval: str,
        limit: int | None = None,
    ) -> list[dict[str, Any]]:
        """Read bars back from the market JSONL files after a write."""
        with self._lock:
            rows = self._repo.read_bars_from_disk(symbol, interval, limit)
            return [self._store_bar(row) for row in rows]

    def read_quote_cache_from_disk(self, symbol: str) -> dict[str, Any] | None:
        """Reload the quote table from JSONL and return the persisted quote."""
        with self._lock:
            reload = getattr(self._quote_cache, "reload", None)
            if callable(reload):
                reload()
            return self.get_quote_cache(symbol)

    def latest_bar(self, symbol: str, interval: str) -> dict[str, Any] | None:
        """Return the most recent stored bar for ``symbol``/``interval``."""
        with self._lock:
            row = self._repo.latest_bar(symbol, interval)
        if row is None:
            return None
        return self._store_bar(row, include_source=True)

    def has_bars(self, symbol: str) -> bool:
        """Return ``True`` when any bar is stored for ``symbol``."""
        with self._lock:
            return self._repo.has_bars(symbol)

    def purge_synthetic_market_cache(self) -> dict[str, int]:
        """Delete cached bars/quotes that came from the simulator.

        The hot cache is disposable and may predate a policy switch to
        real-data-only.  Removing simulator rows prevents an old synthetic quote
        or bar window from being replayed as if it were market data.
        """
        with self._lock:
            bars = self._purge_synthetic_bars()
            quotes = self._purge_synthetic_quotes()
        return {"bars": max(0, bars), "quotes": max(0, quotes)}

    def _purge_synthetic_bars(self) -> int:
        """Delete synthetic bars from the repository, returning the count."""
        targets: set[tuple[str, str]] = set()
        for interval in _MARKET_INTERVALS:
            for identity in self._repo.latest_bar_map(interval):
                targets.add((self._repo.code_for(identity), interval))
        removed = 0
        for code, interval in sorted(targets):
            rows = self._repo.get_bars(code, interval)
            kept = [
                row for row in rows
                if not _contains_synthetic(
                    row.get("source_id") or row.get("source")
                )
            ]
            if len(kept) == len(rows):
                continue
            removed += len(rows) - len(kept)
            self._repo.replace_bars(code, interval, kept, code=code)
        return removed

    def _purge_synthetic_quotes(self) -> int:
        """Delete synthetic quote-cache records, returning the count."""
        removed = 0
        for record in self._quote_cache.all():
            if not (
                _contains_synthetic(record.get("provider"))
                or _contains_synthetic(record.get("source"))
            ):
                continue
            symbol = _text(record.get("symbol"))
            if not self._delete(self._quote_cache, (symbol,)):
                continue
            removed += 1
            self._repo.delete_quote(symbol)
        return removed

    # ------------------------------------------------------------------
    # Quote cache (persisted before any API response returns a quote)
    # ------------------------------------------------------------------
    def upsert_quote_cache(
        self,
        symbol: str,
        quote: Mapping[str, Any],
        *,
        provider: str,
        updated_at: float,
    ) -> dict[str, Any]:
        """Persist the latest quote payload and return it read back from disk."""
        with self._lock:
            payload = _json_value(dict(quote), stringify=True)
            quote_payload = payload if isinstance(payload, dict) else {}
            provider_text = _text(provider)
            record = {
                "symbol": _text(symbol),
                "payload": quote_payload,
                "provider": provider_text,
                "source": _text(quote.get("source")),
                "as_of": _text(quote.get("as_of")),
                "stale": bool(quote.get("stale")),
                "updated_at": float(updated_at),
            }
            self._publish_quote(symbol, quote_payload, provider_text, updated_at)
            self._put(self._quote_cache, record)
            stored = self.get_quote_cache(symbol)
            if stored is None:  # pragma: no cover - write must be visible
                raise RuntimeError(
                    f"quote cache write for {symbol} was not visible"
                )
            return stored

    def _publish_quote(
        self,
        symbol: str,
        payload: Mapping[str, Any],
        provider: str,
        updated_at: float,
    ) -> None:
        """Mirror a quote into the shared real-time market repository."""
        as_of = _text(payload.get("as_of")) or utc_now_iso()
        self._repo.upsert_quote(
            symbol,
            {
                "type": "quote",
                "symbol": _text(symbol),
                "code": _text(symbol),
                "series_id": _text(symbol),
                "as_of": as_of,
                "observed_at": as_of,
                "price": payload.get("price"),
                "prev_close": payload.get("prev_close"),
                "change_pct": payload.get("change_pct"),
                "volume": payload.get("volume"),
                "currency": payload.get("currency"),
                "source_id": _text(payload.get("source")) or provider,
                "provider": provider,
                "source": _text(payload.get("source")),
                "stale": bool(payload.get("stale")),
                "updated_at": float(updated_at),
                "payload": dict(payload),
            },
        )

    def get_quote_cache(self, symbol: str) -> dict[str, Any] | None:
        """Read the persisted quote for ``symbol`` (payload plus cache metadata)."""
        with self._lock:
            record = self._quote_cache.get((_text(symbol),))
            if record is not None:
                return self._quote_payload(record, symbol)
            mirror = self._repo.get_quote(symbol)
            if mirror is None:
                return None
            return self._quote_payload(mirror, symbol)

    @staticmethod
    def _quote_payload(
        record: Mapping[str, Any], symbol: str
    ) -> dict[str, Any] | None:
        """Convert a quote-cache or repository record to the old Store shape."""
        payload = record.get("payload")
        if not isinstance(payload, dict) or not payload:
            return None
        quote = dict(payload)
        quote["symbol"] = _text(quote.get("symbol") or symbol)
        return {
            "quote": quote,
            "provider": _text(record.get("provider")),
            "source": _text(record.get("source")),
            "as_of": _text(record.get("as_of")),
            "stale": bool(record.get("stale")),
            "updated_at": float(record.get("updated_at") or 0.0),
        }

    # ------------------------------------------------------------------
    # Alert rules
    # ------------------------------------------------------------------
    def add_rule(self, rule: Mapping[str, Any]) -> dict[str, Any]:
        """Persist an alert rule and return the stored representation."""
        rule_id = _text(rule["id"])
        params = _json_value(rule.get("params") or {})
        cooldown = rule.get("cooldown_s")
        record = {
            "id": rule_id,
            "symbol": _text(rule["symbol"]),
            "kind": _text(rule["kind"]),
            "threshold": rule.get("threshold"),
            "params": params,
            "note": _text(rule.get("note")),
            "enabled": bool(rule.get("enabled", True)),
            "cooldown_s": 3600 if cooldown is None else int(cooldown),
            "created_at": _text(rule["created_at"]),
            "last_triggered_at": rule.get("last_triggered_at"),
        }
        with self._lock:
            if self._alerts.get((rule_id,)) is not None:
                raise ValueError(f"alert rule already exists: {rule_id}")
            self._put(self._alerts, record)
        return self._rule_payload(record)

    def list_rules(self) -> list[dict[str, Any]]:
        """Return all alert rules, newest first."""
        with self._lock:
            records = self._alerts.all()
        records.sort(
            key=lambda record: (
                _text(record.get("created_at")),
                _text(record.get("id")),
            ),
            reverse=True,
        )
        return [self._rule_payload(record) for record in records]

    def get_rule(self, rule_id: str) -> dict[str, Any] | None:
        """Return one alert rule (or ``None``)."""
        with self._lock:
            record = self._alerts.get((_text(rule_id),))
        return self._rule_payload(record) if record is not None else None

    def update_rule(
        self, rule_id: str, fields: Mapping[str, Any]
    ) -> dict[str, Any] | None:
        """Update whitelisted alert-rule fields and return the new row."""
        key = (_text(rule_id),)
        with self._lock:
            existing = self._alerts.get(key)
            if existing is None:
                return None
            record = dict(existing)
            changed = False
            for field in _RULE_UPDATE_FIELDS:
                if field not in fields:
                    continue
                value = fields[field]
                if field == "params":
                    record["params"] = _json_value(value or {})
                elif field == "enabled":
                    record["enabled"] = bool(value)
                else:
                    record[field] = value
                changed = True
            if changed:
                self._put(self._alerts, record)
            return self._rule_payload(record)

    def delete_rule(self, rule_id: str) -> bool:
        """Delete an alert rule, returning whether it existed."""
        with self._lock:
            return self._delete(self._alerts, (_text(rule_id),))

    def mark_rule_triggered(self, rule_id: str, timestamp: str) -> None:
        """Record the last trigger timestamp of an alert rule."""
        key = (_text(rule_id),)
        with self._lock:
            existing = self._alerts.get(key)
            if existing is None:
                return
            record = dict(existing)
            record["last_triggered_at"] = timestamp
            self._put(self._alerts, record)

    # ------------------------------------------------------------------
    # Alert events
    # ------------------------------------------------------------------
    def add_event(self, event: Mapping[str, Any]) -> dict[str, Any]:
        """Persist one alert event and return the stored representation."""
        event_id = _text(event["id"])
        severity = event.get("severity", "info")
        record = {
            "id": event_id,
            "rule_id": event.get("rule_id"),
            "symbol": _text(event["symbol"]),
            "kind": _text(event["kind"]),
            "severity": "info" if severity is None else _text(severity),
            "message": _text(event.get("message")),
            "value": event.get("value"),
            "threshold": event.get("threshold"),
            "ts": _text(event["ts"]),
            "acknowledged": bool(event.get("acknowledged")),
        }
        with self._lock:
            if self._alert_events.get((event_id,)) is not None:
                raise ValueError(f"alert event already exists: {event_id}")
            self._put(self._alert_events, record)
        return self._event_payload(record)

    def _get_event(self, event_id: str) -> dict[str, Any] | None:
        """Return one event by id (internal helper)."""
        with self._lock:
            record = self._alert_events.get((_text(event_id),))
        return self._event_payload(record) if record is not None else None

    def list_events(
        self,
        limit: int = 50,
        acknowledged: bool | None = None,
    ) -> list[dict[str, Any]]:
        """Return alert events newest first, optionally filtered by ack state."""
        with self._lock:
            records = self._alert_events.all()
        indexed = list(enumerate(records))
        if acknowledged is not None:
            indexed = [
                item for item in indexed
                if bool(item[1].get("acknowledged")) is acknowledged
            ]
        indexed.sort(
            key=lambda item: (_text(item[1].get("ts")), item[0]),
            reverse=True,
        )
        if limit == 0:
            return []
        if limit > 0:
            indexed = indexed[:limit]
        return [self._event_payload(record) for _index, record in indexed]

    def ack_events(self, ids: Sequence[str]) -> int:
        """Acknowledge the identified events, returning the number updated."""
        if not ids:
            return 0
        updated = 0
        with self._lock:
            for event_id in ids:
                key = (_text(event_id),)
                existing = self._alert_events.get(key)
                if existing is None or bool(existing.get("acknowledged")):
                    continue
                record = dict(existing)
                record["acknowledged"] = True
                self._put(self._alert_events, record)
                updated += 1
        return updated

    def ack_all_events(self) -> int:
        """Acknowledge every unacknowledged event, returning the number updated."""
        updated = 0
        with self._lock:
            for existing in self._alert_events.all():
                if bool(existing.get("acknowledged")):
                    continue
                record = dict(existing)
                record["acknowledged"] = True
                self._put(self._alert_events, record)
                updated += 1
        return updated

    # ------------------------------------------------------------------
    # Portfolio
    # ------------------------------------------------------------------
    def upsert_position(
        self, symbol: str, quantity: float, avg_cost: float
    ) -> dict[str, Any]:
        """Insert or update one portfolio position."""
        key = (_text(symbol),)
        with self._lock:
            self._put(
                self._positions,
                {
                    "symbol": key[0],
                    "quantity": float(quantity),
                    "avg_cost": float(avg_cost),
                    "updated_at": utc_now_iso(),
                },
            )
            stored = self.get_position(symbol)
        if stored is None:  # pragma: no cover - the write above must be visible
            raise RuntimeError(f"position write for {symbol} was not visible")
        return stored

    def list_positions(self) -> list[dict[str, Any]]:
        """Return all portfolio positions ordered by symbol."""
        with self._lock:
            records = self._positions.all()
        records.sort(key=lambda record: _text(record.get("symbol")))
        return [self._position_payload(record) for record in records]

    def get_position(self, symbol: str) -> dict[str, Any] | None:
        """Return one portfolio position (or ``None``)."""
        with self._lock:
            record = self._positions.get((_text(symbol),))
        return self._position_payload(record) if record is not None else None

    def delete_position(self, symbol: str) -> bool:
        """Delete a portfolio position, returning whether it existed."""
        with self._lock:
            return self._delete(self._positions, (_text(symbol),))

    # ------------------------------------------------------------------
    # Settings and meta
    # ------------------------------------------------------------------
    def get_settings(self) -> dict[str, Any]:
        """Return persisted settings merged over the defaults."""
        settings = dict(DEFAULT_SETTINGS)
        with self._lock:
            records = self._settings.all()
        for record in records:
            key = record.get("key")
            if key is None:
                continue
            settings[_text(key)] = record.get("value")
        return settings

    def update_settings(self, values: Mapping[str, Any]) -> dict[str, Any]:
        """Persist setting values and return the merged settings."""
        records = [
            {"key": _text(key), "value": _json_value(value)}
            for key, value in values.items()
        ]
        if records:
            with self._lock:
                for record in records:
                    self._put(self._settings, record)
        return self.get_settings()

    def get_meta(self, key: str, default: Any = None) -> Any:
        """Return a meta value (JSON decoded) or ``default``."""
        with self._lock:
            record = self._meta.get((_text(key),))
        if record is None:
            return default
        return record.get("value", default)

    def set_meta(self, key: str, value: Any) -> None:
        """Persist a meta value as JSON."""
        record = {"key": _text(key), "value": _json_value(value)}
        with self._lock:
            self._put(self._meta, record)


__all__ = [
    "DEFAULT_SETTINGS",
    "JsonlStore",
    "SCHEMA_VERSION",
    "iso_to_epoch",
    "new_id",
    "utc_now_iso",
]
