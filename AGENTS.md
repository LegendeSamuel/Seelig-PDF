# AGENTS.md — Seelig PDF

Stand: 04.12.2026 · Einstieg für KI-Agenten und neue Mitwirkende. Details stehen in [`docs/`](docs/INDEX.md).

## Was das Projekt ist

PDF-Reader plus 33 PDF-Werkzeuge, **100 % clientseitig** (kein Backend, keine Uploads, keine Cookies, kein Tracking). Läuft als Web-App (`pdf.seelig-designs.eu`) und als Desktop-App (Tauri v2: Windows, Linux, macOS). Gebaut von Samuel Seelig im Seelig-Designs-Design, white-label-fähig über `brand/brand.config.json`. Warum es das Projekt gibt: [`docs/GESCHICHTE.md`](docs/GESCHICHTE.md).

- Repo: `github.com/LegendeSamuel/Seelig-PDF`, Branch `master`
- Lokaler Pfad: `C:\dev\projekte\Seelig-PDF` (früher `OneDrive\_Projekte\Seelig-PDF`; ältere Brain-Einträge nennen noch den alten Pfad)
- Aktuelle Version: siehe `package.json` (Version steht zusätzlich in `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/tauri.conf.json`)
- Laufender Stand und nächste Schritte: [`ACTIVE_STATE.md`](ACTIVE_STATE.md)

## Befehle

```bash
npm ci
npm run dev             # Web-App lokal
npm test                # Vitest (Unit)
npm run build           # Production-Build nach dist/ (mit CSP-Meta)
npm run audit:security  # npm audit, Lizenzen, SAST, Tauri-Capabilities/CSP
npm run test:e2e        # Playwright (gegen dist/ über scripts/preview-secure.mjs)
npm run verify:all      # test + build + audit + e2e — vor jedem Push/Release
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npx tauri dev           # Desktop im Dev-Modus
```

Unter Windows `npm`-Befehle im Repo-Ordner ausführen (nicht `npm --prefix`, sonst findet Vitest seine Konfiguration nicht).

## Aufbau in Kürze

| Pfad | Aufgabe |
|---|---|
| `src/main.js` | Routing (`#/`, `#/reader`, `#/tool/<id>`), Menü, globale Tastenkürzel, Dialoge |
| `src/reader/` | Tabs, Viewport, Suche, Textebene, **Druckdialog** (`print-dialog.js`, `print-layout.js`) |
| `src/tools/` | 33 Werkzeuge (`registry.js` listet sie) |
| `src/engine/` | PDF-Verarbeitung (`pdf-render.js` für pdf.js, `ops/*` für pdf-lib im Worker) |
| `src/workers/pdf.worker.js` | Hintergrund-Worker, alle pdf-lib-Operationen |
| `src/security/` | File-Guard, Trusted Types, Limits, Sanitizer |
| `src/platform/bridge.js` | Web-/Desktop-Erkennung, Tauri-Aufrufe |
| `src/ui/` | Dialoge, Menüleiste, Dropzone, Einstellungen |
| `src-tauri/src/lib.rs` | Rust: Pfad-Allowlist, Datei-IO, Updater-Start, Close-Guard, WebView2-Fix |
| `public/_headers` | CSP und Security-Header der Web-App |

Mehr: [`docs/ARCHITEKTUR.md`](docs/ARCHITEKTUR.md).

## Regeln (nicht verhandelbar, vom Audit erzwungen)

1. **Keine** `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `javascript:`-URLs, Inline-`on*`-Handler. DOM nur über `createElement` / `textContent` (Helfer `el()` in `src/ui/dom.js`).
2. **Strikte CSP** (`style-src 'self'`, kein Inline-`<style>`/`style=""`-Attribut im HTML, `form-action 'none'`, Trusted Types `seelig-worker`). Dynamische Maße setzt man per CSSOM (`node.style…`). `<form>`-Submit immer mit `preventDefault()`.
3. **Keine externen Requests** nach dem Laden (E2E prüft das), keine CDN-Fonts. Schrift ist selbst gehostetes Lexend (OFL). **Kein Sofia Pro** im Repo.
4. **Tauri-Capabilities minimal** halten (`core:default`, `opener:allow-open-url`, `updater:default`). Kein `fs:*`, kein `shell:*`. Dateizugriff nur über die Rust-Allowlist.
5. **pdf.js gehärtet** lassen: `isEvalSupported: false`, `enableScripting: false`, `useSystemFonts: false` (das Audit prüft es).
6. Web-Frontend: Skill `modern-web-guidance` zuerst (native `<dialog>`, `<fieldset>`, `<input type="range">` usw.).
7. Texte der Oberfläche auf Deutsch.

## Release

Ablauf und Fallstricke: [`docs/RUNBOOK_RELEASE.md`](docs/RUNBOOK_RELEASE.md). Kurz: Version überall anheben, `CHANGELOG.md` um `## vX.Y.Z` ergänzen (daraus entstehen die Release-Notes), `verify:all` + Cargo-Checks, Tag `vX.Y.Z` pushen, Draft prüfen, veröffentlichen.

## Bekannte Fallen

- **WebView2 schluckt Tastenkürzel** (`Strg+P`, `F11` …), wenn `AreBrowserAcceleratorKeysEnabled` an ist. `lib.rs` schaltet es unter Windows ab; die Kürzel hängen im Capture-Listener in `src/main.js`.
- **Updater-Plugin braucht `pubkey`.** Ohne Key in der Konfiguration stürzt die App beim Start ab. `lib.rs` registriert das Plugin deshalb nur, wenn ein Key da ist. Lokale Builds mit Key: [`docs/RUNBOOK_RELEASE.md`](docs/RUNBOOK_RELEASE.md).
- **GitHub Actions müssen auf Node 24 laufen** (`checkout@v5`, `setup-node@v5`, `upload-artifact@v6`, `download-artifact@v7`; `download-artifact@v6` läuft noch auf Node 20).
- **Windows PowerShell 5.1:** `ConvertFrom-Json` liefert ein Array als *ein* Objekt. Release-Filter damit nie für Löschbefehle benutzen (ein Löschvorfall am 03.12.2026, siehe Runbook).
- Browser-Druck: `.print-sheet` ist 0,4 mm niedriger als das Blatt, sonst entsteht eine Leerseite (`src/styles/reader.css`).

## Doku pflegen

Nur an Meilensteinen (Skill `project-docs`). Neue Doku nach `docs/` und in `docs/INDEX.md` eintragen. Keine Secrets, Tokens oder Hashes in Doku-Dateien.
