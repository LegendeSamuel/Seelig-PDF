const STORAGE_KEY = 'seelig-pdf-shortcuts';

export const SCOPE_LABELS = Object.freeze({
  global: 'Überall',
  document: 'Reader (alle Tabs)',
  pdf: 'PDF-Reader',
  markdown: 'Markdown-Editor',
  hub: 'Werkzeug-Übersicht',
  tool: 'PDF-Werkzeug'
});

export const SHORTCUT_CATEGORIES = Object.freeze([
  { id: 'general', label: 'Allgemein & Datei' },
  { id: 'tabs', label: 'Tabs' },
  { id: 'view', label: 'PDF-Zoom & Ansicht' },
  { id: 'navigation', label: 'PDF-Navigation & Suche' },
  { id: 'markdown', label: 'Markdown-Editor' },
  { id: 'tools', label: 'Werkzeuge & Hub' }
]);

export const SHORTCUT_DEFINITIONS = Object.freeze([
  // 1. Allgemein & Datei
  { id: 'file-open', category: 'general', scope: 'global', label: 'Datei öffnen …', defaultBinding: 'Mod+O' },
  { id: 'file-save', category: 'general', scope: 'document', label: 'Speichern', defaultBinding: 'Mod+S' },
  { id: 'file-save-as', category: 'general', scope: 'document', label: 'Speichern unter …', defaultBinding: 'Mod+Shift+S' },
  { id: 'file-print', category: 'general', scope: 'pdf', label: 'Drucken …', defaultBinding: 'Mod+P' },
  { id: 'open-settings', category: 'general', scope: 'global', label: 'Einstellungen öffnen', defaultBinding: 'Mod+,' },
  { id: 'open-shortcuts', category: 'general', scope: 'global', label: 'Tastaturkürzel öffnen', defaultBinding: 'F1' },
  { id: 'go-hub', category: 'general', scope: 'global', label: 'Werkzeug-Übersicht öffnen', defaultBinding: 'Alt+H' },
  { id: 'go-reader', category: 'general', scope: 'global', label: 'PDF-Reader öffnen', defaultBinding: 'Alt+R' },

  // 2. Tabs
  { id: 'tab-close', category: 'tabs', scope: 'document', label: 'Aktiven Tab schließen', defaultBinding: 'Mod+W' },
  { id: 'tab-next', category: 'tabs', scope: 'document', label: 'Nächster Tab', defaultBinding: 'Mod+Tab' },
  { id: 'tab-prev', category: 'tabs', scope: 'document', label: 'Vorheriger Tab', defaultBinding: 'Mod+Shift+Tab' },
  { id: 'tab-reopen', category: 'tabs', scope: 'document', label: 'Zuletzt geschlossenen Tab wiederherstellen', defaultBinding: 'Mod+Shift+T' },

  // 3. PDF-Zoom & Ansicht
  { id: 'zoom-in', category: 'view', scope: 'pdf', label: 'Vergrößern', defaultBinding: 'Mod+Plus' },
  { id: 'zoom-out', category: 'view', scope: 'pdf', label: 'Verkleinern', defaultBinding: 'Mod+Minus' },
  { id: 'zoom-fit-width', category: 'view', scope: 'pdf', label: 'An Seitenbreite anpassen', defaultBinding: 'Mod+0' },
  { id: 'zoom-actual', category: 'view', scope: 'pdf', label: 'Originalgröße (100 %)', defaultBinding: 'Mod+1' },
  { id: 'zoom-fit-page', category: 'view', scope: 'pdf', label: 'Ganze Seite einpassen', defaultBinding: 'Mod+2' },
  { id: 'view-rotate-cw', category: 'view', scope: 'pdf', label: 'Um 90° im Uhrzeigersinn drehen', defaultBinding: 'R', noInput: true },
  { id: 'view-rotate-ccw', category: 'view', scope: 'pdf', label: 'Um 90° gegen den Uhrzeigersinn drehen', defaultBinding: 'Shift+R', noInput: true },
  { id: 'view-sidebar', category: 'view', scope: 'pdf', label: 'Seitenleiste ein-/ausblenden', defaultBinding: 'F9' },
  { id: 'view-split', category: 'view', scope: 'pdf', label: 'Split-View umschalten', defaultBinding: 'Alt+S' },
  { id: 'view-fullscreen', category: 'view', scope: 'global', label: 'Vollansicht ein-/ausschalten', defaultBinding: 'F11' },
  { id: 'view-cycle-reading', category: 'view', scope: 'pdf', label: 'Lesemodus wechseln', defaultBinding: 'Alt+N' },
  { id: 'view-cycle-layout', category: 'view', scope: 'pdf', label: 'Seitenlayout wechseln', defaultBinding: 'Alt+L' },

  // 4. PDF-Navigation & Suche
  { id: 'nav-prev-page', category: 'navigation', scope: 'pdf', label: 'Vorherige Seite', defaultBinding: 'ArrowLeft', noInput: true },
  { id: 'nav-next-page', category: 'navigation', scope: 'pdf', label: 'Nächste Seite', defaultBinding: 'ArrowRight', noInput: true },
  { id: 'nav-first-page', category: 'navigation', scope: 'pdf', label: 'Erste Seite', defaultBinding: 'Home', noInput: true },
  { id: 'nav-last-page', category: 'navigation', scope: 'pdf', label: 'Letzte Seite', defaultBinding: 'End', noInput: true },
  { id: 'nav-goto-page', category: 'navigation', scope: 'pdf', label: 'Gehe zu Seite …', defaultBinding: 'Mod+G' },
  { id: 'nav-history-back', category: 'navigation', scope: 'pdf', label: 'Sprungverlauf zurück', defaultBinding: 'Alt+ArrowLeft' },
  { id: 'nav-history-forward', category: 'navigation', scope: 'pdf', label: 'Sprungverlauf vor', defaultBinding: 'Alt+ArrowRight' },
  { id: 'search-open', category: 'navigation', scope: 'pdf', label: 'Im PDF suchen', defaultBinding: 'Mod+F' },
  { id: 'search-next', category: 'navigation', scope: 'pdf', label: 'Nächster Suchtreffer', defaultBinding: 'F3' },
  { id: 'search-prev', category: 'navigation', scope: 'pdf', label: 'Vorheriger Suchtreffer', defaultBinding: 'Shift+F3' },

  // 5. Markdown-Editor
  { id: 'md-search', category: 'markdown', scope: 'markdown', label: 'Im Markdown suchen', defaultBinding: 'Mod+F' },
  { id: 'md-search-next', category: 'markdown', scope: 'markdown', label: 'Nächster Treffer im Markdown', defaultBinding: 'F3' },
  { id: 'md-search-prev', category: 'markdown', scope: 'markdown', label: 'Vorheriger Treffer im Markdown', defaultBinding: 'Shift+F3' },
  { id: 'md-link', category: 'markdown', scope: 'markdown', label: 'Link einfügen / bearbeiten', defaultBinding: 'Mod+K' },
  { id: 'md-toggle-source', category: 'markdown', scope: 'markdown', label: 'Quelltext-Ansicht umschalten', defaultBinding: 'Mod+Shift+M' },

  // 6. Werkzeuge & Hub
  { id: 'hub-search', category: 'tools', scope: 'hub', label: 'Werkzeug suchen', defaultBinding: 'Mod+F' },
  { id: 'tool-undo-box', category: 'tools', scope: 'tool', label: 'Letzte Markierung entfernen', defaultBinding: 'Mod+Z', noInput: true },
  { id: 'tool-prev-page', category: 'tools', scope: 'tool', label: 'Vorherige Seite im Werkzeug', defaultBinding: 'ArrowLeft', noInput: true },
  { id: 'tool-next-page', category: 'tools', scope: 'tool', label: 'Nächste Seite im Werkzeug', defaultBinding: 'ArrowRight', noInput: true }
]);

export const FIXED_GESTURES = Object.freeze([
  { keys: ['Strg', 'Mausrad'], altKeys: ['Trackpad-Pinch'], description: 'Stufenlos zoomen (auf Mauszeiger zentriert)' },
  { keys: ['Umschalt', 'Mausrad'], description: 'Horizontal scrollen (bei Zoom)' },
  { keys: ['Leertaste', 'Ziehen'], altKeys: ['Mittelklick', 'Ziehen'], description: 'Seite verschieben (Hand-Werkzeug)' },
  { keys: ['Mittelklick auf Tab'], description: 'Tab schließen' },
  { keys: ['Bild ↑'], altKeys: ['Bild ↓', 'Leertaste'], description: 'Bildschirmseite hoch / runter (Umschalt+Leertaste: hoch)' },
  { keys: ['Alt', '1 … 9'], description: 'Direkt zu Tab 1–8 bzw. letztem Tab springen' },
  { keys: ['Esc'], description: 'Suchleiste schließen, Vollansicht beenden oder Dialog schließen' },
  { keys: ['Strg', 'B / I / Z / Y / Klick'], description: 'Fett, Kursiv, Rückgängig/Wiederholen und Links im Markdown-Editor' }
]);

const DEFINITION_MAP = new Map(SHORTCUT_DEFINITIONS.map((d) => [d.id, d]));

const PURE_MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'OS',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Unidentified',
  'Process'
]);

const NAMED_KEYS = new Set([
  'Escape',
  'Enter',
  'Tab',
  'Space',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Backspace',
  'Delete'
]);

const KEY_ALIAS_MAP = new Map([
  ['esc', 'Escape'],
  ['escape', 'Escape'],
  ['enter', 'Enter'],
  ['return', 'Enter'],
  ['tab', 'Tab'],
  ['space', 'Space'],
  [' ', 'Space'],
  ['pageup', 'PageUp'],
  ['pagedown', 'PageDown'],
  ['home', 'Home'],
  ['end', 'End'],
  ['arrowleft', 'ArrowLeft'],
  ['left', 'ArrowLeft'],
  ['arrowright', 'ArrowRight'],
  ['right', 'ArrowRight'],
  ['arrowup', 'ArrowUp'],
  ['up', 'ArrowUp'],
  ['arrowdown', 'ArrowDown'],
  ['down', 'ArrowDown'],
  ['backspace', 'Backspace'],
  ['delete', 'Delete'],
  ['del', 'Delete'],
  ['plus', 'Plus'],
  ['+', 'Plus'],
  ['add', 'Plus'],
  ['minus', 'Minus'],
  ['-', 'Minus'],
  ['subtract', 'Minus'],
  [',', ','],
  ['comma', ','],
  ['.', '.'],
  ['period', '.'],
  ['/', '/'],
  ['slash', '/'],
  ['?', '?']
]);

export function scopesOverlap(a, b) {
  if (!a || !b) return false;
  if (a === 'global' || b === 'global') return true;
  if (a === b) return true;
  if (a === 'document') return b === 'pdf' || b === 'markdown';
  if (b === 'document') return a === 'pdf' || a === 'markdown';
  return false;
}

function normalizeMainKeyToken(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[a-z]$/i.test(trimmed)) return trimmed.toUpperCase();
  if (/^[0-9]$/.test(trimmed)) return trimmed;
  if (/^F([1-9]|1[0-2])$/i.test(trimmed)) return trimmed.toUpperCase();
  const alias = KEY_ALIAS_MAP.get(trimmed.toLowerCase());
  if (alias) return alias;
  if (NAMED_KEYS.has(trimmed)) return trimmed;
  return null;
}

export function normalizeBindingString(binding) {
  if (binding === null) return null;
  if (typeof binding !== 'string') return null;
  const trimmed = binding.trim();
  if (!trimmed) return null;

  let rawParts;
  if (trimmed === '+') {
    rawParts = ['Plus'];
  } else if (trimmed.endsWith('++')) {
    rawParts = [...trimmed.slice(0, -2).split('+'), 'Plus'].map((p) => p.trim()).filter(Boolean);
  } else {
    rawParts = trimmed.split('+').map((p) => p.trim()).filter(Boolean);
  }
  if (!rawParts.length) return null;

  let mod = false;
  let alt = false;
  let shift = false;
  let mainKey = null;

  for (const part of rawParts) {
    const low = part.toLowerCase();
    if (low === 'mod' || low === 'ctrl' || low === 'control' || low === 'strg' || low === 'meta' || low === 'cmd') {
      mod = true;
    } else if (low === 'alt' || low === 'option') {
      alt = true;
    } else if (low === 'shift' || low === 'umschalt') {
      shift = true;
    } else {
      const normalized = normalizeMainKeyToken(part);
      if (!normalized || mainKey !== null) return null;
      mainKey = normalized;
    }
  }

  if (!mainKey) return null;
  const parts = [];
  if (mod) parts.push('Mod');
  if (alt) parts.push('Alt');
  if (shift) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

export function normalizeKeyEvent(e) {
  if (!e) return null;
  if (e.isComposing) return null;
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) return null;

  const rawKey = e.key || '';
  const code = e.code || '';
  if (PURE_MODIFIER_KEYS.has(rawKey)) return null;

  const mod = Boolean(e.ctrlKey || e.metaKey);
  const alt = Boolean(e.altKey);
  let shift = Boolean(e.shiftKey);
  let mainKey = null;

  if (/^F([1-9]|1[0-2])$/i.test(rawKey)) {
    mainKey = rawKey.toUpperCase();
  } else if (/^F([1-9]|1[0-2])$/i.test(code)) {
    mainKey = code.toUpperCase();
  } else if (rawKey === '+' || code === 'NumpadAdd' || (code === 'Equal' && (rawKey === '=' || rawKey === '+'))) {
    mainKey = 'Plus';
    if (code === 'Equal' && rawKey === '+') shift = false;
  } else if (rawKey === '-' || code === 'Minus' || code === 'NumpadSubtract') {
    mainKey = 'Minus';
  } else if (rawKey === ',' || code === 'Comma') {
    mainKey = ',';
  } else if (rawKey === '.' || code === 'Period') {
    mainKey = '.';
  } else if (code === 'Space' || rawKey === ' ') {
    mainKey = 'Space';
  } else if (NAMED_KEYS.has(rawKey)) {
    mainKey = rawKey;
  } else if (/^Digit([0-9])$/.test(code)) {
    mainKey = code.slice(5);
  } else if (/^Numpad([0-9])$/.test(code)) {
    mainKey = code.slice(6);
  } else if (/^[0-9]$/.test(rawKey)) {
    mainKey = rawKey;
  } else if (/^[a-z]$/i.test(rawKey)) {
    mainKey = rawKey.toUpperCase();
  } else if (/^Key([A-Z])$/.test(code)) {
    mainKey = code.slice(3).toUpperCase();
  } else if (rawKey === '/') {
    mainKey = '/';
  } else if (rawKey === '?') {
    mainKey = '?';
  } else {
    mainKey = normalizeMainKeyToken(rawKey);
  }

  if (!mainKey) return null;

  const parts = [];
  if (mod) parts.push('Mod');
  if (alt) parts.push('Alt');
  if (shift) parts.push('Shift');
  parts.push(mainKey);
  return parts.join('+');
}

function detectIsMac() {
  if (typeof navigator === 'undefined') return false;
  return /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '');
}

const DISPLAY_KEY_LABELS = Object.freeze({
  Plus: '+',
  Minus: '−',
  Space: 'Leertaste',
  PageUp: 'Bild ↑',
  PageDown: 'Bild ↓',
  Home: 'Pos1',
  End: 'Ende',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Escape: 'Esc',
  Backspace: 'Rücktaste',
  Delete: 'Entf'
});

export function formatShortcutParts(binding, { isMac = detectIsMac() } = {}) {
  const normalized = normalizeBindingString(binding);
  if (!normalized) return [];
  return normalized.split('+').map((part) => {
    if (part === 'Mod') return isMac ? '⌘' : 'Strg';
    if (part === 'Alt') return isMac ? '⌥' : 'Alt';
    if (part === 'Shift') return isMac ? '⇧' : 'Umschalt';
    return DISPLAY_KEY_LABELS[part] || part;
  });
}

export function formatShortcut(binding, options = {}) {
  const parts = formatShortcutParts(binding, options);
  return parts.join('+');
}

function readRawOverrides() {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed;
  } catch {
    return {};
  }
}

function writeRawOverrides(overrides) {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!overrides || Object.keys(overrides).length === 0) {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadShortcuts() {
  const raw = readRawOverrides();
  const map = {};
  for (const def of SHORTCUT_DEFINITIONS) {
    if (Object.hasOwn(raw, def.id)) {
      const val = raw[def.id];
      if (val === null) {
        map[def.id] = null;
      } else {
        const normalized = normalizeBindingString(val);
        map[def.id] = normalized || def.defaultBinding;
      }
    } else {
      map[def.id] = def.defaultBinding;
    }
  }
  return map;
}

export function getShortcut(id) {
  const def = DEFINITION_MAP.get(id);
  if (!def) return null;
  const all = loadShortcuts();
  return Object.hasOwn(all, id) ? all[id] : def.defaultBinding;
}

export function isCustomized(id) {
  const def = DEFINITION_MAP.get(id);
  if (!def) return false;
  return getShortcut(id) !== def.defaultBinding;
}

export function findShortcutConflicts(id, binding) {
  const def = DEFINITION_MAP.get(id);
  if (!def) return [];
  const normalized = normalizeBindingString(binding);
  if (!normalized) return [];
  const current = loadShortcuts();
  const conflicts = [];
  for (const other of SHORTCUT_DEFINITIONS) {
    if (other.id === id) continue;
    if (current[other.id] === normalized && scopesOverlap(def.scope, other.scope)) {
      conflicts.push(other);
    }
  }
  return conflicts;
}

function persistOverridesFromMap(map) {
  const overrides = {};
  for (const def of SHORTCUT_DEFINITIONS) {
    const val = map[def.id];
    if (val !== def.defaultBinding) {
      overrides[def.id] = val;
    }
  }
  writeRawOverrides(overrides);
}

export function setShortcut(id, binding, { overwriteConflicts = false } = {}) {
  const def = DEFINITION_MAP.get(id);
  if (!def) return { ok: false, conflicts: [] };
  const normalized = binding === null ? null : normalizeBindingString(binding);
  if (binding !== null && !normalized) {
    return { ok: false, conflicts: [] };
  }

  const conflicts = normalized ? findShortcutConflicts(id, normalized) : [];
  if (conflicts.length > 0 && !overwriteConflicts) {
    return { ok: false, conflicts };
  }

  const map = loadShortcuts();
  if (overwriteConflicts) {
    for (const c of conflicts) {
      map[c.id] = null;
    }
  }
  map[id] = normalized;
  persistOverridesFromMap(map);
  return { ok: true, conflicts: [] };
}

export function resetShortcut(id) {
  const def = DEFINITION_MAP.get(id);
  if (!def) return;
  const map = loadShortcuts();
  map[id] = def.defaultBinding;
  persistOverridesFromMap(map);
}

export function resetAllShortcuts() {
  writeRawOverrides({});
}

export function isBindingClaimedInScopes(binding, activeScopes) {
  const normalized = normalizeBindingString(binding);
  if (!normalized) return false;
  const scopes = Array.isArray(activeScopes) ? activeScopes : [activeScopes];
  const map = loadShortcuts();
  return SHORTCUT_DEFINITIONS.some((def) => {
    if (map[def.id] !== normalized) return false;
    return scopes.some((s) => scopesOverlap(def.scope, s));
  });
}

export function matchShortcut(event, activeScopes, { isInputFocused = false } = {}) {
  const combo = normalizeKeyEvent(event);
  if (!combo) return null;

  const scopes = Array.isArray(activeScopes) ? activeScopes : [activeScopes];
  const scopeSet = new Set(scopes);
  const map = loadShortcuts();

  const parts = combo.split('+');
  const mainKey = parts[parts.length - 1];
  const hasMod = parts.includes('Mod');
  const hasAlt = parts.includes('Alt');
  const isFnKey = /^F([1-9]|1[0-2])$/.test(mainKey);

  // Order matches from most specific active scope to least specific
  const priorityOrder = ['pdf', 'markdown', 'tool', 'hub', 'document', 'global'];
  const orderedScopes = priorityOrder.filter((s) => scopeSet.has(s));

  for (const scope of orderedScopes) {
    for (const def of SHORTCUT_DEFINITIONS) {
      if (def.scope !== scope) continue;
      if (map[def.id] !== combo) continue;
      if (isInputFocused) {
        if (def.noInput) continue;
        if (!hasMod && !hasAlt && !isFnKey && mainKey !== 'Escape') continue;
      }
      return def.id;
    }
  }
  return null;
}

export function syncShortcutHints(root = typeof document !== 'undefined' ? document : null) {
  if (!root) return;
  const map = loadShortcuts();
  root.querySelectorAll('[data-shortcut-hint]').forEach((node) => {
    const id = node.dataset.shortcutHint;
    const binding = Object.hasOwn(map, id) ? map[id] : null;
    const formatted = formatShortcut(binding);
    node.textContent = formatted;
    node.hidden = !formatted;
  });
  root.querySelectorAll('[data-shortcut-title]').forEach((node) => {
    const id = node.dataset.shortcutTitle;
    if (!node.dataset.baseTitle) {
      node.dataset.baseTitle = node.getAttribute('title') || '';
    }
    const base = node.dataset.baseTitle;
    const binding = Object.hasOwn(map, id) ? map[id] : null;
    const formatted = formatShortcut(binding);
    if (base) {
      node.setAttribute('title', formatted ? `${base} (${formatted})` : base);
    }
  });
}
