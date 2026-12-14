"""Lazy-loading guarantees for large persisted JSONL state."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from market_monitor.data.jsonl_warehouse import JsonlWarehouse
from market_monitor.market_repository import JsonlMarketRepository


class LazyMarketRepositoryTests(unittest.TestCase):
    def test_startup_does_not_parse_bars_until_a_code_is_requested(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first = JsonlMarketRepository(root)
            first.upsert_bars(
                "INS:XNAS:AAPL",
                "1d",
                [{
                    "ts": "2026-01-02", "open": 100.0, "high": 101.0,
                    "low": 99.0, "close": 100.5, "volume": 1000.0,
                }],
                code="AAPL",
                market="XNAS",
            )

            second = JsonlMarketRepository(root)
            self.assertFalse(second._bars_loaded_all)  # noqa: SLF001
            self.assertEqual(second._bars, {})  # noqa: SLF001
            rows = second.get_bars("INS:XNAS:AAPL", "1d")
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0]["close"], 100.5)
            self.assertIn(("XNAS", "AAPL"), second._loaded_codes)  # noqa: SLF001


class LazyWarehouseTests(unittest.TestCase):
    def test_large_optional_table_is_not_opened_at_startup(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            first = JsonlWarehouse(Path(directory))
            first.record_raw_document({
                "doc_id": "doc-1",
                "source_id": "news",
                "url": "https://example.com/a",
                "body_text": "example body",
            })
            first.close()

            second = JsonlWarehouse(Path(directory))
            self.assertNotIn("raw_document", second._tables.loaded())  # noqa: SLF001
            row = second.get_raw_document("news", "https://example.com/a")
            self.assertIsNotNone(row)
            self.assertIn("raw_document", second._tables.loaded())  # noqa: SLF001
            second.close()


if __name__ == "__main__":
    unittest.main()
