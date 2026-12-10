// Tabellen im Markdown-Editor bequemer bearbeiten:
// - Zeilen/Spalten einfügen und löschen, Spalten ausrichten (Werkzeugleiste „Tabelle“).
// - Enter springt in die Zelle darunter (am Tabellenende kommt eine neue Zeile dazu),
//   Tab in der letzten Zelle hängt eine Zeile an. Strg+Enter verlässt die Tabelle (Milkdown-Standard).
// - Aus der Tabelle heraus: Pfeil runter in der letzten Zeile bzw. Pfeil rechts am Ende der letzten
//   Zelle springt unter die Tabelle, Pfeil hoch/links am Anfang darüber. Steht dort kein Textabsatz
//   (Tabelle am Dokumentende, direkt davor/danach ein anderer Block), wird ein leerer eingefügt.
//   Enter in einer leeren letzten Zeile entfernt diese und macht unter der Tabelle weiter.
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

/** Anfang und Ende der Tabelle, in der die Auswahl steht. */
function tableRange(state) {
  const { $head } = state.selection;
  for (let depth = $head.depth; depth > 0; depth--) {
    if ($head.node(depth).type.spec.tableRole === 'table') return { from: $head.before(depth), to: $head.after(depth) };
  }
  return null;
}

/**
 * Setzt den Cursor unter (direction 1) oder über (-1) die Tabelle. Steht dort kein Textabsatz,
 * kommt ein leerer dazu, damit man außerhalb der Tabelle weiterschreiben kann.
 */
export function leaveTable(view, direction) {
  const { state } = view;
  const range = tableRange(state);
  if (!range) return false;
  const tr = state.tr;
  if (direction > 0) {
    const next = state.doc.resolve(range.to).nodeAfter;
    if (!next?.isTextblock) tr.insert(range.to, state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, range.to + 1));
  } else {
    const prev = state.doc.resolve(range.from).nodeBefore;
    if (prev?.isTextblock) tr.setSelection(TextSelection.create(tr.doc, range.from - 1));
    else {
      tr.insert(range.from, state.schema.nodes.paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, range.from + 1));
    }
  }
  view.dispatch(tr.scrollIntoView());
  return true;
}

const ARROWS = Object.freeze({
  ArrowDown: { dir: 'down', step: 1, vertical: true },
  ArrowRight: { dir: 'right', step: 1, vertical: false },
  ArrowUp: { dir: 'up', step: -1, vertical: true },
  ArrowLeft: { dir: 'left', step: -1, vertical: false }
});

/** Pfeiltaste am Tabellenrand: aus der Tabelle heraus (sonst Standardverhalten). */
function handleArrow(view, event, rect) {
  const arrow = ARROWS[event.key];
  if (!arrow || event.shiftKey) return false;
  const { height, width } = rect.map;
  const atEdge =
    arrow.step > 0
      ? rect.bottom >= height && (arrow.vertical || rect.right >= width)
      : rect.top === 0 && (arrow.vertical || rect.left === 0);
  if (!atEdge || !view.endOfTextblock(arrow.dir)) return false;
  event.preventDefault();
  return leaveTable(view, arrow.step);
}

/**
 * Enter: Zelle darunter (am Ende neue Zeile, in einer leeren letzten Zeile raus aus der Tabelle).
 * Tab in der letzten Zelle: neue Zeile. Pfeiltasten am Rand: aus der Tabelle heraus.
 * Gibt false zurück, wenn der Standard (Milkdown-Keymap) greifen soll.
 */
export function handleTableKeyDown(ctx, view, event) {
  if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return false;
  const { state } = view;
  if (!isInTable(state) || !(state.selection instanceof TextSelection)) return false;
  const rect = selectedRect(state);
  if (event.key in ARROWS) return handleArrow(view, event, rect);

  const isEnter = event.key === 'Enter' && !event.shiftKey;
  const isTab = event.key === 'Tab' && !event.shiftKey;
  if (!isEnter && !isTab) return false;

  const lastRow = rect.bottom >= rect.map.height;
  if (isTab && !(lastRow && rect.right >= rect.map.width)) return false;

  event.preventDefault();
  // Zweites Enter in der frisch angelegten, noch leeren letzten Zeile: Zeile weg, unter der Tabelle weiter.
  const emptyLastRow = lastRow && rect.table.child(rect.map.height - 1).textContent === '';
  if (isEnter && emptyLastRow && rect.map.height > 2) {
    deleteRow(view.state, view.dispatch);
    return leaveTable(view, 1);
  }
  if (lastRow) ctx.get(commandsCtx).call(addRowAfterCommand.key);
  moveToCell(view, rect.bottom, isTab ? 0 : rect.left);
  return true;
}
