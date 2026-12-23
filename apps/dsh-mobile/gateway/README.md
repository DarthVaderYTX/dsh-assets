# dsh-mobile-gateway

Companion HTTP/SSE gateway for the **DSH 随身** Android app. It runs inside the
desktop DSH Host, reads sessions through `sessionQuery`, and forwards writes
through the Host's existing `sessionController`, `workspaceRegistry`,
`attachments` and `speechToText` services. It never writes session logs or
takes over DSH's own Web server.

- Version: `0.4.9`
- Runtime: DSH `^0.3.0-rc.2`
- Dependencies: none (only Node built-ins)
- State: `~/.dsh/storages/mobile-gateway/`

## Install

This gateway ships with the mobile app and is intentionally **not** part of the
repository's general `plugins/` catalogue. Install it with the app-owned
installer, which uses the DSH runtime CLI and targets the desktop profile when
it exists (otherwise `web`):

```bash
cd apps/dsh-mobile
bash install-gateway.sh
# Windows PowerShell
.\install-gateway.ps1
```

Use `--profile <name>` to choose another profile. The desktop profile is owned
by the desktop application, so **fully quit DeepSeek Harness before installing
into it**, then start it again. Alternatively, point **Plugins > Add plugin**
at `apps/dsh-mobile/gateway` from the desktop app.

The bundle patch inserts one row:

```yaml
- insert:
    - id: mobile-gateway
      name: dsh-mobile-gateway
      config:
        port: 41999
```

Restart or recompose the Host after changing the source. The gateway listens on
`0.0.0.0:41999` by default. Open that port in the host firewall for phones on
the same LAN. For remote use put an HTTPS tunnel in front of it; do not expose
the plain HTTP port to the internet.

## Pairing

1. Start DSH with the bundle enabled.
2. Print the LAN addresses and current code:

   ```bash
   node tools/pair-info.mjs
   # machine-readable
   node tools/pair-info.mjs --json
   ```

3. Enter the address and the six-digit code in the Android app's pairing page.
4. The app receives a 32-byte token. The server stores only its SHA-256 hash in
   `tokens.json`; the code rotates immediately after success and every 30
   minutes.

The pairing code and token live under `DSH_HOME/storages/mobile-gateway/`.
`DSH_HOME` defaults to `~/.dsh` on the desktop. Delete a token entry from
`tokens.json` to revoke one device.

For a temporary public URL:

```bash
node tools/remote-pair.mjs --tool auto
```

The tool tries `cloudflared` first and falls back to `pinggy` over `ssh`. Quick
tunnel URLs are temporary; see the design document for long-lived options.

## Configuration

| Key | Default | Meaning |
| --- | --- | --- |
| `host` | `0.0.0.0` | Listen address. Use `127.0.0.1` behind a tunnel. |
| `port` | `41999` | Listen port, `0` selects a free port. |
| `enabled` | `true` | Disable to skip creating the server. |
| `allowSend` | `true` | Allow `POST /sessions/:id/messages`. |
| `allowRename` | `true` | Allow session rename. |
| `allowTranscribe` | `true` | Allow speech uploads. |
| `streamPollMs` | `1000` | Host poll interval while an SSE client is attached. |
| `transcribeMaxBytes` | `4 MiB` | Uploaded WAV size limit. |
| `transcribeMaxSeconds` | `60` | Uploaded WAV duration limit. |

## Routes

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | no | Name, version, host, paired flag, capabilities. |
| POST | `/pair` | no | Exchange the six-digit code for a device token. |
| GET | `/sessions` | yes | Visible sessions, default limit 500. |
| GET | `/workspaces` | yes | Grouped snapshot with archived sessions split out. |
| GET | `/sessions/:id` | yes | Detail; `?since=N&details=1`. |
| GET | `/sessions/:id/messages` | yes | Incremental messages. |
| GET | `/sessions/:id/stream` | yes | Single-session SSE (`ready`, `messages`, `state`, `error`). |
| GET | `/sessions/stream` | yes | Session-list SSE (`sessions`). |
| POST | `/sessions/:id/messages` | yes | Send `{text, mode: "queue" \| "steer"}`. |
| POST | `/sessions/:id/cancel` | yes | Stop the current turn. |
| POST | `/sessions/:id/rename` | yes | Rename `{title}`. |
| GET | `/sessions/:id/queue` | yes | Pending queue. |
| POST | `/sessions/:id/queue/:itemId` | yes | `{action: "edit" \| "remove" \| "steer", text?}`. |
| POST | `/sessions/:id/archive` | yes | Archive; `{stopActivity: true}` forces a running session. |
| POST | `/sessions/:id/unarchive` | yes | Unarchive. |
| GET | `/sessions/:id/images/:attachmentId` | yes | Image bytes. |
| POST | `/transcribe` | yes | Canonical 16 kHz mono PCM16 WAV in `audioBase64`. |
| GET | `/speech` | yes | Speech provider snapshot. |

The app also uses `GET /sessions/:id?details=1` for its full detail page.

## Projection rules

- One assistant bubble per turn; consecutive `assistant/message` events in the
  same turn merge.
- `details=1` (or `reasoning=1`) adds reasoning and step details. Without it,
  those fields are omitted to keep payloads small.
- Reasoning is capped at 2000 characters, the latest 30 steps are kept, tool
  arguments at 300 characters and results at 400. Message text is capped at
  20000 characters and sets `truncated: true`.
- Tool images in one turn are capped at six and deduplicated by attachment id.
- `running` is derived from the last 400 events with a last-event fallback for
  very long turns; `live` (agent resident) is a separate field.
- Subagent sessions (`origin: 'subagent'` or `delegationDepth > 0`) are
  excluded from snapshots.
- Cold sessions refresh their last-reply time at most once a minute, 30 sessions
  at a time, yielding to the event loop every five reads.

## SSE details

Both SSE routes start with a 4 KiB comment to push buffered responses through
reverse proxies, then send `event:` / `data:` frames. A comment keepalive is
written every 15 seconds. The server polls the Host every `streamPollMs` and
only sends changed messages or state, including a `queueSignature` in `state`.
Closing the HTTP request clears every timer.

## Security notes

- LAN transport is plain HTTP. Use an HTTPS tunnel/VPN for anything beyond a
  trusted network.
- Pairing codes are six digits with a 30-minute lifetime and per-IP/global
  failure limits (5 / 30 failures per 10 minutes).
- Bearer tokens are compared through `timingSafeEqual` on SHA-256 digests.
- Requests through a tunnel are rate-limited by the forwarding headers
  (`cf-connecting-ip`, then the first `x-forwarded-for` hop, then the socket
  address).
- `/health` and `POST /pair` are the only unauthenticated routes.

## Development

```bash
node test/smoke.mjs
```

The smoke test uses a mock `ctx` and an isolated temporary `DSH_HOME`. It covers
pairing and rotation, rate limiting, token hashing, session list filtering,
long-turn running detection, workspace grouping and archive split, details
projection, queue edit, archive conflicts, images, speech, and SSE frames.

## Known limits

- No approval handling, code editing, file uploads or settings management.
- A large session log is re-read for every SSE tick; this keeps the plugin
  stateless but is not free on very large histories.
- Free quick tunnels buffer SSE; the app detects idle streams and falls back to
  polling.
- The gateway only supports one desktop per phone pairing.
