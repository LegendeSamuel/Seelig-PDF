import { triggerBlobDownload } from '../ui/result-panel.js';
import { sanitizeFilename } from '../security/sanitize.js';

export function isDesktopApp() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function getDesktopAppVersion() {
  if (!isDesktopApp()) return 'Web';
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

function toLoadedDocument(item) {
  return {
    name: item.name,
    filePath: item.path,
    kind: item.kind === 'markdown' ? 'markdown' : 'pdf',
    bytes: new Uint8Array(item.bytes)
  };
}

/** Nativer Öffnen-Dialog der Desktop-App für PDF- und Markdown-Dateien. */
export async function openDocumentsFromDesktopDialog() {
  if (!isDesktopApp()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  const results = await invoke('pick_open_documents');
  return (results || []).map(toLoadedDocument);
}

async function readAllowedDocuments(paths) {
  const { invoke } = await import('@tauri-apps/api/core');
  const loaded = [];
  for (const p of paths || []) {
    try {
      loaded.push(toLoadedDocument(await invoke('read_allowed_document', { path: p })));
    } catch {
      // Nicht lesbare oder nicht erlaubte Pfade überspringen
    }
  }
  return loaded;
}

export async function consumeLaunchFiles() {
  if (!isDesktopApp()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  const paths = await invoke('consume_launch_files');
  return readAllowedDocuments(paths);
}

export async function subscribeExternalFileOpen(onFiles) {
  if (!isDesktopApp()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen('seelig://open-files', async (event) => {
    const paths = Array.isArray(event.payload) ? event.payload : [];
    const loaded = await readAllowedDocuments(paths);
    if (loaded.length > 0) onFiles(loaded);
  });
  return unlisten;
}

export async function savePdfFile({ bytes, defaultName = 'dokument.pdf', existingPath = null, forceSaveAs = false }) {
  const safeName = sanitizeFilename(defaultName, '.pdf');
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);

  if (!isDesktopApp()) {
    triggerBlobDownload(data, safeName, 'application/pdf');
    return { saved: true, path: null, name: safeName };
  }

  const { invoke } = await import('@tauri-apps/api/core');
  if (existingPath && !forceSaveAs) {
    const res = await invoke('save_pdf_overwrite', {
      path: existingPath,
      bytes: Array.from(data)
    });
    return { saved: true, path: res.path, name: res.name };
  }

  const res = await invoke('save_pdf_as', {
    defaultName: safeName,
    bytes: Array.from(data)
  });
  if (!res) return { saved: false, path: existingPath, name: safeName };
  return { saved: true, path: res.path, name: res.name };
}

const MARKDOWN_PICKER_TYPES = [{ description: 'Markdown-Dokument', accept: { 'text/markdown': ['.md', '.markdown'] } }];

async function writeToFileHandle(handle, text) {
  const writable = await handle.createWritable();
  await writable.write(new Blob([text], { type: 'text/markdown' }));
  await writable.close();
}

/**
 * Speichert eine Markdown-Datei.
 * Desktop: über die Rust-Allowlist (Überschreiben nur für Pfade aus Öffnen/Speichern-Dialog).
 * Web: File System Access API, wo vorhanden (Chromium), sonst Download.
 *
 * @param {{ text: string, defaultName?: string, existingPath?: string | null, fileHandle?: FileSystemFileHandle | null, forceSaveAs?: boolean }} input
 * @returns {Promise<{ saved: boolean, path: string | null, name: string, fileHandle?: FileSystemFileHandle | null }>}
 */
export async function saveTextFile({ text, defaultName = 'dokument.md', existingPath = null, fileHandle = null, forceSaveAs = false }) {
  const safeName = sanitizeFilename(defaultName, '.md');
  const content = String(text ?? '');

  if (isDesktopApp()) {
    const { invoke } = await import('@tauri-apps/api/core');
    if (existingPath && !forceSaveAs) {
      const res = await invoke('save_text_overwrite', { path: existingPath, text: content });
      return { saved: true, path: res.path, name: res.name };
    }
    const res = await invoke('save_text_as', { defaultName: safeName, text: content });
    if (!res) return { saved: false, path: existingPath, name: safeName };
    return { saved: true, path: res.path, name: res.name };
  }

  if (fileHandle && !forceSaveAs) {
    await writeToFileHandle(fileHandle, content);
    return { saved: true, path: null, name: fileHandle.name, fileHandle };
  }
  if (typeof window.showSaveFilePicker === 'function') {
    let handle;
    try {
      handle = await window.showSaveFilePicker({ suggestedName: safeName, types: MARKDOWN_PICKER_TYPES });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return { saved: false, path: null, name: safeName };
      throw err;
    }
    await writeToFileHandle(handle, content);
    return { saved: true, path: null, name: handle.name, fileHandle: handle };
  }
  triggerBlobDownload(new TextEncoder().encode(content), safeName, 'text/markdown');
  return { saved: true, path: null, name: safeName };
}

export async function openExternalUrl(url) {
  if (!isDesktopApp()) {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  await openUrl(url);
}

export async function checkForAppUpdate() {
  if (!isDesktopApp()) {
    return { supported: false, available: false, reason: 'Nur in der Desktop-App verfügbar.' };
  }
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) {
    return { supported: true, available: false };
  }
  return {
    supported: true,
    available: true,
    version: update.version,
    currentVersion: update.currentVersion,
    date: update.date || '',
    body: update.body || '',
    rawUpdate: update
  };
}

export async function installAppUpdate(rawUpdate, onProgress = () => {}) {
  if (!isDesktopApp() || !rawUpdate) return;
  let downloaded = 0;
  let total = 0;
  await rawUpdate.downloadAndInstall((event) => {
    if (event.event === 'Started') {
      total = event.data?.contentLength || 0;
      onProgress(0, 'Download gestartet …');
    } else if (event.event === 'Progress') {
      downloaded += event.data?.chunkLength || 0;
      const frac = total > 0 ? Math.min(1, downloaded / total) : null;
      onProgress(frac, 'Update wird geladen …');
    } else if (event.event === 'Finished') {
      onProgress(1, 'Signatur geprüft, wird installiert …');
    }
  });
}

export async function syncOpenTabCount(count, dirtyCount = 0) {
  if (!isDesktopApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('set_open_tab_count', {
    count: Math.max(0, Math.trunc(Number(count) || 0)),
    dirty: Math.max(0, Math.trunc(Number(dirtyCount) || 0))
  }).catch(() => {});
}

export async function confirmCloseDesktopWindow() {
  if (!isDesktopApp()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  await invoke('confirm_close_window');
}

export async function subscribeCloseRequested(onCloseRequested) {
  if (!isDesktopApp()) return () => {};
  const { listen } = await import('@tauri-apps/api/event');
  return await listen('seelig://close-requested', () => {
    onCloseRequested();
  });
}
