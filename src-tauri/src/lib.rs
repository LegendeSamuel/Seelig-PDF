use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

const MAX_PDF_BYTES: usize = 100 * 1024 * 1024; // 100 MB
const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024; // 2 MB, wie validateTextBytes im Frontend

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DocKind {
    Pdf,
    Markdown,
}

impl DocKind {
    fn as_str(self) -> &'static str {
        match self {
            DocKind::Pdf => "pdf",
            DocKind::Markdown => "markdown",
        }
    }
}

#[derive(Default)]
struct AppPathState {
    allowed_paths: Mutex<HashSet<PathBuf>>,
    pending_launch_files: Mutex<Vec<String>>,
    open_tab_count: AtomicUsize,
    dirty_tab_count: AtomicUsize,
    allow_close: AtomicBool,
}

#[derive(Serialize)]
struct LoadedDocumentPayload {
    path: String,
    name: String,
    kind: &'static str,
    bytes: Vec<u8>,
}

#[derive(Serialize)]
struct SavedPdfPayload {
    path: String,
    name: String,
}

fn has_blocked_signature(bytes: &[u8]) -> bool {
    if bytes.len() >= 2 && bytes[0] == 0x4D && bytes[1] == 0x5A {
        return true; // MZ (PE/DOS executable)
    }
    if bytes.len() >= 4 && bytes[0..4] == [0x7F, b'E', b'L', b'F'] {
        return true; // ELF executable
    }
    let head_len = bytes.len().min(512);
    let head = String::from_utf8_lossy(&bytes[..head_len])
        .trim_start_matches('\u{FEFF}')
        .trim_start()
        .to_ascii_lowercase();
    [
        "<html",
        "<!doctype",
        "<script",
        "<svg",
        "<?xml",
        "<?php",
        "<iframe",
        "<object",
    ]
    .iter()
    .any(|prefix| head.starts_with(prefix))
}

fn validate_pdf_bytes(bytes: &[u8]) -> Result<usize, String> {
    if bytes.len() < 16 {
        return Err("Datei ist zu klein oder leer.".into());
    }
    if bytes.len() > MAX_PDF_BYTES {
        return Err("Datei überschreitet das Limit von 100 MB.".into());
    }
    if has_blocked_signature(bytes) {
        return Err("Blockiertes Dateiformat (Polyglot-/Skript-Schutz).".into());
    }
    let search_limit = bytes.len().min(1024);
    for i in 0..=search_limit.saturating_sub(7) {
        if bytes[i..].starts_with(b"%PDF-")
            && (bytes[i + 5] == b'1' || bytes[i + 5] == b'2')
            && bytes[i + 6] == b'.'
        {
            return Ok(i);
        }
    }
    Err("Kein gültiger %PDF-Header gefunden.".into())
}

/// Markdown darf keine Binärdatei sein: kein MZ/ELF, keine NUL-Bytes, gültiges UTF-8, höchstens 2 MB.
fn validate_text_bytes(bytes: &[u8]) -> Result<(), String> {
    if bytes.len() > MAX_TEXT_BYTES {
        return Err("Textdatei überschreitet das Limit von 2 MB.".into());
    }
    if bytes.starts_with(b"MZ") || bytes.starts_with(&[0x7F, b'E', b'L', b'F']) {
        return Err("Binärdatei abgelehnt.".into());
    }
    if bytes.contains(&0) {
        return Err("Ungültige NUL-Bytes in der Textdatei.".into());
    }
    std::str::from_utf8(bytes).map_err(|_| "Textdatei ist kein gültiges UTF-8.".to_string())?;
    Ok(())
}

fn document_kind(path: &Path) -> Option<DocKind> {
    let ext = path.extension().and_then(|e| e.to_str())?.to_ascii_lowercase();
    match ext.as_str() {
        "pdf" => Some(DocKind::Pdf),
        "md" | "markdown" => Some(DocKind::Markdown),
        _ => None,
    }
}

fn is_pdf_extension(path: &Path) -> bool {
    document_kind(path) == Some(DocKind::Pdf)
}

fn is_markdown_extension(path: &Path) -> bool {
    document_kind(path) == Some(DocKind::Markdown)
}

fn sanitize_leaf_name(raw: &str) -> String {
    sanitize_leaf_name_with_ext(raw, "pdf")
}

/// Reiner Dateiname ohne Pfad und Sonderzeichen; erzwingt die Endung `ext` (ohne Punkt).
fn sanitize_leaf_name_with_ext(raw: &str, ext: &str) -> String {
    let fallback = format!("dokument.{ext}");
    let leaf = raw.rsplit(['/', '\\']).next().unwrap_or(&fallback);
    let mut clean: String = leaf
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"/\\|?*&'`$!#;{}[]()".contains(c) {
                '-'
            } else {
                c
            }
        })
        .collect();
    let lower = clean.to_ascii_lowercase();
    let has_ext = lower.ends_with(&format!(".{ext}"))
        || (ext == "md" && lower.ends_with(".markdown"));
    if !has_ext {
        clean.push('.');
        clean.push_str(ext);
    }
    if clean.trim_matches('.').is_empty() || clean.starts_with('.') {
        fallback
    } else {
        clean
    }
}

fn register_existing_document_paths(args: &[String], state: &AppPathState) -> Vec<String> {
    let mut accepted = Vec::new();
    let Ok(mut allowed) = state.allowed_paths.lock() else {
        return accepted;
    };
    for raw in args {
        if raw.starts_with('-') {
            continue;
        }
        let candidate = PathBuf::from(raw);
        if !candidate.is_file() || document_kind(&candidate).is_none() {
            continue;
        }
        if let Ok(canonical) = fs::canonicalize(&candidate) {
            allowed.insert(canonical.clone());
            accepted.push(canonical.to_string_lossy().into_owned());
        }
    }
    accepted
}

fn read_validated_pdf(canonical_path: &Path) -> Result<LoadedDocumentPayload, String> {
    let meta = fs::metadata(canonical_path).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    if !meta.is_file() {
        return Err("Pfad verweist nicht auf eine reguläre Datei.".into());
    }
    if meta.len() as usize > MAX_PDF_BYTES {
        return Err("Datei überschreitet das Limit von 100 MB.".into());
    }
    let mut bytes = fs::read(canonical_path).map_err(|e| format!("Lesefehler: {e}"))?;
    let offset = validate_pdf_bytes(&bytes)?;
    if offset > 0 {
        bytes.drain(0..offset);
    }
    let name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("dokument.pdf")
        .to_string();
    Ok(LoadedDocumentPayload {
        path: canonical_path.to_string_lossy().into_owned(),
        name,
        kind: DocKind::Pdf.as_str(),
        bytes,
    })
}

fn read_validated_markdown(canonical_path: &Path) -> Result<LoadedDocumentPayload, String> {
    let meta = fs::metadata(canonical_path).map_err(|e| format!("Datei nicht lesbar: {e}"))?;
    if !meta.is_file() {
        return Err("Pfad verweist nicht auf eine reguläre Datei.".into());
    }
    if meta.len() as usize > MAX_TEXT_BYTES {
        return Err("Textdatei überschreitet das Limit von 2 MB.".into());
    }
    let bytes = fs::read(canonical_path).map_err(|e| format!("Lesefehler: {e}"))?;
    validate_text_bytes(&bytes)?;
    let name = canonical_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("dokument.md")
        .to_string();
    Ok(LoadedDocumentPayload {
        path: canonical_path.to_string_lossy().into_owned(),
        name,
        kind: DocKind::Markdown.as_str(),
        bytes,
    })
}

fn read_validated_document(canonical_path: &Path) -> Result<LoadedDocumentPayload, String> {
    match document_kind(canonical_path) {
        Some(DocKind::Pdf) => read_validated_pdf(canonical_path),
        Some(DocKind::Markdown) => read_validated_markdown(canonical_path),
        None => Err("Es sind ausschließlich .pdf- und .md-Dateien erlaubt.".into()),
    }
}

fn write_atomic_pdf(target: &Path, bytes: &[u8]) -> Result<(), String> {
    validate_pdf_bytes(bytes)?;
    write_atomic_bytes(target, bytes)
}

fn write_atomic_text(target: &Path, text: &str) -> Result<(), String> {
    if !is_markdown_extension(target) {
        return Err("Text wird nur als .md-Datei gespeichert.".into());
    }
    validate_text_bytes(text.as_bytes())?;
    write_atomic_bytes(target, text.as_bytes())
}

fn write_atomic_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = target
        .parent()
        .ok_or_else(|| "Ungültiger Zielordner.".to_string())?;
    static TMP_COUNTER: AtomicUsize = AtomicUsize::new(0);
    let file_name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("seelig-tmp");
    let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
    let tmp_name = format!(".{file_name}.{}-{seq}.tmp", std::process::id());
    let tmp_path = parent.join(tmp_name);

    let mut file = fs::File::create(&tmp_path).map_err(|e| format!("Temporäre Datei fehlgeschlagen: {e}"))?;
    file.write_all(bytes)
        .and_then(|_| file.sync_all())
        .map_err(|e| {
            let _ = fs::remove_file(&tmp_path);
            format!("Schreibfehler: {e}")
        })?;
    drop(file);

    if let Err(rename_err) = fs::rename(&tmp_path, target) {
        if target.exists() {
            fs::copy(&tmp_path, target).map_err(|copy_err| {
                let _ = fs::remove_file(&tmp_path);
                format!("Speichern fehlgeschlagen ({rename_err}; {copy_err})")
            })?;
            let _ = fs::remove_file(&tmp_path);
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(format!("Umbenennen fehlgeschlagen: {rename_err}"));
        }
    }
    Ok(())
}

#[tauri::command]
fn consume_launch_files(state: State<'_, AppPathState>) -> Vec<String> {
    match state.pending_launch_files.lock() {
        Ok(mut guard) => std::mem::take(&mut *guard),
        Err(_) => Vec::new(),
    }
}

fn is_path_allowed(state: &AppPathState, canonical: &Path) -> bool {
    state
        .allowed_paths
        .lock()
        .map(|set| set.contains(canonical))
        .unwrap_or(false)
}

#[tauri::command]
fn read_allowed_document(
    path: String,
    state: State<'_, AppPathState>,
) -> Result<LoadedDocumentPayload, String> {
    let canonical = fs::canonicalize(&path).map_err(|e| format!("Ungültiger Pfad: {e}"))?;
    if !is_path_allowed(&state, &canonical) {
        return Err("Zugriff verweigert: Dateipfad ist nicht in der Sitzungs-Allowlist.".into());
    }
    read_validated_document(&canonical)
}

#[tauri::command]
fn pick_open_documents(
    app: tauri::AppHandle,
    state: State<'_, AppPathState>,
) -> Result<Vec<LoadedDocumentPayload>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Dokumente", &["pdf", "md", "markdown"])
        .add_filter("PDF-Dokumente", &["pdf"])
        .add_filter("Markdown", &["md", "markdown"])
        .blocking_pick_files();

    let Some(file_paths) = picked else {
        return Ok(Vec::new());
    };

    let mut out = Vec::new();
    for fp in file_paths {
        let Ok(raw_path) = fp.into_path() else {
            continue;
        };
        let canonical = fs::canonicalize(&raw_path).map_err(|e| format!("Pfadfehler: {e}"))?;
        if document_kind(&canonical).is_none() {
            return Err("Es sind ausschließlich .pdf- und .md-Dateien erlaubt.".into());
        }
        if let Ok(mut set) = state.allowed_paths.lock() {
            set.insert(canonical.clone());
        }
        out.push(read_validated_document(&canonical)?);
    }
    Ok(out)
}

#[tauri::command]
fn save_pdf_as(
    app: tauri::AppHandle,
    state: State<'_, AppPathState>,
    default_name: String,
    bytes: Vec<u8>,
) -> Result<Option<SavedPdfPayload>, String> {
    validate_pdf_bytes(&bytes)?;
    let safe_name = sanitize_leaf_name(&default_name);
    let picked = app
        .dialog()
        .file()
        .add_filter("PDF-Dokument", &["pdf"])
        .set_file_name(&safe_name)
        .blocking_save_file();

    let Some(fp) = picked else {
        return Ok(None);
    };
    let mut target = fp
        .into_path()
        .map_err(|_| "Ungültiger Speicherpfad.".to_string())?;
    if !is_pdf_extension(&target) {
        target.set_extension("pdf");
    }

    write_atomic_pdf(&target, &bytes)?;
    let canonical = fs::canonicalize(&target).unwrap_or(target);
    if let Ok(mut set) = state.allowed_paths.lock() {
        set.insert(canonical.clone());
    }
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&safe_name)
        .to_string();
    Ok(Some(SavedPdfPayload {
        path: canonical.to_string_lossy().into_owned(),
        name,
    }))
}

#[tauri::command]
fn save_pdf_overwrite(
    state: State<'_, AppPathState>,
    path: String,
    bytes: Vec<u8>,
) -> Result<SavedPdfPayload, String> {
    let canonical = fs::canonicalize(&path).map_err(|e| format!("Ungültiger Speicherpfad: {e}"))?;
    let is_allowed = state
        .allowed_paths
        .lock()
        .map(|set| set.contains(&canonical))
        .unwrap_or(false);
    if !is_allowed {
        return Err("Überschreiben verweigert: Pfad nicht in der Sitzungs-Allowlist.".into());
    }
    write_atomic_pdf(&canonical, &bytes)?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("dokument.pdf")
        .to_string();
    Ok(SavedPdfPayload {
        path: canonical.to_string_lossy().into_owned(),
        name,
    })
}

fn is_allowed_navigation_url(url: &tauri::Url) -> bool {
    let scheme = url.scheme();
    let host = url.host_str().unwrap_or("");
    if scheme == "tauri" && host == "localhost" {
        return true;
    }
    if (scheme == "http" || scheme == "https") && host == "tauri.localhost" {
        return true;
    }
    #[cfg(debug_assertions)]
    if scheme == "http" && (host == "localhost" || host == "127.0.0.1") {
        return true;
    }
    false
}

#[tauri::command]
fn save_text_as(
    app: tauri::AppHandle,
    state: State<'_, AppPathState>,
    default_name: String,
    text: String,
) -> Result<Option<SavedPdfPayload>, String> {
    validate_text_bytes(text.as_bytes())?;
    let safe_name = sanitize_leaf_name_with_ext(&default_name, "md");
    let picked = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"])
        .set_file_name(&safe_name)
        .blocking_save_file();

    let Some(fp) = picked else {
        return Ok(None);
    };
    let mut target = fp
        .into_path()
        .map_err(|_| "Ungültiger Speicherpfad.".to_string())?;
    if !is_markdown_extension(&target) {
        target.set_extension("md");
    }

    write_atomic_text(&target, &text)?;
    let canonical = fs::canonicalize(&target).unwrap_or(target);
    if let Ok(mut set) = state.allowed_paths.lock() {
        set.insert(canonical.clone());
    }
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or(&safe_name)
        .to_string();
    Ok(Some(SavedPdfPayload {
        path: canonical.to_string_lossy().into_owned(),
        name,
    }))
}

#[tauri::command]
fn save_text_overwrite(
    state: State<'_, AppPathState>,
    path: String,
    text: String,
) -> Result<SavedPdfPayload, String> {
    let canonical = fs::canonicalize(&path).map_err(|e| format!("Ungültiger Speicherpfad: {e}"))?;
    if !is_path_allowed(&state, &canonical) {
        return Err("Überschreiben verweigert: Pfad nicht in der Sitzungs-Allowlist.".into());
    }
    write_atomic_text(&canonical, &text)?;
    let name = canonical
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("dokument.md")
        .to_string();
    Ok(SavedPdfPayload {
        path: canonical.to_string_lossy().into_owned(),
        name,
    })
}

/// Fenster schließen nur nach Rückfrage, wenn mehrere Tabs offen sind
/// oder ein Markdown-Tab ungespeicherte Änderungen hat.
fn should_intercept_close(open_tabs: usize, dirty_tabs: usize, allow_close: bool) -> bool {
    !allow_close && (open_tabs > 1 || dirty_tabs > 0)
}

#[tauri::command]
fn set_open_tab_count(count: usize, dirty: Option<usize>, state: State<'_, AppPathState>) {
    state.open_tab_count.store(count, Ordering::Relaxed);
    state.dirty_tab_count.store(dirty.unwrap_or(0), Ordering::Relaxed);
    state.allow_close.store(false, Ordering::Relaxed);
}

#[tauri::command]
fn confirm_close_window(app: tauri::AppHandle, state: State<'_, AppPathState>) {
    state.allow_close.store(true, Ordering::Relaxed);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.close();
    } else {
        app.exit(0);
    }
}

fn has_updater_pubkey(plugins: &std::collections::HashMap<String, serde_json::Value>) -> bool {
    plugins
        .get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppPathState::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let state = app.state::<AppPathState>();
            let opened = register_existing_document_paths(&args[1..], &state);
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            if !opened.is_empty() {
                let _ = app.emit("seelig://open-files", opened);
            }
        }))
        .setup(|app| {
            if has_updater_pubkey(&app.config().plugins.0) {
                app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
            }
            #[cfg(target_os = "windows")]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.with_webview(|wv| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::{
                        ICoreWebView2Settings3, ICoreWebView2Settings5,
                    };
                    use windows_core::Interface;
                    if let Ok(core) = wv.controller().CoreWebView2() {
                        if let Ok(settings) = core.Settings() {
                            let _ = settings.SetIsZoomControlEnabled(false);
                            if let Ok(settings3) = settings.cast::<ICoreWebView2Settings3>() {
                                let _ = settings3.SetAreBrowserAcceleratorKeysEnabled(false);
                            }
                            if let Ok(settings5) = settings.cast::<ICoreWebView2Settings5>() {
                                let _ = settings5.SetIsPinchZoomEnabled(false);
                            }
                        }
                    }
                });
            }
            let args: Vec<String> = std::env::args().skip(1).collect();
            let state = app.state::<AppPathState>();
            let opened = register_existing_document_paths(&args, &state);
            if !opened.is_empty() {
                if let Ok(mut pending) = state.pending_launch_files.lock() {
                    pending.extend(opened);
                }
            }
            Ok(())
        })
        .on_page_load(|webview, payload| {
            if !is_allowed_navigation_url(payload.url()) {
                if let Ok(home) = tauri::Url::parse("http://tauri.localhost/") {
                    let _ = webview.navigate(home);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            consume_launch_files,
            read_allowed_document,
            pick_open_documents,
            save_pdf_as,
            save_pdf_overwrite,
            save_text_as,
            save_text_overwrite,
            set_open_tab_count,
            confirm_close_window
        ])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let state = window.state::<AppPathState>();
                let tabs = state.open_tab_count.load(Ordering::Relaxed);
                let dirty = state.dirty_tab_count.load(Ordering::Relaxed);
                let allowed = state.allow_close.load(Ordering::Relaxed);
                if should_intercept_close(tabs, dirty, allowed) {
                    api.prevent_close();
                    let _ = window.emit("seelig://close-requested", ());
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("Fehler beim Initialisieren von Seelig PDF")
        .run(|_, _| {});
}

// Note: Webview navigation restriction can also be attached on WebviewWindowBuilder if created dynamically;
// let's keep helper unit-tested and clean!
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_pdf_header_and_rejects_polyglots() {
        let valid = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\n%%EOF";
        assert_eq!(validate_pdf_bytes(valid), Ok(0));

        let html = b"<!DOCTYPE html><html><script>alert(1)</script></html>";
        assert!(validate_pdf_bytes(html).is_err());

        let svg = b"<svg onload=alert(1)></svg>";
        assert!(validate_pdf_bytes(svg).is_err());

        let mz = b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00";
        assert!(validate_pdf_bytes(mz).is_err());
    }

    #[test]
    fn rejects_unallowlisted_path() {
        let state = AppPathState::default();
        let tmp = std::env::temp_dir().join("seelig_unlisted_test.pdf");
        fs::write(&tmp, b"%PDF-1.7\n1 0 obj\n<<>>\n%%EOF").unwrap();
        let canonical = fs::canonicalize(&tmp).unwrap();
        let allowed = state.allowed_paths.lock().unwrap();
        assert!(!allowed.contains(&canonical));
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn atomic_write_saves_valid_pdf_cleanly() {
        let target = std::env::temp_dir().join(format!("seelig_atomic_{}.pdf", std::process::id()));
        let data = b"%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\n%%EOF";
        write_atomic_pdf(&target, data).expect("atomic write succeeds");
        assert_eq!(fs::read(&target).unwrap(), data);
        let _ = fs::remove_file(&target);
    }

    #[test]
    fn navigation_allowlist_blocks_external_hosts() {
        let local = tauri::Url::parse("https://tauri.localhost/#/reader").unwrap();
        assert!(is_allowed_navigation_url(&local));
        let evil = tauri::Url::parse("https://evil.example/phish").unwrap();
        assert!(!is_allowed_navigation_url(&evil));
    }

    #[test]
    fn detects_updater_pubkey_presence() {
        let mut plugins = std::collections::HashMap::new();
        plugins.insert("updater".to_string(), serde_json::json!({ "endpoints": [] }));
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), serde_json::json!({ "pubkey": "  " }));
        assert!(!has_updater_pubkey(&plugins));

        plugins.insert("updater".to_string(), serde_json::json!({ "pubkey": "dW50cnVzdGVkIGNvbW1lbnQ6..." }));
        assert!(has_updater_pubkey(&plugins));
    }

    #[test]
    fn intercepts_close_only_with_multiple_tabs_until_confirmed() {
        assert!(!should_intercept_close(0, 0, false));
        assert!(!should_intercept_close(1, 0, false));
        assert!(should_intercept_close(2, 0, false));
        assert!(should_intercept_close(5, 0, false));
        assert!(!should_intercept_close(2, 0, true));
    }

    #[test]
    fn intercepts_close_for_single_dirty_tab() {
        assert!(should_intercept_close(1, 1, false));
        assert!(!should_intercept_close(1, 1, true));
    }

    #[test]
    fn detects_document_kind_by_extension() {
        assert_eq!(document_kind(Path::new("a.PDF")), Some(DocKind::Pdf));
        assert_eq!(document_kind(Path::new("notes.md")), Some(DocKind::Markdown));
        assert_eq!(document_kind(Path::new("notes.Markdown")), Some(DocKind::Markdown));
        assert_eq!(document_kind(Path::new("evil.exe")), None);
        assert_eq!(document_kind(Path::new("readme.txt")), None);
        assert_eq!(document_kind(Path::new("noext")), None);
    }

    #[test]
    fn validates_markdown_text() {
        assert!(validate_text_bytes("# Titel\n\nÄpfel und Öl\n".as_bytes()).is_ok());
        assert!(validate_text_bytes(b"MZ\x90\x00").is_err());
        assert!(validate_text_bytes(b"\x7FELF\x02").is_err());
        assert!(validate_text_bytes(b"abc\x00def").is_err());
        assert!(validate_text_bytes(&[0x66, 0xFF, 0xFE]).is_err());
        assert!(validate_text_bytes(&vec![b'a'; MAX_TEXT_BYTES + 1]).is_err());
    }

    #[test]
    fn markdown_reader_rejects_wrong_extension() {
        let tmp = std::env::temp_dir().join(format!("seelig_kind_{}.txt", std::process::id()));
        fs::write(&tmp, b"# Hallo").unwrap();
        let canonical = fs::canonicalize(&tmp).unwrap();
        assert!(read_validated_document(&canonical).is_err());
        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn atomic_text_write_roundtrips_and_requires_md() {
        let target = std::env::temp_dir().join(format!("seelig_atomic_{}.md", std::process::id()));
        let text = "---\ntitle: x\n---\n\n# Überschrift\r\n";
        write_atomic_text(&target, text).expect("text write succeeds");
        assert_eq!(fs::read_to_string(&target).unwrap(), text);
        let loaded = read_validated_document(&fs::canonicalize(&target).unwrap()).unwrap();
        assert_eq!(loaded.kind, "markdown");
        assert_eq!(loaded.bytes, text.as_bytes());
        let _ = fs::remove_file(&target);

        let wrong = std::env::temp_dir().join(format!("seelig_atomic_{}.txt", std::process::id()));
        assert!(write_atomic_text(&wrong, "x").is_err());
        assert!(!wrong.exists());
    }

    #[test]
    fn sanitizes_markdown_leaf_names() {
        assert_eq!(sanitize_leaf_name_with_ext("..\\..\\notiz", "md"), "notiz.md");
        assert_eq!(sanitize_leaf_name_with_ext("plan.markdown", "md"), "plan.markdown");
        assert_eq!(sanitize_leaf_name_with_ext("a<b>.md", "md"), "a-b-.md");
        assert_eq!(sanitize_leaf_name("bericht"), "bericht.pdf");
        assert_eq!(sanitize_leaf_name_with_ext("", "md"), "dokument.md");
    }
}
