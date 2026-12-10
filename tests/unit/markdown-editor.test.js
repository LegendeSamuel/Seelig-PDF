// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createMilkdownEditor } from '../../src/documents/markdown/milkdown-editor.js';
import { composeMarkdownSource, endsWithNewline, splitMarkdownSource } from '../../src/documents/markdown/source-format.js';

// jsdom kennt kein Layout; ProseMirror braucht Rechtecke nur zum Scrollen.
const noRects = () => Object.assign([], { item: () => null });
const zeroRect = () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 });
for (const proto of [Element.prototype, Range.prototype, Text.prototype]) {
  proto.getClientRects ??= noRects;
  proto.getBoundingClientRect ??= zeroRect;
}

const SAMPLE = [
  '# Projektstand',
  '',
  'Ein **fetter** und _kursiver_ Text mit [Link](https://example.com).',
  '',
  '* Punkt eins',
  '* Punkt zwei',
  '',
  '| A | B |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  'Letzter Absatz.',
  ''
].join('\n');

async function openEditor(markdown) {
  const root = document.createElement('div');
  document.body.append(root);
  const changes = [];
  const editor = await createMilkdownEditor({ root, markdown, onChange: (md) => changes.push(md) });
  return { editor, root, changes };
}

function roundTrip(text, editedBody) {
  const parts = splitMarkdownSource(text);
  return composeMarkdownSource(parts, editedBody ?? parts.body, { trailingNewline: endsWithNewline(text) });
}

describe('Markdown-Editor (Milkdown, preserveSource)', () => {
  it('gibt unveränderte Dateien Zeichen für Zeichen zurück', async () => {
    const { editor } = await openEditor(SAMPLE);
    expect(roundTrip(SAMPLE, editor.getMarkdown())).toBe(SAMPLE);
    editor.destroy();
  });

  it('übernimmt unberührte Blöcke wörtlich, wenn ein anderer Block bearbeitet wird', async () => {
    const { editor, root } = await openEditor(SAMPLE);
    const lastParagraph = [...root.querySelectorAll('p')].at(-1);
    expect(lastParagraph.textContent).toBe('Letzter Absatz.');
    editor.setMarkdown(SAMPLE.replace('Letzter Absatz.', 'Letzter Absatz, geändert.'));
    const out = roundTrip(SAMPLE, editor.getMarkdown());
    expect(out).toContain('* Punkt eins');
    expect(out).toContain('_kursiver_');
    expect(out).toContain('|---|---|');
    expect(out).toContain('Letzter Absatz, geändert.');
    editor.destroy();
  });

  it('schreibt nach einem Toolbar-Befehl nur den betroffenen Block neu', async () => {
    const { editor } = await openEditor(SAMPLE);
    expect(editor.run('h2')).toBe(true);
    const out = roundTrip(SAMPLE, editor.getMarkdown());
    expect(out.startsWith('## Projektstand\n')).toBe(true);
    expect(out).toBe(SAMPLE.replace('# Projektstand', '## Projektstand'));
    editor.run('undo');
    expect(roundTrip(SAMPLE, editor.getMarkdown())).toBe(SAMPLE);
    editor.destroy();
  });

  it('übersteht die echten Repo-Dateien ohne Änderung', async () => {
    for (const file of ['AGENTS.md', 'CHANGELOG.md', 'docs/ARCHITEKTUR.md']) {
      const text = readFileSync(path.resolve(process.cwd(), file), 'utf8');
      const parts = splitMarkdownSource(text);
      const { editor } = await openEditor(parts.body);
      expect(roundTrip(text, editor.getMarkdown()), file).toBe(text);
      editor.destroy();
    }
  });

  it('rendert nur data:-Bilder, andere als Platzhalter', async () => {
    const { editor, root } = await openEditor('![Logo](https://evil.example/x.png)\n\n![Punkt](data:image/png;base64,iVBORw0KGgo=)\n');
    expect(root.querySelector('.md-image-placeholder')?.textContent).toBe('Bild: Logo');
    const shown = root.querySelectorAll('img.md-image');
    expect(shown).toHaveLength(1);
    expect(shown[0].getAttribute('src')).toMatch(/^data:image\/png/);
    expect(root.querySelector('img[src^="https:"]')).toBeNull();
    editor.destroy();
  });
});

describe('Markdown-Dokument (Toolbar + Editor)', () => {
  it('startet im eingehängten Container und meldet ohne Änderung nichts als ungespeichert', async () => {
    const { createMarkdownDocument } = await import('../../src/documents/markdown/markdown-document.js');
    const container = document.createElement('div');
    document.body.append(container);
    const text = `---\ntitle: Test\n---\n\n${SAMPLE}`;
    const dirtyEvents = [];
    const doc = await createMarkdownDocument({
      name: 'test.md',
      text,
      container,
      onDirtyChange: (dirty) => dirtyEvents.push(dirty)
    });
    expect(doc.element.parentNode).toBe(container);
    expect(doc.element.querySelector('.md-editor-surface h1')?.textContent).toBe('Projektstand');
    expect(doc.getText()).toBe(text);
    expect(doc.isDirty()).toBe(false);
    expect(dirtyEvents).toEqual([]);
    doc.destroy();
  });
});

describe('Tabellen bearbeiten', () => {
  const TABLE = ['| Name | Wert |', '|---|---|', '| a | 1 |', ''].join('\n');

  async function openInCell(markdown, cellText) {
    const { editor, root } = await openEditor(markdown);
    const { TextSelection } = await import('@milkdown/kit/prose/state');
    const view = editor.getView();
    const cell = [...root.querySelectorAll('td, th')].find((c) => c.textContent === cellText);
    const pos = view.posAtDOM(cell, 0);
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
    return { editor, root, view };
  }

  it('zeigt Ausrichtung als Klasse statt Inline-Style und schreibt sie als GFM zurück', async () => {
    const { editor, root } = await openInCell(TABLE, '1');
    expect(root.querySelector('[style]')).toBeNull();
    expect(editor.tableInfo()).toMatchObject({ row: 1, col: 1, rows: 2, cols: 2, align: 'left', canDeleteRow: false });
    expect(editor.runTable('alignRight')).toBe(true);
    expect([...root.querySelectorAll('td, th')].filter((c) => c.classList.contains('md-align-right'))).toHaveLength(2);
    expect(editor.getMarkdown()).toMatch(/\| ?-+: ?\|/);
  });

  it('fügt Zeilen und Spalten ein und schützt Kopfzeile und letzte Datenzeile', async () => {
    const { editor, root } = await openInCell(TABLE, 'a');
    expect(editor.runTable('deleteRow')).toBe(false); // einzige Datenzeile
    expect(editor.runTable('rowBelow')).toBe(true);
    expect(editor.runTable('colRight')).toBe(true);
    expect(root.querySelectorAll('tr')).toHaveLength(3);
    expect(root.querySelectorAll('tr')[0].children).toHaveLength(3);
    expect(editor.getMarkdown()).not.toContain(':-'); // neue Spalte ohne erzwungene Ausrichtung
    expect(editor.tableInfo().canDeleteRow).toBe(true);
    expect(editor.runTable('deleteRow')).toBe(true);
    expect(root.querySelectorAll('tr')).toHaveLength(2);
  });

  it('Enter in der letzten Zeile legt eine neue Zeile an und bleibt in der Tabelle', async () => {
    const { editor, root, view } = await openInCell(TABLE, '1');
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    view.someProp('handleKeyDown', (f) => f(view, event));
    expect(event.defaultPrevented).toBe(true);
    expect(root.querySelectorAll('tr')).toHaveLength(3);
    expect(editor.tableInfo()).toMatchObject({ row: 2, col: 1 });
  });
});

describe('Seitenbreite', () => {
  it('normalisiert unbekannte Werte und merkt sich die Wahl', async () => {
    const { normalizePageWidth, loadPageWidth, savePageWidth } = await import('../../src/documents/markdown/page-width.js');
    expect(normalizePageWidth('wide')).toBe('wide');
    expect(normalizePageWidth('<script>')).toBe('normal');
    expect(savePageWidth('full')).toBe('full');
    expect(loadPageWidth()).toBe('full');
    savePageWidth('normal');
  });
});

describe('Kopieren aus der gerenderten Ansicht', () => {
  const SAMPLE = [
    '# Titel',
    '',
    'Ein **fetter** Satz mit `code` und [Link](https://example.com).',
    '',
    '- eins',
    '- zwei',
    '',
    '```js',
    'const a = 1;',
    'const b = 2;',
    '```',
    '',
    '| A | B |',
    '| - | - |',
    '| 1 | 2 |',
    '| 3 | 4 |',
    ''
  ].join('\n');

  async function copyText(select) {
    const { editor, root } = await openEditor(SAMPLE);
    const view = editor.getView();
    const { TextSelection } = await import('@milkdown/kit/prose/state');
    const selection = await select(view, root, TextSelection);
    view.dispatch(view.state.tr.setSelection(selection));
    return view.serializeForClipboard(view.state.selection.content());
  }

  /** Textauswahl über DOM-Text: von `startText` (inklusive) bis `endText` (inklusive) im Element. */
  function rangeIn(view, element, startText, endText, TextSelection) {
    const start = element.textContent.indexOf(startText);
    const end = element.textContent.indexOf(endText) + endText.length;
    const base = view.posAtDOM(element, 0);
    return TextSelection.create(view.state.doc, base + start, base + end);
  }

  it('legt beim Kopieren des ganzen Dokuments Markdown als Klartext ab und HTML daneben', async () => {
    const { text, dom } = await copyText(async (view) => {
      const { AllSelection } = await import('@milkdown/kit/prose/state');
      return new AllSelection(view.state.doc);
    });
    expect(text).toContain('# Titel');
    expect(text).toContain('**fetter**');
    expect(text).toContain('`code`');
    expect(text).toContain('[Link](https://example.com)');
    expect(text).toMatch(/- eins\n- zwei/);
    expect(text).toContain('```js\nconst a = 1;\nconst b = 2;\n```');
    expect(text).toMatch(/\| A +\| B +\|/);
    expect(dom.querySelector('h1')?.textContent).toBe('Titel');
    expect(dom.querySelector('strong')?.textContent).toBe('fetter');
    expect(dom.querySelector('[style]')).toBeNull();
  });

  it('kopiert aus einem Codeblock nur den Code', async () => {
    const { text } = await copyText((view, root, TS) => rangeIn(view, root.querySelector('pre code') || root.querySelector('pre'), 'const a', '= 2;', TS));
    expect(text).toBe('const a = 1;\nconst b = 2;');
  });

  it('kopiert innerhalb eines Absatzes nur Zeichenformate, ohne Blockzeichen', async () => {
    const p = (root) => [...root.querySelectorAll('p')].find((x) => x.textContent.startsWith('Ein'));
    const marked = await copyText((view, root, TS) => rangeIn(view, p(root), 'Ein', 'Satz', TS));
    expect(marked.text).toBe('Ein **fetter** Satz');
    const plain = await copyText((view, root, TS) => rangeIn(view, root.querySelector('h1'), 'Tit', 'Tit', TS));
    expect(plain.text).toBe('Tit');
    const code = await copyText((view, root, TS) => rangeIn(view, p(root).querySelector('code'), 'code', 'code', TS));
    expect(code.text).toBe('code');
  });

  it('macht aus einer Zellauswahl eine Markdown-Tabelle', async () => {
    const { text } = await copyText(async (view) => {
      const { CellSelection } = await import('@milkdown/kit/prose/tables');
      const cells = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'table_cell') cells.push(pos);
      });
      return CellSelection.create(view.state.doc, cells[0], cells[3]);
    });
    expect(text.trim().split('\n')).toHaveLength(3);
    const single = await copyText(async (view) => {
      const { CellSelection } = await import('@milkdown/kit/prose/tables');
      const cells = [];
      view.state.doc.descendants((node, pos) => {
        if (node.type.name === 'table_cell') cells.push(pos);
      });
      return CellSelection.create(view.state.doc, cells[2], cells[3]);
    });
    expect(single.text.trim().split('\n')).toHaveLength(2); // Kopfzeile + Trennzeile, kein Platzhalter
    expect(single.text).toMatch(/^\| 3 +\| 4 +\|/);
    expect(text).toMatch(/^\| 1 +\| 2 +\|\n\| -+ +\| -+ +\|\n\| 3 +\| 4 +\|/);
  });
});

describe('Tabelle per Tastatur verlassen', () => {
  const TABLE = ['| Name | Wert |', '|---|---|', '| a | 1 |', ''].join('\n');

  async function inCell(markdown, cellText) {
    const { editor, root } = await openEditor(markdown);
    const { TextSelection } = await import('@milkdown/kit/prose/state');
    const view = editor.getView();
    // jsdom misst kein Layout: „Cursor am Rand des Textblocks“ wird angenommen.
    view.endOfTextblock = () => true;
    const cell = [...root.querySelectorAll('td, th')].find((c) => c.textContent === cellText);
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(view.posAtDOM(cell, 0)))));
    return { editor, root, view };
  }

  function press(view, key) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    const handled = view.someProp('handleKeyDown', (f) => f(view, event));
    return { handled: Boolean(handled), prevented: event.defaultPrevented };
  }

  const parentName = (view) => view.state.selection.$head.parent.type.name;
  const insideTable = (view) => {
    const { $head } = view.state.selection;
    for (let d = $head.depth; d > 0; d--) if ($head.node(d).type.name === 'table') return true;
    return false;
  };

  it('Pfeil runter in der letzten Zeile legt am Dokumentende einen Absatz unter der Tabelle an', async () => {
    const { view, editor } = await inCell(TABLE, '1');
    expect(press(view, 'ArrowDown')).toEqual({ handled: true, prevented: true });
    expect(insideTable(view)).toBe(false);
    expect(parentName(view)).toBe('paragraph');
    expect(view.state.doc.lastChild.type.name).toBe('paragraph');
    editor.getView().dispatch(view.state.tr.insertText('danach'));
    expect(editor.getMarkdown()).toMatch(/\| a +\| 1 +\|\n\ndanach\n?$/);
  });

  it('Pfeil rechts am Ende der letzten Zelle springt in den folgenden Absatz, ohne neuen anzulegen', async () => {
    const { view } = await inCell(`${TABLE}\nText danach\n`, '1');
    const blocks = view.state.doc.childCount;
    expect(press(view, 'ArrowRight').handled).toBe(true);
    expect(view.state.doc.childCount).toBe(blocks);
    expect(view.state.selection.$head.parent.textContent).toBe('Text danach');
  });

  it('Pfeil hoch in der Kopfzeile legt am Dokumentanfang einen Absatz über der Tabelle an', async () => {
    const { view } = await inCell(TABLE, 'Name');
    expect(press(view, 'ArrowUp').handled).toBe(true);
    expect(insideTable(view)).toBe(false);
    expect(view.state.doc.firstChild.type.name).toBe('paragraph');
  });

  it('Pfeil runter mitten in der Tabelle bleibt beim Standardverhalten', async () => {
    const { view } = await inCell(['| Name | Wert |', '|---|---|', '| a | 1 |', '| b | 2 |', ''].join('\n'), '1');
    const blocks = view.state.doc.childCount;
    press(view, 'ArrowDown');
    expect(insideTable(view)).toBe(true);
    expect(view.state.doc.childCount).toBe(blocks);
  });

  it('zweites Enter in der leeren letzten Zeile entfernt sie und macht unter der Tabelle weiter', async () => {
    const { view, root } = await inCell(TABLE, '1');
    press(view, 'Enter'); // neue leere Zeile
    expect(root.querySelectorAll('tr')).toHaveLength(3);
    press(view, 'Enter'); // raus aus der Tabelle
    expect(root.querySelectorAll('tr')).toHaveLength(2);
    expect(insideTable(view)).toBe(false);
    expect(parentName(view)).toBe('paragraph');
  });
});
