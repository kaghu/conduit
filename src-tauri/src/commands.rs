//! Thin `#[tauri::command]` wrappers. All return `Result<T, String>`.

use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use tauri::ipc::Channel;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::AppState;
use crate::accounts::{self, AccountView};
use crate::claude;
use crate::config::{self, AuthMethod, Config, Paths, UiState};
use crate::terminals::{Launch, TerminalError, TerminalEvent};

/// Locks the config, or returns the load error when `conduit-tauri.json` couldn't be read.
fn config(state: &AppState) -> Result<MutexGuard<'_, Config>, String> {
    if let Some(err) = &state.config_error {
        return Err(err.clone());
    }
    state
        .config
        .lock()
        .map_err(|_| "config lock poisoned".to_string())
}

/// Applies `f` to a clone of the config, saves the clone, and only then replaces the shared
/// config. A failed save leaves the in-memory config unchanged. The lock is held throughout.
fn update_config_in<T>(
    paths: &Paths,
    shared: &Mutex<Config>,
    f: impl FnOnce(&mut Config) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = shared
        .lock()
        .map_err(|_| "config lock poisoned".to_string())?;
    let mut next = guard.clone();
    let out = f(&mut next)?;
    config::save(paths, &next).map_err(|e| e.to_string())?;
    *guard = next;
    Ok(out)
}

fn update_config<T>(
    state: &AppState,
    f: impl FnOnce(&mut Config) -> Result<T, String>,
) -> Result<T, String> {
    // Refuse when the file failed to load, so a corrupt file is never overwritten.
    if let Some(err) = &state.config_error {
        return Err(err.clone());
    }
    update_config_in(&state.paths, &state.config, f)
}

fn parse_id(id: &str) -> Result<Uuid, String> {
    Uuid::parse_str(id).map_err(|_| "Invalid account id".to_string())
}

fn sink(channel: Channel<TerminalEvent>) -> Box<dyn Fn(TerminalEvent) + Send + Sync> {
    Box::new(move |e| {
        let _ = channel.send(e);
    })
}

#[tauri::command]
pub fn app_platform() -> &'static str {
    if cfg!(windows) { "win32" } else { "darwin" }
}

#[tauri::command]
pub fn ui_get(state: State<'_, AppState>) -> Result<UiState, String> {
    Ok(config(&state)?.ui.clone())
}

#[tauri::command]
pub fn ui_set(state: State<'_, AppState>, ui: UiState) -> Result<(), String> {
    update_config(&state, |cfg| {
        cfg.ui = ui;
        Ok(())
    })
}

#[tauri::command]
pub fn accounts_list(state: State<'_, AppState>) -> Result<Vec<AccountView>, String> {
    let cfg = config(&state)?;
    Ok(accounts::list(&state.paths, &cfg))
}

#[tauri::command]
pub fn accounts_create(
    state: State<'_, AppState>,
    alias: String,
    color: String,
    auth_method: AuthMethod,
) -> Result<AccountView, String> {
    let account = update_config(&state, |cfg| {
        accounts::create(&state.paths, cfg, &alias, &color, auth_method).map_err(|e| e.to_string())
    })?;
    let (authenticated, email) = accounts::auth_status(&state.paths, &account.id);
    Ok(AccountView {
        account,
        authenticated,
        email,
    })
}

#[tauri::command]
pub fn accounts_remove(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let id = parse_id(&id)?;
    update_config(&state, |cfg| {
        accounts::remove(cfg, &id).map_err(|e| e.to_string())
    })
}

#[tauri::command]
pub async fn accounts_login(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    let id = parse_id(&id)?;
    {
        let cfg = config(&state)?;
        if !cfg.accounts.iter().any(|a| a.id == id) {
            return Err("Account not found".to_string());
        }
    }
    let claude = claude::locate().ok_or_else(|| "Claude CLI not found".to_string())?;
    let launch = Launch::Login {
        claude,
        config_dir: state.paths.account_dir(&id),
    };
    let term_id = state
        .terminals
        .open(launch, cols, rows, sink(on_event))
        .map_err(|e| e.to_string())?;

    let handle = app.clone();
    let tid = term_id.clone();
    std::thread::spawn(move || poll_auth(handle, id, tid));
    Ok(term_id)
}

/// Checks the account's auth state every second while its login terminal is open.
/// Emits `account-authenticated` once, then stops.
fn poll_auth(app: AppHandle, id: Uuid, term_id: String) {
    let state = app.state::<AppState>();
    loop {
        if accounts::auth_status(&state.paths, &id).0 {
            let view = state.config.lock().ok().and_then(|cfg| {
                accounts::list(&state.paths, &cfg)
                    .into_iter()
                    .find(|v| v.account.id == id)
            });
            if let Some(view) = view {
                let _ = app.emit("account-authenticated", view);
            }
            return;
        }
        if !state.terminals.is_open(&term_id) {
            return;
        }
        std::thread::sleep(Duration::from_secs(1));
    }
}

#[tauri::command]
pub async fn terminal_open(
    state: State<'_, AppState>,
    cols: u16,
    rows: u16,
    on_event: Channel<TerminalEvent>,
) -> Result<String, String> {
    state
        .terminals
        .open(Launch::Shell, cols, rows, sink(on_event))
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_write(
    state: State<'_, AppState>,
    id: String,
    data: String,
) -> Result<(), String> {
    state.terminals.write(&id, &data).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_resize(
    state: State<'_, AppState>,
    id: String,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    state
        .terminals
        .resize(&id, cols, rows)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn terminal_close(state: State<'_, AppState>, id: String) -> Result<(), String> {
    match state.terminals.close(&id) {
        // The session may already have exited.
        Ok(()) | Err(TerminalError::NotFound) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_save_leaves_config_unchanged() {
        let dir = tempfile::tempdir().unwrap();
        let paths = Paths::from_home(dir.path());
        // A directory at the config path makes the final rename fail.
        std::fs::create_dir_all(paths.config_file()).unwrap();
        let shared = Mutex::new(Config {
            version: 1,
            accounts: Vec::new(),
            ui: UiState::default(),
        });
        let changed = UiState {
            left_width: 1,
            ..UiState::default()
        };
        let res = update_config_in(&paths, &shared, |cfg| {
            cfg.ui = changed;
            Ok(())
        });
        assert!(res.is_err());
        assert_eq!(shared.lock().unwrap().ui, UiState::default());
    }
}
