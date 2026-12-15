//! PTY sessions. Each session has three threads:
//! - reader: blocking reads from the PTY, decoded by `Utf8Chunker` into a shared buffer;
//! - flusher: sends `Data` at 64 KB or 16 ms after the first unsent byte, then `Exit` once,
//!   after the reader hit EOF and the child's exit code is known;
//! - waiter: `wait()`s on the child, records the exit code, then removes the session and drops
//!   the master/writer. On Windows ConPTY the reader only sees EOF once the pseudo console is
//!   closed, so dropping the master is what unblocks it.
//!
//! No thread holds the sessions mutex while doing blocking I/O.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::Serialize;

const FLUSH_BYTES: usize = 64 * 1024;
const FLUSH_DELAY: Duration = Duration::from_millis(16);

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum TerminalEvent {
    Data { data: String },
    Exit { code: Option<u32> },
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum TerminalError {
    #[error("terminal not found")]
    NotFound,
    #[error("failed to start terminal: {0}")]
    Spawn(String),
}

pub enum Launch {
    Shell,
    Login {
        claude: PathBuf,
        config_dir: PathBuf,
    },
}

/// Decodes a byte stream as UTF-8 across arbitrary chunk boundaries.
#[derive(Debug, Default)]
pub struct Utf8Chunker {
    /// Incomplete trailing sequence from the last push (at most 3 bytes).
    pending: Vec<u8>,
}

impl Utf8Chunker {
    pub fn new() -> Self {
        Self::default()
    }

    /// Decodes what it can. An incomplete trailing sequence is kept for the next push;
    /// invalid bytes become U+FFFD.
    pub fn push(&mut self, bytes: &[u8]) -> String {
        let mut data = std::mem::take(&mut self.pending);
        data.extend_from_slice(bytes);
        let mut out = String::with_capacity(data.len());
        let mut rest = &data[..];
        loop {
            match std::str::from_utf8(rest) {
                Ok(s) => {
                    out.push_str(s);
                    break;
                }
                Err(e) => {
                    let valid = e.valid_up_to();
                    // `rest[..valid]` was just validated, so this never falls back.
                    out.push_str(std::str::from_utf8(&rest[..valid]).unwrap_or_default());
                    match e.error_len() {
                        Some(n) => {
                            out.push('\u{FFFD}');
                            rest = &rest[valid + n..];
                        }
                        None => {
                            // Truncated sequence at the end: wait for more bytes.
                            self.pending = rest[valid..].to_vec();
                            break;
                        }
                    }
                }
            }
        }
        out
    }

    /// At end of stream, a still-incomplete sequence can never complete.
    fn finish(&mut self) -> String {
        if self.pending.is_empty() {
            String::new()
        } else {
            self.pending.clear();
            "\u{FFFD}".to_string()
        }
    }
}

fn env_lookup<'a>(env: &'a [(String, String)], key: &str) -> Option<&'a str> {
    env.iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_str())
        .filter(|v| !v.is_empty())
}

fn unix_shell(env: &[(String, String)]) -> String {
    env_lookup(env, "SHELL").unwrap_or("/bin/zsh").to_string()
}

fn is_cmd_shim(path: &Path) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cmd") || ext.eq_ignore_ascii_case("bat"))
}

/// Escapes a string for use inside double quotes in a POSIX shell.
fn sh_double_quote_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if matches!(c, '"' | '\\' | '$' | '`') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

/// Builds the command for a session. `env` is the base environment to start from
/// (in production, the process environment); nothing else leaks in.
pub fn build_command(
    launch: &Launch,
    is_windows: bool,
    env: &[(String, String)],
) -> CommandBuilder {
    let mut cmd = match launch {
        Launch::Shell if is_windows => {
            let mut c = CommandBuilder::new("powershell.exe");
            c.arg("-NoLogo");
            c
        }
        Launch::Shell => {
            let mut c = CommandBuilder::new(unix_shell(env));
            c.arg("-l");
            c
        }
        Launch::Login { claude, .. } if is_windows => {
            if is_cmd_shim(claude) {
                let mut c = CommandBuilder::new("cmd.exe");
                c.args([OsStr::new("/d"), OsStr::new("/c"), claude.as_os_str()]);
                c
            } else {
                CommandBuilder::new(claude)
            }
        }
        Launch::Login { claude, .. } => {
            let mut c = CommandBuilder::new(unix_shell(env));
            c.arg("-l");
            c.arg("-c");
            c.arg(format!(
                "exec \"{}\"",
                sh_double_quote_escape(&claude.to_string_lossy())
            ));
            c
        }
    };

    cmd.env_clear();
    for (k, v) in env {
        cmd.env(k, v);
    }
    cmd.env("TERM", "xterm-256color");

    match launch {
        Launch::Shell => {
            cmd.env_remove("CLAUDE_CONFIG_DIR");
            if let Some(home) = dirs::home_dir() {
                cmd.cwd(home);
            }
        }
        Launch::Login { config_dir, .. } => {
            cmd.env("CLAUDE_CONFIG_DIR", config_dir);
        }
    }
    cmd
}

/// Locks, recovering from poisoning: a panicked thread must not take the manager down.
fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

#[derive(Default)]
struct StreamState {
    buf: String,
    first_unsent: Option<Instant>,
    eof: bool,
    /// `Some(code)` once the child has exited.
    exit: Option<Option<u32>>,
}

/// Shared between a session's reader, waiter and flusher threads.
#[derive(Default)]
struct Stream {
    state: Mutex<StreamState>,
    cv: Condvar,
    /// Set by `close`: from then on no event reaches `on_event`.
    closed: AtomicBool,
}

impl Stream {
    fn update(&self, f: impl FnOnce(&mut StreamState)) {
        f(&mut lock(&self.state));
        self.cv.notify_all();
    }
}

type EventSink = Box<dyn Fn(TerminalEvent) + Send + Sync>;

struct Session {
    master: Arc<Mutex<Box<dyn MasterPty + Send>>>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    stream: Arc<Stream>,
}

type Sessions = Arc<Mutex<HashMap<String, Session>>>;

#[derive(Default)]
pub struct TerminalManager {
    sessions: Sessions,
}

impl TerminalManager {
    pub fn open(
        &self,
        launch: Launch,
        cols: u16,
        rows: u16,
        on_event: EventSink,
    ) -> Result<String, TerminalError> {
        let spawn_err = |e: &dyn std::fmt::Display| TerminalError::Spawn(e.to_string());

        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(|e| spawn_err(&e))?;
        let env: Vec<(String, String)> = std::env::vars().collect();
        let cmd = build_command(&launch, cfg!(windows), &env);
        let mut child = pair.slave.spawn_command(cmd).map_err(|e| spawn_err(&e))?;
        // The child holds its own end; keeping ours would stop the reader from seeing EOF.
        drop(pair.slave);
        let master = pair.master;

        let io = master
            .try_clone_reader()
            .and_then(|r| master.take_writer().map(|w| (r, w)));
        let (reader, writer) = match io {
            Ok(io) => io,
            Err(e) => {
                let _ = child.kill();
                return Err(spawn_err(&e));
            }
        };

        let id = uuid::Uuid::new_v4().to_string();
        let stream = Arc::new(Stream::default());
        lock(&self.sessions).insert(
            id.clone(),
            Session {
                master: Arc::new(Mutex::new(master)),
                writer: Arc::new(Mutex::new(writer)),
                killer: child.clone_killer(),
                stream: stream.clone(),
            },
        );

        {
            let stream = stream.clone();
            std::thread::spawn(move || run_flusher(&stream, on_event));
        }
        {
            let stream = stream.clone();
            std::thread::spawn(move || run_reader(&stream, reader));
        }
        {
            let sessions = self.sessions.clone();
            let id = id.clone();
            std::thread::spawn(move || {
                let code = match child.wait() {
                    Ok(status) if status.signal().is_none() => Some(status.exit_code()),
                    _ => None,
                };
                stream.update(|st| st.exit = Some(code));
                // Drop master and writer outside the sessions lock; this unblocks the reader.
                let session = lock(&sessions).remove(&id);
                drop(session);
            });
        }

        Ok(id)
    }

    /// Writes input. I/O errors are ignored: they only happen while the PTY is going away,
    /// and the `Exit` event reports that.
    pub fn write(&self, id: &str, data: &str) -> Result<(), TerminalError> {
        let writer = self.with_session(id, |s| s.writer.clone())?;
        let mut w = lock(&writer);
        let _ = w.write_all(data.as_bytes()).and_then(|()| w.flush());
        Ok(())
    }

    /// Resizes the PTY. Errors are ignored for the same reason as in `write`.
    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), TerminalError> {
        let master = self.with_session(id, |s| s.master.clone())?;
        let _ = lock(&master).resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        });
        Ok(())
    }

    /// Kills the child. No event is sent for this session afterwards.
    pub fn close(&self, id: &str) -> Result<(), TerminalError> {
        let session = lock(&self.sessions)
            .remove(id)
            .ok_or(TerminalError::NotFound)?;
        shut_down(session);
        Ok(())
    }

    pub fn close_all(&self) {
        let all: Vec<Session> = lock(&self.sessions).drain().map(|(_, s)| s).collect();
        for session in all {
            shut_down(session);
        }
    }

    pub fn is_open(&self, id: &str) -> bool {
        lock(&self.sessions).contains_key(id)
    }

    fn with_session<T>(&self, id: &str, f: impl FnOnce(&Session) -> T) -> Result<T, TerminalError> {
        lock(&self.sessions)
            .get(id)
            .map(f)
            .ok_or(TerminalError::NotFound)
    }
}

fn shut_down(mut session: Session) {
    session.stream.closed.store(true, Ordering::SeqCst);
    // The child may already be gone; nothing to do then.
    let _ = session.killer.kill();
    // Dropping the session closes the master and writer, so the reader sees EOF.
    drop(session);
}

fn run_reader(stream: &Stream, mut reader: Box<dyn Read + Send>) {
    let mut chunker = Utf8Chunker::new();
    let mut buf = [0u8; 8192];
    loop {
        let text = match reader.read(&mut buf) {
            Ok(0) | Err(_) => break,
            Ok(n) => chunker.push(&buf[..n]),
        };
        if !text.is_empty() {
            stream.update(|st| {
                st.buf.push_str(&text);
                st.first_unsent.get_or_insert_with(Instant::now);
            });
        }
    }
    let tail = chunker.finish();
    stream.update(|st| {
        st.buf.push_str(&tail);
        st.eof = true;
    });
}

fn run_flusher(stream: &Stream, on_event: EventSink) {
    let emit = |ev: TerminalEvent| {
        if !stream.closed.load(Ordering::SeqCst) {
            on_event(ev);
        }
    };
    let mut st = lock(&stream.state);
    loop {
        let due = !st.buf.is_empty()
            && (st.eof
                || st.buf.len() >= FLUSH_BYTES
                || st.first_unsent.is_some_and(|t| t.elapsed() >= FLUSH_DELAY));
        if due {
            let data = std::mem::take(&mut st.buf);
            st.first_unsent = None;
            drop(st);
            emit(TerminalEvent::Data { data });
            st = lock(&stream.state);
            continue;
        }
        if st.eof
            && let Some(code) = st.exit
        {
            drop(st);
            emit(TerminalEvent::Exit { code });
            return;
        }
        st = match st.first_unsent {
            Some(t) => {
                let wait = FLUSH_DELAY.saturating_sub(t.elapsed());
                stream
                    .cv
                    .wait_timeout(st, wait)
                    .unwrap_or_else(|e| e.into_inner())
                    .0
            }
            None => stream.cv.wait(st).unwrap_or_else(|e| e.into_inner()),
        };
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    #[test]
    fn chunker_joins_split_multibyte() {
        let bytes = "é😀".as_bytes();
        assert_eq!(bytes.len(), 6);
        let mut c = Utf8Chunker::new();
        assert_eq!(c.push(&bytes[0..2]), "é");
        assert_eq!(c.push(&bytes[2..4]), "");
        assert_eq!(c.push(&bytes[4..6]), "😀");
    }

    #[test]
    fn chunker_replaces_invalid() {
        let mut c = Utf8Chunker::new();
        assert_eq!(c.push(&[0x66, 0xFF, 0x67]), "f\u{FFFD}g");
    }

    #[test]
    fn shell_env_drops_claude_config_dir() {
        let cmd = build_command(
            &Launch::Shell,
            cfg!(windows),
            &[
                ("CLAUDE_CONFIG_DIR".into(), "x".into()),
                ("FOO".into(), "1".into()),
            ],
        );
        assert_eq!(cmd.get_env("CLAUDE_CONFIG_DIR"), None);
        assert_eq!(cmd.get_env("FOO"), Some(std::ffi::OsStr::new("1")));
    }

    #[test]
    fn login_sets_config_dir() {
        let launch = Launch::Login {
            claude: "/bin/claude".into(),
            config_dir: "/c".into(),
        };
        let cmd = build_command(&launch, cfg!(windows), &[]);
        assert_eq!(
            cmd.get_env("CLAUDE_CONFIG_DIR"),
            Some(std::ffi::OsStr::new("/c"))
        );
    }

    #[test]
    fn windows_cmd_shim_runs_through_cmd() {
        let launch = Launch::Login {
            claude: r"C:\x\claude.cmd".into(),
            config_dir: r"C:\c".into(),
        };
        let cmd = build_command(&launch, true, &[]);
        let argv: Vec<String> = cmd
            .get_argv()
            .iter()
            .map(|a| a.to_string_lossy().into_owned())
            .collect();
        assert_eq!(argv[0], "cmd.exe");
        assert_eq!(&argv[1..], ["/d", "/c", r"C:\x\claude.cmd"]);
    }

    #[test]
    fn shell_echo_round_trip() {
        let mgr = TerminalManager::default();
        let out = Arc::new(Mutex::new(String::new()));
        let sink = out.clone();
        let id = mgr
            .open(
                Launch::Shell,
                80,
                24,
                Box::new(move |ev| {
                    if let TerminalEvent::Data { data } = ev {
                        sink.lock().unwrap().push_str(&data);
                    }
                }),
            )
            .expect("open shell");
        assert!(mgr.is_open(&id));
        mgr.write(&id, "echo conduit-ok\r").expect("write");

        let deadline = Instant::now() + Duration::from_secs(5);
        let mut found = false;
        let mut answered_dsr = false;
        while Instant::now() < deadline {
            let seen = out.lock().unwrap().clone();
            // ConPTY (PSEUDOCONSOLE_INHERIT_CURSOR) asks for the cursor position and waits for
            // the reply. xterm.js answers it in the app; here the test plays the terminal.
            if !answered_dsr && seen.contains("\x1b[6n") {
                answered_dsr = true;
                mgr.write(&id, "\x1b[1;1R").expect("answer DSR");
            }
            if seen.contains("conduit-ok") {
                found = true;
                break;
            }
            std::thread::sleep(Duration::from_millis(25));
        }
        assert!(found, "output was: {:?}", out.lock().unwrap());

        mgr.close(&id).expect("close");
        assert!(!mgr.is_open(&id));
        // Writing after close is NotFound, not a panic.
        assert!(matches!(mgr.write(&id, "x"), Err(TerminalError::NotFound)));
    }

    #[test]
    fn unknown_id_is_not_found() {
        let mgr = TerminalManager::default();
        assert!(matches!(
            mgr.write("nope", "x"),
            Err(TerminalError::NotFound)
        ));
    }
}
