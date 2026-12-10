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
