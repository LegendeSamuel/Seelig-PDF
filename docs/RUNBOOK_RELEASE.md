# Runbook: Release

Stand: 04.12.2026 · Version anheben, prüfen, veröffentlichen, lokal testen. Alle Befehle stammen aus den Workflows und aus den Releases v1.1.0 bis v1.2.1.

## 1. Version anheben

Überall dieselbe Version (`X.Y.Z`):

- `package.json`
- `package-lock.json` (oben und unter `packages[""]`)
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock` (nach `cargo check --manifest-path src-tauri/Cargo.toml` aktuell)
- `src-tauri/tauri.conf.json`

In `CHANGELOG.md` oben einen Abschnitt `## vX.Y.Z` mit Stichpunkten ergänzen. Der Release-Workflow zieht daraus die Release-Notes (Muster `## vX.Y.Z`). Fehlt der Abschnitt, steht dort nur ein Platzhalter.

## 2. Prüfen (im Repo-Ordner)

```powershell
npm run verify:all
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
git status --short
```

`git status` soll nur erwartete Dateien zeigen.

## 3. Committen, taggen, pushen

```powershell
git add <Dateien>
git commit -m "feat: vX.Y.Z <Kurzbeschreibung>"
git tag -a vX.Y.Z -m "Seelig PDF vX.Y.Z"
git push origin master
git push origin vX.Y.Z
```

Der Tag `v*` startet `.github/workflows/release.yml`. Alternativ manuell mit Tag-Eingabe (`workflow_dispatch`).

## 4. Was der Workflow tut

Jobs: Windows (NSIS und MSI, mit Updater-Signatur), Linux (AppImage, deb), macOS (DMG für arm64 und x64, `--no-sign`). Der Job `publish-release` sammelt alles, erzeugt `latest.json` (nur wenn Windows signiert wurde) und `SHA256SUMS.txt`, liest die Notes aus `CHANGELOG.md` und legt ein **Draft-Release** an. Dauer: etwa 10 Minuten.

Nötige GitHub-Secrets: `TAURI_SIGNING_PUBLIC_KEY`, `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Werte nie in Dateien oder Chats ablegen.

## 5. Draft prüfen und veröffentlichen

```powershell
gh run list --workflow release.yml --limit 5
gh release view vX.Y.Z --json isDraft,assets,url
gh release edit vX.Y.Z --draft=false --latest
```

Erwartete Assets: `latest.json`, `Seelig.PDF_X.Y.Z_x64-setup.exe` (+ `.sig`), `Seelig.PDF_X.Y.Z_x64_en-US.msi` (+ `.sig`), Linux-Pakete, zwei macOS-DMGs, `SHA256SUMS.txt`.

## 6. Lokal testen (Windows, ohne Installer)

Der lokale Build braucht den **öffentlichen** Updater-Schlüssel, sonst startet die App nicht (siehe [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md) Punkt 6):

```powershell
$pub = (Get-Content "$env:USERPROFILE\.tauri\seelig-pdf.key.pub" -Raw).Trim()
$cfg = Join-Path $env:TEMP "seelig-local-updater.json"
@{ plugins = @{ updater = @{ pubkey = $pub } } } | ConvertTo-Json -Depth 4 | Set-Content $cfg -Encoding utf8
npx tauri build --no-bundle --config $cfg
Remove-Item $cfg
```

Das Ergebnis liegt im Cargo-Zielordner (`target-dir` steht in `src-tauri/.cargo/config.toml`, die Datei ist git-ignoriert). Vor dem Austausch der installierten EXE die laufende App beenden.

## 7. Fallstricke

- **Release nie mit einer Schleife über `ConvertFrom-Json` filtern und löschen.** In Windows PowerShell 5.1 liefert `ConvertFrom-Json` ein Array als *ein* Objekt, der Filter trifft dann alle Einträge. Am 03.12.2026 gingen so Releases verloren; v1.0.0, v1.0.1 und v1.1.0 wurden danach aus ihren Tags neu gebaut (gleicher Quellcode, neue Signatur und Prüfsummen). Löschen immer einzeln, mit festem Tag.
- **Node 24:** Action-Versionen nicht zurückdrehen (siehe [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md) Punkt 10).
- **Leerzeichen in Dateinamen:** Der Workflow ersetzt sie durch Punkte, damit die URLs in `latest.json` stimmen.
- **Private Schlüsseldatei** (`~/.tauri/seelig-pdf.key`) nie lesen, committen oder kopieren.
