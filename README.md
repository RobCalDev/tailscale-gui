<p align="center">
  <img src="assets/icon.svg" width="96" height="96" alt="">
</p>

<h1 align="center">Tailnet</h1>

<p align="center">
  A Tailscale desktop app for Linux that shows your tailnet on a phosphor radar<br>
  and gives you every control the local daemon has.
</p>

<p align="center">
  <a href="https://github.com/RobCalDev/tailscale-gui/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/RobCalDev/tailscale-gui?color=1f9d55&label=release"></a>
  <img alt="Platform" src="https://img.shields.io/badge/platform-Linux-1f9d55">
  <img alt="Built with Tauri" src="https://img.shields.io/badge/built%20with-Tauri%202-1f9d55">
  <a href="LICENSE"><img alt="License" src="https://img.shields.io/badge/license-MIT-1f9d55"></a>
</p>

![Tailnet radar with a synthetic tailnet](docs/screenshot-radar.png)

## What it does

**Radar.** An old green sonar scope with this device at the centre and a sweeping beam.
Peers you reach directly sit in the inner ring. Relayed peers glow amber further out, on
their relay's bearing, with the relay and its latency. Offline devices fade at the rim.
Scroll or pinch to zoom, double-click to reset, click a contact for its details.

**Everything else the daemon can do**, one tab each:

| | |
|---|---|
| **Devices** | Search by name, IP, OS or tag. See how each device is reached and how much traffic has passed. |
| **Exit nodes** | Suggested node, every available one, local network access, offer this device as an exit node. |
| **Taildrop** | Send files to any online device; save incoming ones where you want. |
| **Serve / Funnel** | Share a local port on your tailnet or with the whole internet, and stop it again. |
| **Network** | netcheck, DNS, ping, relay latency and bug reports. |
| **Settings** | Every `tailscale set` preference, device name, routes, account switching, tailnet lock status. |

**Tray.** Connect, pick an exit node, copy addresses, toggle DNS, routes and shields up.
Closing the window keeps the app in the tray; it can start hidden at login.

<table>
  <tr>
    <td><img src="docs/screenshot-devices.png" alt="Devices"></td>
    <td><img src="docs/screenshot-exit.png" alt="Exit nodes"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshot-taildrop.png" alt="Taildrop"></td>
    <td><img src="docs/screenshot-serve.png" alt="Serve"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshot-network.png" alt="Network"></td>
    <td><img src="docs/screenshot-settings.png" alt="Settings"></td>
  </tr>
</table>

<sub>Screenshots use a synthetic tailnet.</sub>

## Install

Fedora and other RPM-based distros: download the RPM from the
[latest release](https://github.com/RobCalDev/tailscale-gui/releases/latest), then

```sh
sudo dnf install ./Tailnet-*.x86_64.rpm
```

Tailnet needs `tailscaled` running, with your user as operator so it can change settings
without sudo:

```sh
sudo tailscale set --operator=$USER
```

For the tray on GNOME, enable the *AppIndicator and KStatusNotifierItem Support* extension
(bundled with Fedora Workstation).

## Build from source

```sh
sudo dnf install webkit2gtk4.1-devel libappindicator-gtk3-devel librsvg2-devel rust cargo
pnpm install
pnpm tauri build --bundles rpm      # → src-tauri/target/release/bundle/rpm/
```

Develop with `pnpm tauri dev`. `pnpm dev` alone serves the UI in a browser against a
synthetic mock tailnet, which is handy for UI work.

## How it works

The Rust side is deliberately thin. It runs the `tailscale` CLI from an allowlist (never a
shell), streams the daemon's IPN bus over its unix socket for live updates, and owns the
tray and window. Everything Tailscale-specific lives in TypeScript under
`src/lib/tailscale/`. See [docs/CONTRACT.md](docs/CONTRACT.md).

Glass controls are [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (MIT),
vendored in `src/components/liquid-glass/`.

## License

MIT. Not affiliated with Tailscale Inc.
