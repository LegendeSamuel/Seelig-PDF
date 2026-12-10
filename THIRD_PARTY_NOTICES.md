# Third-Party Notices

This project bundles only audited open-source packages under permissive licenses:

## JavaScript / Frontend Packages
| Package | Version | License | Purpose |
|---|---|---|---|
| `@cantoo/pdf-lib` | 2.11.1 | MIT | Client-side PDF construction, editing, AcroForms, and AES-256 encryption/decryption |
| `pdfjs-dist` | 6.5.438 | Apache-2.0 | Hardened canvas rendering and text extraction |
| `fflate` | 0.8.3 | MIT | Fast client-side ZIP packaging for multi-file exports |
| `uqr` | 0.1.3 | MIT | Zero-dependency QR matrix generator |
| `@milkdown/kit` | 7.25.0 | MIT | WYSIWYG-Markdown-Editor (lazy geladen) |
| `prosemirror-model` / `-state` / `-view` / `-tables` | 1.25.13 / 1.4.4 / 1.44.3 / 1.8.5 | MIT | Editor-Kern von Milkdown |
| `unified` / `remark-parse` / `remark-stringify` / `remark-gfm` / `micromark` | 11.0.5 / 11.0.0 / 11.0.0 / 4.0.1 / 4.0.3 | MIT | Markdown lesen und schreiben (CommonMark + GFM) |
| `@fontsource/lexend` | 5.3.0 | SIL OFL 1.1 | Self-hosted Lexend font family (weights 200–700) |
| `@tauri-apps/api` | 2.12.5 | MIT / Apache-2.0 | Tauri v2 typed IPC bindings |
| `@tauri-apps/plugin-opener` | 2.7.3 | MIT / Apache-2.0 | Scoped `https://` external URL opener |
| `@tauri-apps/plugin-updater` | 2.14.1 | MIT / Apache-2.0 | Signed desktop app update checking & consent install |

## Desktop Shell (Rust / Tauri v2)
| Crate | Version | License | Purpose |
|---|---|---|---|
| `tauri` | 2.x | MIT / Apache-2.0 | Lightweight native OS WebView2 window runtime |
| `tauri-plugin-dialog` | 2.x | MIT / Apache-2.0 | Native Open/Save file dialogs |
| `tauri-plugin-opener` | 2.x | MIT / Apache-2.0 | Safe external HTTPS link delegation |
| `tauri-plugin-single-instance` | 2.x | MIT / Apache-2.0 | Forward Windows Explorer `.pdf` launches to running window |
| `tauri-plugin-updater` | 2.x | MIT / Apache-2.0 | Ed25519-verified update verification and installation |
| `serde` / `serde_json` | 1.x | MIT / Apache-2.0 | IPC command payload serialization |

Full Lexend license text: [licenses/OFL-Lexend.txt](licenses/OFL-Lexend.txt).
