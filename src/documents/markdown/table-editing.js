// Tabellen im Markdown-Editor bequemer bearbeiten:
// - Zeilen/Spalten einfügen und löschen, Spalten ausrichten (Werkzeugleiste „Tabelle“).
// - Enter springt in die Zelle darunter (am Tabellenende kommt eine neue Zeile dazu),
//   Tab in der letzten Zelle hängt eine Zeile an. Strg+Enter verlässt die Tabelle (Milkdown-Standard).
// - Ausrichtung als CSS-Klasse statt Inline-Style: Milkdown schreibt sonst style="text-align",
//   das die strikte CSP blockiert, und die Ausrichtung wäre im Editor unsichtbar.
// GFM-Tabellen brauchen genau eine Kopfzeile und mindestens eine Datenzeile; Löschbefehle halten das ein.
import { commandsCtx } from '@milkdown/kit/core';
import {
  addColAfterCommand,
  addColBeforeCommand,
  addRowAfterCommand,
  addRowBeforeCommand,
  tableCellSchema,
  tableHeaderSchema
} from '@milkdown/kit/preset/gfm';
import { TextSelection } from '@milkdown/kit/prose/state';
import { deleteColumn, deleteRow, deleteTable, isInTable, selectedRect } from '@milkdown/kit/prose/tables';

export const TABLE_ALIGNMENTS = ['left', 'center', 'right'];

function alignClass(node) {
  const align = TABLE_ALIGNMENTS.includes(node.attrs.alignment) ? node.attrs.alignment : 'left';
  return { class: `md-align-${align}` };
}

/**
 * Zellen ohne Inline-Style: Ausrichtung kommt über .md-align-* aus markdown.css.
 * Neue Zellen sind „ohne Ausrichtung“ (null), damit eine eingefügte Spalte im Markdown
 * als `---` statt als `:--` erscheint.
 */
function withCssAlignment(tag) {
  return (prev) => (ctx) => {
    const spec = prev(ctx);
    return {
      ...spec,
      attrs: { ...spec.attrs, alignment: { ...spec.attrs?.alignment, default: null } },
      toDOM: (node) => [tag, alignClass(node), 0]
    };
  };
}

export const alignedTableCellSchema = tableCellSchema.extendSchema(withCssAlignment('td'));
export const alignedTableHeaderSchema = tableHeaderSchema.extendSchema(withCssAlignment('th'));

/**
 * Lage der Auswahl in der Tabelle, oder null außerhalb einer Tabelle.
 * @returns {{ row: number, col: number, rows: number, cols: number, align: string,
 *   canDeleteRow: boolean, canDeleteCol: boolean } | null}
 */
export function getTableInfo(state) {
  if (!isInTable(state)) return null;
  const rect = selectedRect(state);
  const { map, table } = rect;
  const headerCell = table.nodeAt(map.map[rect.left]);
  const spansHeader = rect.top === 0;
  const bodyRowsSelected = rect.bottom - Math.max(rect.top, 1);
  return {
    row: rect.top,
    col: rect.left,
    rows: map.height,
    cols: map.width,
    align: TABLE_ALIGNMENTS.includes(headerCell?.attrs.alignment) ? headerCell.attrs.alignment : 'left',
    // Kopfzeile bleibt immer, und mindestens eine Datenzeile muss übrig bleiben.
    canDeleteRow: !spansHeader && map.height - 1 - bodyRowsSelected >= 1,
    canDeleteCol: map.width - (rect.right - rect.left) >= 1
  };
}

function cursorIntoCell(state, rect, row, col) {
  const cellPos = rect.tableStart + rect.map.positionAt(row, col, rect.table);
  return TextSelection.near(state.doc.resolve(cellPos + 1));
}

function moveToCell(view, row, col) {
  const rect = selectedRect(view.state);
  view.dispatch(view.state.tr.setSelection(cursorIntoCell(view.state, rect, row, col)).scrollIntoView());
}

/** Ganze Spalte ausrichten (GFM speichert die Ausrichtung pro Spalte). */
function setColumnAlign(view, align) {
  if (!TABLE_ALIGNMENTS.includes(align)) return false;
  const { state } = view;
  const rect = selectedRect(state);
  const cells = rect.map.cellsInRect({ left: rect.left, right: rect.right, top: 0, bottom: rect.map.height });
  const tr = state.tr;
  for (const rel of cells) {
    const pos = rect.tableStart + rel;
    const node = tr.doc.nodeAt(pos);
    if (node) tr.setNodeMarkup(pos, undefined, { ...node.attrs, alignment: align });
  }
  view.dispatch(tr);
  return true;
}

const TABLE_ACTIONS = Object.freeze({
  rowAbove: (ctx) => ctx.get(commandsCtx).call(addRowBeforeCommand.key),
  rowBelow: (ctx) => ctx.get(commandsCtx).call(addRowAfterCommand.key),
  colLeft: (ctx) => ctx.get(commandsCtx).call(addColBeforeCommand.key),
  colRight: (ctx) => ctx.get(commandsCtx).call(addColAfterCommand.key),
  deleteRow: (_ctx, view) => {
    const info = getTableInfo(view.state);
    return Boolean(info?.canDeleteRow) && deleteRow(view.state, view.dispatch);
  },
  deleteCol: (_ctx, view) => {
    const info = getTableInfo(view.state);
    return Boolean(info?.canDeleteCol) && deleteColumn(view.state, view.dispatch);
  },
  deleteTable: (_ctx, view) => deleteTable(view.state, view.dispatch),
  alignLeft: (_ctx, view) => setColumnAlign(view, 'left'),
  alignCenter: (_ctx, view) => setColumnAlign(view, 'center'),
  alignRight: (_ctx, view) => setColumnAlign(view, 'right')
});

export const TABLE_ACTION_NAMES = Object.freeze(Object.keys(TABLE_ACTIONS));

/** Führt einen Tabellenbefehl aus; false außerhalb einer Tabelle oder wenn er nicht erlaubt ist. */
export function runTableAction(ctx, view, name) {
  const action = TABLE_ACTIONS[name];
  if (!action || !isInTable(view.state)) return false;
  return Boolean(action(ctx, view));
}

/**
 * Enter: Zelle darunter (am Ende neue Zeile). Tab in der letzten Zelle: neue Zeile.
 * Gibt false zurück, wenn der Standard (Milkdown-Keymap) greifen soll.
 */
export function handleTableKeyDown(ctx, view, event) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const isEnter = event.key === 'Enter' && !event.shiftKey;
  const isTab = event.key === 'Tab' && !event.shiftKey;
  if (!isEnter && !isTab) return false;
  const { state } = view;
  if (!isInTable(state) || !(state.selection instanceof TextSelection)) return false;

  const rect = selectedRect(state);
  const lastRow = rect.bottom >= rect.map.height;
  if (isTab && !(lastRow && rect.right >= rect.map.width)) return false;

  event.preventDefault();
  if (lastRow) ctx.get(commandsCtx).call(addRowAfterCommand.key);
  moveToCell(view, rect.bottom, isTab ? 0 : rect.left);
  return true;
}
