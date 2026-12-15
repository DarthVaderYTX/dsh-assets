"""Cache-first snapshot behavior used by the browser's first paint."""

from __future__ import annotations

import tempfile
import unittest

from market_monitor.service import MarketMonitorService


class SnapshotCacheTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.service = MarketMonitorService(
            data_dir=self.tmp.name,
            provider="synthetic",
            start_monitor=False,
            provider_probe=False,
        )
        self.addCleanup(self.service.close)

    def test_local_only_snapshot_never_calls_provider_or_history(self) -> None:
        self.service._persist_quote(  # noqa: SLF001
            "AAPL",
            {
                "symbol": "AAPL", "name": "Apple Inc.", "exchange": "XNAS",
                "type": "stock", "sector": "Technology", "currency": "USD",
                "price": 123.45, "prev_close": 120.0, "change": 3.45,
                "change_pct": 2.875, "open": 120.5, "high": 124.0,
                "low": 119.5, "volume": 1000.0, "market_state": "closed",
                "as_of": "2026-01-02T00:00:00Z", "source": "test",
                "stale": False,
            },
        )

        def fail_fetch(*_args, **_kwargs):
            raise AssertionError("provider must not be called")

        self.service._fetch_quote = fail_fetch  # type: ignore[method-assign]
        self.service._daily_bars_safe = fail_fetch  # type: ignore[method-assign]
        payload = self.service.snapshot(["AAPL"], local_only=True)
        self.assertTrue(payload["cached"])
        self.assertTrue(payload["stale"])
        self.assertEqual(payload["quotes"][0]["price"], 123.45)
        self.assertEqual(payload["quotes"][0]["symbol"], "AAPL")

    def test_missing_local_quote_returns_placeholder_without_network(self) -> None:
        def fail_fetch(*_args, **_kwargs):
            raise AssertionError("provider must not be called")

        self.service._fetch_quote = fail_fetch  # type: ignore[method-assign]
        payload = self.service.snapshot(["MSFT"], local_only=True)
        quote = payload["quotes"][0]
        self.assertIsNone(quote["price"])
        self.assertTrue(quote["stale"])
        self.assertEqual(quote["source"], "cache")


if __name__ == "__main__":
    unittest.main()
