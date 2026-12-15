mod accounts;
mod claude;
mod commands;
mod config;
mod terminals;

use std::sync::Mutex;

use tauri::{Manager, WindowEvent, webview::PageLoadEvent};

use config::{Config, Paths, UiState};
use terminals::TerminalManager;

pub struct AppState {
    pub paths: Paths,
    pub config: Mutex<Config>,
    /// Set when `conduit-tauri.json` couldn't be loaded. Config commands return it and
    /// nothing is ever saved, so the file on disk stays untouched.
    pub config_error: Option<String>,
    pub terminals: TerminalManager,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    // Dev only: WebSocket bridge (port 9223, localhost only) for the Tauri MCP server.
    #[cfg(debug_assertions)]
    {
        builder = builder.plugin(tauri_plugin_mcp_bridge::init_with_config(
            tauri_plugin_mcp_bridge::Config::localhost_only(),
        ));
    }

    builder
        .setup(|app| {
            let home = dirs::home_dir().expect("could not determine the home directory");
            let paths = Paths::from_home(&home);
            let (config, config_error) = match config::load_or_init(&paths) {
                Ok(cfg) => (cfg, None),
                Err(e) => (
                    Config {
                        version: 1,
                        accounts: Vec::new(),
                        ui: UiState::default(),
                    },
                    Some(e.to_string()),
                ),
            };
            app.manage(AppState {
                paths,
                config: Mutex::new(config),
                config_error,
                terminals: TerminalManager::default(),
            });
            Ok(())
        })
        // The window starts hidden and the webview shows it after first paint. If the
        // frontend never gets that far (a failed import, a hung call), show it anyway.
        .on_page_load(|webview, payload| {
            if payload.event() == PageLoadEvent::Finished {
                let window = webview.window();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    let _ = window.show();
                });
            }
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Destroyed = event
                && let Some(state) = window.try_state::<AppState>()
            {
                state.terminals.close_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_platform,
            commands::ui_get,
            commands::ui_set,
            commands::accounts_list,
            commands::accounts_create,
            commands::accounts_remove,
            commands::accounts_login,
            commands::terminal_open,
            commands::terminal_write,
            commands::terminal_resize,
            commands::terminal_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
