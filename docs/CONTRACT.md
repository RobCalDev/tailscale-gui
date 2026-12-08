# Backend ⇄ UI contract

The app is Tauri v2 (Rust) + React 19 (TypeScript). The Rust side is deliberately
thin: it runs the `tailscale` CLI, streams the daemon's IPN bus, and owns the tray
and window lifecycle. All Tailscale knowledge (which flags to pass, how to read the
JSON) lives in TypeScript under `src/lib/tailscale/`.

Why the CLI and not the LocalAPI for actions: the CLI is Tailscale's stable public
interface, it validates flags, and `tailscale get --json` / `tailscale set --<flag>`
use the same names, so reading and writing a pref is symmetric. The LocalAPI is used
for one thing only: the live event stream.

## Tauri commands (Rust → exposed to `invoke`)

| Command | Args | Returns | Notes |
| --- | --- | --- | --- |
| `ts_exec` | `{ args: string[], timeoutMs?: number }` | `{ code: number, stdout: string, stderr: string }` | Runs the `tailscale` binary directly (no shell). `args[0]` must be an allowed subcommand (see below) or the call rejects. Default timeout 30 000 ms; on timeout the child is killed and the call rejects with `"timeout"`. Never rejects for a non-zero exit: the code is returned. |
| `ts_json` | `{ args: string[], timeoutMs?: number }` | any JSON value | `ts_exec`, then `serde_json` parse of stdout. Rejects with stderr (trimmed; or stdout if stderr empty) when exit code ≠ 0, or with a parse error message. |
| `ts_spawn` | `{ args: string[] }` | `{ id: number }` | Long-running/streaming commands (`ping` without `-c`, `login`, `up` that waits for auth, `file get --wait`, `netcheck --every`). Emits `ts://proc` events `{ id, stream: "stdout" \| "stderr", line }` per line and one `{ id, exit: number }` at the end. |
| `ts_kill` | `{ id: number }` | `null` | Kills a spawned process. No-op if gone. |
| `autostart_get` / `autostart_set` | – / `{ enabled: boolean }` | `boolean` / `null` | Launch at login (starts hidden to tray via `--hidden`). |
| `window_hide` | – | `null` | Hide main window to tray. |

Allowed `args[0]`: `up down set get login logout switch status netcheck ip dns ping
whois whoami exit-node serve funnel file cert lock drive version metrics
bugreport update debug configure appc-routes service`. Explicitly not allowed: `ssh nc
web systray completion` (interactive or redundant).

All commands are `async` on the Rust side and never block the main thread.

## Events (Rust → UI, via `listen`)

| Event | Payload | When |
| --- | --- | --- |
| `ts://notify` | one IPN `Notify` object, raw JSON as the daemon sent it | Every message from `GET /localapi/v0/watch-ipn-bus?mask=<initial state+prefs+netmap+rate-limited>` on `/var/run/tailscale/tailscaled.sock`. The first message carries the full initial state. |
| `ts://daemon` | `{ connected: boolean, error?: string }` | When the bus connection opens or drops. Reconnects automatically with backoff (1 s → 10 s max). |
| `ts://proc` | see `ts_spawn` | |

The UI treats `ts://notify` as a "something changed" signal plus a source of
`State`, `BrowseToURL`, `FilesWaiting`, `Health` and `ErrMessage`; it re-reads
`status --json` / `get --json` itself (debounced).

## Tray (Rust owns it)

Built from `tailscale status --json` + `tailscale get --json`, rebuilt (debounced
~300 ms) after each `ts://notify`. Icon: `icons/tray-on.png`, `tray-off.png`,
`tray-exit.png` (connected / stopped-or-needs-login / exit node in use).

Menu, top to bottom:
1. Disabled header: `<hostname> · <first Tailscale IPv4>` or the backend state
   (`Stopped`, `Needs login`, `Starting…`, `Daemon not running`).
2. `Copy IP address` (clipboard).
3. `Connect` / `Disconnect` (`tailscale up` / `tailscale down`).
4. Submenu `Exit node`: `None` + every peer with `ExitNodeOption: true`
   (`HostName`, check mark on the active one; offline ones disabled), separator,
   check item `Allow LAN access`.
5. Submenu `Devices`: online peers first, each `● name` / `○ name`; clicking copies
   its first Tailscale IP.
6. Check items: `Use Tailscale DNS` (accept-dns), `Accept routes` (accept-routes),
   `Shields up` (shields-up).
7. `Receive N files…` only when `FilesWaiting` is non-empty: shows and focuses the
   window and emits `ui://navigate` with `"taildrop"`.
8. Separator, `Open Tailnet`, `Admin console` (opens https://login.tailscale.com/admin),
   separator, `Quit`.

Left-click on the tray icon toggles the main window.

## Window lifecycle

- Closing the main window hides it to the tray; only `Quit` exits.
- Single instance: a second launch shows and focuses the existing window.
- `--hidden` on the command line starts with the window hidden.
- Native desktop notification when `FilesWaiting` goes from empty to non-empty:
  "Taildrop: N file(s) waiting".
