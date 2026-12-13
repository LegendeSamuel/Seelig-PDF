import { clear, el, svgIcon } from '../ui/dom.js';
import { createDropzone } from '../ui/dropzone.js';
import { destroyPdfDoc, openHardenedPdfDocument, renderPdfPageToCanvas } from '../engine/pdf-render.js';
import { announceAlert, announcePolite } from '../ui/announcer.js';
import { sanitizeDisplayText } from '../security/sanitize.js';
import {
  isDesktopApp,
  openDocumentsFromDesktopDialog,
  openExternalUrl,
  savePdfFile,
  saveTextFile
} from '../platform/bridge.js';
import { DOCUMENT_KINDS, READER_ACCEPT, ingestDocument } from '../documents/kinds.js';
import { createMarkdownWorkspace } from '../documents/markdown/markdown-workspace.js';
import {
  clearSavedReadingPositions,
  computeDocHash,
  getSavedReadingPage,
  loadReaderPrefs,
  saveReaderPrefs,
  setSavedReadingPage
} from './tab-store.js';
import { createPdfViewport } from './pdf-viewport.js';
import { searchPdfDocument } from './search.js';
import { createPrintDialogController } from './print-dialog.js';
import { wireRovingFocusFallback } from '../ui/roving-focus.js';
import { syncShortcutHints } from '../ui/shortcuts.js';

export function createReaderView({
  tabStore,
  onGoTools,
  onSendToTool,
  onStateChange = () => {}
}) {
  const root = el('section', { className: 'reader-shell', 'aria-labelledby': 'reader-heading' });
  const heading = el('h1', { id: 'reader-heading', className: 'visually-hidden', tabindex: '-1' }, 'Seelig PDF Reader');
  const prefs = loadReaderPrefs();

  const pdfDocsCache = new Map(); // tabId -> pdfjsDoc
  const recentlyClosedTabs = [];
  let currentSearchQuery = '';
  let currentMatches = [];
  let currentMatchIdx = -1;
  let searchOpen = false;
  let fullscreenMode = false;

  const isPdfTab = (tab) => Boolean(tab) && tab.kind !== DOCUMENT_KINDS.MARKDOWN;
  const isMarkdownTab = (tab) => Boolean(tab) && tab.kind === DOCUMENT_KINDS.MARKDOWN;
  const getActivePdfTab = () => {
    const tab = tabStore.getActiveTab();
    return isPdfTab(tab) ? tab : null;
  };

  function getMenuState() {
    const activeTab = tabStore.getActiveTab();
    const hasActivePdf = isPdfTab(activeTab);
    return {
      hasActivePdf,
      hasActiveDocument: Boolean(activeTab),
      activeKind: activeTab ? activeTab.kind : null,
      isReaderRoute: true,
      viewMode: prefs.viewMode,
      readingMode: prefs.readingMode,
      sidebarOpen: prefs.sidebarOpen,
      splitActive: tabStore.state.splitMode !== 'off' && hasActivePdf,
      fullscreen: fullscreenMode
    };
  }

  function notifyState() {
    onStateChange(getMenuState());
  }

  const primaryViewport = createPdfViewport({
    onCurrentPageChange: (pageNum) => {
      const tab = tabStore.getActiveTab();
      if (!tab) return;
      tab.currentPage = pageNum;
      pageNumInput.value = String(pageNum);
      if (prefs.rememberPosition && tab.docHash) {
        setSavedReadingPage(tab.docHash, pageNum);
      }
      updateSidebarActiveThumb(pageNum);
    },
    onZoomChange: (zoom, zoomMode) => {
      const tab = getActivePdfTab();
      if (!tab) return;
      tab.zoom = zoom;
      tab.zoomMode = zoomMode;
      zoomLabelSpan.textContent = `${Math.round(zoom * 100)} %`;
    },
    onError: (msg) => announceAlert(msg)
  });

  const secondaryViewport = createPdfViewport({
    onError: (msg) => announceAlert(msg)
  });

  const printDialog = createPrintDialogController({
    onAnnouncePolite: announcePolite,
    onAnnounceAlert: announceAlert
  });

  // 1. Tab Bar
  const tabList = el('div', {
    className: 'reader-tablist',
    role: 'tablist',
    focusgroup: 'tablist nomemory',
    'aria-label': 'Geöffnete Dokumente'
  });
  const syncTabListFallback = wireRovingFocusFallback(tabList, () =>
    Array.from(tabList.querySelectorAll('[role="tab"]'))
  );

  const addTabBtn = el(
    'button',
    {
      type: 'button',
      className: 'tb-btn',
      title: 'PDF oder Markdown öffnen',
      dataset: { shortcutTitle: 'file-open' },
      'aria-label': 'Weiteres Dokument öffnen',
      onClick: () => openFilePicker()
    },
    '+ Öffnen'
  );

  const tabBarRow = el('div', { className: 'reader-tabbar-row' }, tabList, addTabBtn);

  // 2. Toolbar
  const pageNumInput = el('input', {
    type: 'number',
    className: 'tb-page-input',
    min: 1,
    value: '1',
    'aria-label': 'Aktuelle Seite'
  });
  const pageTotalSpan = el('span', { className: 'caption-copy' }, '/ 0');
  const zoomLabelSpan = el('span', { className: 'caption-copy' }, 'Breite');

  const btnSidebar = el('button', {
    type: 'button',
    className: 'tb-btn',
    'aria-pressed': String(prefs.sidebarOpen),
    title: 'Seitenleiste ein-/ausblenden',
    dataset: { shortcutTitle: 'view-sidebar' },
    onClick: () => toggleSidebar()
  }, 'Seitenleiste');

  const btnSplit = el('button', {
    type: 'button',
    className: 'tb-btn',
    'aria-pressed': 'false',
    title: 'Geteilte Ansicht (Split-View)',
    dataset: { shortcutTitle: 'view-split' },
    onClick: () => cycleSplitMode()
  }, 'Split-View');

  const btnSearchToggle = el('button', {
    type: 'button',
    className: 'tb-btn',
    'aria-pressed': 'false',
    title: 'Im Dokument suchen',
    dataset: { shortcutTitle: 'search-open' },
    onClick: () => toggleSearchBar()
  }, svgIcon('search', 16), 'Suche');

  const btnFullscreenMode = el('button', {
    type: 'button',
    className: 'tb-btn',
    'aria-pressed': 'false',
    title: 'Vollansicht',
    dataset: { shortcutTitle: 'view-fullscreen' },
    onClick: () => setFullscreenReading(!fullscreenMode, { requestNative: true })
  }, 'Vollansicht');

  const btnPrint = el('button', {
    type: 'button',
    id: 'reader-print-btn',
    className: 'tb-btn',
    disabled: true,
    title: 'Drucken & Seitenlayout',
    dataset: { shortcutTitle: 'file-print' },
    onClick: () => handlePrint()
  }, svgIcon('printer', 16), 'Drucken');

  const fullscreenExitBtn = el(
    'button',
    {
      type: 'button',
      className: 'fullscreen-exit-pill',
      hidden: true,
      onClick: () => setFullscreenReading(false, { requestNative: true })
    },
    'Vollansicht beenden (Esc)'
  );

  const viewModeSelect = el(
    'select',
    {
      className: 'tb-select',
      'aria-label': 'Seitenlayout wählen',
      onChange: () => setViewMode(viewModeSelect.value)
    },
    el('option', { value: 'single', selected: prefs.viewMode === 'single' }, 'Einzelseite'),
    el('option', { value: 'two-page', selected: prefs.viewMode === 'two-page' }, 'Zwei Seiten'),
    el('option', { value: 'book', selected: prefs.viewMode === 'book' }, 'Buchansicht')
  );

  const readingModeSelect = el(
    'select',
    {
      className: 'tb-select',
      'aria-label': 'Lesemodus wählen',
      onChange: () => setReadingMode(readingModeSelect.value)
    },
    el('option', { value: 'original', selected: prefs.readingMode === 'original' }, 'Original'),
    el('option', { value: 'sepia', selected: prefs.readingMode === 'sepia' }, 'Warm / Sepia'),
    el('option', { value: 'night', selected: prefs.readingMode === 'night' }, 'Nachtmodus')
  );

  const handoffSelect = el(
    'select',
    {
      className: 'tb-select',
      'aria-label': 'Geöffnete PDF in Werkzeug bearbeiten',
      onChange: () => {
        const toolId = handoffSelect.value;
        handoffSelect.value = '';
        if (!toolId) return;
        const tab = tabStore.getActiveTab();
        if (!tab) return;
        onSendToTool(toolId, { name: tab.name, bytes: tab.bytes, filePath: tab.filePath });
      }
    },
    el('option', { value: '' }, 'Bearbeiten mit …'),
    el('option', { value: 'compress' }, 'PDF komprimieren'),
    el('option', { value: 'redact' }, 'PDF sicher schwärzen'),
    el('option', { value: 'sign' }, 'PDF unterschreiben'),
    el('option', { value: 'annotate' }, 'PDF kommentieren'),
    el('option', { value: 'fill-form' }, 'Formular ausfüllen'),
    el('option', { value: 'watermark' }, 'Wasserzeichen einfügen'),
    el('option', { value: 'page-numbers' }, 'Seitenzahlen einfügen'),
    el('option', { value: 'protect' }, 'PDF verschlüsseln'),
    el('option', { value: 'strip-metadata' }, 'Metadaten entfernen'),
    el('option', { value: 'split' }, 'PDF trennen'),
    el('option', { value: 'organize' }, 'Seiten sortieren'),
    el('option', { value: 'rotate' }, 'Seiten drehen'),
    el('option', { value: 'extract-text' }, 'Text extrahieren'),
    el('option', { value: 'merge' }, 'Mit weiterer PDF zusammenfügen')
  );

  const toolbar = el(
    'div',
    {
      className: 'reader-toolbar',
      role: 'toolbar',
      focusgroup: 'toolbar wrap',
      'aria-label': 'PDF-Reader-Werkzeugleiste'
    },
    el(
      'div',
      { className: 'reader-tool-group', role: 'group', 'aria-label': 'Seitenleiste' },
      btnSidebar
    ),
    el('span', { className: 'reader-separator', role: 'separator', 'aria-orientation': 'vertical' }),
    el(
      'div',
      { className: 'reader-tool-group', role: 'group', 'aria-label': 'Navigation und Zoom' },
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Vorherige Seite',
        'aria-label': 'Vorherige Seite',
        onClick: () => jumpPageDelta(-1)
      }, '‹'),
      pageNumInput,
      pageTotalSpan,
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Nächste Seite',
        'aria-label': 'Nächste Seite',
        onClick: () => jumpPageDelta(1)
      }, '›'),
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Verkleinern',
        dataset: { shortcutTitle: 'zoom-out' },
        'aria-label': 'Verkleinern',
        onClick: () => adjustZoom(-0.15)
      }, '−'),
      zoomLabelSpan,
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Vergrößern',
        dataset: { shortcutTitle: 'zoom-in' },
        'aria-label': 'Vergrößern',
        onClick: () => adjustZoom(0.15)
      }, '+'),
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'An Seitenbreite anpassen',
        dataset: { shortcutTitle: 'zoom-fit-width' },
        onClick: () => setFitMode('fit-width')
      }, 'Breite'),
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Ganze Seite einpassen',
        dataset: { shortcutTitle: 'zoom-fit-page' },
        onClick: () => setFitMode('fit-page')
      }, 'Seite'),
      el('button', {
        type: 'button',
        className: 'tb-btn',
        title: 'Ansicht um 90° drehen',
        dataset: { shortcutTitle: 'view-rotate-cw' },
        'aria-label': 'Ansicht drehen',
        onClick: () => rotateView()
      }, '↻')
    ),
    el('span', { className: 'reader-separator', role: 'separator', 'aria-orientation': 'vertical' }),
    el(
      'div',
      { className: 'reader-tool-group', role: 'group', 'aria-label': 'Ansicht und Suche' },
      viewModeSelect,
      readingModeSelect,
      btnSplit,
      btnSearchToggle,
      btnFullscreenMode
    ),
    el('span', { className: 'reader-separator', role: 'separator', 'aria-orientation': 'vertical' }),
    el(
      'div',
      { className: 'reader-tool-group', role: 'group', 'aria-label': 'Werkzeuge' },
      btnPrint,
      handoffSelect
    )
  );
  wireRovingFocusFallback(toolbar, () => Array.from(toolbar.querySelectorAll('button, select, input')));

  // 3. Search Bar
  const searchInput = el('input', {
    type: 'search',
    id: 'reader-search-input',
    placeholder: 'Im Dokument suchen …'
  });
  const searchStatus = el('span', { className: 'caption-copy' }, '0 / 0');
  const searchBar = el(
    'div',
    { className: 'reader-search-bar', hidden: true },
    el('label', { htmlFor: 'reader-search-input', className: 'visually-hidden' }, 'Im Dokument suchen'),
    searchInput,
    searchStatus,
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Vorheriger Treffer', onClick: () => stepSearch(-1) }, '‹'),
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Nächster Treffer', onClick: () => stepSearch(1) }, '›'),
    el('button', { type: 'button', className: 'tb-btn', 'aria-label': 'Suche schließen', onClick: () => toggleSearchBar(false) }, '×')
  );

  // 4. Sidebar (Thumbnails & Bookmarks + Reading-Pos Toggle)
  const sidebarThumbsBtn = el('button', {
    type: 'button',
    className: 'reader-sidebar-tab',
    role: 'tab',
    'aria-selected': String(prefs.sidebarTab !== 'bookmarks'),
    onClick: () => switchSidebarTab('thumbs')
  }, 'Seiten');
  const sidebarBookmarksBtn = el('button', {
    type: 'button',
    className: 'reader-sidebar-tab',
    role: 'tab',
    'aria-selected': String(prefs.sidebarTab === 'bookmarks'),
    onClick: () => switchSidebarTab('bookmarks')
  }, 'Lesezeichen');
  const sidebarScroll = el('div', { className: 'reader-sidebar-scroll' });

  const rememberCheck = el('input', {
    type: 'checkbox',
    id: 'reader-remember-pos',
    checked: Boolean(prefs.rememberPosition),
    onChange: () => {
      prefs.rememberPosition = rememberCheck.checked;
      saveReaderPrefs({ rememberPosition: prefs.rememberPosition });
      if (!prefs.rememberPosition) clearSavedReadingPositions();
    }
  });
  const sidebarFooter = el(
    'div',
    { className: 'form-stack', style: 'padding:0.55rem 0.75rem;border-top:1px solid var(--line-subtle);font-size:0.8rem;' },
    el('label', { htmlFor: 'reader-remember-pos', className: 'choice-row' }, rememberCheck, 'Leseposition lokal merken')
  );

  const sidebar = el(
    'aside',
    { className: 'reader-sidebar', 'aria-label': 'Dokument-Navigation' },
    el('div', { className: 'reader-sidebar-tabs', role: 'tablist', 'aria-label': 'Seitenleisten-Ansicht' }, sidebarThumbsBtn, sidebarBookmarksBtn),
    sidebarScroll,
    sidebarFooter
  );

  // 5. Primary + Split Panes & Empty Dropzone
  const splitTargetSelect = el('select', {
    className: 'tb-select',
    'aria-label': 'Zweites Dokument für Split-View wählen',
    onChange: () => {
      tabStore.setSplitSecondTab(splitTargetSelect.value);
      renderSecondaryPane();
    }
  });
  const primaryPane = el('div', { className: 'reader-pane' }, primaryViewport.element);
  const secondaryPane = el(
    'div',
    { className: 'reader-pane', hidden: true },
    el('div', { className: 'reader-pane-header' }, el('span', {}, 'Zweite Ansicht'), splitTargetSelect),
    secondaryViewport.element
  );

  const emptyDropzone = createDropzone({
    id: 'reader-open-input',
    multiple: true,
    accept: READER_ACCEPT,
    kind: 'document',
    label: 'PDF- oder Markdown-Dateien auswählen oder hier ablegen',
    hint: 'Mehrere Tabs · Volltextsuche · Nachtmodus · Split-View · Markdown bearbeiten · 100 % lokal',
    onFilesChange: async (files) => {
      if (!files.length) return;
      for (const f of files) {
        await openDocumentInReader(f);
      }
      emptyDropzone.setFiles([]);
    }
  });

  const emptyState = el(
    'div',
    { className: 'reader-empty-state' },
    el('h2', {}, 'Bereit zum Lesen'),
    el('p', { className: 'muted-copy' }, 'Öffne PDF-Dateien zum Lesen oder Markdown-Dateien (.md) zum Lesen und Bearbeiten, direkt und lokal.'),
    emptyDropzone.element,
    isDesktopApp()
      ? el(
          'button',
          {
            type: 'button',
            className: 'cta-button',
            onClick: () => openFilePicker()
          },
          'Aus Windows-Explorer wählen'
        )
      : null
  );

  const bodyGrid = el('div', { className: 'reader-body' }, sidebar, primaryPane, secondaryPane);

  const markdownWorkspace = createMarkdownWorkspace({
    onDirtyChange: (tabId, dirty) => {
      tabStore.updateTab(tabId, { dirty });
      renderTabsBar();
    },
    onOpenLink: (href) => {
      openExternalUrl(href).catch(() => announceAlert('Link konnte nicht geöffnet werden.'));
    }
  });

  const discardDialogBody = el('p', { className: 'muted-copy' });
  let discardResolver = null;
  const discardDialog = el(
    'dialog',
    { className: 'md-discard-dialog', 'aria-labelledby': 'md-discard-title' },
    el('h2', { id: 'md-discard-title' }, 'Ungespeicherte Änderungen'),
    discardDialogBody,
    el(
      'div',
      { className: 'result-actions' },
      el('button', { type: 'button', className: 'cta-button cta-button--ghost', autofocus: true, onClick: () => finishDiscard('cancel') }, 'Abbrechen'),
      el('button', { type: 'button', className: 'cta-button cta-button--ghost', onClick: () => finishDiscard('discard') }, 'Verwerfen'),
      el('button', { type: 'button', className: 'cta-button cta-button--filled', onClick: () => finishDiscard('save') }, 'Speichern')
    )
  );
  function finishDiscard(value) {
    if (discardDialog.open) discardDialog.close();
    if (discardResolver) {
      const done = discardResolver;
      discardResolver = null;
      done(value);
    }
  }
  discardDialog.addEventListener('close', () => finishDiscard('cancel'));

  /** @returns {Promise<'save' | 'discard' | 'cancel'>} */
  function askDiscard(tab) {
    discardDialogBody.textContent = `„${sanitizeDisplayText(tab.name, 60)}“ hat ungespeicherte Änderungen. Vor dem Schließen speichern?`;
    discardDialog.showModal();
    return new Promise((resolve) => {
      discardResolver = resolve;
    });
  }

  // Hidden file input for Web "+ Öffnen"
  const hiddenWebInput = el('input', {
    type: 'file',
    accept: READER_ACCEPT,
    multiple: true,
    className: 'visually-hidden',
    onChange: async () => {
      if (!hiddenWebInput.files?.length) return;
      for (const file of hiddenWebInput.files) {
        try {
          await openDocumentInReader({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
        } catch (err) {
          announceAlert(err.message);
        }
      }
      hiddenWebInput.value = '';
    }
  });

  root.append(
    heading,
    tabBarRow,
    toolbar,
    searchBar,
    emptyState,
    bodyGrid,
    markdownWorkspace.element,
    fullscreenExitBtn,
    hiddenWebInput,
    discardDialog
  );

  async function openFilePicker() {
    if (isDesktopApp()) {
      try {
        const picked = await openDocumentsFromDesktopDialog();
        for (const f of picked) await openDocumentInReader(f);
      } catch (err) {
        announceAlert(err.message);
      }
    } else {
      hiddenWebInput.click();
    }
  }

  async function ensurePdfDocForTab(tab) {
    if (pdfDocsCache.has(tab.id)) return pdfDocsCache.get(tab.id);
    const doc = await openHardenedPdfDocument(tab.bytes);
    pdfDocsCache.set(tab.id, doc);
    tab.pageCount = doc.numPages;
    return doc;
  }

  async function openPdfInReader({ name, bytes, filePath = null }) {
    const docHash = await computeDocHash(bytes);
    const savedPage = prefs.rememberPosition ? getSavedReadingPage(docHash) : 1;
    const tab = tabStore.openTab({ name, bytes, filePath, docHash, initialPage: savedPage });
    await activateCurrentTab();
    return tab;
  }

  /**
   * Öffnet PDF oder Markdown. Bytes aus Datei-Dialog, Drop oder Desktop-Start werden hier
   * je nach Typ geprüft (PDF-Header bzw. striktes UTF-8).
   */
  async function openDocumentInReader({ name, bytes, filePath = null, kind }) {
    const doc = ingestDocument({ name, bytes, filePath, kind });
    if (doc.kind === DOCUMENT_KINDS.MARKDOWN) {
      const tab = tabStore.openTab({ kind: doc.kind, name: doc.name, text: doc.text, filePath: doc.filePath });
      await activateCurrentTab();
      return tab;
    }
    return openPdfInReader({ name: doc.name, bytes: doc.bytes, filePath: doc.filePath });
  }

  function syncBodyGridClasses() {
    const hasTabs = tabStore.state.tabs.length > 0;
    const showPdf = isPdfTab(tabStore.getActiveTab());
    emptyState.hidden = hasTabs;
    bodyGrid.hidden = !showPdf;
    toolbar.hidden = hasTabs && !showPdf;
    if (!showPdf && searchOpen) toggleSearchBar(false);
    btnPrint.disabled = !showPdf;
    sidebar.hidden = !prefs.sidebarOpen;
    const isSplit = tabStore.state.splitMode !== 'off' && showPdf;
    secondaryPane.hidden = !isSplit;
    bodyGrid.classList.toggle('is-sidebar-collapsed', !prefs.sidebarOpen);
    bodyGrid.classList.toggle('is-split', isSplit);
    notifyState();
  }

  function renderTabsBar() {
    clear(tabList);
    tabStore.state.tabs.forEach((tab) => {
      const selected = tab.id === tabStore.state.activeTabId;
      const tabBtn = el(
        'button',
        {
          type: 'button',
          role: 'tab',
          className: 'reader-tab',
          'aria-selected': String(selected),
          focusgroupstart: selected ? '' : null,
          onClick: async () => {
            tabStore.setActiveTab(tab.id);
            await activateCurrentTab();
          },
          onAuxclick: (e) => {
            if (e.button === 1) closeReaderTab(tab.id);
          }
        },
        isMarkdownTab(tab) ? el('span', { className: 'reader-tab-kind', 'aria-hidden': 'true' }, 'MD') : null,
        el('span', { className: 'reader-tab-title' }, `${tab.dirty ? '• ' : ''}${sanitizeDisplayText(tab.name, 60)}`),
        tab.dirty ? el('span', { className: 'visually-hidden' }, ' (ungespeichert)') : null
      );
      const closeBtn = el(
        'button',
        {
          type: 'button',
          className: 'reader-tab-close',
          'aria-label': `${sanitizeDisplayText(tab.name, 40)} schließen`,
          onClick: () => closeReaderTab(tab.id)
        },
        '×'
      );
      tabList.appendChild(el('div', { className: 'reader-tab-item', role: 'presentation' }, tabBtn, closeBtn));
      if (selected) {
        requestAnimationFrame(() => tabBtn.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
      }
    });
    if (syncTabListFallback) syncTabListFallback();
  }

  /** @returns {Promise<boolean>} false, wenn der Nutzer das Schließen abbricht */
  async function closeReaderTab(tabId, { skipConfirm = false } = {}) {
    const tab = tabStore.getTabById(tabId);
    if (!tab) return true;
    if (isMarkdownTab(tab) && tab.dirty && !skipConfirm) {
      const choice = await askDiscard(tab);
      if (choice === 'cancel') return false;
      if (choice === 'save') {
        const saved = await saveMarkdownTab(tab, false);
        if (!saved) return false;
      }
    }
    if (isMarkdownTab(tab)) {
      const pendingDoc = await markdownWorkspace.get(tabId);
      const mdDoc = pendingDoc ? await pendingDoc : null;
      const text = mdDoc ? mdDoc.getText() : tab.text ?? '';
      recentlyClosedTabs.push({
        kind: DOCUMENT_KINDS.MARKDOWN,
        name: tab.name,
        text,
        filePath: tab.filePath
      });
    } else if (tab.bytes) {
      recentlyClosedTabs.push({
        kind: DOCUMENT_KINDS.PDF,
        name: tab.name,
        bytes: tab.bytes,
        filePath: tab.filePath,
        currentPage: tab.currentPage || 1
      });
    }
    if (recentlyClosedTabs.length > 5) recentlyClosedTabs.shift();

    const doc = pdfDocsCache.get(tabId);
    if (doc) {
      pdfDocsCache.delete(tabId);
      await destroyPdfDoc(doc);
    }
    if (isMarkdownTab(tab)) await markdownWorkspace.dispose(tabId);
    tabStore.closeTab(tabId);
    await activateCurrentTab();
    return true;
  }

  async function reopenLastClosedTab() {
    const entry = recentlyClosedTabs.pop();
    if (!entry) return false;
    if (entry.kind === DOCUMENT_KINDS.MARKDOWN) {
      const bytes = new TextEncoder().encode(entry.text ?? '');
      await openDocumentInReader({ name: entry.name, bytes, filePath: entry.filePath, kind: DOCUMENT_KINDS.MARKDOWN });
    } else {
      const tab = await openDocumentInReader({ name: entry.name, bytes: entry.bytes, filePath: entry.filePath, kind: DOCUMENT_KINDS.PDF });
      if (tab && entry.currentPage > 1) {
        tab.currentPage = entry.currentPage;
        primaryViewport.scrollToPage(Math.min(tab.pageCount || entry.currentPage, entry.currentPage));
      }
    }
    announcePolite(`Tab „${sanitizeDisplayText(entry.name, 40)}“ wiederhergestellt.`);
    return true;
  }

  function updateSidebarActiveThumb(pageNumber) {
    sidebarScroll.querySelectorAll('.sidebar-thumb-btn').forEach((btn) => {
      if (Number(btn.dataset.page) === pageNumber) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });
  }

  async function renderSidebarContent() {
    clear(sidebarScroll);
    const tab = getActivePdfTab();
    if (!tab) return;
    const doc = await ensurePdfDocForTab(tab);

    if (prefs.sidebarTab === 'bookmarks') {
      const outline = await doc.getOutline().catch(() => []);
      if (!outline || outline.length === 0) {
        sidebarScroll.appendChild(el('p', { className: 'caption-copy' }, 'Keine Lesezeichen in diesem Dokument vorhanden.'));
        return;
      }
      const ul = el('ul', { className: 'bookmark-list' });
      const appendNodes = (nodes, depth = 0) => {
        for (const node of nodes) {
          const btn = el(
            'button',
            {
              type: 'button',
              className: 'bookmark-btn',
              style: `padding-left:${0.6 + depth * 0.85}rem`,
              onClick: async () => {
                let targetPage = 1;
                try {
                  let dest = node.dest;
                  if (typeof dest === 'string') dest = await doc.getDestination(dest);
                  if (Array.isArray(dest) && dest[0]) {
                    targetPage = (await doc.getPageIndex(dest[0])) + 1;
                  }
                } catch {
                  targetPage = 1;
                }
                jumpToPage(targetPage);
              }
            },
            sanitizeDisplayText(node.title || 'Abschnitt', 90)
          );
          ul.appendChild(el('li', {}, btn));
          if (Array.isArray(node.items) && node.items.length) appendNodes(node.items, depth + 1);
        }
      };
      appendNodes(outline);
      sidebarScroll.appendChild(ul);
      return;
    }

    // Thumbnails (lazy rendered when scrolled into sidebar view)
    const maxThumbs = Math.min(doc.numPages, 200);
    for (let p = 1; p <= maxThumbs; p++) {
      const c = el('canvas');
      const btn = el(
        'button',
        {
          type: 'button',
          className: 'sidebar-thumb-btn',
          dataset: { page: String(p) },
          'aria-current': p === tab.currentPage ? 'page' : null,
          onClick: () => jumpToPage(p)
        },
        c,
        el('span', {}, `Seite ${p}`)
      );
      sidebarScroll.appendChild(btn);
    }
    const thumbObs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const btn = entry.target;
          thumbObs.unobserve(btn);
          const p = Number(btn.dataset.page);
          const c = btn.querySelector('canvas');
          if (c) renderPdfPageToCanvas(doc, p, c, { scale: 0.25 }).catch(() => {});
        }
      },
      { root: sidebarScroll, rootMargin: '200px 0px' }
    );
    sidebarScroll.querySelectorAll('.sidebar-thumb-btn').forEach((b) => thumbObs.observe(b));
  }

  function switchSidebarTab(which) {
    prefs.sidebarTab = which;
    saveReaderPrefs({ sidebarTab: which });
    sidebarThumbsBtn.setAttribute('aria-selected', String(which === 'thumbs'));
    sidebarBookmarksBtn.setAttribute('aria-selected', String(which === 'bookmarks'));
    renderSidebarContent().catch(() => {});
  }

  async function renderSecondaryPane() {
    clear(splitTargetSelect);
    for (const t of tabStore.state.tabs.filter(isPdfTab)) {
      splitTargetSelect.appendChild(
        el('option', { value: t.id, selected: t.id === tabStore.state.splitSecondTabId }, sanitizeDisplayText(t.name, 40))
      );
    }
    if (tabStore.state.splitMode === 'off') return;
    const secondTab = tabStore.getTabById(tabStore.state.splitSecondTabId);
    const targetTab =
      tabStore.state.splitMode === 'same-doc'
        ? getActivePdfTab()
        : (isPdfTab(secondTab) ? secondTab : null) || getActivePdfTab();
    if (!targetTab) return;
    const doc = await ensurePdfDocForTab(targetTab);
    await secondaryViewport.setLayoutOptions({ readingMode: prefs.readingMode, viewMode: 'single' });
    await secondaryViewport.setDocument(doc, { initialPage: 1 });
  }

  async function activateCurrentTab() {
    renderTabsBar();
    syncBodyGridClasses();
    const tab = tabStore.getActiveTab();
    if (!tab) {
      markdownWorkspace.hide();
      pageNumInput.value = '1';
      pageTotalSpan.textContent = '/ 0';
      clear(sidebarScroll);
      return;
    }

    if (isMarkdownTab(tab)) {
      try {
        const mdDoc = await markdownWorkspace.show(tab);
        if (tabStore.state.activeTabId === tab.id) mdDoc.focus();
        announcePolite(`${tab.name} geöffnet (Markdown).`);
      } catch (err) {
        announceAlert(err instanceof Error ? err.message : 'Markdown-Editor konnte nicht geladen werden.');
      }
      return;
    }
    markdownWorkspace.hide();

    const doc = await ensurePdfDocForTab(tab);
    pageTotalSpan.textContent = `/ ${doc.numPages}`;
    pageNumInput.max = String(doc.numPages);
    pageNumInput.value = String(Math.min(doc.numPages, Math.max(1, tab.currentPage)));
    zoomLabelSpan.textContent =
      tab.zoomMode === 'fit-width' ? 'Breite' : tab.zoomMode === 'fit-page' ? 'Seite' : `${Math.round(tab.zoom * 100)} %`;

    await primaryViewport.setLayoutOptions({
      viewMode: prefs.viewMode,
      readingMode: prefs.readingMode,
      zoom: tab.zoom,
      zoomMode: tab.zoomMode,
      rotation: tab.rotation
    });
    await primaryViewport.setDocument(doc, { initialPage: Math.min(doc.numPages, tab.currentPage) });
    await renderSidebarContent();
    await renderSecondaryPane();
    announcePolite(`${tab.name} geöffnet, ${doc.numPages} Seiten.`);
  }

  function ensureNavHistory(tab) {
    if (!tab.navHistory) tab.navHistory = { back: [], forward: [] };
    return tab.navHistory;
  }

  function jumpToPage(targetPage, { recordHistory = true } = {}) {
    const tab = getActivePdfTab();
    if (!tab || !tab.pageCount) return;
    const clamped = Math.max(1, Math.min(tab.pageCount, targetPage));
    if (recordHistory && clamped !== tab.currentPage) {
      const hist = ensureNavHistory(tab);
      hist.back.push(tab.currentPage);
      if (hist.back.length > 50) hist.back.shift();
      hist.forward.length = 0;
    }
    primaryViewport.scrollToPage(clamped);
  }

  function navigateHistory(delta) {
    const tab = getActivePdfTab();
    if (!tab) return;
    const hist = ensureNavHistory(tab);
    if (delta < 0 && hist.back.length > 0) {
      const prevPage = hist.back.pop();
      hist.forward.push(tab.currentPage);
      jumpToPage(prevPage, { recordHistory: false });
    } else if (delta > 0 && hist.forward.length > 0) {
      const nextPage = hist.forward.pop();
      hist.back.push(tab.currentPage);
      jumpToPage(nextPage, { recordHistory: false });
    }
  }

  function jumpPageDelta(delta) {
    const tab = getActivePdfTab();
    if (!tab || !tab.pageCount) return;
    const next = Math.max(1, Math.min(tab.pageCount, tab.currentPage + delta));
    jumpToPage(next, { recordHistory: false });
  }

  function jumpToFirstPage() {
    jumpToPage(1);
  }

  function jumpToLastPage() {
    const tab = getActivePdfTab();
    if (!tab || !tab.pageCount) return;
    jumpToPage(tab.pageCount);
  }

  function focusPageInput() {
    if (!getActivePdfTab()) return;
    pageNumInput.focus();
    pageNumInput.select();
  }

  pageNumInput.addEventListener('change', () => {
    const tab = getActivePdfTab();
    if (!tab || !tab.pageCount) return;
    const n = Math.max(1, Math.min(tab.pageCount, Math.trunc(Number(pageNumInput.value) || 1)));
    jumpToPage(n);
  });

  async function adjustZoom(delta) {
    const tab = getActivePdfTab();
    if (!tab) return;
    const base = tab.zoomMode === 'custom' ? tab.zoom : primaryViewport.getResolvedScale();
    tab.zoom = Math.max(0.3, Math.min(3, Math.round((base + delta) * 100) / 100));
    tab.zoomMode = 'custom';
    zoomLabelSpan.textContent = `${Math.round(tab.zoom * 100)} %`;
    await primaryViewport.setLayoutOptions({ zoom: tab.zoom, zoomMode: 'custom' });
  }

  async function setActualSize() {
    const tab = getActivePdfTab();
    if (!tab) return;
    tab.zoom = 1;
    tab.zoomMode = 'custom';
    zoomLabelSpan.textContent = '100 %';
    await primaryViewport.setLayoutOptions({ zoom: 1, zoomMode: 'custom' });
  }

  async function setFitMode(mode) {
    const tab = getActivePdfTab();
    if (!tab) return;
    tab.zoomMode = mode;
    zoomLabelSpan.textContent = mode === 'fit-width' ? 'Breite' : 'Seite';
    await primaryViewport.setLayoutOptions({ zoomMode: mode });
  }

  async function rotateView(deltaDeg = 90) {
    const tab = getActivePdfTab();
    if (!tab) return;
    tab.rotation = (((tab.rotation + deltaDeg) % 360) + 360) % 360;
    await primaryViewport.setLayoutOptions({ rotation: tab.rotation });
  }

  async function switchTabDelta(delta) {
    const tabs = tabStore.state.tabs;
    if (tabs.length < 2) return;
    const idx = tabs.findIndex((t) => t.id === tabStore.state.activeTabId);
    const nextIdx = (Math.max(0, idx) + delta + tabs.length) % tabs.length;
    tabStore.setActiveTab(tabs[nextIdx].id);
    await activateCurrentTab();
  }

  async function switchTabByIndex(index) {
    const tabs = tabStore.state.tabs;
    if (!tabs.length) return;
    const targetIdx = index < 0 ? tabs.length - 1 : Math.min(tabs.length - 1, index);
    const target = tabs[targetIdx];
    if (!target || target.id === tabStore.state.activeTabId) return;
    tabStore.setActiveTab(target.id);
    await activateCurrentTab();
  }

  function cycleReadingMode() {
    const order = ['original', 'sepia', 'night'];
    const next = order[(order.indexOf(prefs.readingMode) + 1) % order.length];
    setReadingMode(next);
    const labels = { original: 'Original', sepia: 'Warm / Sepia', night: 'Nachtmodus' };
    announcePolite(`Lesemodus: ${labels[next]}`);
  }

  function cycleViewMode() {
    const order = ['single', 'two-page', 'book'];
    const next = order[(order.indexOf(prefs.viewMode) + 1) % order.length];
    setViewMode(next);
    const labels = { single: 'Einzelseite', 'two-page': 'Zwei Seiten', book: 'Buchansicht' };
    announcePolite(`Seitenlayout: ${labels[next]}`);
  }

  function toggleSidebar() {
    prefs.sidebarOpen = !prefs.sidebarOpen;
    saveReaderPrefs({ sidebarOpen: prefs.sidebarOpen });
    btnSidebar.setAttribute('aria-pressed', String(prefs.sidebarOpen));
    syncBodyGridClasses();
    primaryViewport.refit().catch(() => {});
  }

  function setViewMode(mode) {
    if (!['single', 'two-page', 'book'].includes(mode)) return;
    prefs.viewMode = mode;
    viewModeSelect.value = mode;
    saveReaderPrefs({ viewMode: mode });
    primaryViewport.setLayoutOptions({ viewMode: mode });
    notifyState();
  }

  function setReadingMode(mode) {
    if (!['original', 'sepia', 'night'].includes(mode)) return;
    prefs.readingMode = mode;
    readingModeSelect.value = mode;
    saveReaderPrefs({ readingMode: mode });
    primaryViewport.setLayoutOptions({ readingMode: mode });
    secondaryViewport.setLayoutOptions({ readingMode: mode });
    notifyState();
  }

  function setFullscreenReading(next, { requestNative = false } = {}) {
    fullscreenMode = Boolean(next);
    document.documentElement.classList.toggle('is-fullscreen-reading', fullscreenMode);
    btnFullscreenMode.setAttribute('aria-pressed', String(fullscreenMode));
    fullscreenExitBtn.hidden = !fullscreenMode;
    if (requestNative) {
      if (fullscreenMode && !document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (!fullscreenMode && document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
    }
    primaryViewport.refit().catch(() => {});
    secondaryViewport.refit().catch(() => {});
    notifyState();
  }

  function onNativeFullscreenChange() {
    if (!document.fullscreenElement && fullscreenMode) {
      setFullscreenReading(false, { requestNative: false });
    }
  }
  document.addEventListener('fullscreenchange', onNativeFullscreenChange);

  async function cycleSplitMode() {
    const tabs = tabStore.state.tabs.filter(isPdfTab);
    if (!tabs.length || !getActivePdfTab()) return;
    const next =
      tabStore.state.splitMode === 'off'
        ? (tabs.length > 1 ? 'two-tabs' : 'same-doc')
        : 'off';
    tabStore.setSplitMode(next);
    btnSplit.setAttribute('aria-pressed', String(next !== 'off'));
    syncBodyGridClasses();
    await primaryViewport.refit();
    await renderSecondaryPane();
  }

  function toggleSearchBar(forceState = null) {
    const next = forceState !== null ? forceState : !searchOpen;
    if (next && !getActivePdfTab()) return;
    searchOpen = next;
    searchBar.hidden = !searchOpen;
    btnSearchToggle.setAttribute('aria-pressed', String(searchOpen));
    if (searchOpen) {
      searchInput.focus();
      searchInput.select();
    } else {
      currentSearchQuery = '';
      currentMatches = [];
      currentMatchIdx = -1;
      searchStatus.textContent = '0 / 0';
      primaryViewport.setSearchHighlights({ query: '', matches: [], activeMatch: null });
    }
  }

  async function runSearch() {
    const tab = getActivePdfTab();
    if (!tab) return;
    const doc = await ensurePdfDocForTab(tab);
    const res = await searchPdfDocument(doc, searchInput.value);
    currentSearchQuery = res.query;
    currentMatches = res.matches;
    currentMatchIdx = currentMatches.length > 0 ? 0 : -1;
    searchStatus.textContent = currentMatches.length > 0 ? `1 / ${currentMatches.length}` : '0 / 0';
    await primaryViewport.setSearchHighlights({
      query: currentSearchQuery,
      matches: currentMatches,
      activeMatch: currentMatchIdx >= 0 ? currentMatches[currentMatchIdx] : null
    });
  }

  async function stepSearch(delta) {
    if (!currentMatches.length) {
      await runSearch();
      return;
    }
    currentMatchIdx = (currentMatchIdx + delta + currentMatches.length) % currentMatches.length;
    searchStatus.textContent = `${currentMatchIdx + 1} / ${currentMatches.length}`;
    await primaryViewport.setSearchHighlights({
      query: currentSearchQuery,
      matches: currentMatches,
      activeMatch: currentMatches[currentMatchIdx]
    });
  }

  let searchDebounceTimer = null;
  searchInput.addEventListener('input', () => {
    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(() => {
      runSearch();
    }, 120);
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (currentSearchQuery === searchInput.value.trim() && currentMatches.length > 0) {
        stepSearch(e.shiftKey ? -1 : 1);
      } else {
        runSearch();
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      toggleSearchBar(false);
      primaryViewport.element.focus({ preventScroll: true });
    }
  });

  function isSearchOpen() {
    return searchOpen || Boolean(root.querySelector('.md-document:not([hidden]) .reader-search-bar:not([hidden])'));
  }

  async function closeActiveSearch() {
    if (searchOpen) {
      toggleSearchBar(false);
      primaryViewport.element.focus({ preventScroll: true });
      return true;
    }
    const mdDoc = await markdownWorkspace.getActive();
    if (mdDoc?.isSearchOpen()) {
      mdDoc.closeSearch();
      return true;
    }
    return false;
  }

  async function stepPdfSearchOrOpen(delta) {
    if (!getActivePdfTab()) return;
    if (!searchOpen) {
      toggleSearchBar(true);
      return;
    }
    await stepSearch(delta);
  }

  async function stepMarkdownSearch(delta) {
    const mdDoc = await markdownWorkspace.getActive();
    if (!mdDoc) return;
    if (!mdDoc.isSearchOpen()) {
      mdDoc.openSearch();
    } else {
      mdDoc.stepSearch(delta);
    }
  }

  /** @returns {Promise<boolean>} true, wenn gespeichert wurde */
  async function saveMarkdownTab(tab, forceSaveAs) {
    try {
      const pendingDoc = await markdownWorkspace.get(tab.id);
      const mdDoc = pendingDoc ? await pendingDoc : null;
      const text = mdDoc ? mdDoc.getText() : tab.text ?? '';
      const res = await saveTextFile({
        text,
        defaultName: tab.name,
        existingPath: tab.filePath,
        fileHandle: tab.fileHandle,
        forceSaveAs
      });
      if (!res.saved) return false;
      if (mdDoc) mdDoc.markSaved(text);
      tabStore.updateTab(tab.id, {
        text,
        filePath: res.path || tab.filePath,
        fileHandle: res.fileHandle || tab.fileHandle,
        name: res.name || tab.name,
        dirty: false
      });
      renderTabsBar();
      announcePolite('Markdown gespeichert.');
      return true;
    } catch (err) {
      announceAlert(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
      return false;
    }
  }

  async function handleSave(forceSaveAs) {
    const tab = tabStore.getActiveTab();
    if (!tab) return;
    if (isMarkdownTab(tab)) {
      await saveMarkdownTab(tab, forceSaveAs);
      return;
    }
    try {
      const res = await savePdfFile({
        bytes: tab.bytes,
        defaultName: tab.name,
        existingPath: tab.filePath,
        forceSaveAs
      });
      if (res.saved) {
        tabStore.updateTab(tab.id, { filePath: res.path || tab.filePath, name: res.name || tab.name, dirty: false });
        renderTabsBar();
        announcePolite('PDF gespeichert.');
      }
    } catch (err) {
      announceAlert(err instanceof Error ? err.message : 'Speichern fehlgeschlagen.');
    }
  }

  async function handlePrint() {
    const tab = getActivePdfTab();
    if (!tab) return;
    const doc = await ensurePdfDocForTab(tab);
    await printDialog.open({ tab, doc });
  }

  // Drag & drop directly onto reader
  root.addEventListener('dragover', (e) => e.preventDefault());
  root.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = Array.from(e.dataTransfer?.files || []);
    if (!files.length) return;
    for (const f of files) {
      try {
        await openDocumentInReader({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
      } catch (err) {
        announceAlert(err.message);
      }
    }
  });

  syncShortcutHints(root);
  activateCurrentTab();

  return {
    element: root,
    openPdfInReader,
    openDocumentInReader,
    getActiveDocumentKind: () => {
      const tab = tabStore.getActiveTab();
      if (!tab) return null;
      return isMarkdownTab(tab) ? 'markdown' : 'pdf';
    },
    /** Namen der Tabs mit ungespeicherten Änderungen (für Fenster-Schließen und beforeunload). */
    getDirtyTabNames: () => tabStore.state.tabs.filter((t) => t.dirty).map((t) => t.name),
    openFilePicker,
    handleSave,
    handlePrint,
    closeActiveTab: () => {
      const tab = tabStore.getActiveTab();
      if (tab) closeReaderTab(tab.id);
    },
    reopenLastClosedTab,
    switchTabDelta,
    switchTabByIndex,
    closeAllTabs: async () => {
      const ids = tabStore.state.tabs.map((t) => t.id);
      for (const id of ids) {
        const doc = pdfDocsCache.get(id);
        if (doc) {
          pdfDocsCache.delete(id);
          await destroyPdfDoc(doc);
        }
        tabStore.closeTab(id);
      }
      await markdownWorkspace.disposeAll();
      await activateCurrentTab();
    },
    toggleSidebar,
    setViewMode,
    setReadingMode,
    cycleReadingMode,
    cycleViewMode,
    cycleSplitMode,
    toggleSearchBar,
    stepSearch: stepPdfSearchOrOpen,
    isSearchOpen,
    closeActiveSearch,
    openMarkdownSearch: async () => {
      const mdDoc = await markdownWorkspace.getActive();
      mdDoc?.openSearch();
    },
    stepMarkdownSearch,
    openMarkdownLinkDialog: async () => {
      const mdDoc = await markdownWorkspace.getActive();
      mdDoc?.openLinkDialog();
    },
    toggleMarkdownSource: async () => {
      const mdDoc = await markdownWorkspace.getActive();
      mdDoc?.toggleSourceMode();
    },
    rotateView,
    adjustZoom,
    setActualSize,
    setFitMode,
    jumpPageDelta,
    jumpToFirstPage,
    jumpToLastPage,
    focusPageInput,
    navigateHistory,
    scrollViewport: (dir) => primaryViewport.scrollByViewport(dir),
    canScrollHorizontally: () => primaryViewport.canScrollHorizontally(),
    setSpacePanMode: (active) => primaryViewport.setSpacePanMode(active),
    didPanSinceSpace: () => primaryViewport.didPanSinceSpace(),
    isFullscreen: () => fullscreenMode,
    exitFullscreen: () => setFullscreenReading(false, { requestNative: true }),
    toggleFullscreen: () => setFullscreenReading(!fullscreenMode, { requestNative: true }),
    handoffActiveToTool: (toolId) => {
      const tab = getActivePdfTab();
      onSendToTool(toolId, tab ? { name: tab.name, bytes: tab.bytes, filePath: tab.filePath } : null);
    },
    getMenuState,
    syncShortcutHints: () => {
      syncShortcutHints(root);
      markdownWorkspace.syncAllShortcutHints();
    },
    syncPrefsFromStorage: () => {
      const latest = loadReaderPrefs();
      prefs.rememberPosition = Boolean(latest.rememberPosition);
      rememberCheck.checked = prefs.rememberPosition;
    },
    cleanup: async () => {
      document.removeEventListener('fullscreenchange', onNativeFullscreenChange);
      document.documentElement.classList.remove('is-fullscreen-reading');
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      primaryViewport.destroy();
      secondaryViewport.destroy();
      printDialog.close();
      for (const [, doc] of pdfDocsCache) {
        await destroyPdfDoc(doc);
      }
      pdfDocsCache.clear();
      await markdownWorkspace.disposeAll();
    }
  };
}
