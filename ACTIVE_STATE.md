# ACTIVE_STATE

**Last Updated:** 2026-12-04 01:10
**Active Agent:** Antigravity (Doku-Runde)
**Current Goal:** Doku vervollständigt (AGENTS.md, docs/, LICENSE). Produkt-Stand: v1.2.1 veröffentlicht (Windows, Linux, macOS).

## Next Steps
1. Doku-Änderungen prüfen und committen (liegen uncommittet im Arbeitsbaum, nichts gepusht).
2. Entscheiden: LICENSE (MIT) so übernehmen? Siehe `docs/BEKANNTE_LUECKEN.md`.
3. Web-Deployment reproduzierbar machen (Cloudflare Pages nur als Prosa in der README beschrieben, keine `wrangler`-Datei).

## Blockers / Gotchas
- macOS-Builds unsigniert, Windows ohne EV-Zertifikat (bewusst, Budget).
- Release-Filter mit `ConvertFrom-Json` nie für Löschbefehle nutzen (Löschvorfall 03.12.2026).
- Sessions vor dem 04.12. nennen noch den alten Pfad `OneDrive\_Projekte\Seelig-PDF`.
