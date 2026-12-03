# Changelog

## v1.2.1
- Desktop-Releases jetzt auch für **Linux** (AppImage und `.deb`) und **macOS** (DMG für Apple Silicon und Intel, unsigniert und ohne Notarisierung)
- Release-Workflow in Plattform-Jobs aufgeteilt (Windows NSIS/MSI, Linux, macOS) mit gemeinsamem Draft-Release, `latest.json` und `SHA256SUMS.txt`
- Release-Workflow startet zusätzlich manuell mit frei wählbarem `v*`-Tag; Release-Notes werden weiterhin aus diesem Changelog übernommen
- CI prüft und baut jetzt zusätzlich auf Ubuntu 22.04 und macOS, inklusive `.icns`-Icon-Generierung für macOS-Bundles
- GitHub-Actions auf die Node-24-Laufzeit aktualisiert (`checkout@v5`, `setup-node@v5`, `upload-artifact@v5`, `download-artifact@v5`)

## v1.2.0
- Neuer Einstellungsdialog (`Strg+,`) mit konfigurierbarem Verhalten beim Schließen mehrerer Tabs (nachfragen, alle Tabs & Fenster schließen, nur aktiven Tab schließen) sowie Reset für Lesepositionen und Druckeinstellungen
- Rückfrage-Dialog beim Schließen des Desktop-Fensters mit mehreren offenen Tabs inklusive Deaktivierung störender WebView2-Browser-Kurzbefehle unter Windows
- Erweiterter Druck- & Seitenlayout-Dialog: stufenlose Inhaltsdrehung (`0–360°`), freie Skalierung und interaktiver Transformationsrahmen mit Anfassern in der Live-Vorschau
- Korrigierte Schnittlinien-Rotation beim verlustfreien Vektor-Export (`composePrintPdf`)

## v1.1.0
- Neuer Druck- & Seitenlayout-Dialog (`Strg+P` / Toolbar-Button) mit interaktiver Live-Blattvorschau
- Volle Größenkontrolle: **Tatsächliche Größe (100 % Originalmaß)** als Standard (z. B. A5-Label auf A4 mit weißem Rand), Einpassen, Übergroße Seiten verkleinern und freier Maßstab (%)
- Millimetergenaue Positionierung: standardmäßig mittig zentriert, freie X/Y-Werte (mm), 3×3-Schnellausrichtung und direktes Verschieben in der Vorschau
- Zielpapierformate (DIN A4/A5/A3/A6, US Letter, Etikett 100×150 mm, Dokumentgröße, Benutzerdefiniert), Ausrichtung, Inhaltsdrehung, optionale Schnittlinie und 150/300/600 DPI
- Verlustfreier Vektor-Export als druckfertiges PDF (`Als Druck-PDF speichern`)
- Robuste Updater-Initialisierung bei lokalen Builds ohne konfigurierten Signing-Public-Key

## v1.0.1
- Neue Desktop-Menüleiste oben links (`Datei | Ansicht | Werkzeuge | Hilfe`) mit Tastatur- und Hover-Steuerung
- Fluides Vollbreite-Layout ohne doppelte Scrollbalken (im Reader scrollt ausschließlich die PDF-Ansicht)
- Neuer Modus **Vollansicht (`F11`)** blendet alle Leisten aus und nutzt den vollen Bildschirm
- Seelig-Designs-Footer sauber ins Menü **Hilfe → Über Seelig PDF & Rechtliches** verschoben
- Render-Generation-Guard im Reader verhindert Überlappungen beim schnellen Öffnen mehrerer Tabs

## v1.0.0
- Erstes öffentliches Release von Seelig PDF (Reader + 33 lokale PDF-Werkzeuge für Web und Windows Desktop)
- Multi-Tab-Reader, `Strg+F`-Suche, Split-View, Sepia-/Nachtmodus, Seitenleiste und `.pdf`-Dateiverknüpfung
- Consent-First-Updater mit Ed25519-Signaturprüfung und gehärteter Tauri-Allowlist
