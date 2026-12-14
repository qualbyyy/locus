use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

mod mcp_bridge;
mod system_fonts;

#[derive(serde::Serialize)]
struct LaunchFilePayload {
    name: String,
    path: String,
    bytes: Vec<u8>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
struct RuntimePolicy {
    classroom_mode: bool,
    ai_enabled: bool,
    portable_data_dir: Option<String>,
    course_label: Option<String>,
    exam_duration_minutes: Option<u32>,
    submissions_dir: Option<String>,
}

#[derive(serde::Deserialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
struct ClassroomFileConfig {
    classroom_mode: Option<bool>,
    ai_enabled: Option<bool>,
    portable_data_dir: Option<String>,
    course_label: Option<String>,
    exam_duration_minutes: Option<u32>,
    submissions_dir: Option<String>,
}

#[derive(serde::Serialize)]
struct PortableReadResult {
    active: bool,
    content: Option<String>,
}

struct LaunchFileState(Mutex<Option<PathBuf>>);
struct RuntimePolicyState(RuntimePolicy);
struct PortableDataDirState(Option<PathBuf>);
struct SubmissionsDirState(Option<PathBuf>);

fn find_initial_launch_file() -> Option<PathBuf> {
    for arg in std::env::args_os().skip(1) {
        let candidate = PathBuf::from(&arg);
        if candidate.is_file() {
            if let Some(ext) = candidate.extension().and_then(|s| s.to_str()) {
                let lower = ext.to_ascii_lowercase();
                if matches!(
                    lower.as_str(),
                    "locus" | "locus-task" | "ai" | "fig" | "svg" | "png" | "jpg" | "jpeg" | "webp"
                ) {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

fn probe_writable_dir(dir: &Path) -> bool {
    if std::fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".locus-write-test");
    if std::fs::write(&probe, b"ok").is_err() {
        return false;
    }
    let _ = std::fs::remove_file(&probe);
    true
}

fn resolve_runtime_policy() -> (RuntimePolicy, Option<PathBuf>, Option<PathBuf>) {
    let cli_classroom = std::env::args().skip(1).any(|arg| arg == "--classroom");
    let cli_exam_minutes: Option<u32> = std::env::args().skip(1).find_map(|arg| {
        arg.strip_prefix("--exam-minutes=")
            .and_then(|v| v.parse::<u32>().ok())
    });
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));

    let file_cfg: ClassroomFileConfig = exe_dir
        .as_ref()
        .and_then(|dir| std::fs::read_to_string(dir.join("classroom.json")).ok())
        .and_then(|raw| serde_json::from_str::<ClassroomFileConfig>(&raw).ok())
        .unwrap_or_default();

    let classroom_mode = cli_classroom || file_cfg.classroom_mode.unwrap_or(false);
    let ai_enabled = if cli_classroom {
        false
    } else {
        file_cfg.ai_enabled.unwrap_or(!classroom_mode)
    };
    let course_label = file_cfg
        .course_label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let exam_duration_minutes = cli_exam_minutes
        .or(file_cfg.exam_duration_minutes)
        .filter(|m| *m > 0)
        .map(|m| m.clamp(1, 720));

    let candidate_dir = match file_cfg.portable_data_dir {
        Some(raw) if !raw.trim().is_empty() => {
            let p = PathBuf::from(raw.trim());
            if p.is_absolute() {
                Some(p)
            } else {
                exe_dir.as_ref().map(|d| d.join(p))
            }
        }
        _ => exe_dir
            .as_ref()
            .map(|d| d.join("locus-data"))
            .filter(|d| d.is_dir()),
    };

    let portable_dir = candidate_dir.filter(|dir| probe_writable_dir(dir));

    let candidate_submissions_dir = file_cfg
        .submissions_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .and_then(|raw| {
            let p = PathBuf::from(&raw);
            if p.is_absolute() {
                Some(p)
            } else {
                exe_dir.as_ref().map(|d| d.join(p))
            }
        });
    let submissions_dir = candidate_submissions_dir.filter(|dir| probe_writable_dir(dir));

    let policy = RuntimePolicy {
        classroom_mode,
        ai_enabled,
        portable_data_dir: portable_dir
            .as_ref()
            .map(|dir| dir.to_string_lossy().into_owned()),
        course_label,
        exam_duration_minutes,
        submissions_dir: submissions_dir
            .as_ref()
            .map(|dir| dir.to_string_lossy().into_owned()),
    };

    (policy, portable_dir, submissions_dir)
}

fn resolve_safe_portable_path(base: &Path, rel_path: &str) -> Result<PathBuf, String> {
    let trimmed = rel_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("Invalid portable config path".into());
    }
    let rel = Path::new(trimmed);
    let mut joined = base.to_path_buf();
    let mut has_segment = false;
    for component in rel.components() {
        match component {
            Component::Normal(seg) => {
                joined.push(seg);
                has_segment = true;
            }
            _ => return Err("Disallowed path component in portable config path".into()),
        }
    }
    if !has_segment {
        return Err("Empty portable config path".into());
    }
    Ok(joined)
}

#[tauri::command]
fn take_launch_file(state: tauri::State<LaunchFileState>) -> Option<LaunchFilePayload> {
    let path = {
        let mut guard = state.0.lock().ok()?;
        guard.take()?
    };
    let bytes = std::fs::read(&path).ok()?;
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| "project.locus".to_string());
    Some(LaunchFilePayload {
        name,
        path: path.to_string_lossy().into_owned(),
        bytes,
    })
}

#[tauri::command]
fn get_runtime_policy(state: tauri::State<RuntimePolicyState>) -> RuntimePolicy {
    state.0.clone()
}

#[tauri::command]
fn read_portable_config(
    rel_path: String,
    state: tauri::State<PortableDataDirState>,
) -> Result<PortableReadResult, String> {
    let Some(base) = &state.0 else {
        return Ok(PortableReadResult {
            active: false,
            content: None,
        });
    };
    let target = resolve_safe_portable_path(base, &rel_path)?;
    if !target.is_file() {
        return Ok(PortableReadResult {
            active: true,
            content: None,
        });
    }
    let content = std::fs::read_to_string(&target).map_err(|e| e.to_string())?;
    Ok(PortableReadResult {
        active: true,
        content: Some(content),
    })
}

#[tauri::command]
fn write_portable_config(
    rel_path: String,
    content: String,
    state: tauri::State<PortableDataDirState>,
) -> Result<bool, String> {
    let Some(base) = &state.0 else {
        return Ok(false);
    };
    let target = resolve_safe_portable_path(base, &rel_path)?;
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&target, content).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn remove_portable_config(
    rel_path: String,
    state: tauri::State<PortableDataDirState>,
) -> Result<bool, String> {
    let Some(base) = &state.0 else {
        return Ok(false);
    };
    let target = resolve_safe_portable_path(base, &rel_path)?;
    if target.exists() {
        std::fs::remove_file(&target).map_err(|e| e.to_string())?;
    }
    Ok(true)
}

#[tauri::command]
fn write_classroom_submission(
    filename: String,
    bytes: Vec<u8>,
    state: tauri::State<SubmissionsDirState>,
) -> Result<String, String> {
    let Some(base) = &state.0 else {
        return Err("Папка сдачи класса не настроена в classroom.json".into());
    };
    let trimmed = filename.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.starts_with('.')
    {
        return Err("Недопустимое имя файла сдачи".into());
    }
    if !trimmed.to_ascii_lowercase().ends_with(".locus") {
        return Err("Файл сдачи должен иметь расширение .locus".into());
    }
    std::fs::create_dir_all(base).map_err(|e| format!("Не удалось открыть папку сдачи: {e}"))?;

    let mut target = base.join(trimmed);
    if target.exists() {
        let stem = Path::new(trimmed)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("work");
        let mut found = None;
        for idx in 2..=999 {
            let candidate = base.join(format!("{stem}_{idx}.locus"));
            if !candidate.exists() {
                found = Some(candidate);
                break;
            }
        }
        target = found.ok_or_else(|| "Не удалось подобрать свободное имя файла в папке сдачи".to_string())?;
    }

    std::fs::write(&target, &bytes).map_err(|e| format!("Ошибка записи файла сдачи: {e}"))?;
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
async fn list_system_fonts(
    state: tauri::State<'_, system_fonts::SystemFontsState>,
) -> Result<Vec<system_fonts::SystemFontRecord>, String> {
    let (records, allowlist) = tauri::async_runtime::spawn_blocking(system_fonts::scan_system_fonts)
        .await
        .map_err(|e| format!("Ошибка сканирования системных шрифтов: {e}"))?;

    if let Ok(mut guard) = state.0.lock() {
        *guard = allowlist;
    }
    Ok(records)
}

#[tauri::command]
async fn read_system_font_bytes(
    font_id: String,
    state: tauri::State<'_, system_fonts::SystemFontsState>,
) -> Result<Vec<u8>, String> {
    let path = {
        let guard = state
            .0
            .lock()
            .map_err(|_| "Системные шрифты временно недоступны".to_string())?;
        guard
            .get(&font_id)
            .cloned()
            .ok_or_else(|| "Системный шрифт не найден в списке".to_string())?
    };

    tauri::async_runtime::spawn_blocking(move || system_fonts::read_font_bytes_by_path(&path))
        .await
        .map_err(|e| format!("Ошибка чтения системного шрифта: {e}"))?
}

#[derive(serde::Serialize)]
struct ClipboardImagePayload {
    mime_type: String,
    bytes: Vec<u8>,
}

#[cfg(target_os = "linux")]
fn percent_decode_file_uri(uri: &str) -> Option<String> {
    let trimmed = uri.trim();
    let rest = trimmed
        .strip_prefix("file://localhost")
        .or_else(|| trimmed.strip_prefix("file://"))?;
    let bytes = rest.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(hex) = std::str::from_utf8(&bytes[i + 1..i + 3]) {
                if let Ok(val) = u8::from_str_radix(hex, 16) {
                    out.push(val);
                    i += 3;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    let decoded = String::from_utf8(out).ok()?;
    if decoded.is_empty() || !Path::new(&decoded).is_file() {
        return None;
    }
    Some(decoded)
}

#[cfg(target_os = "linux")]
fn parse_uri_list_paths(raw: &str) -> Vec<String> {
    let mut paths = Vec::new();
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed == "copy" || trimmed == "cut" {
            continue;
        }
        if let Some(decoded) = percent_decode_file_uri(trimmed) {
            if !paths.contains(&decoded) {
                paths.push(decoded);
            }
        }
    }
    paths
}

#[cfg(target_os = "linux")]
fn wayland_write_clipboard_text(text: &str) -> bool {
    if std::env::var_os("WAYLAND_DISPLAY").is_none() {
        return false;
    }
    use std::io::Write;
    use std::process::{Command, Stdio};

    let mut child = match Command::new("wl-copy")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    {
        Ok(c) => c,
        Err(_) => return false,
    };

    if let Some(mut stdin) = child.stdin.take() {
        if stdin.write_all(text.as_bytes()).is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return false;
        }
    }

    child.wait().map(|s| s.success()).unwrap_or(false)
}

#[cfg(target_os = "linux")]
fn wayland_list_clipboard_types() -> Vec<String> {
    if std::env::var_os("WAYLAND_DISPLAY").is_none() {
        return Vec::new();
    }
    use std::process::Command;
    let Ok(out) = Command::new("wl-paste").arg("--list-types").output() else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect()
}

#[cfg(target_os = "linux")]
fn wayland_read_clipboard_bytes(mime: Option<&str>) -> Option<Vec<u8>> {
    if std::env::var_os("WAYLAND_DISPLAY").is_none() {
        return None;
    }
    use std::process::Command;
    let mut cmd = Command::new("wl-paste");
    cmd.arg("--no-newline");
    if let Some(m) = mime {
        cmd.arg("--type").arg(m);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() || out.stdout.is_empty() {
        return None;
    }
    Some(out.stdout)
}

#[tauri::command]
async fn read_system_clipboard_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    #[cfg(target_os = "linux")]
    {
        let wayland_paths = tauri::async_runtime::spawn_blocking(|| {
            let types = wayland_list_clipboard_types();
            for mime in ["text/uri-list", "x-special/gnome-copied-files"] {
                if types.iter().any(|t| t.eq_ignore_ascii_case(mime)) {
                    if let Some(bytes) = wayland_read_clipboard_bytes(Some(mime)) {
                        if let Ok(raw) = String::from_utf8(bytes) {
                            let parsed = parse_uri_list_paths(&raw);
                            if !parsed.is_empty() {
                                return parsed;
                            }
                        }
                    }
                }
            }
            Vec::new()
        })
        .await
        .unwrap_or_default();

        if !wayland_paths.is_empty() {
            return Ok(wayland_paths);
        }

        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            let mut found = Vec::new();
            for mime in ["text/uri-list", "x-special/gnome-copied-files"] {
                let atom = gdk::Atom::intern(mime);
                if let Some(sel) = clipboard.wait_for_contents(&atom) {
                    if let Ok(raw) = String::from_utf8(sel.data()) {
                        let parsed = parse_uri_list_paths(&raw);
                        if !parsed.is_empty() {
                            found = parsed;
                            break;
                        }
                    }
                }
            }
            let _ = tx.send(found);
        })
        .map_err(|e| format!("Не удалось обратиться к буферу обмена: {e}"))?;

        tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(2))
                .map_err(|e| format!("Таймаут чтения файлов из буфера обмена: {e}"))
        })
        .await
        .map_err(|e| format!("Ошибка чтения файлов из буфера обмена: {e}"))?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(Vec::new())
    }
}

#[tauri::command]
async fn read_system_clipboard_text(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            let svg_atom = gdk::Atom::intern("image/svg+xml");
            let text = clipboard
                .wait_for_contents(&svg_atom)
                .and_then(|sel| String::from_utf8(sel.data()).ok())
                .filter(|s| !s.trim().is_empty())
                .or_else(|| clipboard.wait_for_text().map(|s| s.to_string()));
            let _ = tx.send(text);
        })
        .map_err(|e| format!("Не удалось обратиться к буферу обмена: {e}"))?;

        let gtk_text = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(2))
                .map_err(|e| format!("Таймаут чтения буфера обмена: {e}"))
        })
        .await
        .map_err(|e| format!("Ошибка чтения буфера обмена: {e}"))??;

        if gtk_text.as_deref().is_some_and(|s| !s.trim().is_empty()) {
            return Ok(gtk_text);
        }

        let wl_text = tauri::async_runtime::spawn_blocking(|| {
            let types = wayland_list_clipboard_types();
            for mime in ["image/svg+xml", "text/plain;charset=utf-8", "text/plain"] {
                if types.iter().any(|t| t.eq_ignore_ascii_case(mime)) {
                    if let Some(bytes) = wayland_read_clipboard_bytes(Some(mime)) {
                        if let Ok(text) = String::from_utf8(bytes) {
                            if !text.trim().is_empty() {
                                return Some(text);
                            }
                        }
                    }
                }
            }
            None
        })
        .await
        .unwrap_or(None);

        Ok(wl_text)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(None)
    }
}

#[tauri::command]
async fn write_system_clipboard_text(app: tauri::AppHandle, text: String) -> Result<bool, String> {
    #[cfg(target_os = "linux")]
    {
        let wl_copy_text = text.clone();
        let wrote_wayland = tauri::async_runtime::spawn_blocking(move || {
            wayland_write_clipboard_text(&wl_copy_text)
        })
        .await
        .unwrap_or(false);

        if wrote_wayland {
            return Ok(true);
        }

        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            clipboard.set_text(&text);
            clipboard.store();
            let _ = tx.send(true);
        })
        .map_err(|e| format!("Не удалось записать в буфер обмена: {e}"))?;

        tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(2))
                .map_err(|e| format!("Таймаут записи в буфер обмена: {e}"))
        })
        .await
        .map_err(|e| format!("Ошибка записи в буфер обмена: {e}"))?
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = (app, text);
        Ok(false)
    }
}

#[tauri::command]
async fn read_system_clipboard_image(
    app: tauri::AppHandle,
) -> Result<Option<ClipboardImagePayload>, String> {
    #[cfg(target_os = "linux")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || {
            let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
            let mut found: Option<ClipboardImagePayload> = None;
            for mime in ["image/png", "image/jpeg", "image/webp"] {
                let atom = gdk::Atom::intern(mime);
                if let Some(sel) = clipboard.wait_for_contents(&atom) {
                    let bytes = sel.data();
                    if !bytes.is_empty() {
                        found = Some(ClipboardImagePayload {
                            mime_type: mime.to_string(),
                            bytes,
                        });
                        break;
                    }
                }
            }
            let _ = tx.send(found);
        })
        .map_err(|e| format!("Не удалось обратиться к буферу обмена: {e}"))?;

        let gtk_img = tauri::async_runtime::spawn_blocking(move || {
            rx.recv_timeout(std::time::Duration::from_secs(2))
                .map_err(|e| format!("Таймаут чтения изображения из буфера обмена: {e}"))
        })
        .await
        .map_err(|e| format!("Ошибка чтения изображения из буфера обмена: {e}"))??;

        if gtk_img.is_some() {
            return Ok(gtk_img);
        }

        let wl_img = tauri::async_runtime::spawn_blocking(|| {
            let types = wayland_list_clipboard_types();
            for mime in ["image/png", "image/jpeg", "image/webp"] {
                if types.iter().any(|t| t.eq_ignore_ascii_case(mime)) {
                    if let Some(bytes) = wayland_read_clipboard_bytes(Some(mime)) {
                        return Some(ClipboardImagePayload {
                            mime_type: mime.to_string(),
                            bytes,
                        });
                    }
                }
            }
            None
        })
        .await
        .unwrap_or(None);

        Ok(wl_img)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        Ok(None)
    }
}

#[derive(serde::Serialize, Clone)]
struct TouchpadPinchPayload {
    phase: &'static str,
    scale: f64,
    x: f64,
    y: f64,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let initial_file = find_initial_launch_file();
    let (runtime_policy, portable_dir, submissions_dir) = resolve_runtime_policy();
    let mcp_bridge_enabled = !runtime_policy.classroom_mode && runtime_policy.ai_enabled;
    let app = tauri::Builder::default()
        .setup(move |app| {
            mcp_bridge::start_mcp_bridge(app.handle().clone(), mcp_bridge_enabled);

            #[cfg(target_os = "linux")]
            {
                use gtk::prelude::{WidgetExt, WidgetExtManual};
                use tauri::{Emitter, Manager};
                use webkit2gtk::WebViewExt;

                if let Some(window) = app.get_webview_window("main") {
                    let app_handle = app.handle().clone();
                    let _ = window.with_webview(move |wv| {
                        let inner = wv.inner();
                        inner.set_zoom_level(1.0);
                        inner.connect_zoom_level_notify(|view| {
                            if (view.zoom_level() - 1.0).abs() > 0.001 {
                                view.set_zoom_level(1.0);
                            }
                        });
                        inner.add_events(gdk::EventMask::TOUCHPAD_GESTURE_MASK);
                        inner.connect_event(move |_widget, event| {
                            if event.event_type() == gdk::EventType::TouchpadPinch {
                                if let Some(pinch) = event.downcast_ref::<gdk::EventTouchpadPinch>()
                                {
                                    // GdkTouchpadGesturePhase: 0=BEGIN, 1=UPDATE, 2=END, 3=CANCEL
                                    let phase = match pinch.as_ref().phase {
                                        0 => "begin",
                                        1 => "update",
                                        2 => "end",
                                        3 => "cancel",
                                        _ => "update",
                                    };
                                    let (x, y) = pinch.position();
                                    let scale = pinch.scale();
                                    let _ = app_handle.emit(
                                        "locus://touchpad-pinch",
                                        TouchpadPinchPayload {
                                            phase,
                                            scale,
                                            x,
                                            y,
                                        },
                                    );
                                }
                                return gtk::glib::Propagation::Stop;
                            }
                            gtk::glib::Propagation::Proceed
                        });
                    });
                }
            }
            Ok(())
        })
        .manage(LaunchFileState(Mutex::new(initial_file)))
        .manage(RuntimePolicyState(runtime_policy))
        .manage(PortableDataDirState(portable_dir))
        .manage(SubmissionsDirState(submissions_dir))
        .manage(system_fonts::SystemFontsState::default())
        .manage(mcp_bridge::McpBridgeState::default())
        .invoke_handler(tauri::generate_handler![
            take_launch_file,
            get_runtime_policy,
            read_portable_config,
            write_portable_config,
            remove_portable_config,
            write_classroom_submission,
            list_system_fonts,
            read_system_font_bytes,
            read_system_clipboard_files,
            read_system_clipboard_text,
            write_system_clipboard_text,
            read_system_clipboard_image,
            mcp_bridge::mcp_bridge_reply,
            mcp_bridge::get_mcp_bridge_info
        ])
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .build(tauri::generate_context!())
        .expect("error while building Locus");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            mcp_bridge::stop_mcp_bridge(handle);
        }
    });
}
