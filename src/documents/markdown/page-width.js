// Seitenbreite der Markdown-Ansicht: gilt für alle Markdown-Tabs und bleibt über Sitzungen
// erhalten (Reader-Einstellungen im localStorage). Die Breite selbst setzt markdown.css über
// [data-page-width] am Workspace.
import { loadReaderPrefs, saveReaderPrefs } from '../../reader/tab-store.js';

export const PAGE_WIDTHS = [
  { id: 'narrow', text: 'Schmal', title: 'Schmale Seite (etwa 60 Zeichen pro Zeile)' },
  { id: 'normal', text: 'Normal', title: 'Normale Seite (etwa 80 Zeichen pro Zeile, gut lesbar)' },
  { id: 'wide', text: 'Breit', title: 'Breite Seite (etwa 120 Zeichen pro Zeile)' },
  { id: 'full', text: 'Voll', title: 'Volle Fensterbreite' }
];

export const DEFAULT_PAGE_WIDTH = 'normal';

const PREF_KEY = 'markdownPageWidth';

/** @param {unknown} value @returns {string} */
export function normalizePageWidth(value) {
  return PAGE_WIDTHS.some((w) => w.id === value) ? /** @type {string} */ (value) : DEFAULT_PAGE_WIDTH;
}

export function loadPageWidth() {
  return normalizePageWidth(loadReaderPrefs()[PREF_KEY]);
}

/** @param {string} width */
export function savePageWidth(width) {
  const next = normalizePageWidth(width);
  saveReaderPrefs({ [PREF_KEY]: next });
  return next;
}
