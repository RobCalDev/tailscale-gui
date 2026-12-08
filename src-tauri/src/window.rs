use tauri::{AppHandle, Manager, Window, WindowEvent};
use tauri_plugin_autostart::ManagerExt;

pub(crate) fn show(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
        window.show()?;
        window.unminimize()?;
        window.set_focus()?;
    }
    Ok(())
}

pub(crate) fn toggle(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main")
        && window.is_visible()?
        && !window.is_minimized()?
    {
        return window.hide();
    }
    show(app)
}

pub(crate) fn on_event(window: &Window, event: &WindowEvent) {
    if window.label() == "main"
        && let WindowEvent::CloseRequested { api, .. } = event
    {
        api.prevent_close();
        if let Err(err) = window.hide() {
            eprintln!("hide main window: {err}");
        }
    }
}

#[tauri::command]
pub(crate) async fn window_hide(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.hide().map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub(crate) async fn autostart_get(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|err| err.to_string())
}

#[tauri::command]
pub(crate) async fn autostart_set(app: AppHandle, enabled: bool) -> Result<(), String> {
    let autolaunch = app.autolaunch();
    let result = if enabled {
        autolaunch.enable()
    } else {
        autolaunch.disable()
    };
    result.map_err(|err| err.to_string())
}

pub(crate) fn notify_taildrop(app: &AppHandle, waiting: crate::bus::WaitingFiles) {
    use crate::bus::WaitingFiles;
    use tauri_plugin_notification::NotificationExt;

    let body = match waiting {
        WaitingFiles::None => return,
        WaitingFiles::UnknownCount => "Files waiting".to_owned(),
        WaitingFiles::Count(count) => {
            let noun = if count == 1 { "file" } else { "files" };
            format!("{count} {noun} waiting")
        }
    };
    if let Err(err) = app
        .notification()
        .builder()
        .title("Taildrop")
        .body(body)
        .show()
    {
        eprintln!("show Taildrop notification: {err}");
    }
}
