import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  findShortcutConflicts,
  formatShortcut,
  getShortcut,
  isCustomized,
  loadShortcuts,
  matchShortcut,
  normalizeBindingString,
  normalizeKeyEvent,
  resetAllShortcuts,
  resetShortcut,
  scopesOverlap,
  setShortcut
} from '../../src/ui/shortcuts.js';

function createMemoryStorage() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear()
  };
}

describe('Shortcut key normalization & formatting', () => {
  it('normalizes DE QWERTZ, US QWERTY, Numpad, function keys, and ignores AltGr/modifiers', () => {
    // DE QWERTZ Strg++ (unshifted +) and US Ctrl+Shift+= (Shift + Equal -> '+')
    expect(normalizeKeyEvent({ key: '+', code: 'BracketRight', ctrlKey: true })).toBe('Mod+Plus');
    expect(normalizeKeyEvent({ key: '+', code: 'Equal', ctrlKey: true, shiftKey: true })).toBe('Mod+Plus');
    expect(normalizeKeyEvent({ key: '=', code: 'Equal', ctrlKey: true })).toBe('Mod+Plus');
    expect(normalizeKeyEvent({ key: '+', code: 'NumpadAdd', ctrlKey: true })).toBe('Mod+Plus');

    // Minus & NumpadSubtract
    expect(normalizeKeyEvent({ key: '-', code: 'Slash', ctrlKey: true })).toBe('Mod+Minus');
    expect(normalizeKeyEvent({ key: '-', code: 'Minus', ctrlKey: true })).toBe('Mod+Minus');
    expect(normalizeKeyEvent({ key: '-', code: 'NumpadSubtract', ctrlKey: true })).toBe('Mod+Minus');

    // DE QWERTZ Z vs Y (uses e.key so Z is Z, not Y)
    expect(normalizeKeyEvent({ key: 'z', code: 'KeyY', ctrlKey: true })).toBe('Mod+Z');
    expect(normalizeKeyEvent({ key: 'y', code: 'KeyZ', ctrlKey: true })).toBe('Mod+Y');

    // Numpad digits, F-keys, Space, Arrows
    expect(normalizeKeyEvent({ key: '0', code: 'Numpad0', ctrlKey: true })).toBe('Mod+0');
    expect(normalizeKeyEvent({ key: 'F1', code: 'F1' })).toBe('F1');
    expect(normalizeKeyEvent({ key: 'F3', code: 'F3', shiftKey: true })).toBe('Shift+F3');
    expect(normalizeKeyEvent({ key: ' ', code: 'Space' })).toBe('Space');
    expect(normalizeKeyEvent({ key: 'ArrowLeft', code: 'ArrowLeft', altKey: true })).toBe('Alt+ArrowLeft');

    // Pure modifiers & AltGraph ignored
    expect(normalizeKeyEvent({ key: 'Control', code: 'ControlLeft', ctrlKey: true })).toBeNull();
    expect(normalizeKeyEvent({ key: 'Shift', code: 'ShiftLeft', shiftKey: true })).toBeNull();
    expect(normalizeKeyEvent({
      key: '@',
      code: 'KeyQ',
      ctrlKey: true,
      altKey: true,
      getModifierState: (m) => m === 'AltGraph'
    })).toBeNull();
  });

  it('normalizes binding strings and formats German/Mac labels', () => {
    expect(normalizeBindingString('ctrl+shift+s')).toBe('Mod+Shift+S');
    expect(normalizeBindingString('strg++')).toBe('Mod+Plus');
    expect(normalizeBindingString(null)).toBeNull();

    expect(formatShortcut('Mod+Shift+S', { isMac: false })).toBe('Strg+Umschalt+S');
    expect(formatShortcut('Mod+Plus', { isMac: false })).toBe('Strg++');
    expect(formatShortcut('Mod+Minus', { isMac: false })).toBe('Strg+−');
    expect(formatShortcut('Alt+ArrowLeft', { isMac: false })).toBe('Alt+←');
    expect(formatShortcut('Mod+Shift+S', { isMac: true })).toBe('⌘+⇧+S');
    expect(formatShortcut(null)).toBe('');
  });
});

describe('Shortcut scopes, persistence & matching', () => {
  const originalStorage = globalThis.localStorage;

  beforeEach(() => {
    globalThis.localStorage = createMemoryStorage();
  });

  afterEach(() => {
    globalThis.localStorage = originalStorage;
  });

  it('checks scope overlap accurately so PDF, Markdown, and Hub can share keys', () => {
    expect(scopesOverlap('global', 'pdf')).toBe(true);
    expect(scopesOverlap('document', 'pdf')).toBe(true);
    expect(scopesOverlap('document', 'markdown')).toBe(true);
    expect(scopesOverlap('document', 'hub')).toBe(false);
    expect(scopesOverlap('pdf', 'markdown')).toBe(false);
    expect(scopesOverlap('pdf', 'hub')).toBe(false);
    expect(scopesOverlap('pdf', 'tool')).toBe(false);

    // Default Mod+F exists in pdf, markdown, and hub without conflict
    expect(findShortcutConflicts('search-open', 'Mod+F')).toEqual([]);
    // Binding search-open to Mod+W conflicts with document-scoped tab-close
    expect(findShortcutConflicts('search-open', 'Mod+W').map((c) => c.id)).toContain('tab-close');
    // Binding file-open (global) to Mod+F conflicts with pdf, markdown, and hub
    expect(findShortcutConflicts('file-open', 'Mod+F').length).toBeGreaterThanOrEqual(3);
  });

  it('persists custom bindings, handles conflict overwrite, unbinding, and resets', () => {
    expect(getShortcut('view-sidebar')).toBe('F9');
    expect(isCustomized('view-sidebar')).toBe(false);

    const okRes = setShortcut('view-sidebar', 'Alt+B');
    expect(okRes.ok).toBe(true);
    expect(getShortcut('view-sidebar')).toBe('Alt+B');
    expect(isCustomized('view-sidebar')).toBe(true);

    // Conflict rejection without overwrite
    const conflictRes = setShortcut('view-sidebar', 'Mod+P');
    expect(conflictRes.ok).toBe(false);
    expect(conflictRes.conflicts.map((c) => c.id)).toEqual(['file-print']);
    expect(getShortcut('view-sidebar')).toBe('Alt+B');

    // Overwrite clears conflicting action
    const overwriteRes = setShortcut('view-sidebar', 'Mod+P', { overwriteConflicts: true });
    expect(overwriteRes.ok).toBe(true);
    expect(getShortcut('view-sidebar')).toBe('Mod+P');
    expect(getShortcut('file-print')).toBeNull();

    // Reset single vs reset all
    resetShortcut('view-sidebar');
    expect(getShortcut('view-sidebar')).toBe('F9');
    expect(getShortcut('file-print')).toBeNull();

    resetAllShortcuts();
    expect(loadShortcuts()['file-print']).toBe('Mod+P');
  });

  it('matches shortcuts per active scopes and respects input focus guards', () => {
    expect(matchShortcut({ key: 'f', code: 'KeyF', ctrlKey: true }, ['global', 'document', 'pdf'])).toBe('search-open');
    expect(matchShortcut({ key: 'f', code: 'KeyF', ctrlKey: true }, ['global', 'document', 'markdown'])).toBe('md-search');
    expect(matchShortcut({ key: 'f', code: 'KeyF', ctrlKey: true }, ['global', 'hub'])).toBe('hub-search');
    expect(matchShortcut({ key: 'k', code: 'KeyK', ctrlKey: true }, ['global', 'document', 'markdown'])).toBe('md-link');
    expect(matchShortcut({ key: 'k', code: 'KeyK', ctrlKey: true }, ['global', 'document', 'pdf'])).toBeNull();

    // Input focus guards: F3 works in search input, R and Mod+Z (noInput) are skipped
    expect(matchShortcut({ key: 'F3', code: 'F3' }, ['global', 'document', 'pdf'], { isInputFocused: true })).toBe('search-next');
    expect(matchShortcut({ key: 'r', code: 'KeyR' }, ['global', 'document', 'pdf'], { isInputFocused: true })).toBeNull();
    expect(matchShortcut({ key: 'z', code: 'KeyZ', ctrlKey: true }, ['global', 'tool'], { isInputFocused: true })).toBeNull();
  });
});
