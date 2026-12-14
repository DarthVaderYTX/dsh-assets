"""File-backed market-data repository partitioned by exchange market.

Layout (all JSONL, one record per line)::

    <data-root>/<MIC>/<CODE>/<YYYY-MM-DD>/points.jsonl
    <data-root>/<MIC>/<CODE>/<YYYY-MM-DD>/realtime.jsonl

The top-level market partition is an exchange MIC (``XNAS`` for Nasdaq,
``XSHG`` for Shanghai, ``XSHE`` for Shenzhen, ``XHKG`` for Hong Kong, ``XSHF``
for SHFE commodities, ...). Each date directory contains both density files:
``points.jsonl`` for the daily (``1d``) point and ``realtime.jsonl`` for
intraday (``5m``/``30m``) bars plus real-time quote snapshots. An empty
density file is still created so the two-file contract always holds.

A derived index at ``<data-root>/state/market/index.jsonl`` allows fast startup
without walking the market tree; it is rebuilt automatically when missing.
"""

from __future__ import annotations

import json
import logging
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping

from .jsonl_io import (
    append_many_jsonl,
    market_code_dir,
    market_day_dir,
    points_path,
    read_jsonl,
    realtime_path,
    safe_code,
    safe_market,
    state_path,
    write_jsonl_atomic,
)

LOGGER = logging.getLogger("market_monitor.market_repository")

_US_MICS = frozenset({"XNAS", "XNYS", "ARCX", "XASE", "BATS", "OTCM"})
_MARKET_PREFIXES = ("INS", "COM", "IDX", "CRY")


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _day_of(value: Any, fallback: str | None = None) -> str:
    text = str(value or "").strip()
    if len(text) >= 10 and text[4:5] == "-" and text[7:8] == "-":
        return text[:10]
    return fallback or _now_iso()[:10]


def _number(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number != number or number in (float("inf"), float("-inf")):
        return None
    return number


class JsonlMarketRepository:
    """One process-wide repository for a data root.

    Instances are cached by absolute root so the cache Store and the warehouse
    see each other's writes immediately. Use :func:`market_repository` to obtain
    the shared instance.
    """

    _instances: dict[str, "JsonlMarketRepository"] = {}
    _instances_lock = threading.RLock()

    def __init__(self, root: Path, *, memory: bool = False) -> None:
        self.root = Path(root)
        self.memory = bool(memory)
        self._lock = threading.RLock()
        self._bars: dict[tuple[str, str, str, str], dict[str, Any]] = {}
        self._quotes: dict[tuple[str, str], dict[str, Any]] = {}
        self._aliases: dict[str, tuple[str, str]] = {}
        self._day_files: dict[tuple[str, str], set[str]] = {}
        self._market_lookup: dict[str, str] = {}
        self._index_rows: dict[tuple[str, str, str, str, str], dict[str, Any]] = {}
        self._index_appends = 0
        # Bars are loaded per market/code so a large world-wide history does
        # not block the API sidecar at startup. Global coverage queries call
        # ``_ensure_all_loaded`` explicitly.
        self._bars_loaded_all = self.memory
        self._loaded_codes: set[tuple[str, str]] = set()
        self._index_path = (
            None if self.memory else state_path(self.root, "market", "index")
        )
        if not self.memory:
            self._load_reference_markets()
            self._load()

    # ------------------------------------------------------------- loading

    def _load_reference_markets(self) -> None:
        """Build a symbol -> exchange MIC map from the JSONL reference state."""
        instruments = read_jsonl(
            state_path(self.root, "warehouse", "ref_instrument")
        )
        for row in instruments:
            mic = safe_market(row.get("mic"))
            for key in (
                row.get("instrument_id"), row.get("symbol"),
                row.get("provider_symbol"),
            ):
                text = str(key or "").strip().upper()
                if text:
                    self._market_lookup.setdefault(text, mic)
        roots = read_jsonl(state_path(self.root, "warehouse", "ref_commodity_root"))
        for row in roots:
            venue = safe_market(row.get("venue"))
            for key in (row.get("root_id"), row.get("root"), row.get("provider_symbol")):
                text = str(key or "").strip().upper()
                if text:
                    self._market_lookup.setdefault(text, venue)
        indices = read_jsonl(state_path(self.root, "warehouse", "ref_index"))
        for row in indices:
            venue = safe_market(row.get("venue") or "IDX")
            for key in (row.get("index_id"), row.get("code"), row.get("provider_symbol")):
                text = str(key or "").strip().upper()
                if text:
                    self._market_lookup.setdefault(text, venue)

    def _parse_market(self, identity: str, code: str | None = None) -> tuple[str, str]:
        """Derive ``(market, code)`` from an identity/provider symbol."""
        text = str(identity or "").strip().upper()
        parts = text.split(":")
        if len(parts) >= 3 and parts[0] in ("INS", "COM", "FX", "CRY"):
            return safe_market(parts[1]), safe_code(code or parts[-1])
        if text.startswith("IDX:"):
            lookup = self._market_lookup.get(text) or self._market_lookup.get(
                parts[-1]
            ) or "IDX"
            return safe_market(lookup), safe_code(code or parts[-1])
        lookup = self._market_lookup.get(text)
        if lookup is None and code:
            lookup = self._market_lookup.get(str(code).upper())
        selected_code = safe_code(code or text)
        if lookup is None:
            lookup = self._market_lookup.get(selected_code)
        return safe_market(lookup or "UNKNOWN"), selected_code

    def _locate(self, identity: str, code: str | None = None) -> tuple[str, str]:
        text = str(identity or "").strip().upper()
        alias = self._aliases.get(text)
        if alias is not None and code is None:
            return alias
        if alias is not None and code is not None:
            return alias[0], safe_code(code)
        return self._parse_market(text, code)

    def _market_for(self, identity: str, code: str | None = None) -> str:
        return self._locate(identity, code)[0]

    def _index_key(self, record: Mapping[str, Any]) -> tuple[str, str, str, str, str]:
        return (
            str(record.get("kind") or "bar"),
            safe_market(record.get("market")),
            str(record.get("code") or ""),
            str(record.get("interval") or ""),
            str(record.get("ts") or record.get("as_of") or ""),
        )

    def _load(self) -> None:
        if self._index_path is not None and self._index_path.is_file():
            # The index is an auxiliary manifest, not the market data itself.
            # Parse only the small quote section at startup; bars are opened by
            # their market/code when a chart or collector asks for them.
            with self._index_path.open("r", encoding="utf-8") as handle:
                for line in handle:
                    if '"kind":"quote"' not in line and '"kind": "quote"' not in line:
                        continue
                    try:
                        record = json.loads(line)
                    except ValueError:
                        continue
                    self._apply_index_record(record)
            return
        self._scan_market_tree()
        self._bars_loaded_all = True
        self._rebuild_index()

    def _apply_index_record(self, record: Mapping[str, Any]) -> None:
        key = self._index_key(record)
        if record.get("_deleted"):
            self._index_rows.pop(key, None)
            if key[0] == "bar":
                self._bars.pop((key[1], key[2], key[3], key[4]), None)
            else:
                self._quotes.pop((key[1], key[2]), None)
            return
        row = dict(record)
        row.setdefault("market", key[1])
        self._index_rows[key] = row
        if key[0] == "quote":
            self._remember_quote(row)
        else:
            self._remember_bar(row)

    def _ensure_code_loaded(self, market: str, code: str) -> None:
        """Load every bar/quote row for one market/code from its day files."""
        if self._bars_loaded_all:
            return
        if (market, code) in self._loaded_codes:
            return
        with self._lock:
            if self._bars_loaded_all or (market, code) in self._loaded_codes:
                return
            code_dir = market_code_dir(self.root, market, code)
            if code_dir.is_dir():
                for day_dir in code_dir.iterdir():
                    if not day_dir.is_dir():
                        continue
                    for name, kind in (
                        ("points.jsonl", "points"),
                        ("realtime.jsonl", "realtime"),
                    ):
                        path = day_dir / name
                        if not path.is_file():
                            continue
                        for record in read_jsonl(path):
                            row = dict(record)
                            row.setdefault("market", market)
                            row.setdefault("code", code)
                            row.setdefault("series_id", row.get("code"))
                            if row.get("type") == "quote":
                                self._remember_quote(row)
                            else:
                                row.setdefault(
                                    "interval", "1d" if kind == "points" else "5m"
                                )
                                self._remember_bar(row)
                    self._day_files.setdefault((market, code), set()).add(day_dir.name)
            self._loaded_codes.add((market, code))

    def _ensure_all_loaded(self) -> None:
        """Materialize the full bar manifest for global coverage queries."""
        if self._bars_loaded_all:
            return
        with self._lock:
            if self._bars_loaded_all:
                return
            if self._index_path is not None and self._index_path.is_file():
                for record in read_jsonl(self._index_path):
                    self._apply_index_record(record)
            else:
                self._scan_market_tree()
            self._bars_loaded_all = True
            self._loaded_codes.clear()

    def ensure_all_loaded(self) -> None:
        """Load every bar once for bulk collection and coverage workloads."""
        self._ensure_all_loaded()

    def _scan_market_tree(self) -> None:
        markets_root = self.root / "markets"
        if not markets_root.is_dir():
            return
        for market_root in markets_root.iterdir():
            if not market_root.is_dir():
                continue
            market = safe_market(market_root.name)
            for code_dir in market_root.iterdir():
                if not code_dir.is_dir():
                    continue
                for day_dir in code_dir.iterdir():
                    if not day_dir.is_dir():
                        continue
                    for name, kind in (("points.jsonl", "points"), ("realtime.jsonl", "realtime")):
                        path = day_dir / name
                        if not path.is_file():
                            continue
                        for record in read_jsonl(path):
                            record = dict(record)
                            record.setdefault("market", market)
                            record.setdefault("code", code_dir.name)
                            record.setdefault("series_id", record.get("code"))
                            if record.get("type") == "quote":
                                self._remember_quote(record)
                            else:
                                record.setdefault(
                                    "interval", "1d" if kind == "points" else "5m"
                                )
                                self._remember_bar(record)
                    self._day_files.setdefault((market, code_dir.name), set()).add(day_dir.name)

    def _rebuild_index(self) -> None:
        if self._index_path is None:
            return
        records: list[dict[str, Any]] = []
        for row in self._bars.values():
            record = dict(row)
            record["kind"] = "bar"
            records.append(record)
        for row in self._quotes.values():
            record = dict(row)
            record["kind"] = "quote"
            records.append(record)
        write_jsonl_atomic(self._index_path, records, durable=False)
        self._index_rows = {self._index_key(record): record for record in records}
        self._index_appends = 0

    def _append_index(self, records: list[dict[str, Any]]) -> None:
        if self._index_path is None or not records:
            return
        append_many_jsonl(self._index_path, records)
        for record in records:
            key = self._index_key(record)
            if record.get("_deleted"):
                self._index_rows.pop(key, None)
            else:
                self._index_rows[key] = dict(record)
        self._index_appends += len(records)
        if self._index_appends > 20000 and self._bars_loaded_all:
            self._rebuild_index()

    @staticmethod
    def _tombstone(record: Mapping[str, Any], kind: str) -> dict[str, Any]:
        return {
            "kind": kind,
            "market": safe_market(record.get("market")),
            "code": str(record.get("code") or ""),
            "interval": str(record.get("interval") or ""),
            "ts": str(record.get("ts") or record.get("as_of") or ""),
            "_deleted": True,
        }

    def _remember_bar(self, record: Mapping[str, Any]) -> dict[str, Any]:
        row = dict(record)
        code = safe_code(row.get("code") or row.get("series_id"))
        series_id = str(row.get("series_id") or code)
        market = safe_market(row.get("market") or self._market_for(series_id, code))
        interval = str(row.get("interval") or "1d")
        row.update({
            "market": market,
            "code": code,
            "series_id": series_id,
            "interval": interval,
            "ts": str(row.get("ts") or ""),
        })
        location = (market, code)
        for alias in (series_id.upper(), code, str(row.get("symbol") or "").upper()):
            if alias:
                self._aliases.setdefault(alias, location)
        key = (market, code, interval, str(row["ts"]))
        self._bars[key] = row
        self._day_files.setdefault(location, set()).add(_day_of(row["ts"]))
        return row

    def _remember_quote(self, record: Mapping[str, Any], *, force: bool = False) -> dict[str, Any]:
        row = dict(record)
        series_id = str(row.get("series_id") or row.get("code") or "")
        code = safe_code(row.get("code") or series_id)
        market = safe_market(row.get("market") or self._market_for(series_id, code))
        row.update({"market": market, "code": code})
        row.setdefault("series_id", series_id or code)
        location = (market, code)
        for alias in (series_id.upper(), code, str(row.get("symbol") or "").upper()):
            if alias:
                self._aliases.setdefault(alias, location)
        previous = self._quotes.get(location)
        if force or previous is None or str(
            row.get("as_of") or row.get("observed_at") or ""
        ) >= str(previous.get("as_of") or previous.get("observed_at") or ""):
            self._quotes[location] = row
        return row

    # --------------------------------------------------------------- public

    def code_for(self, identity: str) -> str:
        return self._locate(identity)[1]

    def market_for(self, identity: str) -> str:
        return self._locate(identity)[0]

    def has_bars(self, identity: str, interval: str | None = None) -> bool:
        market, code = self._locate(identity)
        self._ensure_code_loaded(market, code)
        with self._lock:
            return any(
                key[0] == market and key[1] == code
                and (interval is None or key[2] == interval)
                for key in self._bars
            )

    def upsert_bars(
        self,
        series_id: str,
        interval: str,
        rows: Iterable[Mapping[str, Any]],
        *,
        code: str | None = None,
        market: str | None = None,
    ) -> int:
        """Persist bar rows grouped into their market/code/day files."""
        derived_market, target_code = self._locate(series_id, code)
        if market:
            derived_market = safe_market(market)
        self._ensure_code_loaded(derived_market, target_code)
        prepared: list[dict[str, Any]] = []
        for raw in rows:
            row = dict(raw)
            ts = str(row.get("ts") or row.get("t") or "")
            if not ts:
                continue
            open_price = _number(row.get("open", row.get("o")))
            high = _number(row.get("high", row.get("h")))
            low = _number(row.get("low", row.get("l")))
            close = _number(row.get("close", row.get("c")))
            if None in (open_price, high, low, close):
                continue
            prepared.append({
                "type": "bar",
                "market": derived_market,
                "code": target_code,
                "series_id": str(row.get("series_id") or series_id),
                "interval": str(row.get("interval") or interval),
                "ts": ts,
                "open": open_price,
                "high": high,
                "low": low,
                "close": close,
                "volume": _number(row.get("volume", row.get("v"))),
                "source_id": str(row.get("source_id") or row.get("source") or ""),
                "quality": str(row.get("quality") or "final"),
            })
        if not prepared:
            return 0
        with self._lock:
            daily_days: set[tuple[str, str, str]] = set()
            realtime_days: set[tuple[str, str, str]] = set()
            index_records: list[dict[str, Any]] = []
            for row in prepared:
                canonical = self._remember_bar(row)
                index_records.append({**canonical, "kind": "bar"})
                day = _day_of(canonical["ts"])
                target = (
                    daily_days if canonical["interval"] == "1d" else realtime_days
                )
                target.add((canonical["market"], canonical["code"], day))
            for market_name, code_name, day in daily_days:
                self._persist_points_day(market_name, code_name, day)
            for market_name, code_name, day in realtime_days:
                self._write_realtime_day(market_name, code_name, day)
            self._append_index(index_records)
        return len(prepared)

    def replace_bars(
        self,
        series_id: str,
        interval: str,
        rows: Iterable[Mapping[str, Any]],
        *,
        code: str | None = None,
        market: str | None = None,
    ) -> int:
        prepared = list(rows)
        derived_market, target_code = self._locate(series_id, code)
        if market:
            derived_market = safe_market(market)
        self._ensure_code_loaded(derived_market, target_code)
        with self._lock:
            removed = [
                dict(row) for (bar_market, bar_code, bar_interval, _ts), row in self._bars.items()
                if bar_market == derived_market
                and bar_code == target_code
                and bar_interval == interval
            ]
            self._clear_interval(derived_market, target_code, interval)
            self._append_index([
                self._tombstone(record, "bar") for record in removed
            ])
            return self.upsert_bars(
                series_id, interval, prepared, code=target_code,
                market=derived_market,
            )

    def _persist_points_day(self, market: str, code: str, day: str) -> None:
        if self.memory:
            return
        path = points_path(self.root, market, code, day)
        records = [
            dict(row) for (bar_market, bar_code, interval, _ts), row in self._bars.items()
            if bar_market == market and bar_code == code and interval == "1d"
            and _day_of(row.get("ts")) == day
        ]
        write_jsonl_atomic(path, records, durable=False)
        realtime = realtime_path(self.root, market, code, day)
        if not realtime.exists():
            write_jsonl_atomic(realtime, [], durable=False)

    def _write_realtime_day(self, market: str, code: str, day: str) -> None:
        if self.memory:
            return
        records = [
            dict(row) for (bar_market, bar_code, interval, _ts), row in self._bars.items()
            if bar_market == market and bar_code == code
            and _day_of(row.get("ts")) == day
        ]
        records.extend(
            dict(row) for (quote_market, quote_code), row in self._quotes.items()
            if quote_market == market and quote_code == code
            and _day_of(row.get("as_of") or row.get("observed_at")) == day
        )
        path = realtime_path(self.root, market, code, day)
        write_jsonl_atomic(path, records, durable=False)
        points = points_path(self.root, market, code, day)
        if not points.exists():
            write_jsonl_atomic(points, [], durable=False)

    def _clear_interval(self, market: str, code: str, interval: str) -> None:
        for key in [
            key for key in self._bars
            if key[0] == market and key[1] == code and key[2] == interval
        ]:
            self._bars.pop(key, None)
        for day in list(self._day_files.get((market, code), set())):
            if interval == "1d":
                self._persist_points_day(market, code, day)
            else:
                self._write_realtime_day(market, code, day)

    def get_bars(
        self, identity: str, interval: str, limit: int | None = None,
    ) -> list[dict[str, Any]]:
        market, code = self._locate(identity)
        self._ensure_code_loaded(market, code)
        with self._lock:
            rows = [
                dict(row) for key, row in self._bars.items()
                if key[0] == market and key[1] == code and key[2] == interval
            ]
        rows.sort(key=lambda row: str(row.get("ts") or ""))
        if limit is not None and limit > 0:
            rows = rows[-int(limit):]
        return rows

    def read_bars_from_disk(
        self, identity: str, interval: str, limit: int | None = None,
    ) -> list[dict[str, Any]]:
        """Read one density back from its market JSONL files.

        Used by the service immediately after a write so the response is built
        from persisted bytes, not from the provider payload or an in-memory
        copy. Missing files simply contribute no rows.
        """
        if self.memory:
            return self.get_bars(identity, interval, limit)
        market, code = self._locate(identity)
        self._ensure_code_loaded(market, code)
        rows: dict[str, dict[str, Any]] = {}
        for day in sorted(self._day_files.get((market, code), set())):
            path = (
                points_path(self.root, market, code, day)
                if interval == "1d"
                else realtime_path(self.root, market, code, day)
            )
            for record in read_jsonl(path):
                if record.get("type") == "quote":
                    continue
                if str(record.get("interval") or ("1d" if interval == "1d" else "5m")) != interval:
                    continue
                owner = str(record.get("series_id") or code).upper()
                if owner != str(identity).upper() and safe_code(owner) != code:
                    continue
                record = dict(record)
                record.setdefault("market", market)
                record.setdefault("code", code)
                rows[str(record.get("ts") or "")] = record
        ordered = [rows[key] for key in sorted(rows)]
        if limit is not None and limit > 0:
            ordered = ordered[-int(limit):]
        return ordered

    def latest_bar(self, identity: str, interval: str) -> dict[str, Any] | None:
        rows = self.get_bars(identity, interval, 1)
        return rows[-1] if rows else None

    def latest_bar_ts(self, identity: str, interval: str) -> str | None:
        row = self.latest_bar(identity, interval)
        return str(row.get("ts")) if row else None

    def series_bar_span(self, identity: str, interval: str = "1d") -> dict[str, Any] | None:
        rows = self.get_bars(identity, interval)
        if not rows:
            return None
        return {
            "count": len(rows),
            "first_ts": str(rows[0].get("ts")),
            "last_ts": str(rows[-1].get("ts")),
        }

    def bar_coverage_since(self, since: str, interval: str = "1d") -> dict[str, dict[str, Any]]:
        self._ensure_all_loaded()
        with self._lock:
            snapshot = [dict(row) for row in self._bars.values()]
        coverage: dict[str, dict[str, Any]] = {}
        for row in snapshot:
            if str(row.get("interval")) != interval:
                continue
            ts = str(row.get("ts") or "")
            if ts[:10] < str(since)[:10]:
                continue
            identity = str(row.get("series_id") or row.get("code") or "").upper()
            entry = coverage.setdefault(identity, {"count": 0, "last_ts": None})
            entry["count"] += 1
            if entry["last_ts"] is None or ts > entry["last_ts"]:
                entry["last_ts"] = ts
        return coverage

    def latest_bar_map(self, interval: str = "1d") -> dict[str, str]:
        self._ensure_all_loaded()
        with self._lock:
            snapshot = [dict(row) for row in self._bars.values()]
        latest: dict[str, str] = {}
        for row in snapshot:
            if str(row.get("interval")) != interval:
                continue
            identity = str(row.get("series_id") or row.get("code") or "")
            ts = str(row.get("ts") or "")
            if identity and ts and ts > latest.get(identity, ""):
                latest[identity] = ts
        return latest

    def delete_bar(self, identity: str, interval: str, ts: str) -> int:
        market, code = self._locate(identity)
        self._ensure_code_loaded(market, code)
        key = (market, code, interval, str(ts))
        with self._lock:
            row = self._bars.pop(key, None)
            if row is None:
                return 0
            day = _day_of(ts)
            if interval == "1d":
                self._persist_points_day(market, code, day)
            else:
                self._write_realtime_day(market, code, day)
            self._append_index([self._tombstone(row, "bar")])
        return 1

    # ------------------------------------------------------------- quotes

    def upsert_quote(
        self,
        identity: str,
        record: Mapping[str, Any],
        *,
        code: str | None = None,
        market: str | None = None,
    ) -> dict[str, Any]:
        derived_market, target_code = self._locate(identity, code)
        if market:
            derived_market = safe_market(market)
        self._ensure_code_loaded(derived_market, target_code)
        row = dict(record)
        row.update({
            "type": "quote",
            "market": derived_market,
            "code": target_code,
            "series_id": str(record.get("series_id") or identity),
            "as_of": record.get("as_of") or record.get("observed_at") or _now_iso(),
        })
        with self._lock:
            self._remember_quote(row, force=True)
            day = _day_of(row.get("as_of") or row.get("observed_at"))
            self._write_realtime_day(derived_market, target_code, day)
            self._append_index([{**row, "kind": "quote"}])
        return dict(row)

    def get_quote(self, identity: str) -> dict[str, Any] | None:
        location = self._locate(identity)
        if location not in self._quotes:
            self._ensure_code_loaded(location[0], location[1])
        with self._lock:
            row = self._quotes.get(location)
            return dict(row) if row else None

    def latest_quotes(self) -> dict[tuple[str, str], dict[str, Any]]:
        """Return a copy of the latest quote per market/code."""
        with self._lock:
            return {key: dict(row) for key, row in self._quotes.items()}

    def delete_quote(self, identity: str) -> int:
        location = self._locate(identity)
        self._ensure_code_loaded(location[0], location[1])
        with self._lock:
            row = self._quotes.pop(location, None)
            if row:
                day = _day_of(row.get("as_of") or row.get("observed_at"))
                self._write_realtime_day(location[0], location[1], day)
                self._append_index([self._tombstone(row, "quote")])
            return 1 if row else 0

    def close(self) -> None:
        """No background resources; kept for API symmetry."""


def market_repository(root: str | os.PathLike[str] | None, *, memory: bool = False) -> JsonlMarketRepository:
    """Return the shared repository for ``root`` (or a fresh memory repo)."""
    if root is None or memory:
        return JsonlMarketRepository(Path("."), memory=True)
    resolved = str(Path(root).resolve())
    with JsonlMarketRepository._instances_lock:
        repo = JsonlMarketRepository._instances.get(resolved)
        if repo is None:
            repo = JsonlMarketRepository(Path(root))
            JsonlMarketRepository._instances[resolved] = repo
        return repo


__all__ = ["JsonlMarketRepository", "market_repository"]
