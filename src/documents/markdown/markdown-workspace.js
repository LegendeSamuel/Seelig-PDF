// Verwaltet die Markdown-Tabs im Reader: ein Editor je Tab (Rückgängig-Verlauf bleibt beim
// Tab-Wechsel erhalten), immer nur einer sichtbar. Der Editor-Code wird erst beim ersten
// Markdown-Tab nachgeladen.
import { el } from '../../ui/dom.js';
import { loadPageWidth, savePageWidth } from './page-width.js';

/**
 * @param {{
 *   onDirtyChange: (tabId: string, dirty: boolean) => void,
 *   onOpenLink: (href: string) => void
 * }} options
 */
export function createMarkdownWorkspace({ onDirtyChange, onOpenLink }) {
  let pageWidth = loadPageWidth();
  const element = el('div', { className: 'md-workspace', hidden: true, dataset: { pageWidth } });
  const docs = new Map(); // tabId -> Promise<MarkdownDocument>
  let visibleTabId = null;

  /** Gilt für alle Markdown-Tabs und wird in den Reader-Einstellungen gemerkt. */
  function setPageWidth(width) {
    pageWidth = savePageWidth(width);
    element.dataset.pageWidth = pageWidth;
    for (const pending of docs.values()) {
      pending.then((doc) => doc.setPageWidth(pageWidth)).catch(() => {});
    }
  }

  function ensureDocument(tab) {
    if (docs.has(tab.id)) return docs.get(tab.id);
    const pending = import('./markdown-document.js').then(({ createMarkdownDocument }) =>
      createMarkdownDocument({
        name: tab.name,
        text: tab.text ?? '',
        container: element,
        pageWidth,
        onPageWidthChange: setPageWidth,
        onDirtyChange: (dirty) => onDirtyChange(tab.id, dirty),
        onOpenLink
      })
    );
    docs.set(tab.id, pending);
    pending.catch(() => docs.delete(tab.id));
    return pending;
  }

  async function show(tab) {
    visibleTabId = tab.id;
    element.hidden = false;
    const doc = await ensureDocument(tab);
    if (visibleTabId !== tab.id) return doc;
    for (const child of Array.from(element.children)) {
      if (child !== doc.element) child.hidden = true;
    }
    if (doc.element.parentNode !== element) element.append(doc.element);
    doc.element.hidden = false;
    return doc;
  }

  function hide() {
    visibleTabId = null;
    element.hidden = true;
  }

  async function get(tabId) {
    return docs.get(tabId) ?? null;
  }

  async function getActive() {
    if (!visibleTabId) return null;
    const pending = docs.get(visibleTabId);
    if (!pending) return null;
    try {
      return await pending;
    } catch {
      return null;
    }
  }

  async function dispose(tabId) {
    const pending = docs.get(tabId);
    docs.delete(tabId);
    if (visibleTabId === tabId) visibleTabId = null;
    if (!pending) return;
    try {
      (await pending).destroy();
    } catch {
      // Editor wurde nie fertig erzeugt, es gibt nichts aufzuräumen.
    }
  }

  async function disposeAll() {
    await Promise.all(Array.from(docs.keys()).map((id) => dispose(id)));
    hide();
  }

  function syncAllShortcutHints() {
    for (const pending of docs.values()) {
      pending.then((doc) => doc.syncShortcutHints?.()).catch(() => {});
    }
  }

  return { element, show, hide, get, getActive, syncAllShortcutHints, dispose, disposeAll };
}
