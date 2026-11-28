"""File-backed market data repository shared by the cache and warehouse.

Layout (all JSONL, one record per line)::

    <data-root>/market/<CODE>/<YYYY-MM-DD>/points.jsonl
    <data-root>/market/<CODE>/<YYYY-MM-DD>/realtime.jsonl

``points.jsonl`` holds the day's daily (``1d``) data point(s).
``realtime.jsonl`` holds intraday bars (``5m``/``30m``) and real-time quote
snapshots for that day. There is exactly one market file tree per data root,
shared by :class:`~.store.Store` and the data warehouse.

The repository is append-oriented in behaviour but stores each affected day file
atomically with latest-record-wins semantics, so repeated intraday refreshes do
not grow duplicate rows indefinitely. It never invents missing bars.
"""

from __future__ import annotations

import logging
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable, Mapping, Sequence

from .jsonl_io import (
    append_many_jsonl,
    market_day_dir,
    points_path,
    read_jsonl,
    realtime_path,
    safe_code,
    state_path,
    write_jsonl_atomic,
)

LOGGER = logging.getLogger("market_monitor.market_repository")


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


def _record_key(record: Mapping[str, Any]) -> tuple[str, str, str]:
    return (
        str(record.get("code") or ""),
        str(record.get("interval") or ""),
        str(record.get("ts") or ""),
    )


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
        self._bars: dict[tuple[str, str, str], dict[str, Any]] = {}
        self._quotes: dict[str, dict[str, Any]] = {}
        self._aliases: dict[str, str] = {}
        self._day_files: dict[str, set[str]] = {}
        self._index_rows: dict[tuple[str, str, str, str], dict[str, Any]] = {}
        self._index_appends = 0
        self._index_path = (
            None if self.memory else state_path(self.root, "market", "index")
        )
        if not self.memory:
            self._load()

    # ------------------------------------------------------------- loading

    def _index_key(self, record: Mapping[str, Any]) -> tuple[str, str, str, str]:
        return (
            str(record.get("kind") or "bar"),
            str(record.get("code") or ""),
            str(record.get("interval") or ""),
            str(record.get("ts") or record.get("as_of") or ""),
        )

    def _load(self) -> None:
        if self._index_path is not None and self._index_path.is_file():
            for record in read_jsonl(self._index_path):
                key = self._index_key(record)
                if record.get("_deleted"):
                    self._index_rows.pop(key, None)
                    if key[0] == "bar":
                        self._bars.pop((key[1], key[2], key[3]), None)
                    else:
                        self._quotes.pop(key[1], None)
                    continue
                self._index_rows[key] = dict(record)
                if key[0] == "quote":
                    self._remember_quote(record)
                else:
                    self._remember_bar(record, persist=False)
            return
        market_root = self.root / "market"
        if not market_root.is_dir():
            return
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
                        record.setdefault("code", code_dir.name)
                        record.setdefault("series_id", record.get("code"))
                        if record.get("type") == "quote":
                            self._remember_quote(record)
                        else:
                            record.setdefault("interval", "1d" if kind == "points" else "5m")
                            self._remember_bar(record, persist=False)
                    self._day_files.setdefault(code_dir.name, set()).add(day_dir.name)
        self._rebuild_index()

    def _rebuild_index(self) -> None:
        """Rewrite the market index from the current in-memory records."""
        if self._index_path is None:
            return
        records = []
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
        if self._index_appends > 20000:
            self._rebuild_index()

    @staticmethod
    def _tombstone(record: Mapping[str, Any], kind: str) -> dict[str, Any]:
        key = {
            "kind": kind,
            "code": str(record.get("code") or ""),
            "interval": str(record.get("interval") or ""),
            "ts": str(record.get("ts") or record.get("as_of") or ""),
            "_deleted": True,
        }
        return key

    def _remember_bar(self, record: Mapping[str, Any], *, persist: bool) -> dict[str, Any]:
        row = dict(record)
        code = safe_code(row.get("code") or row.get("series_id"))
        row["code"] = code
        row.setdefault("series_id", row.get("series_id") or code)
        interval = str(row.get("interval") or "1d")
        row["interval"] = interval
        row["ts"] = str(row.get("ts") or "")
        self._aliases[str(row.get("series_id")).upper()] = code
        self._aliases[code] = code
        key = (code, interval, str(row["ts"]))
        self._bars[key] = row
        self._day_files.setdefault(code, set()).add(_day_of(row["ts"]))
        return row

    def _remember_quote(self, record: Mapping[str, Any]) -> dict[str, Any]:
        row = dict(record)
        code = safe_code(row.get("code") or row.get("series_id"))
        row["code"] = code
        row.setdefault("series_id", row.get("series_id") or code)
        self._aliases[str(row.get("series_id")).upper()] = code
        self._aliases[code] = code
        previous = self._quotes.get(code)
        if previous is None or str(row.get("as_of") or row.get("observed_at") or "") >= str(
            previous.get("as_of") or previous.get("observed_at") or ""
        ):
            self._quotes[code] = row
        return row

    # --------------------------------------------------------------- public

    def code_for(self, identity: str) -> str:
        text = str(identity or "").strip().upper()
        with self._lock:
            return self._aliases.get(text) or safe_code(text)

    def has_bars(self, identity: str, interval: str | None = None) -> bool:
        code = self.code_for(identity)
        with self._lock:
            return any(
                key[0] == code and (interval is None or key[1] == interval)
                for key in self._bars
            )

    def upsert_bars(
        self,
        series_id: str,
        interval: str,
        rows: Iterable[Mapping[str, Any]],
        *,
        code: str | None = None,
    ) -> int:
        """Persist bar rows, grouping them into the correct day files."""
        prepared: list[dict[str, Any]] = []
        target_code = safe_code(code or series_id)
        for raw in rows:
            row = dict(raw)
            ts = str(row.get("ts") or row.get("t") or "")
            if not ts:
                continue
            row = {
                "type": "bar",
                "code": target_code,
                "series_id": str(row.get("series_id") or series_id),
                "interval": str(row.get("interval") or interval),
                "ts": ts,
                "open": _number(row.get("open", row.get("o"))),
                "high": _number(row.get("high", row.get("h"))),
                "low": _number(row.get("low", row.get("l"))),
                "close": _number(row.get("close", row.get("c"))),
                "volume": _number(row.get("volume", row.get("v"))),
                "source_id": str(row.get("source_id") or row.get("source") or ""),
                "quality": str(row.get("quality") or "final"),
            }
            if None in (row["open"], row["high"], row["low"], row["close"]):
                continue
            prepared.append(row)
        if not prepared:
            return 0
        with self._lock:
            daily_days: set[tuple[str, str]] = set()
            realtime_days: set[tuple[str, str]] = set()
            index_records: list[dict[str, Any]] = []
            for row in prepared:
                canonical = self._remember_bar(row, persist=False)
                index_records.append({**canonical, "kind": "bar"})
                day = _day_of(canonical.get("ts"))
                if str(canonical.get("interval")) == "1d":
                    daily_days.add((str(canonical["code"]), day))
                else:
                    realtime_days.add((str(canonical["code"]), day))
            for code, day in daily_days:
                self._persist_points_day(code, day)
            for code, day in realtime_days:
                self._write_realtime_day(code, day)
            self._append_index(index_records)
        return len(prepared)

    def replace_bars(
        self,
        series_id: str,
        interval: str,
        rows: Iterable[Mapping[str, Any]],
        *,
        code: str | None = None,
    ) -> int:
        """Replace all stored bars for one identity/interval."""
        prepared = list(rows)
        target_code = self.code_for(series_id) if code is None else safe_code(code)
        with self._lock:
            removed = [
                dict(row) for (bar_code, bar_interval, _ts), row in self._bars.items()
                if bar_code == target_code and bar_interval == interval
            ]
            removed_dates = self._clear_interval(target_code, interval)
            self._append_index([
                self._tombstone(record, "bar") for record in removed
            ])
            count = self.upsert_bars(series_id, interval, prepared, code=target_code)
            new_dates = {
                _day_of(row.get("ts") or row.get("t"))
                for row in prepared
                if row.get("ts") or row.get("t")
            }
            # Do not delete date directories here: a daily replacement must not
            # remove another density's realtime file for the same day. Unused
            # empty day directories are harmless and keep the two-file contract.
            _ = new_dates
            return count

    def _persist_bar(self, row: Mapping[str, Any]) -> None:
        if self.memory:
            return
        code = str(row["code"])
        day = _day_of(row.get("ts"))
        if str(row["interval"]) == "1d":
            path = points_path(self.root, code, day)
            existing = [
                item for item in read_jsonl(path)
                if not (
                    str(item.get("series_id") or "").upper() == str(row.get("series_id") or "").upper()
                    and str(item.get("interval") or "1d") == "1d"
                )
            ]
            existing.append(dict(row))
            write_jsonl_atomic(path, existing, durable=False)
        else:
            self._write_realtime_day(code, day)
        self._day_files.setdefault(code, set()).add(day)

    def _write_realtime_day(self, code: str, day: str) -> None:
        if self.memory:
            return
        records = [
            dict(row) for (bar_code, _interval, _ts), row in self._bars.items()
            if bar_code == code and _day_of(row.get("ts")) == day
        ]
        records.extend(
            dict(row) for row in self._quotes.values()
            if str(row.get("code")) == code and _day_of(row.get("as_of") or row.get("observed_at")) == day
        )
        path = realtime_path(self.root, code, day)
        if records:
            write_jsonl_atomic(path, records, durable=False)
        else:
            write_jsonl_atomic(path, [], durable=False)
        # Every market date directory carries both density files, even when one
        # density has no record for that day.
        points = points_path(self.root, code, day)
        if not points.exists():
            write_jsonl_atomic(points, [], durable=False)

    def _cleanup_day(self, code: str, day: str) -> None:
        if self.memory:
            return
        base = market_day_dir(self.root, code, day)
        for name in ("points.jsonl", "realtime.jsonl"):
            try:
                (base / name).unlink()
            except FileNotFoundError:
                pass
        try:
            base.rmdir()
        except OSError:
            pass

    def _clear_interval(self, code: str, interval: str) -> set[str]:
        removed_dates: set[str] = set()
        for key in [key for key in self._bars if key[0] == code and key[1] == interval]:
            removed_dates.add(_day_of(self._bars[key].get("ts")))
            self._bars.pop(key, None)
        if interval == "1d":
            for day in list(self._day_files.get(code, set())):
                if not self.memory:
                    path = points_path(self.root, code, day)
                    records = [
                        row for row in read_jsonl(path)
                        if str(row.get("interval") or "1d") != "1d"
                    ]
                    if records:
                        write_jsonl_atomic(path, records, durable=False)
                    else:
                        write_jsonl_atomic(path, [], durable=False)
                    realtime = realtime_path(self.root, code, day)
                    if not realtime.exists():
                        write_jsonl_atomic(realtime, [], durable=False)
        else:
            for day in list(self._day_files.get(code, set())):
                self._write_realtime_day(code, day)
        return removed_dates

    def get_bars(
        self, identity: str, interval: str, limit: int | None = None,
    ) -> list[dict[str, Any]]:
        code = self.code_for(identity)
        with self._lock:
            rows = [
                dict(row) for key, row in self._bars.items()
                if key[0] == code and key[1] == interval
            ]
        rows.sort(key=lambda row: str(row.get("ts") or ""))
        if limit is not None and limit > 0:
            rows = rows[-int(limit):]
        return rows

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
        with self._lock:
            snapshot = [dict(row) for row in self._bars.values()]
        coverage: dict[str, dict[str, Any]] = {}
        for row in snapshot:
            if str(row.get("interval")) != interval:
                continue
            ts = str(row.get("ts") or "")
            if ts[:10] < str(since)[:10]:
                continue
            identity = str(row.get("series_id") or row.get("code") or "")
            identity = identity.upper() if identity else identity
            entry = coverage.setdefault(identity, {"count": 0, "last_ts": None})
            entry["count"] += 1
            if entry["last_ts"] is None or ts > entry["last_ts"]:
                entry["last_ts"] = ts
        return coverage

    def latest_bar_map(self, interval: str = "1d") -> dict[str, str]:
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
        code = self.code_for(identity)
        key = (code, interval, str(ts))
        with self._lock:
            existed = self._bars.pop(key, None) is not None
            if existed:
                day = _day_of(ts)
                if interval == "1d":
                    self._persist_points_day(code, day)
                else:
                    self._write_realtime_day(code, day)
                self._append_index([
                    self._tombstone({"code": code, "interval": interval, "ts": ts}, "bar")
                ])
        return 1 if existed else 0

    def _persist_points_day(self, code: str, day: str) -> None:
        if self.memory:
            return
        path = points_path(self.root, code, day)
        records = [
            dict(row) for (bar_code, interval, _ts), row in self._bars.items()
            if bar_code == code and interval == "1d" and _day_of(row.get("ts")) == day
        ]
        if records:
            write_jsonl_atomic(path, records, durable=False)
        else:
            write_jsonl_atomic(path, [], durable=False)
        realtime = realtime_path(self.root, code, day)
        if not realtime.exists():
            write_jsonl_atomic(realtime, [], durable=False)

    # ------------------------------------------------------------- quotes

    def upsert_quote(self, identity: str, record: Mapping[str, Any], *, code: str | None = None) -> dict[str, Any]:
        target_code = safe_code(code or identity)
        row = dict(record)
        row["type"] = "quote"
        row["code"] = target_code
        row.setdefault("series_id", str(identity))
        row.setdefault("as_of", row.get("observed_at") or _now_iso())
        with self._lock:
            self._remember_quote(row)
            day = _day_of(row.get("as_of") or row.get("observed_at"))
            self._write_realtime_day(target_code, day)
            self._append_index([{**row, "kind": "quote"}])
        return dict(row)

    def get_quote(self, identity: str) -> dict[str, Any] | None:
        code = self.code_for(identity)
        with self._lock:
            row = self._quotes.get(code)
            return dict(row) if row else None

    def delete_quote(self, identity: str) -> int:
        code = self.code_for(identity)
        with self._lock:
            row = self._quotes.pop(code, None)
            if row:
                day = _day_of(row.get("as_of") or row.get("observed_at"))
                self._write_realtime_day(code, day)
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
