mod bus;
mod cli;
mod tray;
mod window;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Err(err) = window::show(app) {
                eprintln!("focus existing window: {err}");
            }
        }))
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .arg("--hidden")
                .build(),
        )
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .manage(cli::Processes::default())
        .invoke_handler(tauri::generate_handler![
            cli::ts_exec,
            cli::ts_json,
            cli::ts_spawn,
            cli::ts_kill,
            window::autostart_get,
            window::autostart_set,
            window::window_hide,
        ])
        .on_window_event(window::on_event)
        .setup(|app| {
            let handle = app.handle();
            let refresh = tray::start(handle)?;
            #[cfg(target_os = "linux")]
            window::capture_pinch(handle);
            if !std::env::args_os().any(|arg| arg == "--hidden") {
                window::show(handle)?;
            }
            bus::start(handle.clone(), refresh);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Tauri application");
}
