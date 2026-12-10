// Reine Text-Hilfen rund um Markdown-Dateien (ohne DOM, in Node testbar).
// Sie sorgen dafür, dass Kopfbereich, BOM, Zeilenenden und Dateiende beim Speichern so bleiben,
// wie sie in der Originaldatei waren.

const BOM = '﻿';
const FRONTMATTER_RE = /^(---[ \t]*\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/;

/**
 * Zerlegt eine Markdown-Datei in BOM, YAML-Frontmatter und Inhalt.
 * Die Frontmatter bleibt als roher Text erhalten und wird nie vom Editor angefasst.
 *
 * @param {string} text
 * @returns {{ bom: boolean, frontmatter: string, leading: string, body: string, eol: '\n' | '\r\n' }}
 */
export function splitMarkdownSource(text) {
  const raw = String(text ?? '');
  const bom = raw.startsWith(BOM);
  const withoutBom = bom ? raw.slice(1) : raw;
  const eol = withoutBom.includes('\r\n') ? '\r\n' : '\n';
  const match = withoutBom.match(FRONTMATTER_RE);
  const frontmatter = match ? (match[1].endsWith('\n') ? match[1] : `${match[1]}${eol}`) : '';
  const rest = match ? withoutBom.slice(match[1].length) : withoutBom;
  // Leerzeilen am Anfang (etwa nach der Frontmatter) gibt der Editor nicht zurück: separat merken.
  const leading = rest.match(/^(?:[ \t]*\r?\n)*/)[0];
  return { bom, frontmatter, leading, body: rest.slice(leading.length), eol };
}

/**
 * Passt die Zeilenenden des Editor-Ergebnisses an die Originaldatei an.
 * @param {string} text
 * @param {'\n' | '\r\n'} eol
 */
export function normalizeLineEndings(text, eol) {
  const lf = String(text ?? '').replace(/\r\n/g, '\n');
  return eol === '\r\n' ? lf.replace(/\n/g, '\r\n') : lf;
}

/**
 * Setzt eine Datei aus den gespeicherten Teilen und dem (ggf. bearbeiteten) Inhalt wieder zusammen.
 *
 * @param {{ bom: boolean, frontmatter: string, leading?: string, eol: '\n' | '\r\n' }} parts
 * @param {string} body Markdown-Inhalt ohne Frontmatter
 * @param {{ trailingNewline: boolean }} options Ob das Original mit einem Zeilenumbruch endete
 * @returns {string}
 */
export function composeMarkdownSource(parts, body, { trailingNewline }) {
  let content = normalizeLineEndings(body, parts.eol);
  content = content.replace(/^(?:\r?\n)+/, '').replace(/(?:\r?\n)+$/, '');
  if (trailingNewline && content.length > 0) content += parts.eol;
  return `${parts.bom ? BOM : ''}${parts.frontmatter}${parts.leading || ''}${content}`;
}

/** @param {string} text */
export function endsWithNewline(text) {
  return /\n$/.test(String(text ?? ''));
}

/** Kodiert den Dateitext als UTF-8-Bytes. */
export function encodeMarkdown(text) {
  return new TextEncoder().encode(String(text ?? ''));
}
