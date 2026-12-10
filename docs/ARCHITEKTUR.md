# Architektur — Seelig PDF

Stand: 10.12.2026 · Aufbau von Web-App und Desktop-Schale. Zeilenzahlen gemessen am Stand v1.2.1, Markdown-Teil ab v1.3.0.

## Überblick

```
Browser / Tauri-WebView
 ├─ src/main.js ........ Routing, Menü, globale Kürzel, Dialoge
 ├─ src/reader ......... Tabs, Viewport (pdf.js → <canvas>), Suche, Druckdialog
 ├─ src/documents ...... Dokumenttypen: kinds.js (PDF/Markdown erkennen, prüfen),
 │    └─ markdown/       Milkdown-Editor, Toolbar, Quelltext-Modus (eigener Lazy-Chunk)
 ├─ src/tools .......... 33 Werkzeuge (UI)
 ├─ src/engine ......... pdf.js-Rendering + pdf-lib-Operationen
 │    └─ src/workers/pdf.worker.js  (alle pdf-lib-Operationen, 60 s Timeout)
 ├─ src/security ....... File-Guard, Trusted Types, Limits, Sanitizer
 └─ src/platform ....... bridge.js → Tauri-Befehle (nur Desktop)
Tauri-Schale (nur Desktop)
 └─ src-tauri/src/lib.rs  Pfad-Allowlist, Datei-IO, Updater, Close-Guard
```

Es gibt kein Backend. Alles passiert im Browser-Prozess oder in der WebView.

## Frontend (`src/`, 12.079 Zeilen in 43 Dateien)

| Modul | Dateien | Zeilen | Aufgabe |
|---|---|---|---|
| `reader` | 7 | 3.086 | Tabs, Split-View, Suche, Themes, Rendering, Druckdialog |
| `styles` | 4 | 2.297 | Seelig-Designs-Designsystem (`tokens.css`, `app.css`, `reader.css`, `fonts.css`) |
| `tools` | 6 | 2.223 | Werkzeug-Implementierungen, `registry.js` |
| `ui` | 10 | 1.631 | Hub, Menüleiste, Dialoge, Dropzone, Einstellungen |
| `engine` | 8 | 1.545 | PDF-Verarbeitung (Render, Ops, Vergleich, Bilder) |
| `security` | 4 | 382 | `file-guard.js`, `trusted-types.js`, `limits.js`, `sanitize.js` |
| `platform` | 1 | 145 | `bridge.js` |
| `workers` | 1 | 110 | `pdf.worker.js` |
| (Wurzel) | 2 | 660 | `main.js`, `brand.js` |

Routen: `#/` (Hub), `#/reader`, `#/tool/<id>`.

## Reader und Druck

- Anzeige: pdf.js rendert Seiten auf `<canvas>`, darüber eine reine `textContent`-Textebene (Suche, Auswahl).
- **Druckdialog** (`src/reader/print-dialog.js`, Geometrie in `print-layout.js`): Maßstab (tatsächliche Größe, einpassen, verkleinern, frei 10–400 %), Zielpapier, Position (zentriert oder X/Y in mm), Drehung 0–360°, Direktdruck oder Vektor-Export.
  - **Direktdruck:** Seiten werden mit 150/300/600 DPI auf `<canvas>` gerendert und in `#print-stage` als `.print-sheet` mit benannten `@page`-Regeln (`src/styles/reader.css`) gelegt, dann `window.print()`.
  - **Vektor-Export:** `composePrintPdf` (`src/engine/ops/edit.js`, im Worker) bettet jede Seite per pdf-lib in ein Blatt im Zielformat ein. Verlustfrei.
  - Geometrie (`computePrintPlacement`, `computePdfLibDrawParams`) ist reines JS ohne DOM und wird von UI und Worker geteilt.
- Einstellungen und Lesepositionen liegen im `localStorage` (`seelig-pdf-reader-prefs`, `seelig-pdf-print-prefs`, `seelig-pdf-reading-positions`).

## Markdown-Tabs (ab v1.3.0)

- Jeder Tab hat ein `kind` (`pdf` oder `markdown`, `src/reader/tab-store.js`). Die Erkennung läuft über die Dateiendung (`src/documents/kinds.js`), Markdown wird mit `validateTextBytes` geprüft (UTF-8, höchstens 2 MB, keine NUL-Bytes, keine Programmdateien).
- `markdown-workspace.js` hält pro Tab einen Editor (der Rückgängig-Verlauf bleibt beim Tab-Wechsel erhalten) und lädt den Editor-Code erst beim ersten Markdown-Tab (`markdown-document-*.js`, rund 150 kB gzip).
- `milkdown-editor.js`: Milkdown 7 (ProseMirror + remark) mit `preserveSourceCtx`. Unveränderte Blöcke werden aus dem Originaltext übernommen, nur bearbeitete neu geschrieben (Stil `-`, `*`, `**`). `source-format.js` trennt BOM, Frontmatter und Zeilenenden vorher ab und setzt sie beim Speichern wieder davor.
- Einfügen und Ablegen: Milkdown/ProseMirror würde HTML über eine eigene Trusted-Types-Policy parsen (von der CSP blockiert). Deshalb fängt `handleDOMEvents.paste/drop` das ab: HTML geht durch `Document.parseHTML()` (Sanitizer API), sonst wird `text/plain` als Markdown geparst.
- Bilder: nur eingebettete `data:image/png|jpeg|gif|webp` werden angezeigt, alles andere als Platzhalter (keine externen Requests). Links öffnen nur mit `Strg+Klick` über `opener`.
- Speichern: `saveTextFile` in `bridge.js`. Web über File System Access (`showSaveFilePicker`, Datei-Handle bleibt am Tab) oder Download, Desktop über `save_text_as`/`save_text_overwrite`.
- Seitenbreite (ab v1.4.0): `page-width.js` speichert `markdownPageWidth` in den Reader-Einstellungen; der Workspace trägt `data-page-width`, `markdown.css` setzt daraus `--md-page-width` für Editor und Quelltext.
- Tabellen (ab v1.4.0): `table-editing.js` ergänzt Zeilen-/Spaltenbefehle, Enter/Tab-Verhalten, Verlassen der Tabelle per Pfeiltaste (`leaveTable`, legt bei Bedarf einen Absatz an) (`handleKeyDown` vor der Milkdown-Keymap) und ersetzt die Zellen-Schemas so, dass die Ausrichtung als Klasse `md-align-*` statt als Inline-Style gerendert wird.
- Kopieren (ab v1.4.0): `clipboard-text.js` ist ProseMirrors `clipboardTextSerializer` und schreibt als `text/plain` Markdown (Milkdown-Serializer) statt des sichtbaren Texts; `text/html` erzeugt ProseMirror wie bisher. Sonderfälle: Auswahl im Codeblock oder nur Inline-Code → reiner Code; Auswahl in einem Textblock → nur Zeichenformate; Zellauswahl → Tabelle (erste Zeile wird Kopfzeile). Das kopierte Markdown nutzt die feste Schreibweise (`-`, `*`, `**`), ist also inhaltlich, nicht zwingend zeichengleich zur Datei.
- Datei-Icons (ab v1.4.0): `scripts/generate-icons.mjs` erzeugt `src-tauri/icons/pdf-file.ico` und `md-file.ico`; `src-tauri/windows/installer-hooks.nsh` setzt sie nach `APP_ASSOCIATE` als `DefaultIcon`. Nur NSIS; MSI, macOS und Linux zeigen weiter das App-Icon.
- Bekannte Grenzen: Suche (`Strg+F`) und Druck gelten nur für PDF-Tabs; beim Einfügen von HTML mit Inline-Attributen meldet die CSP einzelne blockierte `style`/`on*`-Attribute (ausgeführt wird nichts); Safari kennt `Document.parseHTML()` nicht und fügt nur Klartext ein.

## Desktop-Schale (`src-tauri/`, 2 Rust-Dateien, 469 Zeilen)

- Tauri v2, Identifier `eu.seeligdesigns.pdf`, Fenster 1320×860 (min. 720×540), Ziele NSIS/MSI (Windows), AppImage/deb (Linux), DMG (macOS).
- `lib.rs`: Befehle `pick_open_documents`, `read_allowed_document` (PDF und Markdown), `save_pdf_as`, `save_pdf_overwrite`, `save_text_as`, `save_text_overwrite` (nur `.md`, UTF-8, höchstens 2 MB), `consume_launch_files`, `set_open_tab_count`, `confirm_close_window`. Dateizugriff nur über die Session-Allowlist (`AppPathState`), erlaubte Endungen `pdf`, `md`, `markdown`.
- Close-Guard: `CloseRequested` wird abgefangen, wenn mehr als ein Tab offen ist oder ein Markdown-Tab ungespeicherte Änderungen hat; das Frontend fragt nach (`seelig://close-requested`).
- Windows: `AreBrowserAcceleratorKeysEnabled` wird abgeschaltet, damit `Strg+P` & Co. in der App ankommen.
- Updater-Plugin wird nur registriert, wenn in der Konfiguration ein `pubkey` steht.
- Capabilities (`capabilities/default.json`): `core:default`, `opener:allow-open-url`, `updater:default`. Kein Dateisystem, keine Shell.

## Sicherheitsmodell

Ausführlich in [`../SECURITY.md`](../SECURITY.md). Kern:

- **Web:** CSP in `public/_headers` (`default-src 'none'`, Trusted Types `seelig-worker`, `frame-ancestors 'none'`), dazu HSTS, `X-Frame-Options: DENY`, `Permissions-Policy` ohne Berechtigungen.
- **Desktop:** gleiche CSP in `src-tauri/tauri.conf.json`, `withGlobalTauri: false`.
- **pdf.js gehärtet:** `isEvalSupported: false`, `enableScripting: false`, `useSystemFonts: false`.
- **Updater:** Ed25519-Signatur, öffentlicher Schlüssel kommt beim Release aus dem GitHub-Secret `TAURI_SIGNING_PUBLIC_KEY`, Updates nur mit Zustimmung. Endpoint: `releases/latest/download/latest.json`.
- Das Skript `scripts/security-audit.mjs` erzwingt diese Regeln (verbotene Muster, pdf.js-Flags, CSP, Capabilities, Lizenzen, `npm audit`).

## Abhängigkeiten

`pdfjs-dist 6.5.438`, `@cantoo/pdf-lib 2.11.1`, `@milkdown/kit 7.25.0` (ProseMirror, remark), `fflate 0.8.3`, `uqr 0.1.3`, `@fontsource/lexend 5.3.0`, Tauri-API/Opener/Updater. Build und Test: Vite 8.3.8, Vitest 5.1.1, Playwright 1.65.1, Tauri CLI 2.12.6. Lizenzen: [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md).

## Tests und CI

- Unit (Vitest): 49 Tests in `tests/unit/`, davon Markdown-Round-Trip mit echten Repo-Dateien und Tabellenbefehle (Stand v1.4.0, gemessen).
- E2E (Playwright, inklusive Red-Team): 11 Tests in `tests/e2e/`, davon `markdown.spec.js` (Stand v1.3.0).
- Rust: 12 Tests in `lib.rs`, Clippy mit `-D warnings` (Stand v1.3.0).
- **CI** (`.github/workflows/ci.yml`): Matrix Ubuntu 22.04, Windows, macOS. Je `npm run verify:all`, Cargo-Tests, Clippy; Linux baut AppImage/deb, macOS baut DMG ohne Signatur.
- **Release** (`.github/workflows/release.yml`): siehe [RUNBOOK_RELEASE.md](RUNBOOK_RELEASE.md).

## Web-Deployment

Vorgesehen ist Cloudflare Pages (Build `npm run build`, Ausgabe `dist`, Domain `pdf.seelig-designs.eu`, `public/CNAME`). Eine Konfigurationsdatei dafür liegt nicht im Repo (siehe [BEKANNTE_LUECKEN.md](BEKANNTE_LUECKEN.md)).
