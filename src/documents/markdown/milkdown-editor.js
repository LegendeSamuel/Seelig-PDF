// WYSIWYG-Editor auf Basis von Milkdown (ProseMirror + remark), gehärtet für die strikte CSP:
// - Einfügen und Ziehen laufen nie durch ProseMirrors eigenen HTML-Parser (der bräuchte eine
//   eigene Trusted-Types-Policy). HTML geht durch den Browser-Sanitizer (Document.parseHTML),
//   sonst wird der reine Text als Markdown geparst.
// - Bilder werden nur als data:-Bild angezeigt, alles andere als Platzhalter (keine Fremd-Requests).
// - preserveSource: unveränderte Blöcke werden beim Speichern 1:1 aus der Originaldatei übernommen.
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  preserveSourceCtx,
  remarkStringifyOptionsCtx,
  rootCtx,
  schemaCtx,
  serializerCtx
} from '@milkdown/kit/core';
import {
  commonmark,
  createCodeBlockCommand,
  imageSchema,
  insertHrCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleLinkCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
  updateLinkCommand,
  wrapInHeadingCommand
} from '@milkdown/kit/preset/commonmark';
import {
  gfm,
  insertTableCommand,
  toggleStrikethroughCommand,
  toggleTaskListCommand
} from '@milkdown/kit/preset/gfm';
import { history, redoCommand, undoCommand } from '@milkdown/kit/plugin/history';
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener';
import { DOMParser as ProseDOMParser, Slice } from '@milkdown/kit/prose/model';
import { TextSelection } from '@milkdown/kit/prose/state';
import { $view, callCommand, getMarkdown, replaceAll } from '@milkdown/kit/utils';
import { sliceToClipboardText } from './clipboard-text.js';
import {
  alignedTableCellSchema,
  alignedTableHeaderSchema,
  getTableInfo,
  handleTableKeyDown,
  runTableAction
} from './table-editing.js';

const SAFE_LINK_RE = /^(https?:|mailto:)/i;
const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp);base64,/i;

/** Feste Schreibweise für neu erzeugtes Markdown (unveränderte Blöcke bleiben wie im Original). */
const STRINGIFY_OPTIONS = Object.freeze({
  bullet: '-',
  emphasis: '*',
  strong: '*',
  rule: '-',
  fence: '`',
  listItemIndent: 'one'
});

const COMMANDS = Object.freeze({
  bold: () => [toggleStrongCommand.key],
  italic: () => [toggleEmphasisCommand.key],
  strike: () => [toggleStrikethroughCommand.key],
  code: () => [toggleInlineCodeCommand.key],
  h1: () => [wrapInHeadingCommand.key, 1],
  h2: () => [wrapInHeadingCommand.key, 2],
  h3: () => [wrapInHeadingCommand.key, 3],
  bulletList: () => [toggleBulletListCommand.key],
  orderedList: () => [toggleOrderedListCommand.key],
  taskList: () => [toggleTaskListCommand.key],
  quote: () => [toggleBlockquoteCommand.key],
  codeBlock: () => [createCodeBlockCommand.key],
  table: () => [insertTableCommand.key, { row: 3, col: 3 }],
  rule: () => [insertHrCommand.key],
  undo: () => [undoCommand.key],
  redo: () => [redoCommand.key]
});

/** Bilder: nur eingebettete data:-Bilder anzeigen, sonst Platzhalter mit Alt-Text. */
const safeImageView = $view(imageSchema.node, () => (node) => {
  const src = String(node.attrs.src || '');
  const alt = String(node.attrs.alt || '');
  if (DATA_IMAGE_RE.test(src)) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    if (node.attrs.title) img.title = String(node.attrs.title);
    img.className = 'md-image';
    return { dom: img };
  }
  const placeholder = document.createElement('span');
  placeholder.className = 'md-image-placeholder';
  placeholder.title = src;
  placeholder.textContent = `Bild: ${alt || src || 'ohne Namen'}`;
  return { dom: placeholder };
});

function sliceFromTransfer(ctx, data) {
  const html = data.getData('text/html');
  if (html && typeof Document.parseHTML === 'function') {
    const doc = Document.parseHTML(html);
    if (doc.body) return ProseDOMParser.fromSchema(ctx.get(schemaCtx)).parseSlice(doc.body);
  }
  const text = data.getData('text/plain');
  if (!text) return null;
  const parsed = ctx.get(parserCtx)(text);
  return new Slice(parsed.content, 0, 0);
}

function insertTransfer(ctx, view, data) {
  if (!data) return false;
  if (view.state.selection.$from.parent.type.spec.code) {
    const text = data.getData('text/plain');
    if (!text) return false;
    view.dispatch(view.state.tr.insertText(text).scrollIntoView());
    return true;
  }
  const slice = sliceFromTransfer(ctx, data);
  if (!slice) return false;
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

function toggleTaskAt(view, event) {
  const li = event.target instanceof HTMLElement ? event.target : null;
  if (!li || li.tagName !== 'LI' || li.dataset.itemType !== 'task') return false;
  if (event.clientX >= li.getBoundingClientRect().left) return false;
  const pos = view.posAtDOM(li, 0) - 1;
  const node = pos >= 0 ? view.state.doc.nodeAt(pos) : null;
  if (!node || typeof node.attrs.checked !== 'boolean') return false;
  event.preventDefault();
  view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: !node.attrs.checked }));
  return true;
}

/**
 * @param {{
 *   root: HTMLElement,
 *   markdown: string,
 *   onChange?: (markdown: string) => void,
 *   onOpenLink?: (href: string) => void,
 *   onSelectionChange?: () => void
 * }} options
 */
export async function createMilkdownEditor({ root, markdown, onChange = () => {}, onOpenLink = () => {}, onSelectionChange = () => {} }) {
  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, root);
      ctx.set(defaultValueCtx, markdown);
      ctx.set(preserveSourceCtx, true);
      ctx.update(remarkStringifyOptionsCtx, (prev) => ({ ...prev, ...STRINGIFY_OPTIONS }));
      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,
        attributes: { class: 'md-editor-surface', spellcheck: 'true', lang: 'de' },
        // Direkte View-Props haben Vorrang vor der Milkdown-Keymap (Enter würde die Tabelle verlassen).
        handleKeyDown: (view, event) => handleTableKeyDown(ctx, view, event),
        // Klartext der Zwischenablage als Markdown (VS Code bekommt #, **, Code-Zäune, Tabellen);
        // text/html bleibt die formatierte Fassung für Word, Docs und Co.
        clipboardTextSerializer: (slice, view) => sliceToClipboardText(slice, view, ctx.get(serializerCtx)),
        handleDOMEvents: {
          paste: (view, event) => {
            event.preventDefault();
            insertTransfer(ctx, view, event.clipboardData);
            return true;
          },
          drop: (view, event) => {
            const data = event.dataTransfer;
            if (!data || data.files.length > 0) return false;
            event.preventDefault();
            const pos = view.posAtCoords({ left: event.clientX, top: event.clientY });
            if (pos) {
              view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos.pos))));
            }
            insertTransfer(ctx, view, data);
            return true;
          },
          // Klick auf das Kästchen einer Aufgabe (::before links vom Listeneintrag) hakt sie ab.
          mousedown: (view, event) => toggleTaskAt(view, event),
          click: (_view, event) => {
            const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!anchor || !(event.ctrlKey || event.metaKey)) return false;
            event.preventDefault();
            const href = anchor.getAttribute('href') || '';
            if (SAFE_LINK_RE.test(href)) onOpenLink(href);
            return true;
          }
        }
      }));
      ctx
        .get(listenerCtx)
        .markdownUpdated((_ctx, next) => onChange(next))
        .selectionUpdated(() => onSelectionChange());
    })
    .use(commonmark)
    .use(gfm)
    .use(history)
    .use(listener)
    .use(alignedTableCellSchema)
    .use(alignedTableHeaderSchema)
    .use(safeImageView)
    .create();

  return {
    getMarkdown: () => editor.action(getMarkdown()),
    setMarkdown: (next) => editor.action(replaceAll(next)),
    /** @param {keyof typeof COMMANDS} name */
    run(name) {
      const spec = COMMANDS[name];
      if (!spec) return false;
      const [key, payload] = spec();
      const ok = editor.action(callCommand(key, payload));
      editor.action((ctx) => ctx.get(editorViewCtx).focus());
      return ok;
    },
    /** Setzt oder ändert einen Link auf der Auswahl; leerer href entfernt ihn. */
    setLink(href) {
      const clean = String(href || '').trim();
      if (clean && !SAFE_LINK_RE.test(clean)) return false;
      return editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const linkType = view.state.schema.marks.link;
        const { from, to, empty } = view.state.selection;
        const hasLink = view.state.doc.rangeHasMark(from, empty ? to + 1 : to, linkType);
        let ok;
        if (hasLink && clean) ok = callCommand(updateLinkCommand.key, { href: clean })(ctx);
        else if (!empty) ok = callCommand(toggleLinkCommand.key, clean ? { href: clean } : undefined)(ctx);
        else ok = false;
        view.focus();
        return ok;
      });
    },
    /** @param {'strong' | 'emphasis' | 'strike_through' | 'inlineCode' | 'link'} markName */
    isMarkActive(markName) {
      return editor.action((ctx) => {
        const { state } = ctx.get(editorViewCtx);
        const type = state.schema.marks[markName];
        if (!type) return false;
        const { from, to, empty, $from } = state.selection;
        if (empty) return Boolean(type.isInSet(state.storedMarks || $from.marks()));
        return state.doc.rangeHasMark(from, to, type);
      });
    },
    /** Tabellenbefehl (siehe table-editing.js); false außerhalb einer Tabelle oder wenn nicht erlaubt. */
    runTable(name) {
      return editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const ok = runTableAction(ctx, view, name);
        view.focus();
        return ok;
      });
    },
    /** Lage der Auswahl in einer Tabelle oder null. */
    tableInfo: () => editor.action((ctx) => getTableInfo(ctx.get(editorViewCtx).state)),
    /** ProseMirror-View (für Tests und eng verwandte Module). */
    getView: () => editor.action((ctx) => ctx.get(editorViewCtx)),
    findMatches(query) {
      const needle = String(query || '').trim().toLowerCase();
      if (!needle) return [];
      return editor.action((ctx) => {
        const { doc } = ctx.get(editorViewCtx).state;
        const matches = [];
        doc.descendants((node, pos) => {
          if (!node.isText || !node.text) return;
          const hay = node.text.toLowerCase();
          let idx = hay.indexOf(needle);
          while (idx !== -1) {
            matches.push({ from: pos + idx, to: pos + idx + needle.length });
            idx = hay.indexOf(needle, idx + needle.length);
          }
        });
        return matches;
      });
    },
    selectRange(from, to) {
      return editor.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const docSize = view.state.doc.content.size;
        const safeFrom = Math.max(0, Math.min(docSize, from));
        const safeTo = Math.max(safeFrom, Math.min(docSize, to));
        const sel = TextSelection.create(view.state.doc, safeFrom, safeTo);
        view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
        try {
          const domInfo = view.domAtPos(safeFrom);
          const elNode = domInfo.node?.nodeType === 1 ? domInfo.node : domInfo.node?.parentElement;
          elNode?.scrollIntoView?.({ block: 'nearest' });
        } catch {
          // ignore
        }
        return true;
      });
    },
    hasSelection: () => editor.action((ctx) => !ctx.get(editorViewCtx).state.selection.empty),
    focus: () => editor.action((ctx) => ctx.get(editorViewCtx).focus()),
    destroy: () => editor.destroy()
  };
}
