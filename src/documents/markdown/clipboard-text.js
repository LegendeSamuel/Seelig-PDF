// Klartext-Fassung beim Kopieren aus der gerenderten Ansicht.
// Die Zwischenablage bekommt zwei Fassungen: text/html (formatiert, für Word, Docs, Notion,
// erzeugt ProseMirror selbst) und text/plain (für VS Code, Terminal, GitHub-Textfelder).
// ProseMirror schreibt als text/plain nur den sichtbaren Text, ohne #, **, Code-Zäune oder
// Tabellenstriche. Hier entsteht stattdessen Markdown, damit beide Ziele dasselbe bekommen.
//
// Regeln:
// - Auswahl innerhalb eines Codeblocks oder nur Inline-Code: reiner Code (wer Code kopiert, will Code).
// - Auswahl innerhalb eines Absatzes/einer Überschrift: Markdown nur für die Zeichenformate
//   (**fett**, Links), ohne Blockzeichen wie # oder -. Ohne Formatierung: reiner Text.
// - Alles darüber hinaus (mehrere Blöcke, Listen, Tabellen, Zellauswahl): vollständiges Markdown.
import { Fragment } from '@milkdown/kit/prose/model';

/**
 * @param {import('@milkdown/kit/prose/model').Slice} slice
 * @param {import('@milkdown/kit/prose/view').EditorView | undefined} view
 * @param {(doc: import('@milkdown/kit/prose/model').Node) => string} serialize
 * @returns {string}
 */
export function sliceToClipboardText(slice, view, serialize) {
  const plain = () => slice.content.textBetween(0, slice.content.size, '\n\n');
  try {
    const inline = view ? inlineSelection(view.state) : null;
    if (inline) return inlineToText(inline, view.state.schema, serialize);
    const doc = toDocument(slice.content, view?.state.schema ?? slice.content.firstChild?.type.schema, serialize);
    return doc ?? plain();
  } catch {
    // Kopieren darf nie scheitern: im Zweifel wie bisher den sichtbaren Text liefern.
    return plain();
  }
}

/** Auswahl liegt ganz in einem Textblock: dessen Ausschnitt, sonst null. */
function inlineSelection(state) {
  const { $from, $to, empty } = state.selection;
  if (empty || !$from.sameParent($to) || !$from.parent.isTextblock) return null;
  return {
    parent: $from.parent,
    content: $from.parent.content.cut($from.parentOffset, $to.parentOffset)
  };
}

function inlineToText({ parent, content }, schema, serialize) {
  const text = content.textBetween(0, content.size, '\n');
  if (parent.type.spec.code) return text;
  let hasMarks = false;
  let allCode = true;
  content.forEach((node) => {
    if (node.marks.length) hasMarks = true;
    if (!node.isText || !node.marks.some((m) => m.type.spec.code)) allCode = false;
  });
  if (!hasMarks || allCode) return text;
  const paragraph = schema.nodes.paragraph.create(null, content);
  return serialize(schema.topNodeType.create(null, paragraph)).replace(/\n+$/, '');
}

/** Baut aus dem kopierten Ausschnitt ein Dokument; Tabellenzeilen (Zellauswahl) werden zur Tabelle. */
function toDocument(fragment, schema, serialize) {
  if (!schema || fragment.size === 0) return '';
  const direct = schema.topNodeType.createAndFill(null, fragment);
  if (direct) return serialize(direct);

  const rows = [];
  fragment.forEach((node) => rows.push(node));
  if (!rows.length || !rows.every((r) => r.type.spec.tableRole === 'row')) return null;
  return serializeRows(rows, schema, serialize);
}

/** GFM verlangt eine Kopfzeile: die erste ausgewählte Zeile wird dazu. */
function serializeRows(rows, schema, serialize) {
  const { table, table_header_row: headerRow, table_row: bodyRow, table_header: headerCell, table_cell: bodyCell } =
    schema.nodes;
  const recast = (row, rowType, cellType) =>
    rowType.create(row.attrs, Fragment.fromArray(mapChildren(row, (cell) => cellType.create(cell.attrs, cell.content))));

  const [first, ...rest] = rows;
  const header = recast(first, headerRow, headerCell);
  const body = rest.map((row) => recast(row, bodyRow, bodyCell));
  // Eine einzelne Zeile: Platzhalterzeile anhängen (Schema verlangt sie) und danach wieder abschneiden.
  const placeholder = body.length === 0;
  if (placeholder) body.push(bodyRow.createAndFill(null, Fragment.fromArray(mapChildren(first, () => bodyCell.createAndFill()))));

  const markdown = serialize(schema.topNodeType.create(null, table.create(null, [header, ...body])));
  if (!placeholder) return markdown;
  const lines = markdown.replace(/\n+$/, '').split('\n');
  return `${lines.slice(0, -1).join('\n')}\n`;
}

function mapChildren(node, fn) {
  const out = [];
  node.forEach((child) => out.push(fn(child)));
  return out;
}
