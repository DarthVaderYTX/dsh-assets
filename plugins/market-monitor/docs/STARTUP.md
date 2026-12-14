# Startup path

The panel labels the window between opening the plugin and the first usable
watchlist as the engine startup. It has three separate costs:

1. **Sidecar HTTP readiness** — Python imports, app-state store, provider
   selection, HTTP bind and the JSON handshake.
2. **Collection layer initialization** — reference/index/news/job tables and the
   tracked universe. This is useful for the Data tab and background collection,
   but not for the first watchlist or chart.
3. **Panel boot** — health polling followed by the initial JSON requests.

## P0 startup policy

- The sidecar prints its ready handshake as soon as the HTTP API can answer.
  `MarketDataManager` is constructed and started on a background thread after
  the handshake. Data collection therefore comes online a few seconds later
  without blocking the panel.
- The client retries health at 100/200/300/500/750/1000 ms instead of a fixed
  1 s interval.
- The panel renders after meta/settings/watchlist/snapshot. Alerts, events,
  portfolio and host diagnostics are loaded immediately afterwards and do not
  hold the boot screen.
- The sidecar does not wait for an automatic Yahoo probe during startup. The
  first quote/history request (or the collection layer) discovers availability;
  SDK/CLI callers keep the blocking probe with a 0.75 s timeout.
- The host still starts the sidecar eagerly during plugin activation, so an
  already-warm sidecar is reused on the next panel open.
- Warehouse tables are opened lazily. In particular, `raw_document` (fetched
  news bodies) is not parsed just to start the API.
- The bar manifest is loaded per market/code for charts. Bulk collection and
  coverage queries explicitly materialize the full manifest; that work starts
  15 seconds after the sidecar handshake so the first panel is not competing
  with a large historical dataset.
- The one-time legacy synthetic-cache purge is recorded as
  `synthetic_cache_purged`; subsequent starts do not rescan every bar for a
  purge that has already completed.

## What stays on the critical path

Only the service/store and HTTP API are required before ready. The Data tab may
briefly wait for background initialization on its first open; quotes and chart
history are served by the service/store/provider path and do not wait for the
collection layer.
