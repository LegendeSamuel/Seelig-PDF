// Ein Markdown-Tab: Werkzeugleiste, WYSIWYG-Fläche und umschaltbare Quelltext-Ansicht.
// Wird erst geladen, wenn der erste Markdown-Tab aufgeht (eigener Bundle-Chunk).
import { el } from '../../ui/dom.js';
import { syncShortcutHints } from '../../ui/shortcuts.js';
import { wireRovingFocusFallback } from '../../ui/roving-focus.js';
import { createMilkdownEditor } from './milkdown-editor.js';
import { composeMarkdownSource, endsWithNewline, normalizeLineEndings, splitMarkdownSource } from './source-format.js';
import { DEFAULT_PAGE_WIDTH, PAGE_WIDTHS } from './page-width.js';

const BOM = '﻿';

/** Schaltflächen der Werkzeugleiste, gruppiert wie in einer Textverarbeitung. */
const TOOLBAR_GROUPS = [
  {
    label: 'Absatz',
    items: [
      { cmd: 'h1', text: 'H1', label: 'Überschrift 1' },
      { cmd: 'h2', text: 'H2', label: 'Überschrift 2' },
      { cmd: 'h3', text: 'H3', label: 'Überschrift 3' }
    ]
  },
  {
    label: 'Zeichen',
    items: [
      { cmd: 'bold', text: 'F', label: 'Fett (Strg+B)', mark: 'strong', className: 'md-tb-bold' },
      { cmd: 'italic', text: 'K', label: 'Kursiv (Strg+I)', mark: 'emphasis', className: 'md-tb-italic' },
      { cmd: 'strike', text: 'S', label: 'Durchgestrichen', mark: 'strike_through', className: 'md-tb-strike' },
      { cmd: 'code', text: '</>', label: 'Code im Text', mark: 'inlineCode' },
      { cmd: 'link', text: 'Link', label: 'Link setzen oder ändern', mark: 'link', shortcutId: 'md-link' }
    ]
  },
  {
    label: 'Listen und Blöcke',
    items: [
      { cmd: 'bulletList', text: '• Liste', label: 'Aufzählung' },
      { cmd: 'orderedList', text: '1. Liste', label: 'Nummerierte Liste' },
      { cmd: 'taskList', text: '☐ Aufgaben', label: 'Checkliste' },
      { cmd: 'quote', text: '❝', label: 'Zitat' },
      { cmd: 'codeBlock', text: '{ }', label: 'Code-Block' }
    ]
  },
  {
    label: 'Einfügen',
    items: [
      { cmd: 'table', text: 'Tabelle', label: 'Tabelle einfügen (3 × 3)' },
      { cmd: 'rule', text: '―', label: 'Trennlinie einfügen' }
    ]
  },
  {
    label: 'Verlauf',
    items: [
      { cmd: 'undo', text: '↶', label: 'Rückgängig (Strg+Z)' },
      { cmd: 'redo', text: '↷', label: 'Wiederholen (Strg+Y)' }
    ]
  }
];

/** Nur sichtbar, solange der Cursor in einer Tabelle steht. */
const TABLE_ITEMS = [
  { cmd: 'rowAbove', text: '↥ Zeile', label: 'Zeile darüber einfügen' },
  { cmd: 'rowBelow', text: '↧ Zeile', label: 'Zeile darunter einfügen (Enter in der letzten Zeile)' },
  { cmd: 'colLeft', text: '↤ Spalte', label: 'Spalte links einfügen' },
  { cmd: 'colRight', text: '↦ Spalte', label: 'Spalte rechts einfügen' },
  { cmd: 'deleteRow', text: '− Zeile', label: 'Zeile löschen (die Kopfzeile bleibt)', guard: 'canDeleteRow' },
  { cmd: 'deleteCol', text: '− Spalte', label: 'Spalte löschen', guard: 'canDeleteCol' },
  { cmd: 'alignLeft', text: 'Links', label: 'Spalte linksbündig', align: 'left' },
  { cmd: 'alignCenter', text: 'Mitte', label: 'Spalte zentriert', align: 'center' },
  { cmd: 'alignRight', text: 'Rechts', label: 'Spalte rechtsbündig', align: 'right' },
  { cmd: 'deleteTable', text: 'Tabelle löschen', label: 'Ganze Tabelle löschen' }
];

function createLinkDialog() {
  const input = el('input', {
    type: 'url',
    id: `md-link-${Math.random().toString(36).slice(2, 9)}`,
    placeholder: 'https://…',
    autocomplete: 'off',
    spellcheck: 'false'
  });
  const hint = el('p', { className: 'caption-copy' }, 'Erlaubt sind http(s)- und mailto-Links. Leeres Feld entfernt den Link.');
  const error = el('p', { className: 'alert-banner alert-banner--error', role: 'alert', hidden: true });
  let resolver = null;

  const dialog = el('dialog', { className: 'md-link-dialog', 'aria-labelledby': `${input.id}-title` });
  const form = el(
    'form',
    {
      className: 'form-stack',
      onSubmit: (e) => {
        e.preventDefault();
        const value = input.value.trim();
        if (value && !/^(https?:|mailto:)/i.test(value)) {
          error.textContent = 'Bitte eine Adresse mit https://, http:// oder mailto: eingeben.';
          error.hidden = false;
          return;
        }
        finish(value);
      }
    },
    el('h2', { id: `${input.id}-title` }, 'Link'),
    el('label', { htmlFor: input.id }, 'Adresse'),
    input,
    hint,
    error,
    el(
      'div',
      { className: 'result-actions' },
      el('button', { type: 'button', className: 'cta-button cta-button--ghost', onClick: () => finish(null) }, 'Abbrechen'),
      el('button', { type: 'submit', className: 'cta-button cta-button--filled' }, 'Übernehmen')
    )
  );
  dialog.append(form);
  dialog.addEventListener('close', () => finish(null));

  function finish(value) {
    if (dialog.open) dialog.close();
    if (resolver) {
      const done = resolver;
      resolver = null;
      done(value);
    }
  }

  return {
    element: dialog,
    /** @returns {Promise<string | null>} null = abgebrochen */
    ask(current = '') {
      input.value = current;
      error.hidden = true;
      dialog.showModal();
      input.focus();
      input.select();
      return new Promise((resolve) => {
        resolver = resolve;
      });
    }
  };
}

/**
 * @param {{
 *   name: string,
 *   text: string,
 *   container?: HTMLElement | null,
 *   pageWidth?: string,
 *   onPageWidthChange?: (width: string) => void,
 *   onDirtyChange?: (dirty: boolean) => void,
 *   onOpenLink?: (href: string) => void
 * }} options
 */
export async function createMarkdownDocument({
  name,
  text,
  container = null,
  pageWidth = DEFAULT_PAGE_WIDTH,
  onPageWidthChange = () => {},
  onDirtyChange = () => {},
  onOpenLink = () => {}
}) {
  let savedText = String(text ?? '');
  let parts = splitMarkdownSource(savedText);
  let trailingNewline = endsWithNewline(savedText);
  let changedSinceSave = false;
  let mode = 'rich'; // 'rich' | 'source'
  let lastDirty = false;

  const editorRoot = el('div', { className: 'md-page' });
  const richScroll = el('div', { className: 'md-scroll' }, editorRoot);
  const sourceArea = el('textarea', {
    className: 'md-source',
    spellcheck: 'false',
    'aria-label': `Quelltext von ${name}`,
    hidden: true
  });
  const linkDialog = createLinkDialog();

  const buttons = new Map();
  const groups = TOOLBAR_GROUPS.map((group) =>
    el(
      'div',
      { className: 'reader-tool-group', role: 'group', 'aria-label': group.label },
      ...group.items.map((item) => {
        const btn = el(
          'button',
          {
            type: 'button',
            className: `tb-btn ${item.className || ''}`.trim(),
            title: item.label,
            'aria-label': item.label,
            'aria-pressed': item.mark ? 'false' : null,
            dataset: item.shortcutId ? { shortcutTitle: item.shortcutId } : undefined,
            onClick: () => runToolbarCommand(item.cmd)
          },
          item.text
        );
        buttons.set(item.cmd, { btn, mark: item.mark });
        return btn;
      })
    )
  );
  const sourceToggle = el(
    'button',
    {
      type: 'button',
      className: 'tb-btn',
      'aria-pressed': 'false',
      title: 'Zwischen gerenderter Ansicht und Markdown-Quelltext wechseln',
      dataset: { shortcutTitle: 'md-toggle-source' },
      onClick: () => setMode(mode === 'rich' ? 'source' : 'rich')
    },
    'Quelltext'
  );

  // Tabelle: kontextabhängige Gruppe. Ausrichtung ist ein Satz sich ausschließender Umschalter.
  const tableButtons = TABLE_ITEMS.map((item) => {
    const btn = el(
      'button',
      {
        type: 'button',
        className: 'tb-btn',
        title: item.label,
        'aria-label': item.label,
        'aria-pressed': item.align ? 'false' : null,
        onClick: () => runTableCommand(item)
      },
      item.text
    );
    return { btn, item };
  });
  const tableSeparator = el('span', { className: 'reader-separator', role: 'separator', 'aria-orientation': 'vertical', hidden: true });
  const tableGroup = el(
    'div',
    { className: 'reader-tool-group md-table-group', role: 'group', 'aria-label': 'Tabelle', hidden: true },
    ...tableButtons.map((t) => t.btn)
  );

  // Seitenbreite: sich gegenseitig ausschließende Umschalter (genau einer aria-pressed="true").
  // Bleibt auch im Quelltext-Modus bedienbar, weil sie nur die Ansicht betrifft.
  const widthButtons = PAGE_WIDTHS.map((w) =>
    el(
      'button',
      {
        type: 'button',
        className: 'tb-btn md-tb-width',
        title: w.title,
        'aria-pressed': String(w.id === pageWidth),
        dataset: { width: w.id },
        onClick: () => onPageWidthChange(w.id)
      },
      w.text
    )
  );
  function syncPageWidth(width) {
    for (const btn of widthButtons) btn.setAttribute('aria-pressed', String(btn.dataset.width === width));
  }

  const separator = () => el('span', { className: 'reader-separator', role: 'separator', 'aria-orientation': 'vertical' });
  const toolbarItems = [];
  groups.forEach((g, i) => {
    if (i > 0) toolbarItems.push(separator());
    toolbarItems.push(g);
  });
  toolbarItems.push(
    tableSeparator,
    tableGroup,
    separator(),
    el('div', { className: 'reader-tool-group', role: 'group', 'aria-label': 'Seitenbreite' }, ...widthButtons),
    separator(),
    el('div', { className: 'reader-tool-group', role: 'group', 'aria-label': 'Ansicht' }, sourceToggle)
  );

  const toolbar = el(
    'div',
    {
      className: 'reader-toolbar md-toolbar',
      role: 'toolbar',
      focusgroup: 'toolbar wrap',
      'aria-label': 'Markdown-Werkzeugleiste'
    },
    ...toolbarItems
  );
  wireRovingFocusFallback(toolbar, () => Array.from(toolbar.querySelectorAll('button')).filter((b) => !b.closest('[hidden]')));

  const searchInputId = `md-search-${Math.random().toString(36).slice(2, 9)}`;
  const searchInput = el('input', {
    type: 'search',
    id: searchInputId,
    placeholder: 'Im Markdown suchen …'
  });
  const searchStatus = el('span', { className: 'caption-copy' }, '0 / 0');
  const searchBar = el(
    'div',
    { className: 'reader-search-bar', hidden: true },
    el('label', { htmlFor: searchInputId, className: 'visually-hidden' }, 'Im Markdown suchen'),
    searchInput,
    searchStatus,
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Vorheriger Treffer', onClick: () => stepSearch(-1) }, '‹'),
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Nächster Treffer', onClick: () => stepSearch(1) }, '›'),
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Suche schließen', onClick: () => closeSearch() }, '×')
  );

  const element = el(
    'section',
    { className: 'md-document', 'aria-label': `Markdown-Dokument ${name}` },
    toolbar,
    searchBar,
    richScroll,
    sourceArea,
    linkDialog.element
  );
  syncShortcutHints(element);
  // Milkdown erst im eingehängten DOM erzeugen; unsichtbar, bis der Workspace den Tab zeigt.
  if (container) {
    element.hidden = true;
    container.append(element);
  }

  // Milkdown meldet schon während des Aufbaus Auswahländerungen; bis `editor` belegt ist,
  // werden Rückrufe ignoriert (sonst Zugriff vor der Initialisierung).
  let editor = null;
  editor = await createMilkdownEditor({
    root: editorRoot,
    markdown: parts.body,
    onChange: () => {
      if (!editor) return;
      changedSinceSave = true;
      syncDirty();
    },
    onOpenLink,
    onSelectionChange: () => {
      if (!editor) return;
      syncPressedStates();
      syncTableState();
    }
  });

  sourceArea.addEventListener('input', () => {
    changedSinceSave = true;
    syncDirty();
  });

  function currentText() {
    if (!changedSinceSave) return savedText;
    if (mode === 'source') {
      return `${parts.bom ? BOM : ''}${normalizeLineEndings(sourceArea.value, parts.eol)}`;
    }
    return composeMarkdownSource(parts, editor.getMarkdown(), { trailingNewline });
  }

  function syncDirty() {
    const dirty = currentText() !== savedText;
    if (dirty !== lastDirty) {
      lastDirty = dirty;
      onDirtyChange(dirty);
    }
  }

  function syncPressedStates() {
    if (mode !== 'rich') return;
    for (const { btn, mark } of buttons.values()) {
      if (mark) btn.setAttribute('aria-pressed', String(editor.isMarkActive(mark)));
    }
  }

  function syncTableState() {
    const info = mode === 'rich' ? editor.tableInfo() : null;
    const show = Boolean(info);
    if (tableGroup.hidden === show) {
      // Fokus nicht in einer gleich ausgeblendeten Gruppe zurücklassen
      if (!show && tableGroup.contains(document.activeElement)) editor.focus();
      tableGroup.hidden = !show;
      tableSeparator.hidden = !show;
    }
    if (!info) return;
    for (const { btn, item } of tableButtons) {
      if (item.align) btn.setAttribute('aria-pressed', String(info.align === item.align));
      btn.setAttribute('aria-disabled', String(item.guard ? !info[item.guard] : false));
    }
  }

  function runTableCommand(item) {
    if (mode !== 'rich') return;
    const info = editor.tableInfo();
    if (!info || (item.guard && !info[item.guard])) return;
    editor.runTable(item.cmd);
    syncTableState();
  }

  async function runToolbarCommand(cmd) {
    if (mode !== 'rich') return;
    if (cmd === 'link') {
      const href = await linkDialog.ask('');
      if (href === null) return;
      editor.setLink(href);
    } else {
      editor.run(cmd);
    }
    syncPressedStates();
  }

  let searchMatches = [];
  let searchIdx = -1;
  let lastSearchQuery = '';
  let searchDebounce = null;

  function applySearchMatch() {
    if (searchIdx < 0 || searchIdx >= searchMatches.length) {
      searchStatus.textContent = '0 / 0';
      return;
    }
    searchStatus.textContent = `${searchIdx + 1} / ${searchMatches.length}`;
    const match = searchMatches[searchIdx];
    if (mode === 'source') {
      sourceArea.setSelectionRange(match.from, match.to);
      const before = sourceArea.value.slice(0, match.from);
      const lineIdx = before.split('\n').length - 1;
      const totalLines = Math.max(1, sourceArea.value.split('\n').length);
      sourceArea.scrollTop = Math.max(0, (lineIdx / totalLines) * sourceArea.scrollHeight - sourceArea.clientHeight / 3);
    } else {
      editor.selectRange(match.from, match.to);
    }
  }

  function runSearch() {
    const query = searchInput.value.trim();
    lastSearchQuery = query;
    if (!query) {
      searchMatches = [];
      searchIdx = -1;
      searchStatus.textContent = '0 / 0';
      return;
    }
    if (mode === 'source') {
      const hay = sourceArea.value.toLowerCase();
      const needle = query.toLowerCase();
      const list = [];
      let pos = hay.indexOf(needle);
      while (pos !== -1) {
        list.push({ from: pos, to: pos + needle.length });
        pos = hay.indexOf(needle, pos + needle.length);
      }
      searchMatches = list;
    } else {
      searchMatches = editor.findMatches(query);
    }
    searchIdx = searchMatches.length > 0 ? 0 : -1;
    applySearchMatch();
  }

  function stepSearch(delta = 1) {
    if (!searchMatches.length || lastSearchQuery !== searchInput.value.trim()) {
      runSearch();
      return;
    }
    searchIdx = (searchIdx + delta + searchMatches.length) % searchMatches.length;
    applySearchMatch();
  }

  function openSearch() {
    searchBar.hidden = false;
    searchInput.focus();
    searchInput.select();
    if (searchInput.value.trim()) runSearch();
  }

  function closeSearch() {
    if (searchBar.hidden) return;
    searchBar.hidden = true;
    searchMatches = [];
    searchIdx = -1;
    lastSearchQuery = '';
    searchStatus.textContent = '0 / 0';
    if (mode === 'source') sourceArea.focus();
    else editor.focus();
  }

  searchInput.addEventListener('input', () => {
    if (searchDebounce) clearTimeout(searchDebounce);
    searchDebounce = setTimeout(runSearch, 90);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      stepSearch(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    }
  });

  function setMode(next) {
    if (next === mode) return;
    if (next === 'source') {
      const full = currentText();
      sourceArea.value = full.startsWith(BOM) ? full.slice(1) : full;
      mode = 'source';
    } else {
      const full = currentText();
      parts = splitMarkdownSource(full);
      trailingNewline = endsWithNewline(full);
      editor.setMarkdown(parts.body);
      mode = 'rich';
    }
    const isSource = mode === 'source';
    richScroll.hidden = isSource;
    sourceArea.hidden = !isSource;
    sourceToggle.setAttribute('aria-pressed', String(isSource));
    for (const { btn } of buttons.values()) {
      btn.setAttribute('aria-disabled', String(isSource));
    }
    syncTableState();
    if (!searchBar.hidden && searchInput.value.trim()) runSearch();
    if (isSource) sourceArea.focus();
    else editor.focus();
    syncDirty();
  }

  return {
    element,
    /** Hebt die gewählte Seitenbreite in der Werkzeugleiste hervor (Breite selbst setzt das CSS). */
    setPageWidth: syncPageWidth,
    /** Aktueller Dateiinhalt; ohne Änderung exakt der geladene bzw. zuletzt gespeicherte Text. */
    getText: currentText,
    isDirty: () => lastDirty,
    /** Nach erfolgreichem Speichern: gespeicherter Text wird neue Vergleichsbasis. */
    markSaved(saved) {
      savedText = saved;
      parts = splitMarkdownSource(saved);
      trailingNewline = endsWithNewline(saved);
      changedSinceSave = false;
      if (lastDirty) {
        lastDirty = false;
        onDirtyChange(false);
      }
    },
    openSearch,
    stepSearch,
    closeSearch,
    isSearchOpen: () => !searchBar.hidden,
    openLinkDialog: () => runToolbarCommand('link'),
    toggleSourceMode: () => setMode(mode === 'rich' ? 'source' : 'rich'),
    syncShortcutHints: () => syncShortcutHints(element),
    focus: () => (mode === 'rich' ? editor.focus() : sourceArea.focus()),
    destroy() {
      if (searchDebounce) clearTimeout(searchDebounce);
      editor.destroy();
      element.remove();
    }
  };
}
