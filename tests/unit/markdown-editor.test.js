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
