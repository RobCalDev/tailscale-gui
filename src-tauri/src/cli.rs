use std::{
    collections::HashMap,
    io,
    process::Stdio,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    time::Duration,
};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, BufReader},
    process::Command,
    sync::oneshot,
    time::timeout,
};

const ALLOWED: &[&str] = &[
    "up",
    "down",
    "set",
    "get",
    "login",
    "logout",
    "switch",
    "status",
    "netcheck",
    "ip",
    "dns",
    "ping",
    "whois",
    "whoami",
    "exit-node",
    "serve",
    "funnel",
    "file",
    "cert",
    "lock",
    "drive",
    "version",
    "metrics",
    "bugreport",
    "update",
    "debug",
    "configure",
    "appc-routes",
    "service",
];

#[derive(Default)]
pub(crate) struct Processes {
    next_id: AtomicU64,
    running: Mutex<HashMap<u64, oneshot::Sender<()>>>,
}

#[derive(Serialize)]
pub(crate) struct ExecResult {
    pub(crate) code: i32,
    pub(crate) stdout: String,
    pub(crate) stderr: String,
}

impl ExecResult {
    pub(crate) fn checked(self) -> Result<String, String> {
        if self.code == 0 {
            Ok(self.stdout)
        } else if self.stderr.trim().is_empty() {
            Err(self.stdout.trim().to_owned())
        } else {
            Err(self.stderr.trim().to_owned())
        }
    }
}

#[derive(Serialize)]
pub(crate) struct SpawnResult {
    id: u64,
}

#[derive(Clone, Serialize)]
#[serde(untagged)]
enum ProcEvent<'a> {
    Line {
        id: u64,
        stream: &'static str,
        line: &'a str,
    },
    Exit {
        id: u64,
        exit: i32,
    },
}

fn command(args: &[impl AsRef<str>]) -> Result<Command, String> {
    let subcommand = args.first().ok_or("missing tailscale subcommand")?.as_ref();
    if !ALLOWED.contains(&subcommand) {
        return Err(format!("tailscale subcommand not allowed: {subcommand}"));
    }

    let mut command = Command::new("tailscale");
    command
        .args(args.iter().map(AsRef::as_ref))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    Ok(command)
}

pub(crate) async fn exec(
    args: &[impl AsRef<str>],
    timeout_ms: Option<u64>,
) -> Result<ExecResult, String> {
    let mut command = command(args)?;
    let output = timeout(
        Duration::from_millis(timeout_ms.unwrap_or(30_000)),
        command.output(),
    )
    .await
    .map_err(|_| "timeout")?
    .map_err(|err| err.to_string())?;
    Ok(ExecResult {
        code: output.status.code().unwrap_or(-1),
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
    })
}

pub(crate) async fn json(
    args: &[impl AsRef<str>],
    timeout_ms: Option<u64>,
) -> Result<Value, String> {
    let stdout = exec(args, timeout_ms).await?.checked()?;
    serde_json::from_str(&stdout).map_err(|err| format!("invalid JSON: {err}"))
}

#[tauri::command]
pub(crate) async fn ts_exec(
    args: Vec<String>,
    timeout_ms: Option<u64>,
) -> Result<ExecResult, String> {
    exec(&args, timeout_ms).await
}

#[tauri::command]
pub(crate) async fn ts_json(args: Vec<String>, timeout_ms: Option<u64>) -> Result<Value, String> {
    json(&args, timeout_ms).await
}

#[tauri::command]
pub(crate) async fn ts_spawn(
    app: AppHandle,
    processes: State<'_, Processes>,
    args: Vec<String>,
) -> Result<SpawnResult, String> {
    let mut child = command(&args)?.spawn().map_err(|err| err.to_string())?;
    let stdout = child.stdout.take().expect("piped stdout");
    let stderr = child.stderr.take().expect("piped stderr");
    let id = processes.next_id.fetch_add(1, Ordering::Relaxed) + 1;
    let (kill, mut killed) = oneshot::channel();
    processes.running.lock().unwrap().insert(id, kill);

    tauri::async_runtime::spawn(async move {
        let wait = async {
            tokio::select! {
                status = child.wait() => status,
                _ = &mut killed => {
                    let _ = child.start_kill();
                    child.wait().await
                }
            }
        };
        let (status, _, _) = tokio::join!(
            wait,
            stream_lines(&app, id, "stdout", stdout),
            stream_lines(&app, id, "stderr", stderr),
        );
        let exit = status.ok().and_then(|status| status.code()).unwrap_or(-1);
        app.state::<Processes>().running.lock().unwrap().remove(&id);
        emit_proc(&app, ProcEvent::Exit { id, exit });
    });

    Ok(SpawnResult { id })
}

#[tauri::command]
pub(crate) async fn ts_kill(processes: State<'_, Processes>, id: u64) -> Result<(), String> {
    if let Some(kill) = processes.running.lock().unwrap().remove(&id) {
        let _ = kill.send(());
    }
    Ok(())
}

async fn stream_lines(
    app: &AppHandle,
    id: u64,
    stream: &'static str,
    pipe: impl AsyncRead + Unpin,
) {
    let mut reader = BufReader::new(pipe);
    let mut line = Vec::new();
    loop {
        match reader.read_until(b'\n', &mut line).await {
            Ok(0) => break,
            Ok(_) => {
                let bytes = strip_newline(&line);
                emit_proc(
                    app,
                    ProcEvent::Line {
                        id,
                        stream,
                        line: &String::from_utf8_lossy(bytes),
                    },
                );
                line.clear();
            }
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => {
                eprintln!("tailscale process {id} {stream}: {err}");
                break;
            }
        }
    }
}

fn strip_newline(line: &[u8]) -> &[u8] {
    match line.strip_suffix(b"\n") {
        Some(line) => line.strip_suffix(b"\r").unwrap_or(line),
        None => line,
    }
}

fn emit_proc(app: &AppHandle, event: ProcEvent<'_>) {
    if let Err(err) = app.emit("ts://proc", event) {
        eprintln!("emit ts://proc: {err}");
    }
}
