<img src="assets/icon.svg" width="72" height="72" alt="">

# Tailnet

A frosted-glass desktop app for [Tailscale](https://tailscale.com) on Linux. It puts a live
phosphor radar of your tailnet at the centre of the window and gives you every control the local
Tailscale daemon has, plus a tray icon for the everyday ones.

![Tailnet showing a synthetic tailnet on the radar](docs/screenshot-radar.png)

![Devices page](docs/screenshot-devices.png)

- **Radar**: an old green sonar scope with this device at the centre. Direct peers sit in
  the inner ring, relayed peers (amber) further out on their relay's bearing with the
  relay's latency, and offline devices fade at the rim. Scroll or pinch to zoom,
  double-click to reset, click a contact for its details.
- **Devices**: search by name, IP, OS or tag; see how each device is reached and how much
  traffic has passed.
- **Exit nodes**, **Taildrop**, **Serve / Funnel**, **Network** diagnostics (netcheck,
  DNS, ping, bug reports) and **Settings** for every `tailscale set` preference, account
  switching and tailnet lock status.
- **Tray**: connect, pick an exit node, copy addresses, toggle DNS / routes / shields up.
  Closing the window keeps the app in the tray.

Not affiliated with Tailscale Inc.

## Requirements

- Linux with `tailscaled` running, and your user set as operator so the app can change
  settings without sudo:

  ```sh
  sudo tailscale set --operator=$USER
  ```

- For the tray on GNOME: the *AppIndicator and KStatusNotifierItem Support* extension
  (preinstalled on Fedora Workstation as an option in Extensions).

## Build

```sh
sudo dnf install webkit2gtk4.1-devel libappindicator-gtk3-devel librsvg2-devel rust cargo
pnpm install
pnpm tauri build --bundles rpm      # → src-tauri/target/release/bundle/rpm/
```

Develop with `pnpm tauri dev`. Running `pnpm dev` alone serves the UI in a browser with a
synthetic mock tailnet, which is handy for UI work.

## How it works

The Rust side is deliberately thin: it runs the `tailscale` CLI (never a shell), streams the
daemon's IPN bus for live updates, and owns the tray and window. Everything Tailscale-specific
lives in TypeScript under `src/lib/tailscale/`. See [docs/CONTRACT.md](docs/CONTRACT.md).

Glass controls are [Liquid Glass UI](https://github.com/bilalgursen/liquid-glass) (MIT),
vendored unchanged in `src/components/liquid-glass/`.

## License

MIT
