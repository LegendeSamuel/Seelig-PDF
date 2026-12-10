# ACTIVE_STATE

**Last Updated:** 2026-12-10 21:00
**Active Agent:** Claude Code
**Current Goal:** Release v1.4.0: Seitenbreite im Markdown-Viewer, bessere Tabellenbearbeitung (inkl. Verlassen per Pfeiltaste), Kopieren als Markdown + HTML, eigenes MD-Datei-Icon (NSIS). Branch `feat/md-width-tables` → PR → Tag `v1.4.0`.

## Next Steps
1. Nach grüner CI: PR mergen, `v1.4.0` taggen und pushen, Draft-Release prüfen und veröffentlichen (`docs/RUNBOOK_RELEASE.md`).
2. Samuel: Installer v1.4.0 installieren und prüfen, ob `.md`-Dateien im Explorer das blaue MD-Icon zeigen (Installer-Hook bisher nur im Build geprüft).

## Blockers / Gotchas
- Milkdown erst im eingehängten DOM erzeugen (`container` an `createMarkdownDocument`), sonst hängt `Editor.create()`; Rückrufe während des Aufbaus ignorieren (`editor` noch null).
- Browser-Test im Pane: bei gleichem Hash lädt `navigate` nicht neu, Query (`?r=n`) anhängen; Reader erst über `#/reader` öffnen, dann `#reader-open-input` befüllen.
- Tabellen-Ausrichtung nie als Inline-Style rendern (CSP): `table-editing.js` ersetzt die Zellen-Schemas (`md-align-*`).
- Datei-Icons nur im NSIS-Installer; MSI, macOS und Linux zeigen das App-Icon.
- Office-App ist ein eigenes Projekt (`C:\dev\projekte\Seelig-Office`, ruht), siehe `docs/ENTSCHEIDUNGEN.md` Abschnitt 11.
- Release-Filter mit `ConvertFrom-Json` nie für Löschbefehle nutzen (Löschvorfall 03.12.2026).
