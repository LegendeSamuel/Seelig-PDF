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

export function createSettingsDialog({
  onPrefsChange = () => {},
  onAnnouncePolite = () => {}
} = {}) {
  const dialog = document.getElementById('settings-dialog');
  const body = document.getElementById('settings-dialog-body');

  function render() {
    if (!body) return;
    clear(body);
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

    const doneBtn = el('button', {
      type: 'button',
      id: 'settings-done-btn',
      className: 'cta-button cta-button--filled',
      command: 'close',
      commandfor: 'settings-dialog'
    }, 'Fertig');

    const form = el('form', {
      id: 'settings-form',
      className: 'form-stack',
      onSubmit: (e) => e.preventDefault()
    },
      closeFieldset,
      appFieldset,
      printFieldset,
      el('div', { className: 'result-actions' }, doneBtn)
    );

    body.appendChild(form);
  }

  function open() {
    if (!dialog || !body) return;
    render();
    if (!dialog.open) dialog.showModal();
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
