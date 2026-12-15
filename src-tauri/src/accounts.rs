use crate::config::{Account, AuthMethod, Config, Paths};
use serde::Serialize;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    #[serde(flatten)]
    pub account: Account,
    pub authenticated: bool,
    pub email: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum AccountError {
    #[error("Alias is required")]
    EmptyAlias,
    #[error("Color must be a #RRGGBB hex value")]
    BadColor,
    #[error("Account not found")]
    NotFound,
    #[error(transparent)]
    Io(#[from] std::io::Error),
}

/// Authenticated when `<account dir>/.claude.json` has an `oauthAccount` field.
/// A missing or unreadable file means not authenticated.
pub fn auth_status(paths: &Paths, id: &Uuid) -> (bool, Option<String>) {
    let path = paths.account_dir(id).join(".claude.json");
    let Ok(text) = std::fs::read_to_string(path) else {
        return (false, None);
    };
    let Ok(value) = serde_json::from_str::<serde_json::Value>(&text) else {
        return (false, None);
    };
    let Some(oauth) = value.get("oauthAccount").filter(|v| !v.is_null()) else {
        return (false, None);
    };
    let email = ["emailAddress", "email"]
        .iter()
        .find_map(|k| oauth.get(k).and_then(|v| v.as_str()))
        .map(str::to_string);
    (true, email)
}

pub fn list(paths: &Paths, cfg: &Config) -> Vec<AccountView> {
    cfg.accounts
        .iter()
        .map(|account| {
            let (authenticated, email) = auth_status(paths, &account.id);
            AccountView {
                account: account.clone(),
                authenticated,
                email,
            }
        })
        .collect()
}

fn valid_color(c: &str) -> bool {
    let b = c.as_bytes();
    b.len() == 7 && b[0] == b'#' && b[1..].iter().all(u8::is_ascii_hexdigit)
}

pub fn create(
    paths: &Paths,
    cfg: &mut Config,
    alias: &str,
    color: &str,
    auth_method: AuthMethod,
) -> Result<Account, AccountError> {
    let alias = alias.trim();
    if alias.is_empty() {
        return Err(AccountError::EmptyAlias);
    }
    if !valid_color(color) {
        return Err(AccountError::BadColor);
    }
    let id = Uuid::new_v4();
    std::fs::create_dir_all(paths.account_dir(&id))?;
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let account = Account {
        id,
        alias: alias.to_string(),
        color: color.to_string(),
        auth_method,
        created_at: rfc3339_utc(secs),
    };
    cfg.accounts.push(account.clone());
    Ok(account)
}

/// Removes from config only. The account folder is shared with the Electron app and is never deleted.
pub fn remove(cfg: &mut Config, id: &Uuid) -> Result<(), AccountError> {
    let before = cfg.accounts.len();
    cfg.accounts.retain(|a| &a.id != id);
    if cfg.accounts.len() == before {
        return Err(AccountError::NotFound);
    }
    Ok(())
}

/// Seconds since the Unix epoch to `YYYY-MM-DDTHH:MM:SSZ`.
fn rfc3339_utc(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    // Days since 1970-01-01 to civil date (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z",
        rem / 3600,
        rem % 3600 / 60,
        rem % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::UiState;
    use std::fs;
    use tempfile::tempdir;

    fn setup() -> (tempfile::TempDir, Paths) {
        let home = tempdir().unwrap();
        let paths = Paths::from_home(home.path());
        (home, paths)
    }

    fn empty_cfg() -> Config {
        Config {
            version: 1,
            accounts: vec![],
            ui: UiState::default(),
        }
    }

    fn write_claude_json(paths: &Paths, id: &Uuid, body: &str) {
        let dir = paths.account_dir(id);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(".claude.json"), body).unwrap();
    }

    #[test]
    fn authenticated_when_oauth_account_present() {
        let (_h, paths) = setup();
        let id = Uuid::new_v4();
        write_claude_json(&paths, &id, r#"{"oauthAccount":{"emailAddress":"a@b.c"}}"#);
        assert_eq!(auth_status(&paths, &id), (true, Some("a@b.c".to_string())));
    }

    #[test]
    fn email_falls_back_to_email_field() {
        let (_h, paths) = setup();
        let id = Uuid::new_v4();
        write_claude_json(&paths, &id, r#"{"oauthAccount":{"email":"x@y.z"}}"#);
        assert_eq!(auth_status(&paths, &id), (true, Some("x@y.z".to_string())));
    }

    #[test]
    fn pending_when_file_missing_or_garbage() {
        let (_h, paths) = setup();
        let id = Uuid::new_v4();
        assert_eq!(auth_status(&paths, &id), (false, None));
        write_claude_json(&paths, &id, "nope");
        assert_eq!(auth_status(&paths, &id), (false, None));
    }

    #[test]
    fn create_validates_and_makes_dir() {
        let (_h, paths) = setup();
        let mut cfg = empty_cfg();
        assert!(matches!(
            create(&paths, &mut cfg, "  ", "#aabbcc", AuthMethod::Email),
            Err(AccountError::EmptyAlias)
        ));
        assert!(matches!(
            create(&paths, &mut cfg, "work", "red", AuthMethod::Email),
            Err(AccountError::BadColor)
        ));
        assert!(cfg.accounts.is_empty());
        let acc = create(&paths, &mut cfg, "  work ", "#aAbB09", AuthMethod::Google).unwrap();
        assert_eq!(acc.alias, "work");
        assert_eq!(acc.auth_method, AuthMethod::Google);
        assert!(paths.account_dir(&acc.id).is_dir());
        assert_eq!(cfg.accounts.len(), 1);
        assert_eq!(cfg.accounts[0].id, acc.id);
        assert!(acc.created_at.ends_with('Z'));
    }

    #[test]
    fn remove_keeps_account_folder() {
        let (_h, paths) = setup();
        let mut cfg = empty_cfg();
        let acc = create(&paths, &mut cfg, "a", "#112233", AuthMethod::Email).unwrap();
        write_claude_json(&paths, &acc.id, "{}");
        remove(&mut cfg, &acc.id).unwrap();
        assert!(cfg.accounts.is_empty());
        assert!(paths.account_dir(&acc.id).join(".claude.json").exists());
        assert!(matches!(
            remove(&mut cfg, &acc.id),
            Err(AccountError::NotFound)
        ));
    }

    #[test]
    fn list_reads_status_fresh_in_order() {
        let (_h, paths) = setup();
        let mut cfg = empty_cfg();
        let a = create(&paths, &mut cfg, "a", "#112233", AuthMethod::Email).unwrap();
        let b = create(&paths, &mut cfg, "b", "#112233", AuthMethod::Email).unwrap();
        assert!(list(&paths, &cfg).iter().all(|v| !v.authenticated));
        write_claude_json(&paths, &b.id, r#"{"oauthAccount":{"email":"b@x.y"}}"#);
        let views = list(&paths, &cfg);
        assert_eq!(views[0].account.id, a.id);
        assert!(!views[0].authenticated);
        assert!(views[1].authenticated);
        assert_eq!(views[1].email.as_deref(), Some("b@x.y"));
    }

    #[test]
    fn rfc3339_known_timestamps() {
        assert_eq!(rfc3339_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(rfc3339_utc(1765823405), "2025-12-15T18:30:05Z");
        assert_eq!(rfc3339_utc(951782400), "2000-02-29T00:00:00Z");
    }
}
