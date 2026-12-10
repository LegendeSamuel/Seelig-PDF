# ACTIVE_STATE

**Last Updated:** 2026-12-10 16:15
**Active Agent:** Claude Code
**Current Goal:** Markdown-Add-on (WYSIWYG-Tabs neben PDF) auf Branch `feat/markdown-tabs` bauen, Ziel v1.3.0. Plan: `docs/PLAN_MARKDOWN.md`.

## Next Steps
1. Phase 0: Spike mit Milkdown unter der Produktions-CSP und Trusted Types. Scheitert er, Samuel fragen (Rückfall CodeMirror 6).
2. Phase 1: Reader auf Dokumenttyp-Adapter umbauen (`src/documents/`), PDF-Verhalten bleibt gleich.
3. Phase 2–4: `.md` öffnen und speichern (Web und Rust), Markdown-Adapter, Tests, Doku.

## Blockers / Gotchas
- Office-App ist bewusst ein eigenes Projekt (`C:\dev\projekte\Seelig-Office`, ruht), siehe `docs/ENTSCHEIDUNGEN.md` Abschnitt 11.
- Offen aus der Doku-Runde: LICENSE (MIT) bestätigen, Web-Deployment reproduzierbar machen (`docs/BEKANNTE_LUECKEN.md`).
- Release-Filter mit `ConvertFrom-Json` nie für Löschbefehle nutzen (Löschvorfall 03.12.2026).
