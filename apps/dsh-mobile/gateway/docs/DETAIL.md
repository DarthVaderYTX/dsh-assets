# DSH mobile gateway

This bundle runs a small companion HTTP server inside DeepSeek Harness so the
DSH mobile app can read and steer desktop sessions from a phone.

## What it does

- Pairs a phone with a one-time six-digit code and issues a revocable device
  token. Only SHA-256 hashes of tokens are stored.
- Serves workspace-grouped session snapshots, projected message arrays and
  live SSE streams.
- Forwards send, queue edit/steer/remove, cancel, rename, archive and
  unarchive requests through the Host's existing services.
- Proxies image reads and speech-to-text uploads.
- Keeps its own state under `~/.dsh/storages/mobile-gateway/`.

## Usage

1. Install this app-bundled gateway with `apps/dsh-mobile/install-gateway.sh`
   (or `install-gateway.ps1` on Windows), then start DSH.
2. Run `node tools/pair-info.mjs` in this directory and enter the printed LAN
   address and code in the mobile app.
3. Open port `41999` in the host firewall for devices on the same network.
   For remote use, put an HTTPS tunnel in front of the gateway; do not expose
   the plain HTTP port to the internet.

## Limits

- LAN traffic is plain HTTP. Use an HTTPS tunnel or a trusted VPN for remote
  access.
- Approval prompts, code edits, settings and plugin management stay on the
  desktop.
- The gateway reads session logs to project events. Very large histories can
  take a moment to load.
- This bundle does not provide its own authentication beyond the Bearer token
  and the pairing-rate limiter.
