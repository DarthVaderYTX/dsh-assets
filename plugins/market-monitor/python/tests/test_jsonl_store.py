"""Unit tests for the JSONL-backed application state store."""

from __future__ import annotations

import ast
import json
import os
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from market_monitor import jsonl_store
from market_monitor.jsonl_store import (
    DEFAULT_SETTINGS,
    SCHEMA_VERSION,
    JsonlStore,
)
from market_monitor.jsonl_io import append_jsonl, state_path
from market_monitor.market_repository import JsonlMarketRepository

_BAR_KEYS = {"t", "o", "h", "l", "c", "v"}


def _reset_repository(root: Path) -> None:
    """Drop the process-wide repository so a new store reloads from disk."""
    JsonlMarketRepository._instances.pop(str(root.resolve()), None)


class JsonlStoreTestCase(unittest.TestCase):
    """Shared temporary data root for the JSONL store tests."""

    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name) / "数据 with spaces" / "market monitor"
        self.path = self.root / "market-monitor.db"
        append_jsonl(state_path(self.root, "warehouse", "ref_instrument"), {
            "instrument_id": "INS:XNAS:AAPL",
            "symbol": "AAPL",
            "provider_symbol": "AAPL",
            "mic": "XNAS",
        })
        self.store = JsonlStore(self.path)
        self.addCleanup(self.store.close)
        self.addCleanup(_reset_repository, self.root)

    def _reopen(self) -> JsonlStore:
        """Close the store, drop repository memory and reopen from disk."""
        self.store.close()
        _reset_repository(self.root)
        self.store = JsonlStore(self.path)
        self.addCleanup(self.store.close)
        return self.store

    def _reopen_without_quote_table(self) -> JsonlStore:
        """Reopen with no table row so the repository mirror must be used."""
        self.store.close()
        (self.root / "state" / "cache" / "quote_cache.jsonl").unlink()
        _reset_repository(self.root)
        self.store = JsonlStore(self.path)
        self.addCleanup(self.store.close)
        return self.store


class LayoutTests(JsonlStoreTestCase):
    """The durable layout uses JSONL only and lives under ``state/cache``."""

    def test_all_state_is_jsonl_under_state_cache(self) -> None:
        self.store.seed_instruments([{"symbol": "AAPL", "name": "Apple"}])
        self.store.add_watch("AAPL")
        self.store.update_settings({"poll_seconds": 30})
        self.store.upsert_quote_cache(
            "AAPL",
            {"symbol": "AAPL", "price": 1.0, "as_of": "2026-11-24T20:00:00Z"},
            provider="test",
            updated_at=1.0,
        )
        self.store.add_rule({
            "id": "rule-1",
            "symbol": "AAPL",
            "kind": "price_above",
            "created_at": "2026-11-24T10:00:00Z",
        })
        self.store.add_event({
            "id": "event-1",
            "symbol": "AAPL",
            "kind": "price_above",
            "ts": "2026-11-24T10:00:00Z",
        })
        self.store.upsert_position("AAPL", 1.0, 10.0)
        self.store.set_meta("note", {"value": 1})

        cache = self.root / "state" / "cache"
        expected = {
            "instruments.jsonl",
            "watchlist.jsonl",
            "settings.jsonl",
            "quote_cache.jsonl",
            "alerts.jsonl",
            "alert_events.jsonl",
            "positions.jsonl",
            "meta.jsonl",
        }
        self.assertEqual({path.name for path in cache.iterdir()}, expected)
        for path in cache.iterdir():
            for line in path.read_text(encoding="utf-8").splitlines():
                self.assertIsInstance(json.loads(line), dict)
        # The old database path is only a root marker, never a SQLite file.
        self.assertFalse(self.path.exists())
        self.assertFalse((self.root / "market-monitor.db-wal").exists())

    def test_module_does_not_import_sqlite3(self) -> None:
        source = Path(jsonl_store.__file__).read_text(encoding="utf-8")
        tree = ast.parse(source)
        imported: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                imported.update(alias.name for alias in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module:
                imported.add(node.module)
        self.assertNotIn("sqlite3", imported)
        self.assertNotIn("market_monitor.store", imported)


class InstrumentWatchlistTests(JsonlStoreTestCase):
    """Instrument metadata and watchlist ordering survive a reopen."""

    def test_instruments_seed_ensure_and_order(self) -> None:
        self.store.seed_instruments([
            {"symbol": "MSFT", "name": "Microsoft", "exchange": "XNAS"},
            {"symbol": "AAPL", "name": "Apple", "sector": "Technology"},
            {"symbol": "AAPL", "name": "Duplicate"},
        ])
        self.store.ensure_instrument("NVDA")
        self.store.ensure_instrument("AAPL", name="Changed")

        self.assertEqual(
            [item["symbol"] for item in self.store.list_instruments()],
            ["AAPL", "MSFT", "NVDA"],
        )
        self.assertEqual(self.store.get_instrument("AAPL")["name"], "Apple")
        self.assertEqual(self.store.get_instrument("NVDA")["type"], "stock")
        self.assertTrue(self.store.has_instrument("MSFT"))
        self.assertFalse(self.store.has_instrument("TSLA"))
        self.assertIsNone(self.store.get_instrument("TSLA"))

    def test_watchlist_notes_and_order_survive_reopen(self) -> None:
        self.store.seed_instruments([
            {"symbol": "AAPL", "name": "Apple"},
            {"symbol": "MSFT", "name": "Microsoft"},
        ])
        first, created = self.store.add_watch("AAPL", note="core")
        self.assertTrue(created)
        self.assertEqual(first["order"], 0)
        self.assertEqual(first["name"], "Apple")
        second, created = self.store.add_watch("MSFT")
        self.assertTrue(created)
        self.assertEqual(second["order"], 1)
        again, created = self.store.add_watch("AAPL", note="ignored")
        self.assertFalse(created)
        self.assertEqual(again["note"], "core")
        third, created = self.store.add_watch("TSLA", note="watch")
        self.assertTrue(created)
        self.assertEqual(third["name"], "TSLA")
        self.assertEqual(third["order"], 2)
        self.assertEqual(
            self.store.watchlist_symbols(), ["AAPL", "MSFT", "TSLA"]
        )
        self.assertTrue(self.store.is_watched("AAPL"))
        self.assertEqual(
            self.store.set_watch_note("MSFT", "index")["note"], "index"
        )
        self.assertIsNone(self.store.set_watch_note("MISSING", "x"))
        self.assertTrue(self.store.remove_watch("MSFT"))
        self.assertFalse(self.store.remove_watch("MSFT"))

        reopened = self._reopen()
        self.assertEqual(reopened.watchlist_symbols(), ["AAPL", "TSLA"])
        items = reopened.list_watchlist()
        self.assertEqual([item["order"] for item in items], [0, 2])
        self.assertEqual([item["note"] for item in items], ["core", "watch"])


class SettingsAndMetaTests(JsonlStoreTestCase):
    """Settings merge over defaults and meta values reload from disk."""

    def test_settings_and_meta_roundtrip(self) -> None:
        self.assertEqual(self.store.get_settings(), DEFAULT_SETTINGS)
        updated = self.store.update_settings(
            {
                "poll_seconds": 30,
                "history_points": 60,
                "nested": {"items": [1, 2]},
                "nullable": None,
            }
        )
        self.assertEqual(updated["poll_seconds"], 30)
        self.assertEqual(updated["nested"], {"items": [1, 2]})
        self.assertIsNone(updated["nullable"])
        self.assertEqual(updated["benchmark"], DEFAULT_SETTINGS["benchmark"])
        self.assertEqual(self.store.get_meta("schema_version"), SCHEMA_VERSION)
        self.store.set_meta("custom", {"ok": True})
        self.assertEqual(
            self.store.get_meta("missing", "fallback"), "fallback"
        )

        reopened = self._reopen()
        settings = reopened.get_settings()
        self.assertEqual(settings["poll_seconds"], 30)
        self.assertEqual(settings["history_points"], 60)
        self.assertEqual(settings["nested"], {"items": [1, 2]})
        self.assertIsNone(settings["nullable"])
        self.assertEqual(reopened.get_meta("custom"), {"ok": True})
        self.assertEqual(reopened.get_meta("schema_version"), SCHEMA_VERSION)


class AlertTests(JsonlStoreTestCase):
    """Alert rules and events keep their ordering, fields and ack state."""

    def test_rules_and_events_roundtrip(self) -> None:
        stored = self.store.add_rule({
            "id": "rule-1",
            "symbol": "AAPL",
            "kind": "price_above",
            "threshold": 200.0,
            "params": {"window": 5},
            "note": "first",
            "created_at": "2026-11-24T10:00:00Z",
        })
        self.assertEqual(
            set(stored),
            {
                "id", "symbol", "kind", "threshold", "params", "note",
                "enabled", "cooldown_s", "created_at", "last_triggered_at",
            },
        )
        self.assertTrue(stored["enabled"])
        self.assertEqual(stored["cooldown_s"], 3600)
        self.store.add_rule({
            "id": "rule-2",
            "symbol": "MSFT",
            "kind": "price_below",
            "threshold": 10.0,
            "created_at": "2026-11-25T10:00:00Z",
            "enabled": False,
        })
        self.assertEqual(
            [rule["id"] for rule in self.store.list_rules()],
            ["rule-2", "rule-1"],
        )
        updated = self.store.update_rule(
            "rule-1",
            {
                "threshold": 210.0,
                "enabled": False,
                "params": {"window": 10},
                "note": "changed",
                "cooldown_s": 60,
            },
        )
        self.assertIsNotNone(updated)
        assert updated is not None
        self.assertEqual(updated["threshold"], 210.0)
        self.assertFalse(updated["enabled"])
        self.assertEqual(updated["params"], {"window": 10})
        self.assertEqual(updated["note"], "changed")
        self.assertEqual(updated["cooldown_s"], 60)
        self.assertIsNone(self.store.update_rule("missing", {"note": "x"}))
        self.store.mark_rule_triggered("rule-1", "2026-11-26T10:00:00Z")
        self.assertEqual(
            self.store.get_rule("rule-1")["last_triggered_at"],
            "2026-11-26T10:00:00Z",
        )
        self.store.mark_rule_triggered("missing", "2026-11-26T10:00:00Z")
        self.assertTrue(self.store.delete_rule("rule-2"))
        self.assertFalse(self.store.delete_rule("rule-2"))

        for event in (
            {
                "id": "event-1",
                "rule_id": "rule-1",
                "symbol": "AAPL",
                "kind": "price_above",
                "severity": "warning",
                "message": "breakout",
                "value": 211.0,
                "threshold": 210.0,
                "ts": "2026-11-24T10:00:00Z",
            },
            {
                "id": "event-2",
                "rule_id": "rule-1",
                "symbol": "AAPL",
                "kind": "price_above",
                "ts": "2026-11-25T10:00:00Z",
            },
            {
                "id": "event-3",
                "symbol": "MSFT",
                "kind": "price_below",
                "ts": "2026-11-25T10:00:00Z",
            },
        ):
            self.store.add_event(event)
        self.assertEqual(
            [event["id"] for event in self.store.list_events()],
            ["event-3", "event-2", "event-1"],
        )
        self.assertEqual(
            [event["id"] for event in self.store.list_events(limit=2)],
            ["event-3", "event-2"],
        )
        self.assertEqual(self.store.ack_events(["event-1", "event-1"]), 1)
        self.assertEqual(
            [event["id"] for event in self.store.list_events(acknowledged=True)],
            ["event-1"],
        )
        self.assertEqual(self.store.ack_all_events(), 2)
        self.assertEqual(self.store.ack_all_events(), 0)

        reopened = self._reopen()
        self.assertEqual(
            [rule["id"] for rule in reopened.list_rules()], ["rule-1"]
        )
        self.assertFalse(reopened.get_rule("rule-1")["enabled"])
        self.assertEqual(
            [event["id"] for event in reopened.list_events()],
            ["event-3", "event-2", "event-1"],
        )
        self.assertTrue(all(event["acknowledged"] for event in reopened.list_events()))


class PositionTests(JsonlStoreTestCase):
    """Portfolio positions upsert, order, delete and reload."""

    def test_positions_roundtrip(self) -> None:
        msft = self.store.upsert_position("MSFT", 2, 100.0)
        self.assertEqual(msft["symbol"], "MSFT")
        self.assertEqual(msft["quantity"], 2.0)
        self.assertEqual(msft["avg_cost"], 100.0)
        self.store.upsert_position("AAPL", 1.5, 10.0)
        self.assertEqual(
            [item["symbol"] for item in self.store.list_positions()],
            ["AAPL", "MSFT"],
        )
        self.store.upsert_position("AAPL", 3, 20.0)
        self.assertEqual(self.store.get_position("AAPL")["quantity"], 3.0)
        self.assertTrue(self.store.delete_position("MSFT"))
        self.assertFalse(self.store.delete_position("MSFT"))
        self.assertIsNone(self.store.get_position("MSFT"))

        reopened = self._reopen()
        positions = reopened.list_positions()
        self.assertEqual([item["symbol"] for item in positions], ["AAPL"])
        self.assertEqual(positions[0]["quantity"], 3.0)
        self.assertEqual(positions[0]["avg_cost"], 20.0)


class BarTests(JsonlStoreTestCase):
    """Bars follow the old Store shape and never mix intervals."""

    def test_bar_intervals_are_isolated(self) -> None:
        self.store.upsert_bars(
            "AAPL",
            "1d",
            [
                {"t": "2026-11-24", "o": 1.0, "h": 2.0,
                 "l": 0.5, "c": 1.5, "v": 10.0},
                {"t": "2026-11-25", "o": 2.0, "h": 3.0,
                 "l": 1.0, "c": 2.5, "v": 20.0},
            ],
            "yahoo",
        )
        self.store.upsert_bars(
            "AAPL",
            "5m",
            [
                {"t": "2026-11-25T14:30:00Z", "o": 1.0, "h": 2.0,
                 "l": 1.0, "c": 2.0, "v": 3.0},
                {"t": "2026-11-25T14:35:00Z", "o": 2.0, "h": 3.0,
                 "l": 2.0, "c": 3.0, "v": 4.0},
            ],
            "yahoo",
        )
        self.store.upsert_bars(
            "AAPL",
            "30m",
            [{"t": "2026-11-25T14:30:00Z", "o": 1.0, "h": 2.0,
              "l": 1.0, "c": 2.0, "v": 3.0}],
            "yahoo",
        )
        self.assertEqual(
            [bar["t"] for bar in self.store.get_bars("AAPL", "1d")],
            ["2026-11-24", "2026-11-25"],
        )
        self.assertEqual(len(self.store.get_bars("AAPL", "5m")), 2)
        self.assertEqual(len(self.store.get_bars("AAPL", "30m")), 1)
        self.assertEqual(
            self.store.get_bars("AAPL", "1d", limit=1)[0]["t"], "2026-11-25"
        )
        self.assertEqual(set(self.store.get_bars("AAPL", "1d")[0]), _BAR_KEYS)
        latest = self.store.latest_bar("AAPL", "1d")
        self.assertIsNotNone(latest)
        assert latest is not None
        self.assertEqual(
            set(latest), _BAR_KEYS | {"source"}
        )
        self.assertEqual(latest["source"], "yahoo")
        self.assertEqual(latest["c"], 2.5)
        self.assertTrue(self.store.has_bars("AAPL"))
        self.assertFalse(self.store.has_bars("MSFT"))

        # Replacing one interval must leave the other intervals untouched.
        self.store.replace_bars(
            "AAPL",
            "5m",
            [{"t": "2026-11-25T14:40:00Z", "o": 5.0, "h": 6.0,
              "l": 4.0, "c": 5.5, "v": 7.0}],
            "yahoo",
        )
        self.assertEqual(
            [bar["t"] for bar in self.store.get_bars("AAPL", "5m")],
            ["2026-11-25T14:40:00Z"],
        )
        self.assertEqual(len(self.store.get_bars("AAPL", "30m")), 1)
        self.assertEqual(len(self.store.get_bars("AAPL", "1d")), 2)
        self.assertEqual(self.store.replace_bars("AAPL", "30m", [], "yahoo"), 0)
        self.assertEqual(self.store.get_bars("AAPL", "30m"), [])
        self.assertEqual(len(self.store.get_bars("AAPL", "5m")), 1)

        # A different symbol is unaffected by a replacement.
        self.store.upsert_bars(
            "MSFT",
            "1d",
            [{"t": "2026-11-25", "o": 1.0, "h": 2.0,
              "l": 1.0, "c": 1.5, "v": 1.0}],
            "yahoo",
        )
        self.store.replace_bars(
            "AAPL",
            "1d",
            [{"t": "2026-11-26", "o": 3.0, "h": 4.0,
              "l": 3.0, "c": 3.5, "v": 2.0}],
            "yahoo",
        )
        self.assertEqual(len(self.store.get_bars("AAPL", "1d")), 1)
        self.assertEqual(len(self.store.get_bars("MSFT", "1d")), 1)

        # A missing volume defaults to 0.0 (old Store column default), while an
        # explicit null volume stays null.
        self.store.upsert_bars(
            "NVDA",
            "1d",
            [
                {"t": "2026-11-24", "o": 1.0, "h": 2.0,
                 "l": 1.0, "c": 1.5, "v": None},
                {"t": "2026-11-25", "o": 1.0, "h": 2.0,
                 "l": 1.0, "c": 1.5},
            ],
            "test",
        )
        nvda = self.store.get_bars("NVDA", "1d")
        self.assertIsNone(nvda[0]["v"])
        self.assertEqual(nvda[1]["v"], 0.0)

    def test_bars_reload_from_the_market_files(self) -> None:
        daily = [
            {"t": "2026-11-24", "o": 1.0, "h": 2.0,
             "l": 0.5, "c": 1.5, "v": 10.0},
            {"t": "2026-11-25", "o": 2.0, "h": 3.0,
             "l": 1.0, "c": 2.5, "v": 20.0},
        ]
        self.store.upsert_bars("AAPL", "1d", daily, "yahoo")
        self.store.upsert_bars(
            "AAPL",
            "5m",
            [{"t": "2026-11-25T14:30:00Z", "o": 1.0, "h": 2.0,
              "l": 1.0, "c": 2.0, "v": 3.0}],
            "yahoo",
        )
        self.assertTrue(
            (self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "points.jsonl")
            .is_file()
        )
        self.assertTrue(
            (self.root / "markets" / "XNAS" / "AAPL" / "2026-11-25" / "realtime.jsonl")
            .is_file()
        )
        reopened = self._reopen()
        self.assertEqual(reopened.get_bars("AAPL", "1d"), daily)
        self.assertEqual(reopened.latest_bar("AAPL", "1d")["source"], "yahoo")
        self.assertEqual(len(reopened.get_bars("AAPL", "5m")), 1)


class QuoteCacheTests(JsonlStoreTestCase):
    """The quote cache roundtrips and is mirrored into realtime JSONL."""

    def test_quote_cache_roundtrip_and_realtime_mirror(self) -> None:
        quote = {
            "symbol": "AAPL",
            "price": 231.5,
            "as_of": "2026-11-24T20:00:00Z",
            "source": "test",
            "stale": False,
        }
        stored = self.store.upsert_quote_cache(
            "AAPL", quote, provider="test-provider", updated_at=1234.5
        )
        self.assertEqual(stored["quote"]["price"], 231.5)
        self.assertEqual(stored["provider"], "test-provider")
        self.assertEqual(stored["source"], "test")
        self.assertEqual(stored["as_of"], "2026-11-24T20:00:00Z")
        self.assertFalse(stored["stale"])
        self.assertEqual(stored["updated_at"], 1234.5)
        self.assertIsNone(self.store.get_quote_cache("MISSING"))

        table_path = self.root / "state" / "cache" / "quote_cache.jsonl"
        records = [
            json.loads(line)
            for line in table_path.read_text(encoding="utf-8").splitlines()
        ]
        self.assertEqual(records[-1]["symbol"], "AAPL")
        self.assertEqual(records[-1]["payload"]["price"], 231.5)

        realtime_path = (
            self.root / "markets" / "XNAS" / "AAPL" / "2026-11-24" / "realtime.jsonl"
        )
        self.assertTrue(realtime_path.is_file())
        realtime = [
            json.loads(line)
            for line in realtime_path.read_text(encoding="utf-8").splitlines()
        ]
        quote_records = [row for row in realtime if row.get("type") == "quote"]
        self.assertEqual(len(quote_records), 1)
        self.assertEqual(quote_records[0]["symbol"], "AAPL")
        self.assertEqual(quote_records[0]["payload"]["price"], 231.5)
        self.assertEqual(quote_records[0]["source_id"], "test")
        self.assertEqual(quote_records[0]["provider"], "test-provider")

        # A later write replaces the cached record rather than appending a
        # second logical quote.
        updated = self.store.upsert_quote_cache(
            "AAPL",
            {"symbol": "AAPL", "price": 240.0,
             "as_of": "2026-11-24T21:00:00Z", "source": "test"},
            provider="test-provider",
            updated_at=2000.0,
        )
        self.assertEqual(updated["quote"]["price"], 240.0)
        self.assertEqual(updated["updated_at"], 2000.0)

        reopened = self._reopen()
        read = reopened.get_quote_cache("AAPL")
        self.assertIsNotNone(read)
        assert read is not None
        self.assertEqual(read["quote"]["price"], 240.0)
        self.assertEqual(read["quote"]["symbol"], "AAPL")

    def test_quote_is_readable_from_the_repository_mirror(self) -> None:
        self.store.upsert_quote_cache(
            "AAPL",
            {"symbol": "AAPL", "price": 231.5,
             "as_of": "2026-11-24T20:00:00Z", "source": "test"},
            provider="test-provider",
            updated_at=1234.5,
        )
        # Drop the fast table: the realtime JSONL mirror must still serve the
        # quote to a subsequent store instance on the same root.
        reopened = self._reopen_without_quote_table()
        read = reopened.get_quote_cache("AAPL")
        self.assertIsNotNone(read)
        assert read is not None
        self.assertEqual(read["quote"]["price"], 231.5)
        self.assertEqual(read["provider"], "test-provider")
        self.assertEqual(read["updated_at"], 1234.5)


class PurgeTests(JsonlStoreTestCase):
    """Purging removes only simulator rows from bars and quotes."""

    def test_purge_removes_only_synthetic_rows(self) -> None:
        self.store.upsert_bars(
            "AAPL",
            "1d",
            [{"t": "2026-11-24", "o": 1.0, "h": 2.0,
              "l": 0.5, "c": 1.5, "v": 10.0}],
            "synthetic",
        )
        self.store.upsert_bars(
            "AAPL",
            "1d",
            [{"t": "2026-11-25", "o": 2.0, "h": 3.0,
              "l": 1.0, "c": 2.5, "v": 20.0}],
            "yahoo-finance",
        )
        self.store.upsert_bars(
            "MSFT",
            "5m",
            [{"t": "2026-11-25T14:30:00Z", "o": 1.0, "h": 2.0,
              "l": 1.0, "c": 2.0, "v": 3.0}],
            "SYNTHETIC",
        )
        self.store.upsert_quote_cache(
            "AAPL",
            {"symbol": "AAPL", "price": 1.0, "source": "synthetic"},
            provider="synthetic",
            updated_at=1.0,
        )
        self.store.upsert_quote_cache(
            "MSFT",
            {"symbol": "MSFT", "price": 2.0, "source": "yahoo"},
            provider="yahoo",
            updated_at=2.0,
        )
        self.assertEqual(
            self.store.purge_synthetic_market_cache(),
            {"bars": 2, "quotes": 1},
        )
        self.assertEqual(
            [bar["t"] for bar in self.store.get_bars("AAPL", "1d")],
            ["2026-11-25"],
        )
        self.assertEqual(self.store.get_bars("MSFT", "5m"), [])
        self.assertIsNone(self.store.get_quote_cache("AAPL"))
        self.assertIsNotNone(self.store.get_quote_cache("MSFT"))
        self.assertEqual(
            self.store.purge_synthetic_market_cache(),
            {"bars": 0, "quotes": 0},
        )

        reopened = self._reopen()
        self.assertEqual(len(reopened.get_bars("AAPL", "1d")), 1)
        self.assertIsNone(reopened.get_quote_cache("AAPL"))
        self.assertIsNotNone(reopened.get_quote_cache("MSFT"))


class MemoryStoreTests(unittest.TestCase):
    """``:memory:`` keeps every table and market record off the file system."""

    def test_memory_store_writes_no_files(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            previous = os.getcwd()
            os.chdir(temp)
            try:
                store = JsonlStore(":memory:")
                try:
                    self.assertIsNone(store.root)
                    self.assertEqual(store.path, Path(":memory:"))
                    store.add_watch("AAPL")
                    store.update_settings({"poll_seconds": 30})
                    store.upsert_bars(
                        "AAPL",
                        "1d",
                        [{"t": "2026-11-24", "o": 1.0, "h": 2.0,
                          "l": 0.5, "c": 1.5, "v": 10.0}],
                        "test",
                    )
                    store.upsert_quote_cache(
                        "AAPL",
                        {"symbol": "AAPL", "price": 1.5,
                         "as_of": "2026-11-24T20:00:00Z"},
                        provider="test",
                        updated_at=1.0,
                    )
                    self.assertEqual(store.watchlist_symbols(), ["AAPL"])
                    self.assertEqual(len(store.get_bars("AAPL", "1d")), 1)
                    self.assertIsNotNone(store.get_quote_cache("AAPL"))
                    self.assertEqual(list(Path(temp).iterdir()), [])
                finally:
                    store.close()
                store.close()
                self.assertEqual(store.watchlist_symbols(), [])
                self.assertEqual(store.get_bars("AAPL", "1d"), [])
                self.assertIsNone(store.get_quote_cache("AAPL"))
                self.assertEqual(list(Path(temp).iterdir()), [])
            finally:
                os.chdir(previous)


if __name__ == "__main__":
    unittest.main()


