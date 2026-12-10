import { validatePdfBytes, validateTextBytes } from '../security/file-guard.js';
import { sanitizeDisplayText } from '../security/sanitize.js';

/** Dokumenttypen, die der Reader als Tab öffnen kann. */
export const DOCUMENT_KINDS = Object.freeze({ PDF: 'pdf', MARKDOWN: 'markdown' });

const MARKDOWN_EXT_RE = /\.(md|markdown)$/i;

/** Datei-Auswahl im Web: PDF und Markdown. */
export const READER_ACCEPT = '.pdf,application/pdf,.md,.markdown,text/markdown';

/**
 * @param {string} name Dateiname
 * @returns {'pdf' | 'markdown'}
 */
export function detectDocumentKind(name) {
  return MARKDOWN_EXT_RE.test(String(name || '')) ? DOCUMENT_KINDS.MARKDOWN : DOCUMENT_KINDS.PDF;
}

/**
 * Prüft rohe Datei-Bytes je nach Dokumenttyp und liefert einen Eintrag zum Öffnen.
 * PDF: Header- und Polyglot-Prüfung. Markdown: striktes UTF-8, 2 MB, keine NUL-/Binärdaten.
 *
 * @param {{ name: string, bytes: Uint8Array, filePath?: string | null, kind?: string }} input
 * @returns {{ kind: 'pdf' | 'markdown', name: string, bytes: Uint8Array, text: string | null, filePath: string | null }}
 */
export function ingestDocument({ name, bytes, filePath = null, kind }) {
  const cleanName = sanitizeDisplayText(name, 90) || 'dokument';
  const resolvedKind = kind === DOCUMENT_KINDS.MARKDOWN || kind === DOCUMENT_KINDS.PDF ? kind : detectDocumentKind(cleanName);
  if (resolvedKind === DOCUMENT_KINDS.MARKDOWN) {
    const text = validateTextBytes(bytes, cleanName);
    return { kind: resolvedKind, name: cleanName, bytes, text, filePath };
  }
  return { kind: resolvedKind, name: cleanName, bytes: validatePdfBytes(bytes, cleanName), text: null, filePath };
}
