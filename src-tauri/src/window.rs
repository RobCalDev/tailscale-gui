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

/// WebKitGTK zooms the whole page on a touchpad pinch and has no setting to turn that off.
/// Catch the pinch on the webview's GTK `event` signal, which runs before WebKit's own
/// handler, and hand it to the UI as `ui://pinch` so only the map zooms.
#[cfg(target_os = "linux")]
pub(crate) fn capture_pinch(app: &AppHandle) {
    use gtk::{gdk, glib, prelude::*};
    use tauri::Emitter;

    let Some(window) = app.get_webview_window("main") else { return };
    let app = app.clone();
    let result = window.with_webview(move |webview| {
        webview.inner().connect_event(move |_, event| {
            if event.event_type() != gdk::EventType::TouchpadPinch {
                return glib::Propagation::Proceed;
            }
            if let Some(pinch) = event.downcast_ref::<gdk::EventTouchpadPinch>() {
                // GdkTouchpadGesturePhase: 0 begin, 1 update, 2 end, 3 cancel. The gdk crate's
                // own accessor reads it as a bool, so take the raw field.
                let phase = match pinch.as_ref().phase as i32 {
                    0 => "begin",
                    1 => "update",
                    _ => "end",
                };
                let (x, y) = pinch.position();
                let payload = serde_json::json!({ "phase": phase, "scale": pinch.scale(), "x": x, "y": y });
                if let Err(err) = app.emit("ui://pinch", payload) {
                    eprintln!("emit pinch: {err}");
                }
            }
            glib::Propagation::Stop
        });
    });
    if let Err(err) = result {
        eprintln!("capture pinch: {err}");
    }
}
