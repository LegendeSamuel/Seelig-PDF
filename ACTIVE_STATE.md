# ACTIVE_STATE

**Last Updated:** 2026-12-13 15:22
**Active Agent:** Antigravity
**Current Goal:** Release v1.5.0 wird erstellt: vollständige Tastaturkürzel-Suite, `Strg + Mausrad` / Pinch-Zoom, Panning, Markdown-Suche und Einstellungsseite „Tastaturkürzel“.

## Next Steps
1. Release-Workflow `v1.5.0` prüfen und Draft veröffentlichen.
2. Nach Veröffentlichung mit dem Desktop-Installer prüfen, ob `.md`-Icon (NSIS) und Auto-Updater von v1.4.0 sauber arbeiten.

## Blockers / Gotchas
- Milkdown erst im eingehängten DOM erzeugen (`container` an `createMarkdownDocument`), sonst hängt `Editor.create()`; Rückrufe während des Aufbaus ignorieren (`editor` noch null).
- Browser-Test im Pane: bei gleichem Hash lädt `navigate` nicht neu, Query (`?r=n`) anhängen; Reader erst über `#/reader` öffnen, dann `#reader-open-input` befüllen.
- Tabellen-Ausrichtung nie als Inline-Style rendern (CSP): `table-editing.js` ersetzt die Zellen-Schemas (`md-align-*`).
- Datei-Icons nur im NSIS-Installer; MSI, macOS und Linux zeigen das App-Icon.
- Release-Filter mit `ConvertFrom-Json` nie für Löschbefehle nutzen (Löschvorfall 03.12.2026).
