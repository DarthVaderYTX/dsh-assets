"""Portable JSONL storage primitives for the market-monitor engine.

All durable state lives below one caller-supplied data directory::

    <data-dir>/
      market/<CODE>/<YYYY-MM-DD>/points.jsonl
      market/<CODE>/<YYYY-MM-DD>/realtime.jsonl
      state/cache/*.jsonl
      state/warehouse/*.jsonl
      runtime.json
      sidecar.lock

The files are UTF-8 JSON Lines. No SQLite database or WAL/SHM companion is
created. Everything here uses :mod:`pathlib`, atomic replacement and native
advisory file locks so the layout works on Windows, macOS and Linux.
"""

from __future__ import annotations

import json
import os
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import IO, Any, Mapping

MARKET_DIR_NAME = "markets"
STATE_DIR_NAME = "state"
CACHE_STATE_NAME = "cache"
WAREHOUSE_STATE_NAME = "warehouse"
RUNTIME_FILE_NAME = "runtime.json"
LOCK_FILE_NAME = "sidecar.lock"

#: Default sub-directory below ``$DSH_HOME`` (or the user's home directory).
DATA_SUBDIR = "market-monitor"


def default_data_dir(env: Mapping[str, str] | None = None) -> Path:
    """Return the default data directory for this user.

    ``$DSH_HOME/market-monitor`` when ``DSH_HOME`` is set, otherwise the
    standalone-engine fallback ``~/.market-monitor``. The DSH plugin always
    passes an explicit absolute directory, so the fallback only affects direct
    CLI/SDK use.
    """
    values = os.environ if env is None else env
    dsh_home = values.get("DSH_HOME") or ""
    if dsh_home.strip():
        return Path(dsh_home.strip()).expanduser() / DATA_SUBDIR
    return Path.home() / ".market-monitor"


def resolve_data_dir(
    configured: str | os.PathLike[str] | None,
    env: Mapping[str, str] | None = None,
) -> Path:
    """Resolve an explicit data directory or the platform default.

    ``~``/``~user`` prefixes are expanded on every platform, relative paths are
    made absolute against the current working directory, and no separators are
    assumed. The directory is not created here.
    """
    if configured is None or str(configured).strip() == "":
        return default_data_dir(env).expanduser().absolute()
    return Path(configured).expanduser().absolute()


@dataclass(frozen=True)
class StorageLayout:
    """Portable on-disk JSONL layout rooted at one data directory."""

    data_dir: Path

    @property
    def markets_dir(self) -> Path:
        """Container for exchange MIC partitions."""
        return self.data_dir / MARKET_DIR_NAME

    @property
    def state_dir(self) -> Path:
        """Application/reference/news state JSONL tree."""
        return self.data_dir / STATE_DIR_NAME

    @property
    def cache_dir(self) -> Path:
        """Hot analysis cache JSONL directory."""
        return self.state_dir / CACHE_STATE_NAME

    @property
    def warehouse_dir(self) -> Path:
        """Canonical warehouse state JSONL directory."""
        return self.state_dir / WAREHOUSE_STATE_NAME

    def market_dirs(self) -> list[Path]:
        """Return exchange MIC partitions under ``markets/``."""
        if not self.markets_dir.is_dir():
            return []
        return sorted(
            path for path in self.markets_dir.iterdir() if path.is_dir()
        )

    @property
    def runtime_file(self) -> Path:
        return self.data_dir / RUNTIME_FILE_NAME

    @property
    def lock_file(self) -> Path:
        return self.data_dir / LOCK_FILE_NAME

    def ensure(self) -> "StorageLayout":
        """Create the data, markets and state directories (idempotent)."""
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.markets_dir.mkdir(parents=True, exist_ok=True)
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.warehouse_dir.mkdir(parents=True, exist_ok=True)
        return self

    def as_dict(self) -> dict[str, str]:
        """Serializable path map for diagnostics."""
        return {
            "data_dir": str(self.data_dir),
            "markets_dir": str(self.markets_dir),
            "state_dir": str(self.state_dir),
            "cache_dir": str(self.cache_dir),
            "warehouse_dir": str(self.warehouse_dir),
            "runtime_file": str(self.runtime_file),
            "lock_file": str(self.lock_file),
        }


def layout(data_dir: str | os.PathLike[str]) -> StorageLayout:
    """Build a :class:`StorageLayout` for ``data_dir``."""
    return StorageLayout(Path(data_dir).expanduser().absolute())


def atomic_write_text(
    path: str | os.PathLike[str],
    text: str,
    *,
    encoding: str = "utf-8",
    mode: int | None = None,
    attempts: int = 6,
    delay_s: float = 0.05,
) -> None:
    """Write text atomically in the target directory.

    A sibling temporary file is written, flushed and ``fsync``-ed, then moved
    over the target with :func:`os.replace`. The replace is retried briefly for
    transient Windows sharing violations while keeping the atomic-replace
    guarantee on every platform. ``mode`` sets the POSIX creation mode (for
    example ``0o600`` for ``runtime.json``); it is ignored on Windows.
    """
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    temporary = target.with_name(f".{target.name}.{os.getpid()}.{uuid.uuid4().hex}.tmp")
    try:
        descriptor = os.open(
            temporary,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_BINARY", 0),
            0o666 if mode is None else mode,
        )
        with os.fdopen(descriptor, "w", encoding=encoding, newline="\n") as handle:
            handle.write(text)
            handle.flush()
            os.fsync(handle.fileno())
        last_error: OSError | None = None
        for index in range(max(1, int(attempts))):
            try:
                os.replace(temporary, target)
                return
            except OSError as error:  # PermissionError is a subclass of OSError
                last_error = error
                if index + 1 >= max(1, int(attempts)):
                    raise
                time.sleep(max(0.0, float(delay_s)))
        if last_error is not None:  # pragma: no cover - loop always returns/raises
            raise last_error
    finally:
        try:
            temporary.unlink(missing_ok=True)
        except OSError:  # pragma: no cover - best effort cleanup
            pass


def acquire_lock(path: str | os.PathLike[str]) -> IO[bytes] | None:
    """Acquire an exclusive per-data-directory lock without a shell.

    On Windows the first byte is locked with ``msvcrt.locking``; on POSIX an
    advisory ``fcntl.flock`` is used. The OS releases the lock when the process
    exits, so a crash cannot leave a permanent stale lock.
    """
    lock_path = Path(path)
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    handle = open(lock_path, "a+b")
    try:
        handle.seek(0, os.SEEK_END)
        if handle.tell() == 0:
            handle.write(b"\0")
            handle.flush()
            os.fsync(handle.fileno())
        handle.seek(0)
        if os.name == "nt":  # pragma: no cover - Windows-only branch
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        return handle
    except OSError:
        handle.close()
        return None


def release_lock(handle: IO[bytes] | None) -> None:
    """Release a lock returned by :func:`acquire_lock` and remove the file."""
    if handle is None:
        return
    try:
        handle.seek(0)
        if os.name == "nt":  # pragma: no cover - Windows-only branch
            import msvcrt

            msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
        else:
            import fcntl

            fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass
    try:
        lock_path = Path(handle.name)
        handle.close()
        lock_path.unlink(missing_ok=True)
    except OSError:
        pass


def _jsonl_stats(root: Path) -> dict[str, Any]:
    """Count JSONL files/bytes under one directory without following links."""
    files = 0
    total = 0
    if root.is_dir():
        for path in root.rglob("*.jsonl"):
            if path.is_file():
                files += 1
                try:
                    total += path.stat().st_size
                except OSError:
                    pass
    return {"files": files, "bytes": total, "exists": root.is_dir()}


def storage_info(
    data_dir: str | os.PathLike[str], *, refresh: bool = False,
) -> dict[str, Any]:
    """Return platform-neutral JSONL storage diagnostics for the Data API.

    Counting every market file is expensive once the warehouse grows. The
    result is cached for a day under ``state/cache``; a missing or stale cache
    falls back to a fresh scan.
    """
    storage = layout(data_dir)
    cache_path = storage.cache_dir / "storage_stats.jsonl"
    if not refresh and cache_path.is_file():
        try:
            age = time.time() - cache_path.stat().st_mtime
            if age < 86400:
                cached = json.loads(cache_path.read_text(encoding="utf-8"))
                if isinstance(cached, dict) and cached.get("format") == "jsonl":
                    return cached
        except (OSError, ValueError):
            pass
    partitions = storage.market_dirs()
    market_files = 0
    market_bytes = 0
    for partition in partitions:
        stats = _jsonl_stats(partition)
        market_files += int(stats["files"])
        market_bytes += int(stats["bytes"])
    payload = {
        "format": "jsonl",
        "platform": sys.platform,
        "os_name": os.name,
        "python": sys.version.split()[0],
        "path_separator": os.sep,
        "paths": storage.as_dict(),
        "markets": [path.name for path in partitions],
        "market": {
            "files": market_files,
            "bytes": market_bytes,
            "partitions": len(partitions),
            "exists": bool(partitions),
        },
        "cache": _jsonl_stats(storage.cache_dir),
        "warehouse": _jsonl_stats(storage.warehouse_dir),
        "exists": {
            "data_dir": storage.data_dir.is_dir(),
            "markets_dir": storage.markets_dir.is_dir(),
            "state_dir": storage.state_dir.is_dir(),
            "runtime_file": storage.runtime_file.is_file(),
            "lock_file": storage.lock_file.is_file(),
        },
    }
    try:
        atomic_write_text(cache_path, json.dumps(payload, ensure_ascii=False))
    except OSError:
        pass
    return payload


__all__ = [
    "CACHE_STATE_NAME",
    "DATA_SUBDIR",
    "LOCK_FILE_NAME",
    "MARKET_DIR_NAME",
    "RUNTIME_FILE_NAME",
    "STATE_DIR_NAME",
    "StorageLayout",
    "WAREHOUSE_STATE_NAME",
    "acquire_lock",
    "atomic_write_text",
    "default_data_dir",
    "layout",
    "release_lock",
    "resolve_data_dir",
    "storage_info",
]
