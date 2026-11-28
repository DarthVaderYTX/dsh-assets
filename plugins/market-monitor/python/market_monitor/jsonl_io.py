"""Cross-platform JSONL primitives for durable local storage.

All persistent state in this package is stored as UTF-8 JSON Lines. Every line
is a complete JSON object; readers ignore blank/corrupt lines and writers append
or atomically replace a file. No SQLite or other embedded database is used.

The module is deliberately small and dependency-free so the same code runs on
Windows, macOS, and Linux.
"""

from __future__ import annotations

import json
import logging
import os
import re
import tempfile
import threading
from pathlib import Path
from typing import Any, Iterable, Iterator, Mapping, Sequence

LOGGER = logging.getLogger("market_monitor.jsonl")

_LOCK = threading.RLock()
_INVALID_PATH_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_SAFE_CODE = re.compile(r"[^A-Za-z0-9._\-^=]+")


def read_jsonl(path: str | os.PathLike[str]) -> list[dict[str, Any]]:
    """Read a JSONL file, returning object records and skipping bad lines."""
    file_path = Path(path)
    if not file_path.is_file():
        return []
    records: list[dict[str, Any]] = []
    try:
        with file_path.open("r", encoding="utf-8", errors="replace") as handle:
            for line_number, line in enumerate(handle, 1):
                text = line.strip()
                if not text:
                    continue
                try:
                    value = json.loads(text)
                except (TypeError, ValueError) as error:
                    LOGGER.warning("ignoring corrupt JSONL %s:%s: %s", file_path, line_number, error)
                    continue
                if isinstance(value, dict):
                    records.append(value)
    except OSError as error:
        LOGGER.warning("cannot read JSONL %s: %s", file_path, error)
    return records


def iter_jsonl(path: str | os.PathLike[str]) -> Iterator[dict[str, Any]]:
    """Yield records from a JSONL file without loading the entire file."""
    for record in read_jsonl(path):
        yield record


def _ensure_parent(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)


def append_jsonl(path: str | os.PathLike[str], record: Mapping[str, Any]) -> None:
    """Append one JSON record to a JSONL file (thread-safe, one line)."""
    file_path = Path(path)
    payload = json.dumps(dict(record), ensure_ascii=False, separators=(",", ":"))
    with _LOCK:
        _ensure_parent(file_path)
        with file_path.open("a", encoding="utf-8", newline="\n") as handle:
            handle.write(payload)
            handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())


def append_many_jsonl(
    path: str | os.PathLike[str], records: Iterable[Mapping[str, Any]],
) -> int:
    """Append several records in one file open; returns the record count."""
    file_path = Path(path)
    payloads = [
        json.dumps(dict(record), ensure_ascii=False, separators=(",", ":"))
        for record in records
    ]
    if not payloads:
        return 0
    with _LOCK:
        _ensure_parent(file_path)
        with file_path.open("a", encoding="utf-8", newline="\n") as handle:
            for payload in payloads:
                handle.write(payload)
                handle.write("\n")
            handle.flush()
            os.fsync(handle.fileno())
    return len(payloads)


def write_jsonl_atomic(
    path: str | os.PathLike[str],
    records: Iterable[Mapping[str, Any]],
    *,
    durable: bool = True,
) -> int:
    """Atomically replace a JSONL file with ``records``.

    ``durable=False`` skips the per-file ``fsync`` while keeping the atomic
    replace. Market-data day files use it because a chart/backfill rewrite may
    touch hundreds of tiny files; application state uses the durable default.
    """
    file_path = Path(path)
    payloads = [
        json.dumps(dict(record), ensure_ascii=False, separators=(",", ":"))
        for record in records
    ]
    with _LOCK:
        _ensure_parent(file_path)
        fd, temp_name = tempfile.mkstemp(
            prefix=f".{file_path.name}.", suffix=".tmp", dir=str(file_path.parent),
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as handle:
                for payload in payloads:
                    handle.write(payload)
                    handle.write("\n")
                handle.flush()
                if durable:
                    os.fsync(handle.fileno())
            os.replace(temp_name, file_path)
        except BaseException:
            try:
                os.unlink(temp_name)
            except OSError:
                pass
            raise
    return len(payloads)


def delete_file(path: str | os.PathLike[str]) -> bool:
    """Remove a JSONL file when present."""
    try:
        Path(path).unlink()
        return True
    except FileNotFoundError:
        return False
    except OSError as error:
        LOGGER.warning("cannot remove JSONL %s: %s", path, error)
        return False


def safe_code(value: Any) -> str:
    """Map a symbol/series id to a safe, stable directory name.

    ``INS:XNAS:AAPL`` -> ``AAPL``; ``IDX:GSPC`` -> ``GSPC``; ``BTC-USD`` stays
    readable. The result is stable across operating systems and cannot escape
    the data root.
    """
    text = str(value or "").strip().upper()
    if not text:
        return "UNKNOWN"
    for prefix in ("INS:", "IDX:", "COM:", "FX:", "CRY:"):
        if text.startswith(prefix):
            text = text[len(prefix):]
    if ":" in text:
        text = text.rsplit(":", 1)[-1]
    for suffix in (".SS", ".SZ", ".HK"):
        if text.endswith(suffix) and len(text) > len(suffix) + 1:
            text = text[:-len(suffix)]
            break
    text = _SAFE_CODE.sub("_", text)
    text = text.strip(" .")
    return (text or "UNKNOWN")[:96]


def safe_market(value: Any) -> str:
    """Return a safe MIC-like market directory name (``XNAS``, ``XSHG``)."""
    text = str(value or "").strip().upper()
    text = _SAFE_CODE.sub("_", text).strip(" .")
    return (text or "UNKNOWN")[:24]


def market_dir(root: Path, market: str) -> Path:
    """Return ``<root>/markets/<MIC>`` (exchange partition below markets)."""
    return Path(root) / "markets" / safe_market(market)


def market_code_dir(root: Path, market: str, code: str) -> Path:
    """Return ``<root>/<MIC>/<code>`` with a safe code component."""
    return market_dir(root, market) / safe_code(code)


def market_day_dir(root: Path, market: str, code: str, day: str) -> Path:
    """Return ``<root>/<MIC>/<code>/<YYYY-MM-DD>`` for one UTC date."""
    return market_code_dir(root, market, code) / str(day)[:10]


def points_path(root: Path, market: str, code: str, day: str) -> Path:
    """Daily data point file for one market/code/date."""
    return market_day_dir(root, market, code, day) / "points.jsonl"


def realtime_path(root: Path, market: str, code: str, day: str) -> Path:
    """Real-time/intraday data file for one market/code/date."""
    return market_day_dir(root, market, code, day) / "realtime.jsonl"


def state_path(root: Path, scope: str, name: str) -> Path:
    """Path of one logical application-state table stored outside ``market``."""
    return Path(root) / "state" / scope / f"{name}.jsonl"


def path_for_table(root: Path, name: str, scope: str = "warehouse") -> Path:
    """Path for a non-market JSONL table."""
    return state_path(root, scope, name)


class JsonlTable:
    """A small append-oriented JSONL table with latest-record-wins semantics.

    Each record has a stable key. Updates append a newer record; deletes append
    a tombstone (``{"_deleted": true, ...key fields}``). Reads are served from an
    in-memory index, so callers do not re-read the file on every query. The file
    can be compacted to one record per live key.
    """

    def __init__(
        self,
        path: str | os.PathLike[str],
        key_fields: Sequence[str],
        *,
        compact_threshold: int = 5000,
    ) -> None:
        self.path = Path(path)
        self.key_fields = tuple(key_fields)
        self.compact_threshold = max(100, int(compact_threshold))
        self._rows: dict[tuple[Any, ...], dict[str, Any]] = {}
        self._appends = 0
        self._load()

    def _key(self, record: Mapping[str, Any]) -> tuple[Any, ...]:
        return tuple(record.get(field) for field in self.key_fields)

    def _load(self) -> None:
        for record in read_jsonl(self.path):
            key = self._key(record)
            if record.get("_deleted"):
                self._rows.pop(key, None)
            else:
                self._rows[key] = dict(record)
        self._appends = 0

    def reload(self) -> None:
        """Reload from disk, discarding the in-memory index."""
        self._rows.clear()
        self._load()

    def get(self, key: Mapping[str, Any] | Sequence[Any]) -> dict[str, Any] | None:
        if isinstance(key, Mapping):
            values = tuple(key.get(field) for field in self.key_fields)
        else:
            values = tuple(key)
        row = self._rows.get(values)
        return dict(row) if row is not None else None

    def all(self) -> list[dict[str, Any]]:
        return [dict(row) for row in self._rows.values()]

    def values(self) -> Iterable[dict[str, Any]]:
        return self._rows.values()

    def count(self) -> int:
        return len(self._rows)

    def put(self, record: Mapping[str, Any], *, write: bool = True) -> dict[str, Any]:
        row = dict(record)
        key = self._key(row)
        self._rows[key] = row
        if write:
            append_jsonl(self.path, row)
            self._appends += 1
            self._maybe_compact()
        return row

    def put_many(
        self, records: Iterable[Mapping[str, Any]], *, write: bool = True,
    ) -> int:
        count = 0
        for record in records:
            self.put(record, write=write)
            count += 1
        return count

    def delete(self, key: Mapping[str, Any] | Sequence[Any], *, write: bool = True) -> bool:
        values = (
            tuple(key.get(field) for field in self.key_fields)
            if isinstance(key, Mapping)
            else tuple(key)
        )
        existed = self._rows.pop(values, None) is not None
        if write and existed:
            tombstone = {field: value for field, value in zip(self.key_fields, values)}
            tombstone["_deleted"] = True
            append_jsonl(self.path, tombstone)
            self._appends += 1
            self._maybe_compact()
        return existed

    def replace_all(self, records: Iterable[Mapping[str, Any]]) -> int:
        """Replace the entire table atomically."""
        rows = {self._key(record): dict(record) for record in records}
        write_jsonl_atomic(self.path, rows.values())
        self._rows = rows
        self._appends = 0
        return len(rows)

    def compact(self) -> int:
        """Rewrite the file with one record per live key."""
        return self.replace_all(self._rows.values())

    def _maybe_compact(self) -> None:
        if self._appends >= self.compact_threshold and len(self._rows):
            if self._appends > max(len(self._rows), self.compact_threshold // 2):
                self.compact()

    def __len__(self) -> int:
        return len(self._rows)


__all__ = [
    "JsonlTable",
    "append_jsonl",
    "append_many_jsonl",
    "delete_file",
    "iter_jsonl",
    "market_code_dir",
    "market_day_dir",
    "market_dir",
    "path_for_table",
    "points_path",
    "read_jsonl",
    "realtime_path",
    "safe_code",
    "safe_market",
    "state_path",
    "write_jsonl_atomic",
]
