use std::{net::Ipv4Addr, time::Duration};

use serde_json::Value;
use tauri::{
    AppHandle, Emitter,
    image::Image,
    menu::{CheckMenuItem, Menu, MenuBuilder, MenuItem, SubmenuBuilder},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;
use tokio::{sync::watch, time};

use crate::{bus::WaitingFiles, cli, window};

const ICON_ON: &[u8] = include_bytes!("../icons/tray-on.png");
const ICON_OFF: &[u8] = include_bytes!("../icons/tray-off.png");
const ICON_EXIT: &[u8] = include_bytes!("../icons/tray-exit.png");

pub(crate) fn start(app: &AppHandle) -> tauri::Result<watch::Sender<WaitingFiles>> {
    let (refresh, mut changes) = watch::channel(WaitingFiles::None);
    let menu_refresh = refresh.clone();
    let tray = TrayIconBuilder::with_id("tailnet")
        .icon(Image::from_bytes(ICON_OFF)?)
        .menu(&build_menu(
            app,
            &Value::Null,
            &Value::Null,
            WaitingFiles::None,
        )?)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
                && let Err(err) = window::toggle(tray.app_handle())
            {
                eprintln!("toggle main window: {err}");
            }
        })
        .on_menu_event(move |app, event| on_menu_event(app, event.id().as_ref(), &menu_refresh))
        .build(app)?;

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            let waiting = *changes.borrow_and_update();
            let (status, prefs) = tokio::join!(
                cli::json(&["status", "--json"], None),
                cli::json(&["get", "--json"], None),
            );
            let status = status.unwrap_or(Value::Null);
            let prefs = prefs.unwrap_or(Value::Null);
            let update = (|| {
                tray.set_menu(Some(build_menu(&app, &status, &prefs, waiting)?))?;
                let icon = if !is_running(&status) {
                    ICON_OFF
                } else if status["ExitNodeStatus"].is_object() {
                    ICON_EXIT
                } else {
                    ICON_ON
                };
                tray.set_icon(Some(Image::from_bytes(icon)?))
            })();
            if let Err(err) = update {
                eprintln!("refresh tray: {err}");
            }
            if changes.changed().await.is_err() {
                break;
            }
            while let Ok(Ok(())) =
                time::timeout(Duration::from_millis(300), changes.changed()).await
            {}
        }
    });

    Ok(refresh)
}

fn build_menu(
    app: &AppHandle,
    status: &Value,
    prefs: &Value,
    waiting: WaitingFiles,
) -> tauri::Result<Menu<tauri::Wry>> {
    let running = is_running(status);
    let local = &status["Self"];
    let local_ipv4 = ips(local).find(|ip| ip.parse::<Ipv4Addr>().is_ok());
    let local_ip = local_ipv4.or_else(|| ips(local).next());
    let hostname = local["HostName"].as_str().unwrap_or("Tailnet");
    let header = match status["BackendState"].as_str() {
        Some("Running") => match local_ipv4 {
            Some(ip) => format!("{hostname} · {ip}"),
            None => hostname.to_owned(),
        },
        Some("Stopped") => "Stopped".to_owned(),
        Some("NeedsLogin" | "NeedsMachineAuth") => "Needs login".to_owned(),
        Some(_) => "Starting…".to_owned(),
        None => "Daemon not running".to_owned(),
    };

    let mut peers: Vec<_> = status["Peer"]
        .as_object()
        .into_iter()
        .flat_map(|map| map.values())
        .collect();
    peers.sort_by(|a, b| {
        flag(b, "Online")
            .cmp(&flag(a, "Online"))
            .then(peer_name(a).cmp(peer_name(b)))
    });
    let selected_exit_id = status["ExitNodeStatus"]["ID"]
        .as_str()
        .filter(|id| !id.is_empty());
    let selected_exit_pref = prefs["exit-node"]
        .as_str()
        .filter(|value| !value.is_empty());
    let has_exit = selected_exit_id.is_some() || selected_exit_pref.is_some();
    let mut exit_nodes = SubmenuBuilder::new(app, "Exit node").item(&CheckMenuItem::with_id(
        app,
        "exit:",
        "None",
        prefs.is_object(),
        !has_exit,
        None::<&str>,
    )?);
    let mut devices = SubmenuBuilder::new(app, "Devices");
    for peer in peers {
        let online = flag(peer, "Online");
        let name = peer_name(peer);
        let ip = ips(peer).next();
        let marker = if online { '●' } else { '○' };
        devices = devices.item(&MenuItem::with_id(
            app,
            format!("copy:{}", ip.unwrap_or_default()),
            format!("{marker} {name}"),
            ip.is_some(),
            None::<&str>,
        )?);
        if flag(peer, "ExitNodeOption") {
            let active = flag(peer, "ExitNode")
                || selected_exit_id.is_some_and(|id| peer["ID"].as_str() == Some(id))
                || selected_exit_pref
                    .is_some_and(|pref| pref == name || ips(peer).any(|ip| ip == pref));
            exit_nodes = exit_nodes.item(&CheckMenuItem::with_id(
                app,
                format!("exit:{}", ip.unwrap_or(name)),
                name,
                online,
                active,
                None::<&str>,
            )?);
        }
    }
    let exit_nodes = exit_nodes
        .separator()
        .item(&pref_item(
            app,
            prefs,
            "exit-node-allow-lan-access",
            "Allow LAN access",
        )?)
        .build()?;
    let devices = devices.build()?;

    let mut menu = MenuBuilder::new(app)
        .item(&MenuItem::with_id(
            app,
            "header",
            header,
            false,
            None::<&str>,
        )?)
        .item(&MenuItem::with_id(
            app,
            format!("copy:{}", local_ip.unwrap_or_default()),
            "Copy IP address",
            local_ip.is_some(),
            None::<&str>,
        )?)
        .item(&MenuItem::with_id(
            app,
            if running { "down" } else { "up" },
            if running { "Disconnect" } else { "Connect" },
            status.is_object(),
            None::<&str>,
        )?)
        .items(&[
            &exit_nodes,
            &devices,
            &pref_item(app, prefs, "accept-dns", "Use Tailscale DNS")?,
            &pref_item(app, prefs, "accept-routes", "Accept routes")?,
            &pref_item(app, prefs, "shields-up", "Shields up")?,
        ]);

    menu = match waiting {
        WaitingFiles::None => menu,
        WaitingFiles::UnknownCount => menu.text("receive", "Receive files…"),
        WaitingFiles::Count(count) => menu.text("receive", format!("Receive {count} files…")),
    };
    menu.separator()
        .text("open", "Open Tailnet")
        .text("admin", "Admin console")
        .separator()
        .text("quit", "Quit")
        .build()
}

fn pref_item(
    app: &AppHandle,
    prefs: &Value,
    key: &str,
    name: &str,
) -> tauri::Result<CheckMenuItem<tauri::Wry>> {
    let enabled = flag(prefs, key);
    CheckMenuItem::with_id(
        app,
        format!("set:--{key}={}", !enabled),
        name,
        prefs[key].is_boolean(),
        enabled,
        None::<&str>,
    )
}

fn is_running(status: &Value) -> bool {
    status["BackendState"].as_str() == Some("Running")
}

fn flag(value: &Value, key: &str) -> bool {
    value[key].as_bool().unwrap_or_default()
}

fn peer_name(peer: &Value) -> &str {
    peer["HostName"]
        .as_str()
        .filter(|name| !name.is_empty())
        .unwrap_or("Unknown")
}

fn ips(peer: &Value) -> impl Iterator<Item = &str> {
    peer["TailscaleIPs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
}

fn on_menu_event(app: &AppHandle, id: &str, refresh: &watch::Sender<WaitingFiles>) {
    if let Some(ip) = id.strip_prefix("copy:").filter(|ip| !ip.is_empty()) {
        if let Err(err) = app.clipboard().write_text(ip) {
            eprintln!("copy Tailscale IP: {err}");
        }
    } else if let Some(exit) = id.strip_prefix("exit:") {
        run_action(
            vec!["set".to_owned(), format!("--exit-node={exit}")],
            refresh.clone(),
        );
    } else if let Some(flag) = id.strip_prefix("set:") {
        run_action(vec!["set".to_owned(), flag.to_owned()], refresh.clone());
    } else {
        match id {
            "up" | "down" => run_action(vec![id.to_owned()], refresh.clone()),
            "open" | "receive" => {
                if let Err(err) = window::show(app) {
                    eprintln!("show main window: {err}");
                }
                if id == "receive"
                    && let Err(err) = app.emit("ui://navigate", "taildrop")
                {
                    eprintln!("navigate to Taildrop: {err}");
                }
            }
            "admin" => {
                if let Err(err) = app
                    .opener()
                    .open_url("https://login.tailscale.com/admin", None::<&str>)
                {
                    eprintln!("open admin console: {err}");
                }
            }
            "quit" => app.exit(0),
            _ => {}
        }
    }
}

fn run_action(args: Vec<String>, refresh: watch::Sender<WaitingFiles>) {
    tauri::async_runtime::spawn(async move {
        if let Err(err) = cli::exec(&args, None)
            .await
            .and_then(cli::ExecResult::checked)
        {
            eprintln!("tailscale {}: {err}", args[0]);
        }
        refresh.send_modify(|_| {});
    });
}
