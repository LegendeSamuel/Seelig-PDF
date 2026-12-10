import { describe, expect, it } from 'vitest';
import { composeMarkdownSource, endsWithNewline, normalizeLineEndings, splitMarkdownSource } from '../../src/documents/markdown/source-format.js';
import { detectDocumentKind, ingestDocument } from '../../src/documents/kinds.js';

describe('Markdown-Quelltext: Frontmatter, BOM, Zeilenenden', () => {
  it('trennt YAML-Frontmatter ab und setzt sie unverändert wieder davor', () => {
    const text = '---\nname: test\ndescription: x\n---\n\n# Titel\n\nText\n';
    const parts = splitMarkdownSource(text);
    expect(parts.frontmatter).toBe('---\nname: test\ndescription: x\n---\n');
    expect(parts.leading).toBe('\n');
    expect(parts.body).toBe('# Titel\n\nText\n');
    expect(composeMarkdownSource(parts, '# Titel\n\nNeu\n', { trailingNewline: true })).toBe('---\nname: test\ndescription: x\n---\n\n# Titel\n\nNeu\n');
  });

  it('erkennt keine Frontmatter, wenn die Datei nicht mit --- beginnt', () => {
    const parts = splitMarkdownSource('# Titel\n\n---\n\nText\n');
    expect(parts.frontmatter).toBe('');
    expect(parts.body).toBe('# Titel\n\n---\n\nText\n');
  });

  it('erhält BOM und CRLF', () => {
    const text = '﻿---\r\na: 1\r\n---\r\n# T\r\n\r\nText\r\n';
    const parts = splitMarkdownSource(text);
    expect(parts.bom).toBe(true);
    expect(parts.eol).toBe('\r\n');
    expect(composeMarkdownSource(parts, '# T\n\nText\n', { trailingNewline: endsWithNewline(text) })).toBe(text);
  });

  it('erhält ein fehlendes Zeilenende am Dateiende', () => {
    const parts = splitMarkdownSource('Text ohne Umbruch');
    expect(composeMarkdownSource(parts, 'Text ohne Umbruch\n', { trailingNewline: false })).toBe('Text ohne Umbruch');
  });

  it('normalisiert Zeilenenden in beide Richtungen', () => {
    expect(normalizeLineEndings('a\r\nb\nc', '\n')).toBe('a\nb\nc');
    expect(normalizeLineEndings('a\nb', '\r\n')).toBe('a\r\nb');
  });
});

describe('Dokumenttypen', () => {
  it('erkennt Markdown an der Endung', () => {
    expect(detectDocumentKind('notiz.md')).toBe('markdown');
    expect(detectDocumentKind('NOTIZ.MARKDOWN')).toBe('markdown');
    expect(detectDocumentKind('bericht.pdf')).toBe('pdf');
    expect(detectDocumentKind('ohne-endung')).toBe('pdf');
  });

  it('prüft Markdown als UTF-8-Text und lehnt Binärdaten ab', () => {
    const ok = ingestDocument({ name: 'a.md', bytes: new TextEncoder().encode('# Hallo') });
    expect(ok.kind).toBe('markdown');
    expect(ok.text).toBe('# Hallo');
    expect(() => ingestDocument({ name: 'b.md', bytes: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) })).toThrow();
    expect(() => ingestDocument({ name: 'c.md', bytes: new Uint8Array([0xff, 0xfe, 0x41]) })).toThrow();
  });
});
