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
- The automatic Yahoo probe uses a 0.75 s timeout. A slow probe no longer adds
  the former multi-second delay before the API becomes available.
- The host still starts the sidecar eagerly during plugin activation, so an
  already-warm sidecar is reused on the next panel open.

## What stays on the critical path

Only the service/store and HTTP API are required before ready. The Data tab may
briefly wait for background initialization on its first open; quotes and chart
history are served by the service/store/provider path and do not wait for the
collection layer.
