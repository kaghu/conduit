use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone)]
pub struct Paths {
    pub conduit_dir: PathBuf,
}

impl Paths {
    pub fn from_home(home: &Path) -> Paths {
        Paths {
            conduit_dir: home.join(".conduit"),
        }
    }

    pub fn config_file(&self) -> PathBuf {
        self.conduit_dir.join("conduit-tauri.json")
    }

    pub fn electron_config(&self) -> PathBuf {
        self.conduit_dir.join("conduit.json")
    }

    pub fn accounts_dir(&self) -> PathBuf {
        self.conduit_dir.join("accounts")
    }

    pub fn account_dir(&self, id: &Uuid) -> PathBuf {
        self.accounts_dir().join(id.to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub version: u32,
    pub accounts: Vec<Account>,
    pub ui: UiState,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: Uuid,
    pub alias: String,
    pub color: String,
    pub auth_method: AuthMethod,
    pub created_at: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthMethod {
    Email,
    Google,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiState {
    pub left_width: u32,
    pub right_width: u32,
    pub terminal_height: u32,
    pub terminal_collapsed: bool,
    /// Account shown in the user menu; absent in configs written before it existed.
    #[serde(default)]
    pub current_account_id: Option<String>,
}

impl Default for UiState {
    fn default() -> Self {
        UiState {
            left_width: 240,
            right_width: 320,
            terminal_height: 240,
            terminal_collapsed: false,
            current_account_id: None,
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum ConfigError {
    #[error("{} could not be read: {reason}. Fix or move the file; Conduit won't overwrite it.", path.display())]
    Corrupt { path: PathBuf, reason: String },
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Load `conduit-tauri.json`. On first launch (file absent) import accounts
/// from the Electron `conduit.json` (read-only) and write the new file.
pub fn load_or_init(paths: &Paths) -> Result<Config, ConfigError> {
    let path = paths.config_file();
    match std::fs::read(&path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| ConfigError::Corrupt {
            path,
            reason: e.to_string(),
        }),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            let cfg = Config {
                version: 1,
                accounts: import_electron_accounts(paths),
                ui: UiState::default(),
            };
            save(paths, &cfg)?;
            Ok(cfg)
        }
        Err(e) => Err(e.into()),
    }
}

pub fn save(paths: &Paths, cfg: &Config) -> Result<(), ConfigError> {
    std::fs::create_dir_all(&paths.conduit_dir)?;
    let path = paths.config_file();
    let tmp = paths.conduit_dir.join("conduit-tauri.json.tmp");
    let json = serde_json::to_vec_pretty(cfg).map_err(|e| ConfigError::Corrupt {
        path: path.clone(),
        reason: e.to_string(),
    })?;
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, &path)?;
    Ok(())
}

/// Read-only import. Missing or malformed file yields no accounts; bad entries are skipped.
fn import_electron_accounts(paths: &Paths) -> Vec<Account> {
    let Ok(text) = std::fs::read_to_string(paths.electron_config()) else {
        return Vec::new();
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
        return Vec::new();
    };
    let Some(entries) = value.get("accounts").and_then(|a| a.as_array()) else {
        return Vec::new();
    };
    entries.iter().filter_map(parse_electron_account).collect()
}

fn parse_electron_account(v: &serde_json::Value) -> Option<Account> {
    let s = |k: &str| v.get(k).and_then(|x| x.as_str());
    let raw_id = s("id")?;
    let id = Uuid::parse_str(raw_id).ok()?;
    // Only the canonical lowercase hyphenated form maps to the same account folder as Electron.
    if id.to_string() != raw_id {
        return None;
    }
    let auth_method = match s("authMethod")? {
        "email" => AuthMethod::Email,
        "google" => AuthMethod::Google,
        _ => return None,
    };
    Some(Account {
        id,
        alias: s("alias")?.to_string(),
        color: s("color")?.to_string(),
        auth_method,
        created_at: s("createdAt")?.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    const ID1: &str = "0159d87f-3f9c-4d46-8ca6-71a1f8a0a8e7";
    const ID2: &str = "7b1c2a34-5d6e-4f80-9a1b-2c3d4e5f6a7b";

    #[test]
    fn ui_state_without_current_account_loads() {
        let ui: UiState = serde_json::from_str(
            r#"{"leftWidth":220,"rightWidth":320,"terminalHeight":240,"terminalCollapsed":false}"#,
        )
        .unwrap();
        assert_eq!(ui.current_account_id, None);
    }

    #[test]
    fn ui_state_default_left_width_is_240() {
        assert_eq!(UiState::default().left_width, 240);
    }

    fn electron_account(id: &str, alias: &str) -> String {
        format!(
            r##"{{"id":"{id}","alias":"{alias}","color":"#ff8800","authMethod":"google","authStatus":"authenticated","workspaceDir":"C:/w","createdAt":"2026-01-02T03:04:05.000Z"}}"##
        )
    }

    fn write_electron(paths: &Paths, body: &str) {
        fs::create_dir_all(&paths.conduit_dir).unwrap();
        fs::write(paths.electron_config(), body).unwrap();
    }

    #[test]
    fn first_launch_imports_electron_accounts() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        let body = format!(
            r#"{{"accounts":[{},{}]}}"#,
            electron_account(ID1, "one"),
            electron_account(ID2, "two").replace("google", "email")
        );
        write_electron(&paths, &body);
        let before = fs::read(paths.electron_config()).unwrap();

        let cfg = load_or_init(&paths).unwrap();
        assert_eq!(cfg.accounts.len(), 2);
        assert_eq!(cfg.accounts[0].id, Uuid::parse_str(ID1).unwrap());
        assert_eq!(cfg.accounts[0].alias, "one");
        assert_eq!(cfg.accounts[0].color, "#ff8800");
        assert_eq!(cfg.accounts[0].auth_method, AuthMethod::Google);
        assert_eq!(cfg.accounts[0].created_at, "2026-01-02T03:04:05.000Z");
        assert_eq!(cfg.accounts[1].id, Uuid::parse_str(ID2).unwrap());
        assert_eq!(cfg.accounts[1].auth_method, AuthMethod::Email);
        assert!(paths.config_file().exists());
        assert_eq!(fs::read(paths.electron_config()).unwrap(), before);
    }

    #[test]
    fn import_skips_bad_entries() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        let no_alias =
            format!(r##"{{"id":"{ID2}","color":"#fff","authMethod":"email","createdAt":"x"}}"##);
        let bad_id = electron_account("../escape", "evil");
        let upper = electron_account(&ID2.to_uppercase(), "upper");
        let braced = electron_account(&format!("{{{ID2}}}"), "braced");
        let body = format!(
            r#"{{"accounts":[{},{no_alias},{bad_id},{upper},{braced}]}}"#,
            electron_account(ID1, "good")
        );
        write_electron(&paths, &body);

        let cfg = load_or_init(&paths).unwrap();
        assert_eq!(cfg.accounts.len(), 1);
        assert_eq!(cfg.accounts[0].alias, "good");
    }

    #[test]
    fn missing_electron_config_starts_empty() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        let cfg = load_or_init(&paths).unwrap();
        assert!(cfg.accounts.is_empty());
        assert_eq!(cfg.ui, UiState::default());
    }

    #[test]
    fn malformed_electron_config_starts_empty() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        write_electron(&paths, "{not json");
        let cfg = load_or_init(&paths).unwrap();
        assert!(cfg.accounts.is_empty());
        assert_eq!(fs::read(paths.electron_config()).unwrap(), b"{not json");
    }

    #[test]
    fn existing_config_is_not_reimported() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        write_electron(
            &paths,
            &format!(r#"{{"accounts":[{}]}}"#, electron_account(ID1, "one")),
        );
        fs::write(
            paths.config_file(),
            r#"{"version":1,"accounts":[],"ui":{"leftWidth":220,"rightWidth":320,"terminalHeight":240,"terminalCollapsed":false}}"#,
        )
        .unwrap();
        let cfg = load_or_init(&paths).unwrap();
        assert!(cfg.accounts.is_empty());
    }

    #[test]
    fn corrupt_config_is_never_overwritten() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        fs::create_dir_all(&paths.conduit_dir).unwrap();
        let bad = br#"{"version":1,"accou"#;
        fs::write(paths.config_file(), bad).unwrap();
        let res = load_or_init(&paths);
        assert!(matches!(res, Err(ConfigError::Corrupt { .. })));
        assert_eq!(fs::read(paths.config_file()).unwrap(), bad);
    }

    #[test]
    fn save_then_load_round_trips() {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        let mut cfg = load_or_init(&paths).unwrap();
        cfg.ui.terminal_height = 300;
        save(&paths, &cfg).unwrap();
        let loaded = load_or_init(&paths).unwrap();
        assert_eq!(loaded.ui.terminal_height, 300);
    }
}
