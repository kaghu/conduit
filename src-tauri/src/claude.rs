use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;

/// Well-known install locations, in priority order. Pure: reads nothing from the real environment.
pub fn candidates(
    is_windows: bool,
    home: &Path,
    env: &dyn Fn(&str) -> Option<String>,
) -> Vec<PathBuf> {
    if is_windows {
        let appdata = env("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Roaming"));
        let local = env("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join("AppData").join("Local"));
        vec![
            home.join(".local").join("bin").join("claude.exe"),
            home.join(".local").join("bin").join("claude.cmd"),
            appdata.join("npm").join("claude.cmd"),
            local.join("npm").join("claude.cmd"),
            home.join("scoop").join("shims").join("claude.cmd"),
        ]
    } else {
        vec![
            home.join(".local").join("bin").join("claude"),
            PathBuf::from("/opt/homebrew/bin/claude"),
            PathBuf::from("/usr/local/bin/claude"),
            home.join(".npm-global").join("bin").join("claude"),
            home.join(".volta").join("bin").join("claude"),
        ]
    }
}

static CLAUDE_PATH: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Find the `claude` CLI. Only a hit is cached, so installing it later is picked up without a
/// restart. `None` when not found (no bare-name fallback).
pub fn locate() -> Option<PathBuf> {
    let mut cache = CLAUDE_PATH.lock().unwrap_or_else(|e| e.into_inner());
    if cache.is_none() {
        *cache = resolve();
    }
    cache.clone()
}

fn resolve() -> Option<PathBuf> {
    let is_windows = cfg!(windows);
    let home = dirs::home_dir()?;
    if let Some(p) = from_shell(is_windows) {
        return Some(p);
    }
    let env = |k: &str| std::env::var(k).ok();
    let mut list = candidates(is_windows, &home, &env);
    if cfg!(target_os = "macos") {
        list.extend(nvm_candidates(&home));
    }
    list.into_iter().find(|p| p.is_file())
}

fn from_shell(is_windows: bool) -> Option<PathBuf> {
    if is_windows {
        let mut cmd = Command::new("where");
        cmd.arg("claude");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        let out = cmd.output().ok()?;
        pick_where_line(&String::from_utf8_lossy(&out.stdout), &|p| p.is_file())
    } else {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
        let out = Command::new(shell)
            .args(["-l", "-c", "command -v claude"])
            .output()
            .ok()?;
        let line = String::from_utf8_lossy(&out.stdout)
            .lines()
            .last()?
            .trim()
            .to_string();
        let p = PathBuf::from(line);
        (p.is_absolute() && p.is_file()).then_some(p)
    }
}

/// From `where claude` output, the first line that is a launchable file type (exe, cmd, bat, com)
/// and exists. Extensionless npm shims and .ps1 scripts can't be spawned directly.
fn pick_where_line(output: &str, is_file: &dyn Fn(&Path) -> bool) -> Option<PathBuf> {
    output
        .lines()
        .map(|l| PathBuf::from(l.trim()))
        .filter(|p| {
            p.extension().and_then(|e| e.to_str()).is_some_and(|e| {
                ["exe", "cmd", "bat", "com"].contains(&e.to_ascii_lowercase().as_str())
            })
        })
        .find(|p| is_file(p))
}

/// `~/.nvm/versions/node/*/bin/claude`, newest version first.
fn nvm_candidates(home: &Path) -> Vec<PathBuf> {
    let dir = home.join(".nvm").join("versions").join("node");
    let Ok(entries) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut versions: Vec<(Vec<u64>, PathBuf)> = entries
        .flatten()
        .map(|e| {
            let key = e
                .file_name()
                .to_string_lossy()
                .trim_start_matches('v')
                .split('.')
                .map(|n| n.parse().unwrap_or(0))
                .collect();
            (key, e.path())
        })
        .collect();
    versions.sort_by(|a, b| b.0.cmp(&a.0));
    versions
        .into_iter()
        .map(|(_, p)| p.join("bin").join("claude"))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    #[cfg(windows)]
    #[test]
    fn windows_candidates_in_order() {
        let env = |k: &str| match k {
            "APPDATA" => Some(r"C:\h\AppData\Roaming".to_string()),
            "LOCALAPPDATA" => Some(r"C:\h\AppData\Local".to_string()),
            _ => None,
        };
        let got = candidates(true, &p(r"C:\h"), &env);
        let want = vec![
            p(r"C:\h\.local\bin\claude.exe"),
            p(r"C:\h\.local\bin\claude.cmd"),
            p(r"C:\h\AppData\Roaming\npm\claude.cmd"),
            p(r"C:\h\AppData\Local\npm\claude.cmd"),
            p(r"C:\h\scoop\shims\claude.cmd"),
        ];
        assert_eq!(got, want);
    }

    #[test]
    fn where_skips_extensionless_shim() {
        let out = "C:\\n\\claude\r\nC:\\n\\claude.ps1\r\nC:\\n\\CLAUDE.CMD\r\n";
        assert_eq!(
            pick_where_line(out, &|_| true),
            Some(p("C:\\n\\CLAUDE.CMD"))
        );
    }

    #[test]
    fn where_with_only_unlaunchable_is_none() {
        let out = "C:\\n\\claude\r\nC:\\n\\claude.ps1\r\n";
        assert_eq!(pick_where_line(out, &|_| true), None);
    }

    #[test]
    fn unix_candidates_include_common_paths() {
        let got = candidates(false, &p("/h"), &|_| None);
        let want = vec![
            p("/h/.local/bin/claude"),
            p("/opt/homebrew/bin/claude"),
            p("/usr/local/bin/claude"),
            p("/h/.npm-global/bin/claude"),
            p("/h/.volta/bin/claude"),
        ];
        assert_eq!(got, want);
    }
}
