# Local JSONL storage and operating-system support

All durable state lives in a single data directory supplied by the DSH host (or
by the CLI/SDK user), with the same layout and behaviour on **Windows, macOS and
Linux**. Nothing in the persistence path depends on a hard-coded path
separator, shell, drive letter, POSIX permission bit or Windows-only API.

The storage format is **UTF-8 JSON Lines (`.jsonl`)**. There is no SQLite
database, WAL journal or shared-memory sidecar file.

## Write-first read path

Every provider/collector response is persisted to JSONL before it is exposed to
the plugin. The service then reads the persisted representation back from the
local store:

- quote refresh → write `state/cache/quote_cache.jsonl` and
  `markets/<MIC>/<CODE>/<DATE>/realtime.jsonl` → re-open the quote table and
  return the persisted record;
- chart history → write `markets/<MIC>/<CODE>/<DATE>/points.jsonl` or
  `realtime.jsonl` → read the matching density back from the local store;
- collection layer → write `state/warehouse/*.jsonl` → the Data tab and all APIs
  read those JSONL files.

A persistence failure never falls through to an ephemeral provider payload: the
service serves an older persisted record as `stale: true` or returns
`500 storage_unavailable`. Provider data is never sent directly to the browser.

## Directory layout

```
<data-dir>/
  markets/                  exchange partitions (XNAS, XNYS, XSHG, XSHE, XHKG, XSHF, ...)
    <MIC>/
      <CODE>/
        <YYYY-MM-DD>/
          realtime.jsonl       real-time/intraday records for that code and day
          points.jsonl         the day's daily (1d) data point(s)
  state/
    cache/                    hot application state
      instruments.jsonl
      watchlist.jsonl
      settings.jsonl
      quote_cache.jsonl
      alerts.jsonl
      alert_events.jsonl
      positions.jsonl
      meta.jsonl
    warehouse/                canonical reference/news/index/job state
      ref_instrument.jsonl
      ref_alias.jsonl
      news_article.jsonl
      index_entry.jsonl
      market_quote_observation.jsonl
      ...
    market/
      index.jsonl             fast market-index/manifest for lazy loading
  runtime.json                sidecar discovery (port, token, pid)
  sidecar.lock                per-directory single-instance lock
```

Market data is grouped under `markets/` and partitioned by **exchange MIC**:
`markets/XNAS/AAPL/...` (Nasdaq), `markets/XSHG/600547/...` (Shanghai),
`markets/XSHE/159915/...` (Shenzhen), `markets/XHKG/0700/...` (Hong Kong),
`markets/XSHF/AU/...` (SHFE commodities), and so on. A future venue gets its own
MIC partition without changing the file contract.

Every line in a `.jsonl` file is one complete JSON object. Records are appended
with a stable key; on reload the newest record wins. Deletions are persisted as
a tombstone (`"_deleted": true`) and disappear on the next compaction.

### Market files

- `points.jsonl` contains the code's **daily** (`interval="1d"`) point for that
  date.
- `realtime.jsonl` contains **intraday** (`5m`/`30m`) bars and real-time quote
  snapshots for that date.
- Every date directory contains **both files**. If one density has no records
  for that date the corresponding file is present but empty, so consumers can
  rely on the `markets/<MIC>/<code>/<date>/{realtime,points}.jsonl` contract.
- The two files are separate densities and are never merged. `1D` reads only
  `5m`, `5D` reads only `30m`, and `1M/3M/6M/1Y` read only `1d`.
- The exchange partition is the reference instrument MIC (`XNAS`, `XSHG`,`XSHE`, `XHKG`, ...); the code directory name is the provider symbol, path-sanitised and stable (`INS:XNAS:AAPL` -> `XNAS/AAPL`).

The market index (`state/market/index.jsonl`) is a derived manifest used to load
the large per-code/per-date tree quickly. It is regenerated automatically from
the market files if missing; it is not a second copy of the data.

## Path resolution

| Context | Data directory |
| --- | --- |
| DSH plugin | `<DSH_HOME>/market-monitor` (the host passes an absolute path) |
| Custom plugin config | `dataDir` (e.g. `D:\data\market-monitor`, `/srv/mm/data`, `~/mm-data`) |
| CLI/SDK with `DSH_HOME` | `$DSH_HOME/market-monitor` |
| CLI/SDK without `DSH_HOME` | `~/.market-monitor` |

- `~` and `~user` are expanded on every platform, including in the host's
  configured path.
- Relative paths are resolved against the process working directory and made
  absolute once, at startup.
- Non-ASCII and space-containing directory names are supported end to end.

## Atomicity, locking and concurrency

- File writes use a sibling temporary file, flush, optional `fsync`, and
  `os.replace`, with a short Windows sharing-violation retry. Market day files
  skip the per-file `fsync` so a 250-day backfill does not become hundreds of
  synchronous disk barriers; the atomic replace still prevents torn lines.
- Writes are serialised by process-local locks. One sidecar is allowed per data
  directory; the host enforces that with `sidecar.lock`.
- A reader never sees a partially written record: each file is either the old
  complete file or the new complete file.
- No SQLite/WAL/SHM companion files exist, so copying a database and forgetting
  its journal is not a failure mode.

## Diagnostics

`storage_info()` (`GET /api/v1/data/status` → `storage`) reports:

```json
{
  "format": "jsonl",
  "platform": "win32",
  "paths": {
    "data_dir": "C:\\Users\\me\\.dsh\\market-monitor",
    "state_dir": "C:\\Users\\me\\.dsh\\market-monitor\\state",
    "cache_dir": "...\\state\\cache",
    "warehouse_dir": "...\\state\\warehouse"
  },
  "markets": ["XNAS", "XSHG", "XSHE"],
  "market": {
    "files": 1200, "bytes": 1048576, "partitions": 3, "exists": true
  },
  "cache": {"files": 8, "bytes": 4096, "exists": true},
  "warehouse": {"files": 18, "bytes": 2097152, "exists": true},
  "exists": {"data_dir": true, "state_dir": true}
}
```

## Backup and migration

- To back up, copy the whole data directory (or take a filesystem snapshot).
  Files are ordinary JSONL; a consistent copy can be made while the last
  complete atomic file version is on disk.
- The plugin no longer creates or reads SQLite files. A legacy
  `market-monitor.db`/`warehouse.db` pair can be exported once by an operator;
  the old files are not part of the runtime layout.
- Never edit JSONL while the sidecar is writing to the same file. Stop the
  sidecar or use the API for mutations.


