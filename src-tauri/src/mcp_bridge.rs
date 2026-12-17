use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager};

const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BODY_BYTES: usize = 24 * 1024 * 1024;
const RPC_TIMEOUT_SECS: u64 = 45;
const MAX_ACTIVE_CONNS: u64 = 16;

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BridgeRequestEvent {
    pub id: String,
    pub method: String,
    pub params: serde_json::Value,
}

#[derive(serde::Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BridgeInfo {
    pub active: bool,
    pub port: Option<u16>,
    pub discovery_path: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscoveryRecord {
    pid: u32,
    port: u16,
    token: String,
    version: String,
    started_at: u64,
}

#[derive(serde::Deserialize)]
struct RpcRequestBody {
    method: String,
    #[serde(default)]
    params: serde_json::Value,
}

pub struct BridgeReply {
    pub result: Option<serde_json::Value>,
    pub error: Option<String>,
}

struct BridgeRuntime {
    port: u16,
    token: String,
    version: String,
    discovery_path: PathBuf,
    shutdown: AtomicBool,
    next_id: AtomicU64,
    active_conns: AtomicU64,
    pending: Mutex<HashMap<String, mpsc::Sender<BridgeReply>>>,
}

#[derive(Default)]
pub struct McpBridgeState {
    runtime: Mutex<Option<Arc<BridgeRuntime>>>,
}

impl McpBridgeState {
    pub fn info(&self) -> BridgeInfo {
        let guard = match self.runtime.lock() {
            Ok(g) => g,
            Err(_) => {
                return BridgeInfo {
                    active: false,
                    port: None,
                    discovery_path: None,
                };
            }
        };
        match guard.as_ref() {
            Some(rt) if !rt.shutdown.load(Ordering::Relaxed) => BridgeInfo {
                active: true,
                port: Some(rt.port),
                discovery_path: Some(rt.discovery_path.to_string_lossy().into_owned()),
            },
            _ => BridgeInfo {
                active: false,
                port: None,
                discovery_path: None,
            },
        }
    }

    pub fn resolve_reply(
        &self,
        id: &str,
        result: Option<serde_json::Value>,
        error: Option<String>,
    ) -> bool {
        let runtime = match self.runtime.lock() {
            Ok(g) => g.clone(),
            Err(_) => return false,
        };
        let Some(rt) = runtime else {
            return false;
        };
        let sender = match rt.pending.lock() {
            Ok(mut map) => map.remove(id),
            Err(_) => None,
        };
        if let Some(tx) = sender {
            let _ = tx.send(BridgeReply { result, error });
            true
        } else {
            false
        }
    }

    pub fn stop(&self) {
        let runtime = match self.runtime.lock() {
            Ok(mut g) => g.take(),
            Err(_) => None,
        };
        let Some(rt) = runtime else {
            return;
        };
        rt.shutdown.store(true, Ordering::SeqCst);
        // Удаляем discovery-файл только если он всё ещё принадлежит этому процессу/порту.
        let owned_discovery = std::fs::read(&rt.discovery_path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<DiscoveryRecord>(&bytes).ok())
            .map(|rec| rec.pid == std::process::id() && rec.port == rt.port)
            .unwrap_or(false);
        if owned_discovery {
            let _ = std::fs::remove_file(&rt.discovery_path);
        }
        // Будим блокирующий accept(), чтобы фоновый поток чисто завершился.
        let addr = SocketAddr::from(([127, 0, 0, 1], rt.port));
        let _ = TcpStream::connect_timeout(&addr, Duration::from_millis(150));
        if let Ok(mut pending) = rt.pending.lock() {
            for (_, tx) in pending.drain() {
                let _ = tx.send(BridgeReply {
                    result: None,
                    error: Some("Locus закрывается".to_string()),
                });
            }
        };
    }
}

pub fn resolve_discovery_path() -> PathBuf {
    if let Ok(custom) = std::env::var("LOCUS_BRIDGE_FILE") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let trimmed = local_app_data.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed)
                    .join("locus")
                    .join("mcp-bridge.json");
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed)
                    .join("Library")
                    .join("Caches")
                    .join("locus")
                    .join("mcp-bridge.json");
            }
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if let Ok(xdg) = std::env::var("XDG_CACHE_HOME") {
            let trimmed = xdg.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed)
                    .join("locus")
                    .join("mcp-bridge.json");
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed)
                    .join(".cache")
                    .join("locus")
                    .join("mcp-bridge.json");
            }
        }
    }

    std::env::temp_dir().join("locus").join("mcp-bridge.json")
}

fn generate_session_token() -> String {
    let mut bytes = [0u8; 32];

    #[cfg(unix)]
    let filled = std::fs::File::open("/dev/urandom")
        .and_then(|mut f| f.read_exact(&mut bytes))
        .is_ok();

    #[cfg(not(unix))]
    let filled = false;

    if !filled {
        use std::collections::hash_map::RandomState;
        use std::hash::{BuildHasher, Hasher};
        let now_nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let pid = std::process::id() as u64;
        for chunk in bytes.chunks_mut(8) {
            let state = RandomState::new();
            let mut hasher = state.build_hasher();
            hasher.write_u128(now_nanos);
            hasher.write_u64(pid);
            let val = hasher.finish().to_le_bytes();
            let len = chunk.len().min(val.len());
            chunk[..len].copy_from_slice(&val[..len]);
        }
    }

    let mut hex = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{:02x}", b);
    }
    hex
}

fn write_discovery_file(path: &Path, record: &DiscoveryRecord) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_vec_pretty(record)
        .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        let tmp_path = path.with_file_name(format!("mcp-bridge.{}.tmp", record.pid));
        {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create(true)
                .truncate(true)
                .mode(0o600)
                .open(&tmp_path)?;
            file.write_all(&json)?;
            file.flush()?;
        }
        std::fs::rename(&tmp_path, path)?;
    }

    #[cfg(not(unix))]
    {
        let tmp_path = path.with_file_name(format!("mcp-bridge.{}.tmp", record.pid));
        std::fs::write(&tmp_path, &json)?;
        let _ = std::fs::remove_file(path);
        std::fs::rename(&tmp_path, path)?;
    }

    Ok(())
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn write_http_json(stream: &mut TcpStream, status: &str, body: &serde_json::Value) {
    let payload = serde_json::to_vec(body).unwrap_or_else(|_| b"{}".to_vec());
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    let _ = stream.write_all(header.as_bytes());
    let _ = stream.write_all(&payload);
    let _ = stream.flush();
}

enum HeaderLine {
    Eof,
    TooLarge,
    Line(String),
}

fn read_header_line<R: BufRead>(reader: &mut R, max_bytes: usize) -> std::io::Result<HeaderLine> {
    let mut buf = Vec::new();
    let mut limited = (&mut *reader).take((max_bytes as u64) + 1);
    let read = limited.read_until(b'\n', &mut buf)?;
    if read == 0 {
        return Ok(HeaderLine::Eof);
    }
    if buf.len() > max_bytes {
        return Ok(HeaderLine::TooLarge);
    }
    match String::from_utf8(buf) {
        Ok(line) => Ok(HeaderLine::Line(line)),
        Err(_) => Err(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "HTTP header is not valid UTF-8",
        )),
    }
}

fn handle_connection(mut stream: TcpStream, app_handle: AppHandle, rt: Arc<BridgeRuntime>) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut reader = BufReader::new(&mut stream);
    let request_line = match read_header_line(&mut reader, MAX_HEADER_BYTES) {
        Ok(HeaderLine::Eof) => return,
        Ok(HeaderLine::TooLarge) => {
            write_http_json(
                reader.into_inner(),
                "431 Request Header Fields Too Large",
                &serde_json::json!({ "ok": false, "error": "Headers too large" }),
            );
            return;
        }
        Ok(HeaderLine::Line(line)) => line,
        Err(_) => return,
    };
    let parts: Vec<&str> = request_line.trim().split_whitespace().collect();
    if parts.len() < 2 {
        write_http_json(
            reader.into_inner(),
            "400 Bad Request",
            &serde_json::json!({ "ok": false, "error": "Malformed HTTP request" }),
        );
        return;
    }
    let method = parts[0].to_string();
    let path = parts[1].to_string();

    let mut total_header_bytes = request_line.len();
    let mut auth_header: Option<String> = None;
    let mut content_length: usize = 0;

    loop {
        match read_header_line(&mut reader, MAX_HEADER_BYTES) {
            Ok(HeaderLine::Eof) => break,
            Ok(HeaderLine::TooLarge) => {
                write_http_json(
                    reader.into_inner(),
                    "431 Request Header Fields Too Large",
                    &serde_json::json!({ "ok": false, "error": "Headers too large" }),
                );
                return;
            }
            Ok(HeaderLine::Line(line)) => {
                total_header_bytes += line.len();
                if total_header_bytes > MAX_HEADER_BYTES {
                    write_http_json(
                        reader.into_inner(),
                        "431 Request Header Fields Too Large",
                        &serde_json::json!({ "ok": false, "error": "Headers too large" }),
                    );
                    return;
                }
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    break;
                }
                if let Some((k, v)) = trimmed.split_once(':') {
                    let key = k.trim().to_ascii_lowercase();
                    let val = v.trim();
                    if key == "authorization" {
                        auth_header = Some(val.to_string());
                    } else if key == "content-length" {
                        if let Ok(len) = val.parse::<usize>() {
                            content_length = len;
                        }
                    }
                }
            }
            Err(_) => return,
        }
    }

    let expected_auth = format!("Bearer {}", rt.token);
    let authorized = auth_header
        .as_deref()
        .map(|actual| constant_time_eq(actual.as_bytes(), expected_auth.as_bytes()))
        .unwrap_or(false);

    if !authorized {
        write_http_json(
            reader.into_inner(),
            "401 Unauthorized",
            &serde_json::json!({ "ok": false, "error": "Unauthorized" }),
        );
        return;
    }

    if method == "GET" && path == "/health" {
        write_http_json(
            reader.into_inner(),
            "200 OK",
            &serde_json::json!({
                "ok": true,
                "mode": "live",
                "version": rt.version,
                "pid": std::process::id(),
            }),
        );
        return;
    }

    if method != "POST" || path != "/rpc" {
        write_http_json(
            reader.into_inner(),
            "404 Not Found",
            &serde_json::json!({ "ok": false, "error": "Not found" }),
        );
        return;
    }

    if content_length == 0 || content_length > MAX_BODY_BYTES {
        write_http_json(
            reader.into_inner(),
            "413 Payload Too Large",
            &serde_json::json!({ "ok": false, "error": "Invalid or oversized payload" }),
        );
        return;
    }

    let mut body = vec![0u8; content_length];
    if reader.read_exact(&mut body).is_err() {
        write_http_json(
            reader.into_inner(),
            "400 Bad Request",
            &serde_json::json!({ "ok": false, "error": "Incomplete request body" }),
        );
        return;
    }
    let stream = reader.into_inner();

    let rpc: RpcRequestBody = match serde_json::from_slice(&body) {
        Ok(v) => v,
        Err(e) => {
            write_http_json(
                stream,
                "400 Bad Request",
                &serde_json::json!({ "ok": false, "error": format!("Invalid JSON: {e}") }),
            );
            return;
        }
    };

    let req_id = format!("mcp_{}", rt.next_id.fetch_add(1, Ordering::Relaxed) + 1);
    let (tx, rx) = mpsc::channel::<BridgeReply>();

    if let Ok(mut pending) = rt.pending.lock() {
        pending.insert(req_id.clone(), tx);
    } else {
        write_http_json(
            stream,
            "500 Internal Server Error",
            &serde_json::json!({ "ok": false, "error": "Bridge state unavailable" }),
        );
        return;
    }

    let emit_result = app_handle.emit(
        "locus://mcp-request",
        BridgeRequestEvent {
            id: req_id.clone(),
            method: rpc.method,
            params: rpc.params,
        },
    );

    if let Err(e) = emit_result {
        if let Ok(mut pending) = rt.pending.lock() {
            pending.remove(&req_id);
        }
        write_http_json(
            stream,
            "500 Internal Server Error",
            &serde_json::json!({ "ok": false, "error": format!("Failed to reach frontend: {e}") }),
        );
        return;
    }

    match rx.recv_timeout(Duration::from_secs(RPC_TIMEOUT_SECS)) {
        Ok(reply) => {
            if let Some(err) = reply.error {
                write_http_json(
                    stream,
                    "200 OK",
                    &serde_json::json!({ "ok": false, "error": err }),
                );
            } else {
                write_http_json(
                    stream,
                    "200 OK",
                    &serde_json::json!({ "ok": true, "result": reply.result.unwrap_or(serde_json::Value::Null) }),
                );
            }
        }
        Err(_) => {
            if let Ok(mut pending) = rt.pending.lock() {
                pending.remove(&req_id);
            }
            write_http_json(
                stream,
                "504 Gateway Timeout",
                &serde_json::json!({
                    "ok": false,
                    "error": "Locus frontend did not respond in time (window may still be loading)"
                }),
            );
        }
    }
}

pub fn start_mcp_bridge(app_handle: AppHandle, enabled: bool) {
    if !enabled {
        return;
    }

    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(e) => {
            eprintln!("[locus-mcp-bridge] Failed to bind loopback listener: {e}");
            return;
        }
    };
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(_) => return,
    };

    let token = generate_session_token();
    let version = app_handle.package_info().version.to_string();
    let discovery_path = resolve_discovery_path();
    let started_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let record = DiscoveryRecord {
        pid: std::process::id(),
        port,
        token: token.clone(),
        version: version.clone(),
        started_at,
    };
    if let Err(e) = write_discovery_file(&discovery_path, &record) {
        eprintln!("[locus-mcp-bridge] Failed to write discovery file: {e}");
        return;
    }

    let rt = Arc::new(BridgeRuntime {
        port,
        token,
        version,
        discovery_path,
        shutdown: AtomicBool::new(false),
        next_id: AtomicU64::new(0),
        active_conns: AtomicU64::new(0),
        pending: Mutex::new(HashMap::new()),
    });

    {
        let state = app_handle.state::<McpBridgeState>();
        if let Ok(mut guard) = state.runtime.lock() {
            *guard = Some(Arc::clone(&rt));
        };
    }

    let rt_loop = Arc::clone(&rt);
    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            if rt_loop.shutdown.load(Ordering::SeqCst) {
                break;
            }
            let Ok(stream) = incoming else {
                continue;
            };
            let current = rt_loop.active_conns.fetch_add(1, Ordering::AcqRel);
            if current >= MAX_ACTIVE_CONNS {
                rt_loop.active_conns.fetch_sub(1, Ordering::AcqRel);
                let mut stream = stream;
                write_http_json(
                    &mut stream,
                    "503 Service Unavailable",
                    &serde_json::json!({ "ok": false, "error": "Too many concurrent MCP requests" }),
                );
                continue;
            }
            let app_clone = app_handle.clone();
            let rt_clone = Arc::clone(&rt_loop);
            std::thread::spawn(move || {
                handle_connection(stream, app_clone, Arc::clone(&rt_clone));
                rt_clone.active_conns.fetch_sub(1, Ordering::AcqRel);
            });
        }
    });
}

pub fn stop_mcp_bridge(app_handle: &AppHandle) {
    let state = app_handle.state::<McpBridgeState>();
    state.stop();
}

#[tauri::command]
pub fn mcp_bridge_reply(
    id: String,
    result: Option<serde_json::Value>,
    error: Option<String>,
    state: tauri::State<'_, McpBridgeState>,
) -> Result<bool, String> {
    Ok(state.resolve_reply(&id, result, error))
}

#[tauri::command]
pub fn get_mcp_bridge_info(state: tauri::State<'_, McpBridgeState>) -> BridgeInfo {
    state.info()
}
