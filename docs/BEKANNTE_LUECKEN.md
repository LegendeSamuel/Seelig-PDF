# Bekannte Lücken und Inkonsistenzen

Stand: 04.12.2026 · Was offen ist. „Geprüft“ heißt: in dieser Runde am Repo nachgesehen. „Übernommen“ stammt aus der Bestandsaufnahme vom 04.12.2026 und wurde hier nicht erneut geprüft.

| # | Punkt | Status |
|---|---|---|
| 1 | **LICENSE fehlte** im Root, obwohl `Cargo.toml` „MIT“ und die README „Open Source“ sagt. Es gab nur `licenses/OFL-Lexend.txt`. | Geprüft; `LICENSE` (MIT, © 2026 Samuel Seelig) am 04.12.2026 angelegt. **Bitte bestätigen**, dass MIT gewollt ist. Marke und Logos von Seelig Designs sind damit nicht automatisch freigegeben, das ist eine eigene Entscheidung. |
| 2 | **README-Beispiel falsch:** Dateiname mit Bindestrichen und fester Version 1.0.0. Echt heißen die Dateien `Seelig.PDF_<Version>_x64-setup.exe`. | Geprüft; am 04.12.2026 korrigiert. |
| 3 | **`SECURITY.md` nannte `save_pdf_file`.** Die Befehle heißen `save_pdf_as` und `save_pdf_overwrite`. | Geprüft; am 04.12.2026 korrigiert. |
| 4 | **Deployment nicht reproduzierbar:** Cloudflare Pages steht nur als Prosa in der README, im Repo liegt keine `wrangler`-Datei. | Geprüft; offen. |
| 5 | **macOS unsigniert und nicht notarisiert**, **Windows ohne EV-Zertifikat** (Budget). SmartScreen und Gatekeeper warnen bei neuen Releases. | Bewusst; siehe [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md) Punkt 7. |
| 6 | **Alte Release-Binaries neu gebaut** (v1.0.0, v1.0.1, v1.1.0 nach dem Löschvorfall vom 03.12.2026): gleicher Quellcode, frisch signiert, neue Hashes. v1.2.0 ist das Original. | Übernommen. |
| 7 | **`latest.json` von v1.0.0** enthält eine URL mit Leerzeichen (Altlast des damaligen Workflows). Fürs Archiv unkritisch, weil `releases/latest` auf v1.2.1 zeigt. | Übernommen. |
| 8 | **Projektgeschichte vor dem 25.11.2026** ist nicht in Git. Belege stehen nur im Brain ([GESCHICHTE.md](GESCHICHTE.md)). | Geprüft; so belassen. |
| 9 | **E2E- und Rust-Teststand** (10 und 6 Tests) zuletzt bei v1.2.0 gemessen; Unit-Tests (23) am 04.12.2026. | Beim nächsten Release neu zählen. |
