# ACTIVE_STATE

**Last Updated:** 2026-12-10 16:40
**Active Agent:** Claude Code
**Current Goal:** Markdown-Add-on v1.3.0 ist auf Branch `feat/markdown-tabs` fertig und geprüft (verify:all, cargo test/clippy grün), aber noch nicht committet. Plan: `docs/PLAN_MARKDOWN.md`.

## Next Steps
1. Samuel: `npx tauri dev` starten, eine echte `.md` per Doppelklick/Öffnen laden, bearbeiten, `Strg+S`, Diff prüfen (nur Desktop-Pfad ist noch nicht von Hand getestet).
2. Nach OK: committen, Branch pushen, PR gegen `master`; Release v1.3.0 nach `docs/RUNBOOK_RELEASE.md`.

## Blockers / Gotchas
- Milkdown erst im eingehängten DOM erzeugen (`container` an `createMarkdownDocument`), sonst hängt `Editor.create()`; Rückrufe während des Aufbaus ignorieren (`editor` noch null).
- Browser-Test im Pane: bei gleichem Hash lädt `navigate` nicht neu, Query (`?r=n`) anhängen, sonst läuft das alte Bundle.
- Bekannte Grenzen (in ARCHITEKTUR.md): Suche/Druck nur für PDF, ausgerichtete Tabellenspalten linksbündig, CSP-Meldungen beim Einfügen von HTML mit Inline-Attributen, Safari fügt nur Klartext ein.
- Office-App ist ein eigenes Projekt (`C:\dev\projekte\Seelig-Office`, ruht), siehe `docs/ENTSCHEIDUNGEN.md` Abschnitt 11.
- Release-Filter mit `ConvertFrom-Json` nie für Löschbefehle nutzen (Löschvorfall 03.12.2026).
