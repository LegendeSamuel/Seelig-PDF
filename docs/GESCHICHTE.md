# Geschichte von Seelig PDF

Stand: 04.12.2026 · Warum es das Projekt gibt, wann was passiert ist, wer beteiligt war.

## Ursprung

Auslöser war der Adobe PDF Reader: zu langsam, voll mit Eigenwerbung und Pop-ups, und alles läuft über fremde Server. Zuerst nutzte Samuel PDF24. Dort sah er, dass ein PDF-Tool ein eigenes Banner tragen darf. Daraus folgte: **selbst bauen** — ein Tool, das funktioniert, vollständig lokal läuft und das eigene Branding (Seelig Designs) trägt.

Aus dieser Haltung stammt das heutige Profil: zero-backend, keine Uploads, keine Cookies, kein Tracking, Reader plus 33 Werkzeuge, white-label-fähig. (Quelle: Samuels Schilderung vom 03.12.2026, gesichert im Brain.)

## Wo das Projekt gestartet wurde

In einer **Antigravity**-Session, nicht bei Claude. Beleg aus dem Brain (`agentmemory`): Session `85e2cc7a-3e06-47ad-bc04-a1f55bdbd07e` schreibt am **24.11.2026** die erste README (`write_file`) und plant am 25.11. mit `exit_plan_mode`. Beides sind Antigravity-Werkzeuge. Die erste README beschrieb eine reine Browser-Werkzeugsammlung mit 33 Werkzeugen und einer automatisierten Sicherheits- und Red-Team-Suite. Die Desktop-App kam am 25.11. dazu.

Einschränkung: Das Brain wird von mehreren Tools gemeinsam genutzt. Den allerersten Prompt der Gründungssession habe ich nicht gesehen.

## Zeitleiste

| Datum | Meilenstein |
|---|---|
| 24.11.2026 | Erste README-Fassung (Web, 33 Werkzeuge). Entwicklung davor ist **nicht** in Git |
| 25.11.2026 | Erster Commit `Release v1.0.0`, v1.0.0 veröffentlicht (Windows) |
| 25.11.2026 | v1.0.1: Desktop-Menüleiste, Vollansicht, Updater-Fixes, CodeQL-Härtung |
| 02.12.2026 | v1.1.0: Druck- und Seitenlayout-Dialog, echter Maßstab, X/Y-Position, Vektor-Export |
| 03.12.2026 | v1.2.0: Einstellungsdialog, Multi-Tab-Close-Guard, freie Rotation/Transform, WebView2-Kürzel-Fix |
| 03.12.2026 | PR #1 (Copilot): Linux- und macOS-Releases (unsigniert), `.icns`, CI auf drei Betriebssystemen |
| 04.12.2026 | v1.2.1: erstes Release mit diesem Merge, Release-Notes aus `CHANGELOG.md`, Actions auf Node 24 |

Git: 11 Commits, 5 Tags (`v1.0.0` bis `v1.2.1`), Stand 04.12.2026.

## Beteiligte Werkzeuge

- **Antigravity:** Gründung und v1.0.x bis v1.2.0 (inklusive Druckdialog, Einstellungen, Close-Guard, Kürzel-Fix).
- **Copilot:** PR #1 (Linux/macOS) über die Kommandozentrale.
- **Weitere Session am 03./04.12.2026** für Merge und Release v1.2.1 (das Tool ist im Brain nicht eindeutig ausgewiesen).

## Pfad-Wechsel

Bis etwa 03.12.2026 lag das Projekt unter `C:\Users\flapp\OneDrive\_Projekte\Seelig-PDF`, jetzt unter `C:\dev\projekte\Seelig-PDF`. Ältere Brain-Einträge zeigen auf den alten Pfad.
