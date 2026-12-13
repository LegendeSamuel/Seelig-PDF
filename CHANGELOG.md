# Changelog

## v1.5.0
- **Stufenloses Zoomen & Panning im PDF-Reader:** Zoomen per `Strg + Mausrad` oder Trackpad-Pinch (auf den Mauszeiger zentriert, Scroll-Position bleibt erhalten), horizontales Scrollen mit `Umschalt + Mausrad` sowie Hand-Werkzeug per `Leertaste + Ziehen` oder `Mittelklick + Ziehen`. Unter Windows sind WebView2-Zoomkontrolle und Pinch-Zoom deaktiviert, damit nie die App-Oberfläche mitskaliert
- **Vollständige PDF-, Tab-, Hub- und Werkzeug-Shortcuts:** `Strg+1` (100 %), `Strg+2` (Ganze Seite), `Strg+0` (Breite), `R` / `Umschalt+R` (±90° drehen), `F9` (Seitenleiste), `Alt+S` (Split-View), `Alt+N` / `Alt+L` (Lesemodus & Seitenlayout wechseln), `Strg+G` (Gehe zu Seite), `Alt+←` / `Alt+→` (Sprungverlauf), `F3` / `Umschalt+F3` / `Esc` (Suche auch außerhalb des Suchfelds), `Strg+Tab` / `Alt+1..9` (Tab-Wechsel), `Strg+Umschalt+T` (zuletzt geschlossenen Tab wiederherstellen), `/` / `Strg+F` in der Werkzeug-Übersicht sowie `Strg+Z` und `←`/`→` in den interaktiven Canvas-Werkzeugen
- **Suche und Shortcuts im Markdown-Tab:** Eigene Suchleiste (`Strg+F`, `F3`, `Umschalt+F3`, `Esc`) für gerenderte Ansicht und Quelltext, `Strg+K` für den Link-Dialog und `Strg+Umschalt+M` zum Umschalten der Quelltext-Ansicht
- **Neue Einstellungsseite „Tastaturkürzel“:** Erreichbar über `F1`, **Hilfe → Tastaturkürzel …** oder den zweiten Tab im Einstellungsdialog (`Strg+,`) – mit Live-Filter, freier Tastenbelegung, Konfliktprüfung, Zurücksetzen, Übersicht fester Gesten und dynamisch aktualisierten Menü-Hinweisen

## v1.4.0
- **Seitenbreite im Markdown-Viewer einstellbar:** Schmal, Normal, Breit oder volle Fensterbreite, direkt in der Werkzeugleiste. Die Wahl gilt für alle Markdown-Tabs und bleibt gespeichert; die Quelltext-Ansicht folgt derselben Breite
- **Tabellen bequemer bearbeiten:** Steht der Cursor in einer Tabelle, erscheint die Gruppe „Tabelle“ mit Zeile/Spalte einfügen und löschen, Spaltenausrichtung (links, zentriert, rechts) und Tabelle löschen. Kopfzeile und letzte Datenzeile bleiben geschützt
- `Enter` springt in einer Tabelle in die Zelle darunter und legt am Ende eine neue Zeile an, `Tab` in der letzten Zelle hängt eine Zeile an, `Strg+Enter` verlässt die Tabelle
- **Aus der Tabelle heraus per Pfeiltaste:** Pfeil runter in der letzten Zeile (oder Pfeil rechts am Ende der letzten Zelle) springt unter die Tabelle, Pfeil hoch/links am Anfang darüber. Steht dort noch kein Absatz, etwa weil die Tabelle am Dokumentende steht, wird einer angelegt. Ein zweites `Enter` in einer leeren letzten Zeile entfernt sie und macht unter der Tabelle weiter
- Absätze im Markdown-Editor haben wieder Abstand zum vorherigen Block (zuvor klebten sie direkt aneinander)
- Ausgerichtete Tabellenspalten werden jetzt auch im Editor ausgerichtet angezeigt (über CSS-Klassen statt Inline-Style, CSP bleibt unverändert); neu eingefügte Spalten bleiben im Markdown ohne erzwungene Ausrichtung (`---`)
- **Kopieren ohne Formatbruch:** Kopieren aus der gerenderten Markdown-Ansicht legt jetzt zwei Fassungen ab: Markdown als Klartext (VS Code, Terminal, GitHub-Textfelder bekommen `#`, `**`, Code-Zäune und Tabellen) und formatiertes HTML (Word, Outlook, Google Docs, Notion). Das Ziel wählt automatisch die passende. Aus einem Codeblock oder Inline-Code kommt nur der reine Code, innerhalb eines Absatzes nur die Zeichenformate ohne `#` oder `-`, eine Zellauswahl wird zur Markdown-Tabelle
- **Eigenes Datei-Icon für Markdown** (blau mit „MD“) im Windows-Installer (NSIS); PDF-Dateien behalten ihr orangefarbenes Icon. Die Icons werden per Installer-Hook gesetzt und mit `node scripts/generate-icons.mjs --only=file-icons` erzeugt

## v1.3.0
- **Markdown-Dateien (`.md`, `.markdown`) öffnen und bearbeiten:** eigener Tab-Typ im Reader mit WYSIWYG-Editor (Milkdown/ProseMirror). Überschriften, Listen, Aufgaben, Tabellen, Zitate, Code und Links erscheinen gerendert, ohne sichtbare `#` oder `**`
- Werkzeugleiste für Absatzformate, Fett/Kursiv/Durchgestrichen/Code, Link, Listen, Aufgaben, Zitat, Code-Block, Tabelle, Trennlinie und Rückgängig; Umschalter **Quelltext** für die rohe Datei
- Speichern mit `Strg+S`, Speichern unter mit `Strg+Umschalt+S`. Unveränderte Blöcke bleiben byte-genau erhalten (Frontmatter, Listenzeichen, Zeilenenden, BOM), nur bearbeitete Stellen werden neu geschrieben
- Schutz vor Datenverlust: Rückfrage beim Schließen ungespeicherter Markdown-Tabs, beim Schließen des Fensters und (Web) beim Verlassen der Seite
- Sicher wie der Rest der App: eingefügtes HTML läuft durch den Sanitizer, entfernte Bilder werden nicht geladen (Platzhalter mit Alt-Text), Links öffnen nur per `Strg+Klick` und nur für `https`, `http` und `mailto`
- Desktop: Dateizuordnung für `.md`/`.markdown`, Öffnen-Dialog für PDF und Markdown, Rust-Befehle `read_allowed_document`, `pick_open_documents`, `save_text_as`, `save_text_overwrite` (UTF-8, höchstens 2 MB, nur über die Pfad-Allowlist)
- Temporäre Dateien beim atomaren Speichern tragen jetzt den vollen Dateinamen und einen Zähler (zuvor konnten `x.pdf` und `x.md` kollidieren)

## v1.2.1
- Desktop-Releases jetzt auch für **Linux** (AppImage und `.deb`) und **macOS** (DMG für Apple Silicon und Intel, unsigniert und ohne Notarisierung)
- Release-Workflow in Plattform-Jobs aufgeteilt (Windows NSIS/MSI, Linux, macOS) mit gemeinsamem Draft-Release, `latest.json` und `SHA256SUMS.txt`
- Release-Workflow startet zusätzlich manuell mit frei wählbarem `v*`-Tag; Release-Notes werden weiterhin aus diesem Changelog übernommen
- CI prüft und baut jetzt zusätzlich auf Ubuntu 22.04 und macOS, inklusive `.icns`-Icon-Generierung für macOS-Bundles
- GitHub-Actions auf die Node-24-Laufzeit aktualisiert (`checkout@v5`, `setup-node@v5`, `upload-artifact@v6`, `download-artifact@v7`)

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
