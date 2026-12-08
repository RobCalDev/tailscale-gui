use std::{error::Error, time::Duration};

use http_body_util::{BodyExt, Empty};
use hyper::{Request, body::Bytes, client::conn::http1, header::HOST};
use hyper_util::rt::TokioIo;
use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter};
use tokio::{net::UnixStream, sync::watch, time};

use crate::window;

const SOCKET: &str = "/var/run/tailscale/tailscaled.sock";
// v1.102.5 ipn/backend.go: state, prefs, netmap, no private keys, rate limit.
const MASK: u64 = 2 | 4 | 8 | 16 | 256;
type BusError = Box<dyn Error + Send + Sync>;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum WaitingFiles {
    None,
    UnknownCount,
    Count(usize),
}

impl WaitingFiles {
    fn from_notify(notify: &Value) -> Self {
        match &notify["FilesWaiting"] {
            Value::Array(files) if !files.is_empty() => Self::Count(files.len()),
            // Tailscale 1.102 represents presence with an empty object.
            Value::Object(_) => Self::UnknownCount,
            _ => Self::None,
        }
    }
}

#[derive(Clone, Serialize)]
struct DaemonEvent {
    connected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

pub(crate) fn start(app: AppHandle, refresh: watch::Sender<WaitingFiles>) {
    tauri::async_runtime::spawn(async move {
        let mut delay = Duration::from_secs(1);
        let mut files = WaitingFiles::None;
        loop {
            let error = match time::timeout(Duration::from_secs(10), connect()).await {
                Ok(Ok(response)) => {
                    delay = Duration::from_secs(1);
                    emit_daemon(&app, None);
                    match read_notifies(response, |notify| {
                        let waiting = WaitingFiles::from_notify(&notify);
                        if files == WaitingFiles::None && waiting != WaitingFiles::None {
                            window::notify_taildrop(&app, waiting);
                        }
                        files = waiting;
                        if let Err(err) = app.emit("ts://notify", notify) {
                            eprintln!("emit ts://notify: {err}");
                        }
                        let _ = refresh.send(waiting);
                    })
                    .await
                    {
                        Ok(()) => "IPN bus closed".to_owned(),
                        Err(err) => err.to_string(),
                    }
                }
                Ok(Err(err)) => err.to_string(),
                Err(_) => "IPN bus connection timed out".to_owned(),
            };
            emit_daemon(&app, Some(error));
            let _ = refresh.send(WaitingFiles::None);
            time::sleep(delay).await;
            delay = (delay * 2).min(Duration::from_secs(10));
        }
    });
}

async fn connect() -> Result<hyper::body::Incoming, BusError> {
    let stream = UnixStream::connect(SOCKET).await?;
    let (mut sender, connection) = http1::handshake(TokioIo::new(stream)).await?;
    tokio::spawn(async move {
        let _ = connection.await;
    });
    let request = Request::get(format!("/localapi/v0/watch-ipn-bus?mask={MASK}"))
        .header(HOST, "local-tailscaled.sock")
        .body(Empty::<Bytes>::new())?;
    let response = sender.send_request(request).await?;
    if !response.status().is_success() {
        return Err(format!("IPN bus: HTTP {}", response.status()).into());
    }
    Ok(response.into_body())
}

async fn read_notifies(
    mut body: hyper::body::Incoming,
    mut on_notify: impl FnMut(Value),
) -> Result<(), BusError> {
    let mut buffer = Vec::new();
    while let Some(frame) = body.frame().await {
        let Ok(data) = frame?.into_data() else {
            continue;
        };
        buffer.extend_from_slice(&data);
        let mut stream = serde_json::Deserializer::from_slice(&buffer).into_iter::<Value>();
        let mut consumed = 0;
        while let Some(result) = stream.next() {
            match result {
                Ok(notify) if notify.is_object() => {
                    on_notify(notify);
                    consumed = stream.byte_offset();
                }
                Ok(_) => return Err("IPN bus sent a non-object Notify".into()),
                Err(err) if err.is_eof() => break,
                Err(err) => return Err(err.into()),
            }
        }
        buffer.drain(..consumed);
    }
    if buffer.iter().all(u8::is_ascii_whitespace) {
        Ok(())
    } else {
        Err("IPN bus closed during a Notify".into())
    }
}

fn emit_daemon(app: &AppHandle, error: Option<String>) {
    if let Err(err) = app.emit(
        "ts://daemon",
        DaemonEvent {
            connected: error.is_none(),
            error,
        },
    ) {
        eprintln!("emit ts://daemon: {err}");
    }
}
