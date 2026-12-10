# Plan: Markdown-Add-on (WYSIWYG) für Seelig PDF

Stand: 10.12.2026 · Status: in Arbeit auf Branch `feat/markdown-tabs` · Ziel-Version 1.3.0

## Ziel

`.md`-Dateien gerendert öffnen und direkt bearbeiten: WYSIWYG wie Typora oder Notion, also ohne sichtbare `#`/`**`. Markdown-Tabs liegen neben PDF-Tabs im Reader, im Web und in der Desktop-App.

Die geplante All-in-One-Office-App läuft bewusst als eigenes Projekt (`Seelig-Office`, ruht). Warum sie getrennt bleibt, steht in [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md), Abschnitt 11. Der Dokumenttyp-Adapter aus diesem Plan ist dafür die Vorlage.

Branch `feat/markdown-tabs`. Vor Web-Code den Skill `modern-web-guidance` aufrufen.

### Phase 0: Spike Milkdown unter der echten CSP (Abbruchkriterium)
- `@milkdown/kit` (MIT, ProseMirror plus remark) **ohne** Crepe (wegen der Vue-UI) in einer Testseite über `scripts/preview-secure.mjs` testen. Dort gelten dieselbe CSP und dieselben Trusted Types wie in Produktion.
- Prüfen:
  - Tippen, Listen, Tabellen, Links, Code-Blöcke, Einfügen aus Word/Browser, Undo
  - Konsole ohne CSP- und Trusted-Types-Verstöße
  - Bundle-Größe
  - Lizenzcheck des Audits
- Bekannte Stelle: Beim HTML-Einfügen nutzt ProseMirror intern `innerHTML`, Trusted Types blockiert das. Lösung: eigenes `handlePaste`, das nur `text/plain` liest und als Markdown parst.
- Scheitert der Spike, schlage ich nach Rücksprache mit Samuel die CodeMirror-6-Live-Vorschau im Obsidian-Stil als Rückfall vor.

### Phase 1: Dokumenttyp-Adapter im Reader (reiner Umbau)
- `src/reader/tab-store.js`: Das Tab-Objekt (Z. 125–137) bekommt `kind: 'pdf' | 'markdown'`. Felder zu Seite und Zoom werden optional.
- Neu ist `src/documents/adapter.js` mit der Schnittstelle `{ kind, mount, activate, deactivate, save(tab,{asNew}), buildToolbar, dispose }`.
- Die PDF-Logik aus `src/reader/reader-view.js` zieht nach `src/documents/pdf/pdf-adapter.js` um. Das betrifft:
  - `ensurePdfDocForTab` (Z. 502)
  - die PDF-Teile von `activateCurrentTab` (Z. 694)
  - `closeReaderTab` (Z. 571)
  - `handleSave` (Z. 896)
- Abnahme: `npm test` und `npm run test:e2e` bleiben unverändert grün.

### Phase 2: `.md` öffnen und speichern
- **Web:**
  - Picker in `reader-view.js` (Z. 466–485) um `.md,.markdown,text/markdown` erweitern. PDF geht weiter an `validatePdfBytes`, MD an `validateTextBytes` (`src/security/file-guard.js:175`, schon vorhanden, 2 MB).
  - Die Reader-Dropzone erlaubt zusätzlich `kind 'text'`.
  - `sanitizeFilename` (`src/security/sanitize.js:12`) mit `forcedExt: 'md'` aufrufen.
  - Speichern über `showSaveFilePicker`, wo verfügbar, sonst über `triggerBlobDownload`.
- **Desktop (`src-tauri/src/lib.rs`):**
  - Die Allowlist von `is_pdf_extension` auf `{pdf, md, markdown}` verallgemeinern.
  - Neue Befehle `read_allowed_text`, `save_text_as` und `save_text_overwrite`. Sie prüfen auf UTF-8, maximal 2 MB und keine NUL-Bytes und schreiben atomar wie `write_atomic_pdf` (Z. 157).
  - Den Dialogfilter um Markdown ergänzen.
  - Weiterhin kein `fs:*`.
- In `src-tauri/tauri.conf.json` die `fileAssociations` um `md`/`markdown` ergänzen.
- In `src/platform/bridge.js` kommen `readTextFile` und `saveTextFile` dazu. Launch und Single-Instance (`main.js` Z. 640–657) leiten nach Endung weiter.
- Der Schließen-Schutz beachtet `dirty` bei Markdown-Tabs.

### Phase 3: Markdown-Adapter `src/documents/markdown/`
- `markdown-adapter.js`: Milkdown im Tab. `dirty` wird ab dem ersten Edit gesetzt, `Strg+S` speichert.
- `toolbar.js`: eigene Toolbar mit `el()` (`src/ui/dom.js`). Enthält H1–H3, Fett, Kursiv, Liste, nummerierte Liste, Checkliste, Zitat, Code, Link und Tabelle.
- `frontmatter.js`: YAML-Frontmatter wird vor dem Parsen abgetrennt und beim Speichern unverändert wieder vorangestellt. Das ist wichtig für Agent- und Memory-Dateien.
- `serialize.js`: Feste Ausgaberegeln (`-`, `*`, `**`) halten die Differenz klein. Geschrieben wird nur nach echtem Edit.
- Ein Umschalter „Quelltext“ zeigt die rohe Datei in einer `<textarea>`, für HTML-Blöcke und andere Sonderfälle.
- Externe Links öffnen über `opener` nach einer Nachfrage. `data:`-Bilder werden angezeigt, relative und entfernte Bilder in v1 als Platzhalter mit Alt-Text.
- Das Aussehen steht in `src/styles/markdown.css` und nutzt `tokens.css` und Lexend. Keine Inline-Styles, Oberfläche auf Deutsch.

### Phase 4: Tests, Doku, Release 1.3.0
- **Unit-Tests:**
  - Frontmatter
  - Round-Trip mit echten Repo-Dateien (`AGENTS.md`, `ACTIVE_STATE.md`, `CHANGELOG.md`): Öffnen ohne Edit ändert nichts.
  - Validierung von `.md`
- **E2E:**
  - öffnen, gerendert sehen, ändern, speichern, neu laden
  - keine CSP-Verstöße und keine externen Requests
  - PDF- und MD-Tab nebeneinander
- **Rust:** `cargo test` (falsche Endung, Pfad nicht in der Allowlist, ungültiges UTF-8, zu groß) und `cargo clippy`.
- **Doku:** `docs/ARCHITEKTUR.md`, `docs/ENTSCHEIDUNGEN.md` (Milkdown, Office getrennt), `CHANGELOG.md`, `THIRD_PARTY_NOTICES`. Version 1.3.0 nach `docs/RUNBOOK_RELEASE.md`.
- Kritische Dateien:
  - `src/reader/tab-store.js`
  - `src/reader/reader-view.js`
  - `src/main.js`
  - `src/security/file-guard.js`
  - `src/security/sanitize.js`
  - `src/platform/bridge.js`
  - `src-tauri/src/lib.rs`
  - `src-tauri/tauri.conf.json`
  - `scripts/security-audit.mjs` (nur prüfen, nicht lockern)
  - neu `src/documents/**`
