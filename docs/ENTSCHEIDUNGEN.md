# Entscheidungen — Seelig PDF

Stand: 04.12.2026 · Warum etwas so gelöst ist. Format: Kontext · Entscheidung · Folgen. Entscheidungen, deren Begründung nur aus dem Code abgeleitet ist, sind als **abgeleitet** markiert und warten auf Samuels Bestätigung.

## 1. Zero-Backend als Prinzip

- **Kontext:** Adobe Reader ist langsam, werbelastig und geht über fremde Server; PDF24 zeigte, dass fremde Tools Eigenwerbung tragen (siehe [GESCHICHTE.md](GESCHICHTE.md)).
- **Entscheidung:** Alles läuft clientseitig. Keine Uploads, Cookies, Telemetrie oder eigene API.
- **Folgen:** Keine serverseitige Angriffsfläche. Funktionen, die einen Server bräuchten, fehlen bewusst: Webseite zu PDF (CORS/SSRF), alte Office-Formate (`.doc`, `.xls`, `.ppt`). Siehe `SECURITY.md` Abschnitt 4.

## 2. 33 Werkzeuge als Scope

- **Kontext:** Reader plus alles, was man sonst bei Online-Tools sucht.
- **Entscheidung:** 33 Werkzeuge in vier Gruppen (Organisieren 9, Bearbeiten 10, Konvertieren 7, Sicherheit und Optimieren 7), alle im Browser-Worker.
- **Folgen:** Liste in `README.md`. Neue Werkzeuge nur, wenn sie ohne Server gehen.

## 3. Tauri v2 für die Desktop-App (abgeleitet)

- **Kontext:** Die Web-App soll auch als Windows-App mit Dateizuordnung laufen.
- **Entscheidung:** Tauri v2 (Rust + System-WebView).
- **Folgen (aus dem Repo ablesbar):** Windows-Binary etwa 12 MB; Dateizugriff läuft über eine kleine, prüfbare Rust-Allowlist statt über eine breite Node-Schnittstelle. Der Vergleich mit Electron ist im Repo nicht dokumentiert — die ursprüngliche Abwägung bitte nachtragen.

## 4. Minimale Tauri-Capabilities und Pfad-Allowlist

- **Entscheidung:** Nur `core:default`, `opener:allow-open-url`, `updater:default`. Das Frontend bekommt nur Pfade, die der Nutzer über einen Dialog gewählt hat oder die per Dateizuordnung ankamen (`AppPathState`).
- **Folgen:** Kein freier Dateisystemzugriff. `scripts/security-audit.mjs` schlägt bei `fs:allow-*` oder `shell:allow-*` fehl.

## 5. Strikte CSP, Trusted Types, kein innerHTML

- **Entscheidung:** CSP mit `default-src 'none'`, Trusted Types (`seelig-worker`), DOM nur per `createElement`/`textContent`.
- **Folgen:** Dynamische Maße (Druckvorschau, Druckseiten) setzt man per CSSOM, nie als Inline-`style`-Attribut im HTML. `@page`-Regeln müssen statisch im CSS stehen (`reader.css`). Formulare brauchen `preventDefault()` wegen `form-action 'none'`.

## 6. Consent-First-Updater

- **Entscheidung:** Der Updater lädt nichts ohne Nutzeraktion. Signatur Ed25519, Schlüssel aus GitHub-Secret.
- **Folgen:** Ohne `pubkey` darf das Updater-Plugin nicht starten (sonst Absturz beim Start) — `lib.rs` registriert es deshalb nur mit Key. Linux und macOS aktualisiert man manuell über Releases.

## 7. macOS unsigniert, Windows ohne EV-Zertifikat

- **Kontext:** Apple Developer Program und EV-Zertifikat liegen außerhalb des Budgets (so in der README begründet).
- **Entscheidung:** DMG ohne Signatur/Notarisierung (`--no-sign`), Windows-Installer ohne EV-Zertifikat.
- **Folgen:** Gatekeeper- und SmartScreen-Warnungen. Gegenmittel: `SHA256SUMS.txt` pro Release, nachvollziehbarer Build in GitHub Actions, README-Hinweise.

## 8. Druck: Direktdruck per Canvas plus Vektor-Export

- **Kontext:** Adobe Reader bot volle Kontrolle über Maßstab und Position (A5-Label in Originalgröße mittig auf A4). Der Browser-Druckdialog allein kann das nicht zuverlässig.
- **Entscheidung:** Eigener Dialog. Der Direktdruck legt Canvas-Seiten millimetergenau in benannte `@page`-Blätter. Zusätzlich gibt es einen verlustfreien Vektor-Export (pdf-lib) für druckfertige PDFs.
- **Folgen:** Im System-Druckdialog „100 % / Ränder keine“ lassen. Blatt-Höhe 0,4 mm kleiner als das Format, sonst Leerseite. Maximal 100 Seiten im Direktdruck (`MAX_DIRECT_PRINT_PAGES`).

## 9. WebView2-Browserkürzel abschalten

- **Kontext:** Unter Windows blieben `Strg+P`, `Strg+F`, `F11` wirkungslos, weil WebView2 sie vorher abfängt.
- **Entscheidung:** `SetAreBrowserAcceleratorKeysEnabled(false)` in `lib.rs` (nur Windows) und alle App-Kürzel in einem Capture-Listener in `src/main.js`.
- **Folgen:** Kürzel gelten auch auf Hub und Werkzeug-Seiten, ruhen aber, solange ein modaler `<dialog>` offen ist.

## 10. GitHub Actions auf Node 24

- **Entscheidung:** `checkout@v5`, `setup-node@v5`, `upload-artifact@v6`, `download-artifact@v7`.
- **Folgen:** `download-artifact@v6` wirkt wie Node 24, läuft aber noch auf Node 20 — nicht zurückdrehen.

## 11. Markdown in Seelig PDF, Office-App als eigenes Projekt

- **Kontext (10.12.2026):** Samuel möchte `.md`-Dateien gerendert öffnen und bearbeiten. Die größere Idee ist eine All-in-One-Office-App mit Text, Tabelle und Präsentation in Tabs.
- **Entscheidung:** Markdown wird als zweiter Dokumenttyp im Reader eingebaut (WYSIWYG mit Milkdown, Plan in [PLAN_MARKDOWN.md](PLAN_MARKDOWN.md)). Die Office-App wird ein eigenes Repo (`LegendeSamuel/Seelig-Office`, ruht bis zur Wiedervorlage).
- **Folgen:** Tabellen- und Präsentations-Engines (mehrere MB, ungeprüftes CSP-Verhalten) kommen nicht in Seelig PDF. Der Dokumenttyp-Adapter (`src/documents/`) ist so gebaut, dass die Office-App PDF- und Markdown-Modul später übernehmen kann.
- **Umsetzung (v1.3.0):** Die PDF-Logik wurde *nicht* in einen eigenen Adapter verschoben (Regressionsrisiko im Reader); jeder Tab trägt stattdessen `kind`, Markdown läuft komplett in `src/documents/markdown/`. Links öffnen per `Strg+Klick` ohne zusätzliche Rückfrage, weil nur `https`, `http` und `mailto` durchgelassen werden. Für eingefügtes HTML gibt es keine neue Trusted-Types-Policy; es läuft durch `Document.parseHTML()` (Sanitizer API).
