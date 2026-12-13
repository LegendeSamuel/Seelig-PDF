import { clear, el } from './dom.js';
import { isDesktopApp } from '../platform/bridge.js';
import {
  clearSavedReadingPositions,
  loadReaderPrefs,
  saveReaderPrefs
} from '../reader/tab-store.js';
import { clearPrintPrefs } from '../reader/print-layout.js';
import { sanitizeDisplayText } from '../security/sanitize.js';
import { getAutoUpdateOptIn, setAutoUpdateOptIn } from './updater-dialog.js';
import { wireRovingFocusFallback } from './roving-focus.js';
import {
  FIXED_GESTURES,
  SCOPE_LABELS,
  SHORTCUT_CATEGORIES,
  SHORTCUT_DEFINITIONS,
  formatShortcut,
  formatShortcutParts,
  isCustomized,
  loadShortcuts,
  normalizeKeyEvent,
  resetAllShortcuts,
  resetShortcut,
  setShortcut
} from './shortcuts.js';

function renderKeyChips(binding) {
  const parts = formatShortcutParts(binding);
  if (!parts.length) {
    return el('span', { className: 'shortcut-unbound' }, 'Nicht belegt');
  }
  const wrap = el('span', { className: 'shortcut-keys' });
  parts.forEach((part, idx) => {
    if (idx > 0) wrap.appendChild(el('span', { className: 'shortcut-plus', 'aria-hidden': 'true' }, '+'));
    wrap.appendChild(el('kbd', { className: 'shortcut-kbd' }, part));
  });
  return wrap;
}

function renderFixedKeyList(keys) {
  const wrap = el('span', { className: 'shortcut-keys' });
  keys.forEach((k, idx) => {
    if (idx > 0) wrap.appendChild(el('span', { className: 'shortcut-plus', 'aria-hidden': 'true' }, '+'));
    wrap.appendChild(el('kbd', { className: 'shortcut-kbd' }, k));
  });
  return wrap;
}

export function createSettingsDialog({
  onPrefsChange = () => {},
  onShortcutsChange = () => {},
  onAnnouncePolite = () => {}
} = {}) {
  const dialog = document.getElementById('settings-dialog');
  const body = document.getElementById('settings-dialog-body');

  let activeTab = 'general';
  let shortcutQuery = '';
  let recordingActionId = null;
  let pendingConflict = null;
  let shortcutsListHost = null;
  let shortcutSearchInput = null;
  let resetAllBtn = null;

  function onRecordKeyDown(e) {
    if (!recordingActionId) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      const targetId = recordingActionId;
      stopRecording();
      renderShortcutsList();
      shortcutsListHost?.querySelector(`[data-shortcut-edit="${targetId}"]`)?.focus();
      onAnnouncePolite('Tastenaufnahme abgebrochen.');
      return;
    }

    const binding = normalizeKeyEvent(e);
    if (!binding) return;

    const targetId = recordingActionId;
    const res = setShortcut(targetId, binding);
    stopRecording();
    if (res.ok) {
      pendingConflict = null;
      onShortcutsChange();
      renderShortcutsList();
      shortcutsListHost?.querySelector(`[data-shortcut-edit="${targetId}"]`)?.focus();
      onAnnouncePolite(`Tastenkürzel gespeichert: ${formatShortcut(binding)}.`);
    } else {
      pendingConflict = { id: targetId, binding, conflicts: res.conflicts };
      renderShortcutsList();
      shortcutsListHost?.querySelector('#shortcut-conflict-overwrite')?.focus();
      onAnnouncePolite(`Konflikt: ${formatShortcut(binding)} wird bereits verwendet.`);
    }
  }

  function onDialogCancel(e) {
    if (!recordingActionId) return;
    e.preventDefault();
    const targetId = recordingActionId;
    stopRecording();
    renderShortcutsList();
    shortcutsListHost?.querySelector(`[data-shortcut-edit="${targetId}"]`)?.focus();
    onAnnouncePolite('Tastenaufnahme abgebrochen.');
  }

  function startRecording(actionId) {
    stopRecording();
    pendingConflict = null;
    recordingActionId = actionId;
    window.addEventListener('keydown', onRecordKeyDown, { capture: true });
    dialog?.addEventListener('cancel', onDialogCancel);
    renderShortcutsList();
    onAnnouncePolite('Bitte gewünschte Tastenkombination drücken oder Esc zum Abbrechen.');
  }

  function stopRecording() {
    if (!recordingActionId) return;
    recordingActionId = null;
    window.removeEventListener('keydown', onRecordKeyDown, { capture: true });
    dialog?.removeEventListener('cancel', onDialogCancel);
  }

  if (dialog) {
    dialog.addEventListener('close', () => {
      stopRecording();
      pendingConflict = null;
    });
  }

  function renderShortcutsList() {
    if (!shortcutsListHost) return;
    clear(shortcutsListHost);

    const map = loadShortcuts();
    const q = shortcutQuery.trim().toLowerCase();
    const anyCustomized = SHORTCUT_DEFINITIONS.some((d) => isCustomized(d.id));
    if (resetAllBtn) resetAllBtn.disabled = !anyCustomized;

    let renderedCount = 0;

    for (const cat of SHORTCUT_CATEGORIES) {
      const items = SHORTCUT_DEFINITIONS.filter((def) => {
        if (def.category !== cat.id) return false;
        if (!q) return true;
        const formatted = formatShortcut(map[def.id]).toLowerCase();
        const scopeLabel = (SCOPE_LABELS[def.scope] || '').toLowerCase();
        return (
          def.label.toLowerCase().includes(q) ||
          formatted.includes(q) ||
          scopeLabel.includes(q)
        );
      });
      if (!items.length) continue;
      renderedCount += items.length;

      const rows = items.map((def) => {
        const currentBinding = map[def.id];
        const isRecording = recordingActionId === def.id;
        const customized = isCustomized(def.id);

        const editBtn = el(
          'button',
          {
            type: 'button',
            className: `tb-btn ${isRecording ? 'shortcut-recording' : ''}`.trim(),
            dataset: { shortcutEdit: def.id },
            'aria-pressed': String(isRecording),
            'aria-label': isRecording
              ? `Aufnahme für „${def.label}“ abbrechen`
              : `Kürzel für „${def.label}“ ändern`,
            onClick: () => {
              if (isRecording) {
                stopRecording();
                renderShortcutsList();
              } else {
                startRecording(def.id);
              }
            }
          },
          isRecording ? 'Taste drücken …' : 'Ändern'
        );

        const clearBtn = el(
          'button',
          {
            type: 'button',
            className: 'tb-btn',
            dataset: { shortcutClear: def.id },
            disabled: !currentBinding,
            'aria-label': `Kürzel für „${def.label}“ entfernen`,
            onClick: () => {
              stopRecording();
              pendingConflict = null;
              setShortcut(def.id, null);
              onShortcutsChange();
              renderShortcutsList();
              onAnnouncePolite(`Kürzel für „${def.label}“ entfernt.`);
            }
          },
          'Leeren'
        );

        const resetBtn = el(
          'button',
          {
            type: 'button',
            className: 'tb-btn',
            dataset: { shortcutReset: def.id },
            disabled: !customized,
            'aria-label': `Kürzel für „${def.label}“ zurücksetzen`,
            onClick: () => {
              stopRecording();
              pendingConflict = null;
              resetShortcut(def.id);
              onShortcutsChange();
              renderShortcutsList();
              onAnnouncePolite(`Kürzel für „${def.label}“ zurückgesetzt.`);
            }
          },
          'Zurücksetzen'
        );

        const conflictEl =
          pendingConflict && pendingConflict.id === def.id
            ? el(
                'div',
                { className: 'shortcut-conflict', role: 'alert' },
                el(
                  'span',
                  {},
                  `${formatShortcut(pendingConflict.binding)} wird bereits verwendet von: ${pendingConflict.conflicts.map((c) => `„${c.label}“`).join(', ')}.`
                ),
                el(
                  'div',
                  { className: 'shortcut-conflict-actions' },
                  el(
                    'button',
                    {
                      type: 'button',
                      id: 'shortcut-conflict-overwrite',
                      className: 'tb-btn',
                      onClick: () => {
                        const { id, binding } = pendingConflict;
                        pendingConflict = null;
                        setShortcut(id, binding, { overwriteConflicts: true });
                        onShortcutsChange();
                        renderShortcutsList();
                        onAnnouncePolite(`Kürzel „${formatShortcut(binding)}“ übernommen.`);
                      }
                    },
                    'Überschreiben'
                  ),
                  el(
                    'button',
                    {
                      type: 'button',
                      id: 'shortcut-conflict-cancel',
                      className: 'tb-btn',
                      onClick: () => {
                        pendingConflict = null;
                        renderShortcutsList();
                      }
                    },
                    'Abbrechen'
                  )
                )
              )
            : null;

        return el(
          'div',
          { className: 'shortcut-row', dataset: { shortcutId: def.id } },
          el(
            'div',
            { className: 'shortcut-info' },
            el('span', { className: 'shortcut-action-label' }, def.label),
            el('span', { className: 'shortcut-scope-badge' }, SCOPE_LABELS[def.scope] || def.scope)
          ),
          el('div', { className: 'shortcut-binding-cell' }, renderKeyChips(currentBinding)),
          el('div', { className: 'shortcut-actions' }, editBtn, clearBtn, resetBtn),
          conflictEl
        );
      });

      shortcutsListHost.appendChild(
        el(
          'fieldset',
          { className: 'radio-fieldset shortcut-group' },
          el('legend', {}, cat.label),
          ...rows
        )
      );
    }

    if (renderedCount === 0) {
      shortcutsListHost.appendChild(
        el('p', { className: 'muted-copy' }, 'Keine passenden Tastaturkürzel gefunden.')
      );
    }

    const fixedItems = FIXED_GESTURES.filter((g) => {
      if (!q) return true;
      const joined = [...g.keys, ...(g.altKeys || []), g.description].join(' ').toLowerCase();
      return joined.includes(q);
    });

    if (fixedItems.length > 0) {
      shortcutsListHost.appendChild(
        el(
          'fieldset',
          { className: 'radio-fieldset shortcut-group' },
          el('legend', {}, 'Maus, Trackpad & feste Kürzel'),
          ...fixedItems.map((g) => {
            const keysWrap = el('div', { className: 'shortcut-binding-cell' }, renderFixedKeyList(g.keys));
            if (g.altKeys?.length) {
              keysWrap.appendChild(el('span', { className: 'caption-copy' }, ' / '));
              keysWrap.appendChild(renderFixedKeyList(g.altKeys));
            }
            return el(
              'div',
              { className: 'shortcut-row shortcut-row--fixed' },
              el('div', { className: 'shortcut-info' }, el('span', { className: 'shortcut-action-label' }, g.description)),
              keysWrap
            );
          })
        )
      );
    }
  }

  function render() {
    if (!body) return;
    clear(body);
    stopRecording();
    pendingConflict = null;

    const prefs = loadReaderPrefs();

    const closeFieldset = el('fieldset', { className: 'radio-fieldset' },
      el('legend', {}, 'Verhalten beim Schließen mehrerer Tabs')
    );

    const closeOptions = [
      { value: 'ask', label: 'Jedes Mal nachfragen (Standard)' },
      { value: 'close-all', label: 'Alle Tabs und Fenster direkt schließen' },
      { value: 'close-current', label: 'Nur den aktiven Tab schließen (Fenster offen lassen)' }
    ];
    closeOptions.forEach((opt, idx) => {
      const id = `settings-close-behavior-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'multiTabCloseBehavior',
        value: opt.value,
        checked: prefs.multiTabCloseBehavior === opt.value,
        onChange: () => {
          saveReaderPrefs({ multiTabCloseBehavior: opt.value });
          onPrefsChange();
          onAnnouncePolite('Schließverhalten gespeichert.');
        }
      });
      closeFieldset.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });

    const rememberPosCheck = el('input', {
      type: 'checkbox',
      id: 'settings-remember-pos',
      checked: Boolean(prefs.rememberPosition),
      onChange: () => {
        saveReaderPrefs({ rememberPosition: rememberPosCheck.checked });
        if (!rememberPosCheck.checked) clearSavedReadingPositions();
        onPrefsChange();
      }
    });

    const appFieldset = el('fieldset', { className: 'radio-fieldset' },
      el('legend', {}, 'Reader & App'),
      el('label', { htmlFor: 'settings-remember-pos', className: 'choice-row' },
        rememberPosCheck,
        'Leseposition pro Dokument lokal merken'
      )
    );

    if (isDesktopApp()) {
      const autoUpdateCheck = el('input', {
        type: 'checkbox',
        id: 'settings-auto-updates',
        checked: getAutoUpdateOptIn(),
        onChange: () => {
          setAutoUpdateOptIn(autoUpdateCheck.checked);
          onPrefsChange();
        }
      });
      appFieldset.appendChild(
        el('label', { htmlFor: 'settings-auto-updates', className: 'choice-row' },
          autoUpdateCheck,
          'Beim Start automatisch nach Updates suchen (Installation erst nach Bestätigung)'
        )
      );
    }

    const printStatusMsg = el('span', { className: 'form-hint' }, '');
    const resetPrintBtn = el('button', {
      type: 'button',
      id: 'settings-reset-print-btn',
      className: 'cta-button cta-button--ghost',
      onClick: () => {
        clearPrintPrefs();
        printStatusMsg.textContent = 'Gespeicherte Druckeinstellungen wurden auf Standard (DIN A4, 100 %, mittig) zurückgesetzt.';
        onAnnouncePolite('Druckeinstellungen zurückgesetzt.');
      }
    }, 'Gespeicherte Druckeinstellungen zurücksetzen');

    const printFieldset = el('fieldset', { className: 'radio-fieldset' },
      el('legend', {}, 'Druckeinstellungen'),
      el('p', { className: 'form-hint' }, 'Papierformat, Skalierung und Positionierung werden beim Drucken lokal gemerkt.'),
      resetPrintBtn,
      printStatusMsg
    );

    const form = el('form', {
      id: 'settings-form',
      className: 'form-stack',
      onSubmit: (e) => e.preventDefault()
    },
      closeFieldset,
      appFieldset,
      printFieldset
    );

    shortcutSearchInput = el('input', {
      type: 'search',
      id: 'shortcut-search-input',
      className: 'shortcut-search-input',
      value: shortcutQuery,
      placeholder: 'Aktion oder Taste filtern …',
      onInput: () => {
        shortcutQuery = shortcutSearchInput.value;
        renderShortcutsList();
      }
    });

    resetAllBtn = el('button', {
      type: 'button',
      id: 'shortcuts-reset-all-btn',
      className: 'cta-button cta-button--ghost',
      onClick: () => {
        stopRecording();
        pendingConflict = null;
        resetAllShortcuts();
        onShortcutsChange();
        renderShortcutsList();
        onAnnouncePolite('Alle Tastaturkürzel auf Standard zurückgesetzt.');
      }
    }, 'Alle zurücksetzen');

    shortcutsListHost = el('div', { className: 'form-stack' });
    renderShortcutsList();

    const shortcutsPanelContent = el(
      'div',
      { className: 'form-stack' },
      el(
        'div',
        { className: 'shortcuts-toolbar' },
        el('label', { htmlFor: 'shortcut-search-input', className: 'visually-hidden' }, 'Tastaturkürzel filtern'),
        shortcutSearchInput,
        resetAllBtn
      ),
      el('p', { className: 'form-hint' }, 'Klicke auf „Ändern“ und drücke die gewünschte Tastenkombination. Alle Kürzel werden lokal im Browser gespeichert.'),
      shortcutsListHost
    );

    const panelGeneral = el(
      'div',
      {
        id: 'settings-panel-general',
        role: 'tabpanel',
        'aria-labelledby': 'settings-tab-general',
        hidden: activeTab !== 'general'
      },
      form
    );

    const panelShortcuts = el(
      'div',
      {
        id: 'settings-panel-shortcuts',
        role: 'tabpanel',
        'aria-labelledby': 'settings-tab-shortcuts',
        hidden: activeTab !== 'shortcuts'
      },
      shortcutsPanelContent
    );

    let syncTabFocus = null;
    const tabGeneral = el(
      'button',
      {
        type: 'button',
        id: 'settings-tab-general',
        className: 'settings-tab',
        role: 'tab',
        'aria-selected': String(activeTab === 'general'),
        focusgroupstart: activeTab === 'general' ? '' : null,
        onClick: () => selectTab('general'),
        onFocus: () => selectTab('general')
      },
      'Allgemein'
    );

    const tabShortcuts = el(
      'button',
      {
        type: 'button',
        id: 'settings-tab-shortcuts',
        className: 'settings-tab',
        role: 'tab',
        'aria-selected': String(activeTab === 'shortcuts'),
        focusgroupstart: activeTab === 'shortcuts' ? '' : null,
        onClick: () => selectTab('shortcuts'),
        onFocus: () => selectTab('shortcuts')
      },
      'Tastaturkürzel'
    );

    const tablist = el(
      'div',
      {
        className: 'settings-tablist',
        role: 'tablist',
        focusgroup: 'tablist nomemory',
        'aria-label': 'Einstellungsbereiche'
      },
      tabGeneral,
      tabShortcuts
    );
    syncTabFocus = wireRovingFocusFallback(tablist, () => [tabGeneral, tabShortcuts]);
    if (syncTabFocus) syncTabFocus(activeTab === 'general' ? tabGeneral : tabShortcuts);

    function selectTab(next) {
      if (next === activeTab) return;
      stopRecording();
      pendingConflict = null;
      activeTab = next;
      tabGeneral.setAttribute('aria-selected', String(next === 'general'));
      tabShortcuts.setAttribute('aria-selected', String(next === 'shortcuts'));
      tabGeneral.toggleAttribute('focusgroupstart', next === 'general');
      tabShortcuts.toggleAttribute('focusgroupstart', next === 'shortcuts');
      panelGeneral.hidden = next !== 'general';
      panelShortcuts.hidden = next !== 'shortcuts';
      if (syncTabFocus) syncTabFocus(next === 'general' ? tabGeneral : tabShortcuts);
    }

    const doneBtn = el('button', {
      type: 'button',
      id: 'settings-done-btn',
      className: 'cta-button cta-button--filled',
      command: 'close',
      commandfor: 'settings-dialog'
    }, 'Fertig');

    body.append(
      tablist,
      panelGeneral,
      panelShortcuts,
      el('div', { className: 'result-actions' }, doneBtn)
    );
  }

  function open(initialTab = 'general') {
    if (!dialog || !body) return;
    activeTab = initialTab === 'shortcuts' ? 'shortcuts' : 'general';
    render();
    if (!dialog.open) dialog.showModal();
    if (activeTab === 'shortcuts') {
      shortcutSearchInput?.focus();
    }
  }

  return { open };
}

export function createCloseTabsDialog({
  tabStore,
  onCloseActiveTab = () => {},
  onCloseAll = () => {},
  onPrefsChange = () => {}
} = {}) {
  const dialog = document.getElementById('close-tabs-dialog');
  const body = document.getElementById('close-tabs-dialog-body');

  function handleCloseRequest() {
    const tabs = tabStore?.state?.tabs || [];
    const dirtyTabs = tabs.filter((t) => t.dirty);
    if (dirtyTabs.length > 0 && dialog && body) {
      showUnsavedWarning(dirtyTabs);
      return;
    }
    if (tabs.length <= 1) {
      onCloseAll();
      return;
    }

    const prefs = loadReaderPrefs();
    if (prefs.multiTabCloseBehavior === 'close-all') {
      onCloseAll();
      return;
    }
    if (prefs.multiTabCloseBehavior === 'close-current') {
      onCloseActiveTab();
      return;
    }

    if (!dialog || !body) {
      onCloseAll();
      return;
    }

    clear(body);
    const activeTab = tabStore.getActiveTab();
    const activeName = sanitizeDisplayText(activeTab?.name || 'Aktiver Tab', 60);

    const rememberCheck = el('input', {
      type: 'checkbox',
      id: 'close-tabs-remember'
    });

    const cancelBtn = el('button', {
      type: 'button',
      id: 'close-tabs-cancel-btn',
      className: 'cta-button cta-button--ghost',
      autofocus: true,
      onClick: () => {
        if (dialog.open) dialog.close();
      }
    }, 'Abbrechen');

    const closeCurrentBtn = el('button', {
      type: 'button',
      id: 'close-tabs-current-btn',
      className: 'cta-button cta-button--ghost',
      onClick: () => {
        if (rememberCheck.checked) {
          saveReaderPrefs({ multiTabCloseBehavior: 'close-current' });
          onPrefsChange();
        }
        if (dialog.open) dialog.close();
        onCloseActiveTab();
      }
    }, 'Nur aktuellen Tab schließen');

    const closeAllBtn = el('button', {
      type: 'button',
      id: 'close-tabs-all-btn',
      className: 'cta-button cta-button--filled',
      onClick: () => {
        if (rememberCheck.checked) {
          saveReaderPrefs({ multiTabCloseBehavior: 'close-all' });
          onPrefsChange();
        }
        if (dialog.open) dialog.close();
        onCloseAll();
      }
    }, 'Alle Tabs schließen');

    body.append(
      el('p', { className: 'muted-copy' },
        `Es sind aktuell ${tabs.length} Tabs geöffnet (aktiv: „${activeName}“). Möchtest du alle Tabs und das Fenster schließen oder nur den aktuellen Tab schließen?`
      ),
      el('label', { htmlFor: 'close-tabs-remember', className: 'choice-row' },
        rememberCheck,
        'Entscheidung merken (jederzeit in den Einstellungen änderbar)'
      ),
      el('div', { className: 'result-actions' },
        cancelBtn,
        closeCurrentBtn,
        closeAllBtn
      )
    );

    if (!dialog.open) dialog.showModal();
  }

  function showUnsavedWarning(dirtyTabs) {
    clear(body);
    const names = dirtyTabs.map((t) => `„${sanitizeDisplayText(t.name, 60)}“`).join(', ');
    body.append(
      el('p', { className: 'muted-copy' },
        `Ungespeicherte Änderungen in ${names}. Beim Schließen gehen sie verloren. Speichere die Datei vorher mit Strg+S.`
      ),
      el('div', { className: 'result-actions' },
        el('button', {
          type: 'button',
          className: 'cta-button cta-button--filled',
          autofocus: true,
          onClick: () => {
            if (dialog.open) dialog.close();
          }
        }, 'Zurück zum Dokument'),
        el('button', {
          type: 'button',
          id: 'close-tabs-discard-btn',
          className: 'cta-button cta-button--ghost',
          onClick: () => {
            if (dialog.open) dialog.close();
            onCloseAll();
          }
        }, 'Ohne Speichern schließen')
      )
    );
    if (!dialog.open) dialog.showModal();
  }

  return { handleCloseRequest };
}
