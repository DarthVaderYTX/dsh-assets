"""Tests for the JSONL warehouse replacement of the SQLite data warehouse.

The suite is offline and deterministic: every warehouse uses a fixed clock and
a temporary data root, and market data is reloaded from disk by clearing the
process-wide repository cache between instances (simulating a restart).
"""

from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import unittest
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from market_monitor.data.jsonl_warehouse import JsonlWarehouse
from market_monitor.data.models import IngestResult, SourceSpec
from market_monitor.jsonl_io import read_jsonl
from market_monitor.market_repository import JsonlMarketRepository

#: Fixed injection clock: 2026-11-25T18:00:00Z.
CLOCK = datetime(2026, 11, 25, 18, 0, 0, tzinfo=timezone.utc)
FIXED_EPOCH = CLOCK.timestamp()
FIXED_ISO = "2026-11-25T18:00:00Z"
INDEX = "company:master"


def _entry(
    key: str,
    name: str,
    market: str = "US",
    *,
    cik: str | None = None,
) -> dict:
    """Build one index-snapshot entry."""
    payload = {"name": name, "symbol": key.rsplit(":", 1)[-1], "venue": market}
    if cik is not None:
        payload["provider_ids"] = {"sec_cik": cik}
    return {
        "entry_key": key,
        "entity_type": "instrument",
        "entity_id": key,
        "market": market,
        "source_id": "sec-edgar",
        "payload": payload,
    }


class WarehouseTestCase(unittest.TestCase):
    """Shared temporary data root, fixed clock and reload helpers."""

    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.addCleanup(
            JsonlMarketRepository._instances.pop,  # noqa: SLF001 - cache reset
            str(self.root.resolve()),
            None,
        )
        self.warehouse = self._new_warehouse()

    def _new_warehouse(self) -> JsonlWarehouse:
        """Build a warehouse over this test's data root."""
        warehouse = JsonlWarehouse(
            self.root / "warehouse.db", now_fn=lambda: FIXED_EPOCH,
        )
        self.addCleanup(warehouse.close)
        return warehouse

    def _reopen(self) -> JsonlWarehouse:
        """Simulate a process restart by dropping the shared repository."""
        self.warehouse.close()
        JsonlMarketRepository._instances.pop(  # noqa: SLF001 - cache reset
            str(self.root.resolve()), None,
        )
        self.warehouse = self._new_warehouse()
        return self.warehouse

    def _seed_reference(self) -> None:
        """Seed a small canonical reference set."""
        self.warehouse.upsert_exchanges([
            {
                "mic": "XNAS", "code": "XNAS", "name": "Nasdaq", "country": "US",
                "timezone": "America/New_York", "currency": "USD", "source_id": "seed",
            },
            {
                "mic": "XNYS", "code": "XNYS", "name": "New York Stock Exchange",
                "country": "US", "timezone": "America/New_York",
                "currency": "USD", "source_id": "seed",
            },
        ])
        self.warehouse.upsert_instruments([
            {
                "instrument_id": "INS:XNAS:AAPL", "symbol": "AAPL", "mic": "XNAS",
                "name": "Apple Inc.", "type": "stock", "currency": "USD",
                "provider_symbol": "AAPL", "source_id": "seed",
            },
            {
                "instrument_id": "INS:XNAS:MSFT", "symbol": "MSFT", "mic": "XNAS",
                "name": "Microsoft Corp", "type": "stock", "currency": "USD",
                "provider_symbol": "MSFT", "source_id": "seed",
            },
            {
                "instrument_id": "INS:ARCX:SPY", "symbol": "SPY", "mic": "ARCX",
                "name": "SPDR S&P 500 ETF Trust", "type": "ETF",
                "currency": "USD", "provider_symbol": "SPY", "source_id": "seed",
            },
        ])
        self.warehouse.upsert_indices([{
            "index_id": "IDX:GSPC", "code": "GSPC", "name": "S&P 500",
            "region": "US", "currency": "USD", "provider_symbol": "^GSPC",
            "source_id": "seed",
        }])
        self.warehouse.upsert_commodity_roots([{
            "root_id": "COM:XCEC:GC", "venue": "XCEC", "root": "GC",
            "name": "Gold futures", "category": "metals", "unit": "troy ounce",
            "currency": "USD", "provider_symbol": "GC=F", "source_id": "seed",
        }])
        self.warehouse.upsert_commodity_contracts([{
            "contract_id": "COM:XCEC:GC:202612", "root_id": "COM:XCEC:GC",
            "venue": "XCEC", "root": "GC", "contract_month": "202612",
            "first_trade_date": "", "last_trade_date": "",
            "provider_symbol": "GCZ6", "source_id": "seed",
        }])
        self.warehouse.upsert_aliases([
            {
                "alias": "AAPL", "entity_type": "instrument",
                "entity_id": "INS:XNAS:AAPL", "alias_type": "symbol",
            },
            {
                "alias": "Apple Inc.", "entity_type": "instrument",
                "entity_id": "INS:XNAS:AAPL", "alias_type": "name",
            },
        ])


class ConstructorTests(WarehouseTestCase):
    """Path handling, memory mode and the schema-version contract."""

    def test_memory_mode_never_writes_files(self) -> None:
        warehouse = JsonlWarehouse(":memory:", now_fn=lambda: FIXED_EPOCH)
        self.addCleanup(warehouse.close)
        self.assertEqual(warehouse.path, ":memory:")
        self.assertIsNone(warehouse.data_root)
        # In-memory mode does not create a market tree in this data root; the
        # shared test fixture may already have an empty state directory.
        self.assertFalse((self.root / "markets" / "XNAS").exists())
        warehouse.upsert_exchanges([{"mic": "XNAS", "name": "Nasdaq"}])
        warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "1d", "ts": "2026-11-24",
            "open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "volume": 10,
        }], "yahoo-finance")
        warehouse.upsert_quote_latest([{
            "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T14:00:00Z",
            "price": 1.5,
        }])
        self.assertEqual(warehouse.list_exchanges()[0]["mic"], "XNAS")
        self.assertEqual(len(warehouse.get_bars("INS:XNAS:AAPL")), 1)
        self.assertEqual(
            warehouse.get_quote_latest("INS:XNAS:AAPL")["price"], 1.5,
        )
        self.assertEqual(warehouse.table_counts()["bars"], 1)
        self.assertFalse((self.root / "markets" / "XNAS").exists())

    def test_file_and_directory_paths_share_a_data_root(self) -> None:
        from_directory = JsonlWarehouse(self.root, now_fn=lambda: FIXED_EPOCH)
        self.addCleanup(from_directory.close)
        self.assertEqual(from_directory.data_root, self.root)
        self.assertEqual(from_directory.path, str(self.root / "warehouse.db"))

        from_file = JsonlWarehouse(
            self.root / "warehouse.db", now_fn=lambda: FIXED_EPOCH,
        )
        self.addCleanup(from_file.close)
        self.assertEqual(from_file.data_root, self.root)
        self.assertEqual(from_file.path, str(self.root / "warehouse.db"))

        from_directory.ensure_job("job-a", "Job A", "market", 60)
        self.assertTrue(
            (self.root / "state" / "warehouse" / "ingest_job.jsonl").is_file(),
        )

    def test_schema_version_supports_attribute_and_call(self) -> None:
        self.assertEqual(self.warehouse.schema_version, 2)
        self.assertEqual(self.warehouse.schema_version(), 2)
        self.assertEqual(json.dumps(self.warehouse.schema_version), "2")


class ReferenceTests(WarehouseTestCase):
    """Reference upserts, filters, paging and reload persistence."""

    def test_reference_upserts_filters_and_paging(self) -> None:
        self._seed_reference()
        self.assertEqual(self.warehouse.count_instruments(), 3)
        self.assertEqual(self.warehouse.count_instruments("xnas"), 2)
        self.assertEqual(
            self.warehouse.list_instruments(instrument_type="ETF")[0]["symbol"],
            "SPY",
        )
        self.assertEqual(
            self.warehouse.list_instruments(query="app")[0]["instrument_id"],
            "INS:XNAS:AAPL",
        )
        self.assertEqual(
            self.warehouse.list_instruments(query="%SPY%")[0]["instrument_id"],
            "INS:ARCX:SPY",
        )
        self.assertEqual(
            len(self.warehouse.list_instruments(query="A_PL")), 1,
        )
        page = self.warehouse.list_instruments(limit=2, offset=1)
        self.assertEqual(
            [row["instrument_id"] for row in page],
            ["INS:XNAS:AAPL", "INS:XNAS:MSFT"],
        )
        found = self.warehouse.find_instrument_by_provider_symbol("aapl")
        self.assertIsNotNone(found)
        self.assertEqual(found["instrument_id"], "INS:XNAS:AAPL")
        self.assertIsNone(self.warehouse.find_instrument_by_provider_symbol("GONE"))

        self.assertEqual(len(self.warehouse.list_exchanges()), 2)
        self.assertEqual(self.warehouse.get_index("IDX:GSPC")["code"], "GSPC")
        self.assertEqual(
            self.warehouse.list_indices(query="S&P")[0]["index_id"], "IDX:GSPC",
        )
        self.assertEqual(
            self.warehouse.list_commodity_roots()[0]["root_id"], "COM:XCEC:GC",
        )
        contracts = self.warehouse.list_commodity_contracts("COM:XCEC:GC")
        self.assertEqual(contracts[0]["contract_month"], "202612")
        self.assertEqual(len(self.warehouse.list_aliases()), 2)

        updated = [dict(row) for row in self.warehouse.list_instruments()]
        for row in updated:
            if row["instrument_id"] == "INS:XNAS:AAPL":
                row["name"] = "Apple Incorporated"
        self.assertEqual(self.warehouse.upsert_instruments(updated), 3)
        self.assertEqual(self.warehouse.count_instruments(), 3)
        self.assertEqual(
            self.warehouse.get_instrument("INS:XNAS:AAPL")["name"],
            "Apple Incorporated",
        )

        self.warehouse.set_instrument_status(
            "INS:XNAS:AAPL", "delisted", valid_to=FIXED_ISO,
        )
        instrument = self.warehouse.get_instrument("INS:XNAS:AAPL")
        self.assertEqual(instrument["listing_status"], "delisted")
        self.assertEqual(instrument["valid_to"], FIXED_ISO)
        self.assertEqual(self.warehouse.set_instrument_status("missing", "x"), 0)

    def test_reference_survives_reload(self) -> None:
        self._seed_reference()
        self._reopen()
        self.assertEqual(self.warehouse.count_instruments(), 3)
        self.assertEqual(
            self.warehouse.find_instrument_by_provider_symbol("MSFT")["instrument_id"],
            "INS:XNAS:MSFT",
        )
        self.assertEqual(self.warehouse.get_index("IDX:GSPC")["name"], "S&P 500")
        self.assertEqual(len(self.warehouse.list_aliases()), 2)
        self.assertEqual(
            self.warehouse.list_commodity_contracts()[0]["contract_id"],
            "COM:XCEC:GC:202612",
        )


class MarketBarTests(WarehouseTestCase):
    """Daily/intraday file layout and the bar read contract."""

    def _daily_rows(self) -> list[dict]:
        """Two final daily bars for AAPL."""
        return [
            {
                "series_id": "INS:XNAS:AAPL", "interval": "1d", "ts": "2026-11-20",
                "open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "volume": 10,
            },
            {
                "series_id": "INS:XNAS:AAPL", "interval": "1d", "ts": "2026-11-21",
                "open": 2.0, "high": 3.0, "low": 1.5, "close": 2.5, "volume": 20,
            },
        ]

    def test_daily_bars_use_points_files_and_read_contract(self) -> None:
        self.assertEqual(
            self.warehouse.upsert_bars(self._daily_rows(), "yahoo-finance"), 2,
        )
        path = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-20" / "points.jsonl"
        self.assertTrue(path.is_file())
        realtime = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-20" / "realtime.jsonl"
        self.assertTrue(realtime.is_file())
        self.assertEqual(read_jsonl(realtime), [])
        records = read_jsonl(path)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["type"], "bar")
        self.assertEqual(records[0]["code"], "AAPL")
        self.assertEqual(records[0]["interval"], "1d")
        self.assertEqual(records[0]["series_id"], "INS:XNAS:AAPL")

        bars = self.warehouse.get_bars("INS:XNAS:AAPL")
        self.assertEqual([row["ts"] for row in bars], ["2026-11-20", "2026-11-21"])
        self.assertEqual(bars[-1]["close"], 2.5)
        self.assertEqual(bars[-1]["source_id"], "yahoo-finance")
        self.assertEqual(bars[-1]["quality"], "final")
        self.assertIn("observed_at", bars[-1])
        self.assertIn("ingested_at", bars[-1])
        self.assertEqual(
            [row["ts"] for row in self.warehouse.get_bars(
                "INS:XNAS:AAPL", limit=1,
            )],
            ["2026-11-21"],
        )
        self.assertEqual(
            len(self.warehouse.get_bars("INS:XNAS:AAPL", start="2026-11-21")), 1,
        )
        self.assertEqual(
            len(self.warehouse.get_bars("INS:XNAS:AAPL", end="2026-11-20")), 1,
        )
        self.assertEqual(
            self.warehouse.latest_bar("INS:XNAS:AAPL")["ts"], "2026-11-21",
        )
        self.assertEqual(
            self.warehouse.latest_bar_ts("INS:XNAS:AAPL"), "2026-11-21",
        )
        self.assertEqual(
            self.warehouse.series_bar_span("INS:XNAS:AAPL"),
            {"count": 2, "first_ts": "2026-11-20", "last_ts": "2026-11-21"},
        )
        coverage = self.warehouse.bar_coverage_since("2026-11-21")
        self.assertEqual(coverage["INS:XNAS:AAPL"]["count"], 1)
        self.assertEqual(
            self.warehouse.latest_bar_map(), {"INS:XNAS:AAPL": "2026-11-21"},
        )

    def test_explicit_observed_at_is_preserved(self) -> None:
        self.warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "1d", "ts": "2026-11-20",
            "open": 1.0, "high": 2.0, "low": 0.5, "close": 1.5, "volume": 10,
            "observed_at": "2026-11-20T00:00:00Z", "quality": "provisional",
        }], "yahoo-finance")
        bar = self.warehouse.get_bars("INS:XNAS:AAPL")[0]
        self.assertEqual(bar["observed_at"], "2026-11-20T00:00:00Z")
        self.assertEqual(bar["quality"], "provisional")

    def test_intraday_bars_use_realtime_files(self) -> None:
        rows = [
            {
                "series_id": "INS:XNAS:AAPL", "interval": "5m",
                "ts": "2026-11-25T14:30:00Z", "open": 10.0, "high": 11.0,
                "low": 9.0, "close": 10.5, "volume": 100,
            },
            {
                "series_id": "INS:XNAS:AAPL", "interval": "30m",
                "ts": "2026-11-25T15:00:00Z", "open": 10.5, "high": 11.5,
                "low": 10.0, "close": 11.0, "volume": 200,
            },
        ]
        self.assertEqual(self.warehouse.upsert_bars(rows, "sina-finance"), 2)
        path = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "realtime.jsonl"
        self.assertTrue(path.is_file())
        records = read_jsonl(path)
        self.assertEqual(
            sorted(record["interval"] for record in records), ["30m", "5m"],
        )
        self.assertEqual(
            [row["ts"] for row in self.warehouse.get_bars(
                "INS:XNAS:AAPL", interval="5m",
            )],
            ["2026-11-25T14:30:00Z"],
        )
        points = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "points.jsonl"
        self.assertTrue(points.is_file())
        self.assertEqual(read_jsonl(points), [])

    def test_daily_replace_does_not_delete_intraday_density(self) -> None:
        self.warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "5m",
            "ts": "2026-11-25T14:30:00Z", "open": 10.0, "high": 11.0,
            "low": 9.0, "close": 10.5, "volume": 100,
        }], "sina-finance")
        self.warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "1d",
            "ts": "2026-11-20", "open": 10.0, "high": 11.0,
            "low": 9.0, "close": 10.5, "volume": 100,
        }], "sina-finance")
        self.warehouse._repository.replace_bars(  # noqa: SLF001 - density seam
            "INS:XNAS:AAPL", "1d", [{
                "series_id": "INS:XNAS:AAPL", "interval": "1d",
                "ts": "2026-11-21", "open": 11.0, "high": 12.0,
                "low": 10.0, "close": 11.5, "volume": 200,
            }],
        )
        realtime = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "realtime.jsonl"
        self.assertTrue(realtime.is_file())
        self.assertEqual(
            [row["interval"] for row in read_jsonl(realtime)], ["5m"],
        )
        self.assertEqual(
            self.warehouse.get_bars("INS:XNAS:AAPL", "1d")[-1]["ts"], "2026-11-21",
        )

    def test_delete_bar_honours_quality(self) -> None:
        self.warehouse.upsert_bars(self._daily_rows(), "yahoo-finance")
        self.assertEqual(
            self.warehouse.delete_bar(
                "INS:XNAS:AAPL", "1d", "2026-11-21", quality="provisional",
            ),
            0,
        )
        self.assertEqual(
            self.warehouse.delete_bar(
                "INS:XNAS:AAPL", "1d", "2026-11-21", quality="final",
            ),
            1,
        )
        self.assertEqual(
            [row["ts"] for row in self.warehouse.get_bars("INS:XNAS:AAPL")],
            ["2026-11-20"],
        )
        self.assertEqual(
            self.warehouse.delete_bar("INS:XNAS:AAPL", "1d", "2026-11-19"), 0,
        )

    def test_market_bars_survive_reload(self) -> None:
        self.warehouse.upsert_bars(self._daily_rows(), "yahoo-finance")
        self.warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "5m",
            "ts": "2026-11-25T14:30:00Z", "open": 10.0, "high": 11.0,
            "low": 9.0, "close": 10.5, "volume": 100,
        }], "sina-finance")
        self._reopen()
        self.assertEqual(len(self.warehouse.get_bars("INS:XNAS:AAPL")), 2)
        self.assertEqual(
            len(self.warehouse.get_bars("INS:XNAS:AAPL", interval="5m")), 1,
        )
        self.assertEqual(
            self.warehouse.latest_bar("INS:XNAS:AAPL")["close"], 2.5,
        )
        self.assertEqual(self.warehouse.table_counts()["bars"], 3)


class QuoteTests(WarehouseTestCase):
    """Latest quotes, observations, deletion and reload persistence."""

    def test_latest_quote_uses_realtime_type_quote(self) -> None:
        first = {
            "series_id": "INS:XNAS:AAPL", "ts": "2026-11-24T18:00:00Z",
            "price": 200.0, "prev_close": 199.0, "change_pct": 0.5,
            "volume": 1000, "currency": "USD", "source_id": "yahoo-finance",
            "observed_at": "2026-11-24T18:00:00Z",
        }
        second = {
            "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T18:00:00Z",
            "price": 202.0, "prev_close": 200.0, "change_pct": 1.0,
            "volume": 1500, "currency": "USD", "source_id": "yahoo-finance",
            "observed_at": "2026-11-25T18:00:00Z",
        }
        self.assertEqual(self.warehouse.upsert_quote_latest([first]), 1)
        self.assertEqual(self.warehouse.upsert_quote_latest([second]), 1)

        quote = self.warehouse.get_quote_latest("INS:XNAS:AAPL")
        self.assertEqual(quote["price"], 202.0)
        self.assertEqual(quote["ts"], "2026-11-25T18:00:00Z")
        self.assertEqual(quote["change_type"], "percent")
        self.assertEqual(quote["observed_at"], "2026-11-25T18:00:00Z")
        self.assertEqual(self.warehouse.table_counts()["quote_latest"], 1)

        path = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "realtime.jsonl"
        records = read_jsonl(path)
        self.assertEqual([record["type"] for record in records], ["quote"])
        self.assertEqual(records[0]["series_id"], "INS:XNAS:AAPL")

        self._reopen()
        quote = self.warehouse.get_quote_latest("INS:XNAS:AAPL")
        self.assertIsNotNone(quote)
        self.assertEqual(quote["price"], 202.0)

    def test_delete_quote_removes_historical_snapshots(self) -> None:
        self.warehouse.upsert_quote_latest([
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-11-24T18:00:00Z",
                "price": 200.0, "observed_at": "2026-11-24T18:00:00Z",
            },
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T18:00:00Z",
                "price": 202.0, "observed_at": "2026-11-25T18:00:00Z",
            },
        ])
        self.assertEqual(self.warehouse.delete_quote_latest("INS:XNAS:AAPL"), 1)
        self.assertIsNone(self.warehouse.get_quote_latest("INS:XNAS:AAPL"))
        self.assertEqual(self.warehouse.delete_quote_latest("INS:XNAS:AAPL"), 0)
        self.assertEqual(self.warehouse.table_counts()["quote_latest"], 0)

        self._reopen()
        self.assertIsNone(self.warehouse.get_quote_latest("INS:XNAS:AAPL"))
        self.assertEqual(self.warehouse.table_counts()["quote_latest"], 0)

    def test_quote_and_intraday_bars_share_realtime_file(self) -> None:
        self.warehouse.upsert_bars([{
            "series_id": "INS:XNAS:AAPL", "interval": "5m",
            "ts": "2026-11-25T14:30:00Z", "open": 10.0, "high": 11.0,
            "low": 9.0, "close": 10.5, "volume": 100,
        }], "sina-finance")
        self.warehouse.upsert_quote_latest([{
            "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T14:35:00Z",
            "price": 10.5, "observed_at": "2026-11-25T14:35:00Z",
        }])
        path = self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "realtime.jsonl"
        records = read_jsonl(path)
        self.assertEqual(
            sorted(record["type"] for record in records), ["bar", "quote"],
        )
        self.assertEqual(len(self.warehouse.get_bars(
            "INS:XNAS:AAPL", interval="5m",
        )), 1)
        self.assertEqual(
            self.warehouse.get_quote_latest("INS:XNAS:AAPL")["price"], 10.5,
        )

    def test_quote_observations_dedupe_and_prune(self) -> None:
        observations = [
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T14:30:00Z",
                "price": 201.0, "change_pct": 0.5, "volume": 10,
                "source_id": "yahoo-finance",
            },
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-11-25T14:35:00Z",
                "price": 202.0, "change_pct": 1.0, "volume": 20,
                "source_id": "yahoo-finance",
            },
        ]
        self.assertEqual(self.warehouse.insert_quote_observations(observations), 2)
        self.assertEqual(self.warehouse.insert_quote_observations(observations), 0)
        self.assertEqual(
            self.warehouse.table_counts()["quote_observations"],
            2,
        )
        self.warehouse.insert_quote_observations([{
            "series_id": "INS:XNAS:AAPL", "ts": "2026-01-01T00:00:00Z",
            "price": 1.0, "source_id": "yahoo-finance",
        }])
        self.assertEqual(
            self.warehouse.prune_quote_observations(keep_days=14), 1,
        )
        self.assertEqual(
            self.warehouse.table_counts()["quote_observations"],
            2,
        )


class NewsTests(WarehouseTestCase):
    """News sources, articles, content enrichment and entity links."""

    def _article(
        self,
        article_id: str = "article-1",
        *,
        slug: str = "apple-beats",
        title: str = "Apple beats estimates",
        summary: str = "Strong quarter",
        published_at: str = "2026-11-24T13:00:00Z",
        topics: list[str] | None = None,
    ) -> dict:
        """Build one stored-article row."""
        url = f"https://example.test/news/{slug}"
        return {
            "article_id": article_id,
            "source_id": "cnbc-rss",
            "url": url,
            "canonical_url": url,
            "title": title,
            "summary": summary,
            "language": "en",
            "published_at": published_at,
            "topics": list(topics if topics is not None else ["earnings"]),
        }

    def test_news_insert_dedupe_and_content(self) -> None:
        self.warehouse.upsert_news_sources([{
            "source_id": "cnbc-rss", "name": "CNBC", "kind": "news-rss",
            "language": "en", "enabled": 1, "feed_url": "https://example.test/rss",
        }])
        first = self.warehouse.insert_news_articles([self._article()])
        self.assertEqual(first["stored"], 1)
        self.assertEqual(first["article_ids"], ["article-1"])
        second = self.warehouse.insert_news_articles([self._article()])
        self.assertEqual(second["stored"], 0)
        self.assertEqual(second["duplicates"], 1)
        same_url = self.warehouse.insert_news_articles([
            self._article("article-2", title="Duplicate story"),
        ])
        self.assertEqual(same_url["stored"], 0)
        self.assertEqual(same_url["duplicates"], 1)

        articles = self.warehouse.list_news(limit=10)
        self.assertEqual(len(articles), 1)
        self.assertEqual(articles[0]["topics"], ["earnings"])
        self.assertEqual(articles[0]["entities"], [])
        self.assertEqual(self.warehouse.list_news_sources()[0]["enabled"], 1)

        long_body = "x" * 1300
        self.assertTrue(self.warehouse.update_news_content("article-1", long_body))
        self.assertFalse(self.warehouse.update_news_content("missing", "text"))
        self.assertEqual(self.warehouse.get_news("article-1")["body"], long_body)
        short = self._article(
            "article-3", slug="short-story", title="Short story",
            published_at="2026-11-24T12:00:00Z",
        )
        self.warehouse.insert_news_articles([short])
        needing = self.warehouse.list_news_needing_content(limit=10)
        self.assertEqual([row["article_id"] for row in needing], ["article-3"])

    def test_news_entities_link_replace_and_filters(self) -> None:
        self.warehouse.insert_news_articles([
            self._article(),
            self._article(
                "article-2", slug="markets-quiet", title="Markets quiet",
                published_at="2026-11-23T12:00:00Z",
            ),
        ])
        self.assertEqual(self.warehouse.link_news_entities("article-1", [
            {
                "entity_type": "instrument", "entity_id": "INS:XNAS:AAPL",
                "confidence": 0.9, "method": "symbol",
            },
        ]), 1)
        self.assertEqual(self.warehouse.link_news_entities("article-1", [
            {
                "entity_type": "instrument", "entity_id": "INS:XNAS:AAPL",
                "confidence": 0.9, "method": "symbol",
            },
        ]), 0)

        articles = self.warehouse.list_news(entity_id_value="INS:XNAS:AAPL")
        self.assertEqual(len(articles), 1)
        self.assertEqual(articles[0]["entities"][0]["entity_id"], "INS:XNAS:AAPL")
        self.assertEqual(
            len(self.warehouse.list_news(source_id="cnbc-rss", since="2026-11-24")),
            1,
        )
        self.assertEqual(len(self.warehouse.list_news(limit=1)), 1)
        self.assertEqual(
            [row["article_id"] for row in self.warehouse.all_news_entities(limit=1)],
            ["article-1"],
        )
        self.assertIsNone(self.warehouse.get_news("missing"))

        self.assertEqual(self.warehouse.replace_news_entities("article-1", [
            {
                "entity_type": "instrument", "entity_id": "INS:XNAS:MSFT",
                "confidence": 0.6, "method": "name",
            },
        ]), 1)
        links = {
            link["entity_id"]: link
            for link in self.warehouse.get_news("article-1")["entities"]
        }
        self.assertEqual(set(links), {"INS:XNAS:MSFT"})
        self.assertEqual(links["INS:XNAS:MSFT"]["method"], "name")
        self.assertEqual(
            self.warehouse.list_news(entity_id_value="INS:XNAS:AAPL"), [],
        )

    def test_news_survive_reload(self) -> None:
        self.warehouse.upsert_news_sources([{
            "source_id": "cnbc-rss", "name": "CNBC", "kind": "news-rss",
            "enabled": 1,
        }])
        self.warehouse.insert_news_articles([self._article(topics=["markets"])])
        self.warehouse.update_news_content("article-1", "full article body")
        self.warehouse.link_news_entities("article-1", [{
            "entity_type": "instrument", "entity_id": "INS:XNAS:AAPL",
            "confidence": 0.85, "method": "symbol",
        }])
        self._reopen()
        article = self.warehouse.get_news("article-1")
        self.assertIsNotNone(article)
        self.assertEqual(article["body"], "full article body")
        self.assertEqual(article["topics"], ["markets"])
        self.assertEqual(article["entities"][0]["confidence"], 0.85)
        self.assertEqual(len(self.warehouse.list_news_sources()), 1)
        self.assertEqual(self.warehouse.table_counts()["news_articles"], 1)


class IndexTests(WarehouseTestCase):
    """Index definitions, snapshots, change log, profiles and refresh audit."""

    def _register(self) -> dict:
        """Register the shared test index definition."""
        return self.warehouse.register_index({
            "index_id": INDEX,
            "name": "Company master index",
            "kind": "company_master",
            "description": "test",
            "markets": ["US", "XTKS"],
            "source_ids": ["sec-edgar", "nasdaqtrader"],
            "refresh_interval_s": 86400,
        })

    def test_definition_roundtrip_and_revision_preservation(self) -> None:
        definition = self._register()
        self.assertEqual(definition["kind"], "company_master")
        self.assertEqual(definition["markets"], ["US", "XTKS"])
        self.assertEqual(definition["revision"], 0)
        self.assertEqual(
            [row["index_id"] for row in self.warehouse.list_index_definitions()],
            [INDEX],
        )
        created_at = definition["created_at"]
        again = self.warehouse.register_index({
            "index_id": INDEX,
            "description": "updated",
            "refresh_interval_s": 12345,
        })
        self.assertEqual(again["description"], "updated")
        self.assertEqual(again["refresh_interval_s"], 12345)
        self.assertEqual(again["created_at"], created_at)
        self.warehouse.set_index_next_refresh(INDEX, "2026-11-26T00:00:00Z")
        self.assertEqual(
            self.warehouse.get_index_definition(INDEX)["next_refresh_at"],
            "2026-11-26T00:00:00Z",
        )

    def test_snapshot_lifecycle_and_change_log(self) -> None:
        self._register()
        first = self.warehouse.apply_index_snapshot(
            INDEX,
            [
                _entry("INS:XNAS:AAPL", "Apple Inc.", "US", cik="320193"),
                _entry("INS:XTKS:7203", "Toyota", "XTKS"),
            ],
            source_id="sec-edgar",
        )
        self.assertEqual(first["revision"], 1)
        self.assertEqual(first["added"], 2)
        self.assertEqual(first["entries_seen"], 2)
        self.assertEqual(first["active"], 2)
        stats = self.warehouse.index_entry_stats(INDEX)
        self.assertEqual(stats["total"], 2)
        self.assertEqual(stats["pending_profiles"], 2)
        self.assertEqual(stats["by_market"], {"US": 1, "XTKS": 1})
        self.assertEqual(
            [row["change_type"] for row in self.warehouse.list_index_changes(INDEX)],
            ["added", "added"],
        )
        entry = self.warehouse.get_index_entry(INDEX, "INS:XNAS:AAPL")
        self.assertEqual(entry["payload"]["name"], "Apple Inc.")
        self.assertEqual(entry["revision"], 1)

        second = self.warehouse.apply_index_snapshot(
            INDEX,
            [
                _entry("INS:XNAS:AAPL", "Apple Inc.", "US", cik="320193"),
                _entry("INS:XTKS:7203", "Toyota", "XTKS"),
            ],
            source_id="sec-edgar",
        )
        self.assertEqual(second["unchanged"], 2)
        self.assertEqual(second["added"], 0)
        self.assertEqual(second["revision"], 2)
        self.assertEqual(
            self.warehouse.get_index_entry(INDEX, "INS:XNAS:AAPL")["revision"], 1,
        )
        self.assertEqual(len(self.warehouse.list_index_changes(INDEX)), 2)

        updated = self.warehouse.apply_index_snapshot(
            INDEX,
            [_entry("INS:XNAS:AAPL", "Apple Inc. (new)", "US", cik="320193")],
            source_id="sec-edgar",
        )
        self.assertEqual(updated["updated"], 1)
        self.assertEqual(updated["removed"], 1)
        changes = self.warehouse.list_index_changes(INDEX)
        updated_changes = [
            row for row in changes if row["change_type"] == "updated"
        ]
        self.assertEqual(len(updated_changes), 1)
        self.assertIn("payload.name", updated_changes[0]["changed_fields"])
        self.assertEqual(
            self.warehouse.get_index_entry(INDEX, "INS:XNAS:AAPL")["payload"]["name"],
            "Apple Inc. (new)",
        )

    def test_missing_delisted_and_restored_entries(self) -> None:
        self._register()
        entry = _entry("INS:XTKS:7203", "Toyota", "XTKS")
        self.warehouse.apply_index_snapshot(INDEX, [entry], source_id="sec-edgar")
        missing = self.warehouse.apply_index_snapshot(
            INDEX, [], source_id="sec-edgar",
        )
        self.assertEqual(missing["removed"], 1)
        self.assertEqual(
            self.warehouse.get_index_entry(INDEX, "INS:XTKS:7203")["status"],
            "missing",
        )
        second = self.warehouse.apply_index_snapshot(
            INDEX, [], source_id="sec-edgar",
        )
        self.assertEqual(second["delisted"], 1)
        delisted = self.warehouse.get_index_entry(INDEX, "INS:XTKS:7203")
        self.assertEqual(delisted["status"], "delisted")
        self.assertIsNotNone(delisted["valid_to"])
        third = self.warehouse.apply_index_snapshot(
            INDEX, [], source_id="sec-edgar",
        )
        self.assertEqual(third["delisted"], 0)
        self.assertEqual(third["removed"], 0)
        restored = self.warehouse.apply_index_snapshot(
            INDEX, [entry], source_id="sec-edgar",
        )
        self.assertEqual(restored["restored"], 1)
        statuses = [
            row["change_type"] for row in self.warehouse.list_index_changes(INDEX)
        ]
        self.assertEqual(statuses, ["restored", "delisted", "removed", "added"])

    def test_paging_query_and_profile_queue(self) -> None:
        self._register()
        self.warehouse.apply_index_snapshot(
            INDEX,
            [
                _entry("INS:XNAS:AAPL", "Apple Inc.", "XNAS"),
                _entry("INS:XNAS:MSFT", "Microsoft", "XNAS"),
                _entry("INS:XTKS:7203", "Toyota", "XTKS"),
            ],
            source_id="sec-edgar",
        )
        page = self.warehouse.list_index_entries(
            INDEX, market="XNAS", limit=1, offset=0,
        )
        self.assertEqual(page["total"], 2)
        self.assertEqual(len(page["entries"]), 1)
        second = self.warehouse.list_index_entries(
            INDEX, market="XNAS", limit=1, offset=1,
        )
        self.assertNotEqual(
            page["entries"][0]["entity_id"], second["entries"][0]["entity_id"],
        )
        found = self.warehouse.list_index_entries(INDEX, query="Toyota")
        self.assertEqual(found["total"], 1)
        self.assertEqual(found["entries"][0]["entity_id"], "INS:XTKS:7203")
        self.assertEqual(
            self.warehouse.list_index_entries(
                INDEX, status="active", limit=100,
            )["total"],
            3,
        )

        pending = self.warehouse.entries_needing_profiles(INDEX, limit=1)
        self.assertEqual(len(pending), 1)
        self.assertEqual(pending[0]["entry_key"], "INS:XNAS:AAPL")
        self.assertEqual(pending[0]["payload"]["name"], "Apple Inc.")
        self.warehouse.upsert_company_profile({
            "entity_id": "INS:XNAS:AAPL",
            "market": "US",
            "legal_name": "Apple Inc.",
            "sic": "3571",
            "tickers": ["AAPL"],
            "exchanges": ["Nasdaq"],
            "source_id": "sec-submissions",
            "observed_at": "2026-11-24T00:00:00Z",
        })
        self.warehouse.update_index_profile(
            INDEX, "INS:XNAS:AAPL", profile_status="ready",
            synced_at="2026-11-24T00:00:00Z",
        )
        remaining = self.warehouse.entries_needing_profiles(INDEX, limit=10)
        self.assertNotIn(
            "INS:XNAS:AAPL", [row["entry_key"] for row in remaining],
        )
        profile = self.warehouse.get_company_profile("INS:XNAS:AAPL")
        self.assertEqual(profile["legal_name"], "Apple Inc.")
        self.assertEqual(profile["tickers"], ["AAPL"])
        self.assertEqual(profile["exchanges"], ["Nasdaq"])
        self.warehouse.update_index_profile(
            INDEX, "INS:XNAS:MSFT", profile_status="pending",
            error="timeout", increment_attempt=True,
        )
        entry = self.warehouse.get_index_entry(INDEX, "INS:XNAS:MSFT")
        self.assertEqual(entry["profile_attempts"], 1)
        self.assertEqual(entry["profile_error"], "timeout")
        self.assertEqual(len(self.warehouse.list_company_profiles()), 1)

        refresh_id = self.warehouse.record_index_refresh(
            INDEX,
            started_at="2026-11-24T00:00:00Z",
            status="ok",
            counts={"entries_seen": 10, "added": 3, "profiles_queued": 2},
            requests=3,
            details={"sources": {"sec": "ok"}},
        )
        self.assertGreater(refresh_id, 0)
        refreshes = self.warehouse.list_index_refreshes(INDEX)
        self.assertEqual(refreshes[0]["added"], 3)
        self.assertEqual(refreshes[0]["details"]["sources"], {"sec": "ok"})
        coverage = self.warehouse.coverage()["domains"]["index"]
        self.assertEqual(coverage["indices"], 1)
        self.assertEqual(coverage["changes"], 3)
        self.assertEqual(coverage["refreshes"], 1)

    def test_index_survives_reload(self) -> None:
        self._register()
        self.warehouse.apply_index_snapshot(
            INDEX, [_entry("INS:XNAS:AAPL", "Apple Inc.")], source_id="sec-edgar",
        )
        self.warehouse.upsert_company_profile({
            "entity_id": "INS:XNAS:AAPL", "legal_name": "Apple Inc.",
            "tickers": ["AAPL"],
        })
        self.warehouse.record_index_refresh(
            INDEX, started_at=FIXED_ISO, status="ok", counts={"added": 1},
        )
        self._reopen()
        definition = self.warehouse.get_index_definition(INDEX)
        self.assertEqual(definition["revision"], 1)
        self.assertEqual(definition["entries"], 1)
        entry = self.warehouse.get_index_entry(INDEX, "INS:XNAS:AAPL")
        self.assertEqual(entry["payload"]["name"], "Apple Inc.")
        self.assertEqual(len(self.warehouse.list_index_changes(INDEX)), 1)
        self.assertEqual(
            self.warehouse.get_company_profile("INS:XNAS:AAPL")["tickers"],
            ["AAPL"],
        )
        self.assertEqual(len(self.warehouse.list_index_refreshes(INDEX)), 1)


class JobRunTests(WarehouseTestCase):
    """Source budgets, job schedules and ingestion run history."""

    def test_sources_and_jobs_defaults_and_updates(self) -> None:
        self.warehouse.ensure_source(SourceSpec(
            source_id="test-source", name="Test", kind="test", domain="market",
            min_interval_s=5, max_per_hour=10, max_per_day=100,
        ))
        source = self.warehouse.get_source("test-source")
        self.assertEqual(source["enabled"], 1)
        self.assertEqual(source["max_per_day"], 100)
        self.assertEqual(source["used_day"], 0)
        self.assertEqual(source["consecutive_blocks"], 0)
        self.assertIsNone(source["last_error"])
        self.warehouse.update_source(
            "test-source", used_day=4, budget_date="2026-11-25",
            last_error="HTTP 429", unknown_field="ignored",
        )
        source = self.warehouse.get_source("test-source")
        self.assertEqual(source["used_day"], 4)
        self.assertEqual(source["last_error"], "HTTP 429")
        self.assertNotIn("unknown_field", source)

        self.warehouse.ensure_job("job-b", "Job B", "news", 120)
        job = self.warehouse.get_job("job-b")
        self.assertEqual(job["enabled"], 1)
        self.assertIsNone(job["last_status"])
        self.warehouse.update_job(
            "job-b", last_status="ok", next_due_at="2026-11-26T00:00:00Z",
        )
        job = self.warehouse.get_job("job-b")
        self.assertEqual(job["last_status"], "ok")
        self.assertEqual(job["next_due_at"], "2026-11-26T00:00:00Z")
        self.assertEqual([row["job_id"] for row in self.warehouse.list_jobs()], ["job-b"])
        self.assertEqual(len(self.warehouse.list_sources("market")), 1)
        self.assertEqual(self.warehouse.list_sources("news"), [])

    def test_runs_are_append_only_newest_first(self) -> None:
        first = IngestResult(
            job_id="job-a", status="ok", source_ids=["s1", "s2"],
            started_at="2026-11-24T00:00:00Z", finished_at="2026-11-24T00:00:10Z",
            requests=2, stored=5, details={"batch": 1},
        )
        second = IngestResult(
            job_id="job-b", status="error", started_at="2026-11-25T00:00:00Z",
            finished_at="2026-11-25T00:00:05Z", error="boom",
        )
        first_id = self.warehouse.record_run(first)
        second_id = self.warehouse.record_run(second)
        self.assertGreater(first_id, 0)
        self.assertGreater(second_id, first_id)
        runs = self.warehouse.list_runs()
        self.assertEqual([row["run_id"] for row in runs], [second_id, first_id])
        self.assertEqual(runs[1]["source_id"], "s1,s2")
        self.assertEqual(runs[1]["stored"], 5)
        self.assertEqual(runs[1]["details"], {"batch": 1})
        self.assertEqual(len(self.warehouse.list_runs(limit=1)), 1)
        self.assertEqual(self.warehouse.list_runs(limit=1)[0]["status"], "error")

    def test_jobs_and_runs_survive_reload(self) -> None:
        self.warehouse.ensure_job("job-a", "Job A", "market", 60)
        self.warehouse.update_job("job-a", last_status="ok")
        self.warehouse.record_run(IngestResult(
            job_id="job-a", status="ok", started_at=FIXED_ISO,
            finished_at=FIXED_ISO, stored=2, details={"cursor": 2},
        ))
        self._reopen()
        self.assertEqual(self.warehouse.get_job("job-a")["last_status"], "ok")
        runs = self.warehouse.list_runs()
        self.assertEqual(len(runs), 1)
        self.assertEqual(runs[0]["details"], {"cursor": 2})

    def test_concurrent_run_ids_are_unique(self) -> None:
        def write_runs(worker: int) -> None:
            """Persist a few runs from one worker thread."""
            for index in range(5):
                self.warehouse.record_run(IngestResult(
                    job_id=f"job-{worker}",
                    started_at=FIXED_ISO,
                    finished_at=FIXED_ISO,
                    details={"worker": worker, "index": index},
                ))

        threads = [
            threading.Thread(target=write_runs, args=(worker,))
            for worker in range(4)
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()

        runs = self.warehouse.list_runs(limit=100)
        self.assertEqual(len(runs), 20)
        self.assertEqual(len({row["run_id"] for row in runs}), 20)
        self.assertEqual(sorted(row["run_id"] for row in runs), list(range(1, 21)))


class PruneTests(WarehouseTestCase):
    """Retention policies for raw documents and quote observations."""

    def _document(self, doc_id: str, fetched_at: str) -> dict:
        """Build one raw-document row."""
        return {
            "doc_id": doc_id,
            "source_id": "test-source",
            "url": f"https://example.test/{doc_id}",
            "status": 200,
            "body_text": "payload",
            "bytes": 7,
            "fetched_at": fetched_at,
        }

    def test_prune_raw_documents_and_observations(self) -> None:
        self.warehouse.record_raw_document(
            self._document("old", "2026-01-01T00:00:00Z"),
        )
        self.warehouse.record_raw_document(
            self._document("recent", "2026-11-24T00:00:00Z"),
        )
        self.assertEqual(
            self.warehouse.prune_raw_documents(keep_days=7), 1,
        )
        self.assertIsNone(self.warehouse.get_raw_document(
            "test-source", "https://example.test/old",
        ))
        self.assertIsNotNone(self.warehouse.get_raw_document(
            "test-source", "https://example.test/recent",
        ))

        for index, day in enumerate(("2026-11-20", "2026-11-21", "2026-11-22")):
            self.warehouse.record_raw_document(
                self._document(f"doc-{index}", f"{day}T00:00:00Z"),
            )
        self.assertEqual(self.warehouse.prune_raw_documents(max_rows=2), 0)
        raw_path = self.root / "state" / "warehouse" / "raw_document.jsonl"
        self.assertEqual(len(read_jsonl(raw_path)), 2)
        self.assertIsNone(self.warehouse.get_raw_document(
            "test-source", "https://example.test/doc-0",
        ))
        self.assertIsNotNone(self.warehouse.get_raw_document(
            "test-source", "https://example.test/doc-2",
        ))

        self.warehouse.insert_quote_observations([
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-01-01T00:00:00Z",
                "price": 1.0,
            },
            {
                "series_id": "INS:XNAS:AAPL", "ts": "2026-11-24T00:00:00Z",
                "price": 2.0,
            },
        ])
        self.assertEqual(self.warehouse.prune_quote_observations(keep_days=14), 1)

    def test_prune_returns_both_counts(self) -> None:
        self.warehouse.record_raw_document(
            self._document("old", "2026-01-01T00:00:00Z"),
        )
        self.warehouse.insert_quote_observations([{
            "series_id": "INS:XNAS:AAPL", "ts": "2026-01-01T00:00:00Z",
            "price": 1.0,
        }])
        removed = self.warehouse.prune(raw_days=7, observation_days=14)
        self.assertEqual(removed, {"raw_documents": 1, "quote_observations": 1})


if __name__ == "__main__":
    unittest.main()


