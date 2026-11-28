"""Startup lifecycle tests for the deferred collection layer."""

from __future__ import annotations

import tempfile
import unittest

from market_monitor.service import MarketMonitorService


class _FakeManager:
    def __init__(self) -> None:
        self.stopped = 0
        self.watchlist = None

    def set_watchlist_provider(self, provider):
        self.watchlist = provider

    def stop(self) -> None:
        self.stopped += 1


class DeferredDataLayerTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.service = MarketMonitorService(
            data_dir=self.tmp.name, provider="synthetic", start_monitor=False,
        )
        self.addCleanup(self.service.close)

    def test_late_attach_after_close_is_stopped(self) -> None:
        manager = _FakeManager()
        self.service.close()
        self.service.attach_data_layer(manager)
        self.assertIsNone(self.service.data_manager)
        self.assertEqual(manager.stopped, 1)

    def test_attach_replaces_previous_manager(self) -> None:
        first = _FakeManager()
        second = _FakeManager()
        self.service.attach_data_layer(first)
        self.service.attach_data_layer(second)
        self.assertIs(self.service.data_manager, second)
        self.assertEqual(first.stopped, 1)
        self.assertEqual(second.stopped, 0)


if __name__ == "__main__":
    unittest.main()
