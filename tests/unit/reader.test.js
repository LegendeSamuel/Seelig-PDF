import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { buildSpreadLayout } from '../../src/reader/pdf-viewport.js';
import { searchPdfDocument } from '../../src/reader/search.js';
import {
  computeDocHash,
  createReaderTabStore,
  loadReaderPrefs,
  normalizeMultiTabCloseBehavior
} from '../../src/reader/tab-store.js';
import { composePrintPdf } from '../../src/engine/ops/edit.js';
import {
  computeAlignedOffset,
  computePdfLibDrawParams,
  computePrintPlacement,
  detectKnownPaperLabel,
  resolvePrintPageIndices
} from '../../src/reader/print-layout.js';

describe('Brand configuration & White-Label invariants', () => {
  it('defines complete Seelig PDF branding without Typekit or Sofia Pro', () => {
    const raw = fs.readFileSync(path.resolve(process.cwd(), 'brand/brand.config.json'), 'utf8');
    expect(raw).not.toMatch(/sofia[-_ ]?pro|use\.typekit\.net/i);
    const cfg = JSON.parse(raw);
    expect(cfg.appName).toBe('Seelig PDF');
    expect(cfg.domain).toBe('pdf.seelig-designs.eu');
    expect(cfg.githubRepo).toMatch(/^https:\/\/github\.com\/LegendeSamuel\/Seelig-PDF$/);
    expect(cfg.assets?.markLight).toBe('/assets/brand/mark-white.svg');
  });
});

describe('Reader spread layout', () => {
  it('computes single, two-page and book spreads correctly', () => {
    expect(buildSpreadLayout(0, 'single')).toEqual([]);
    expect(buildSpreadLayout(3, 'single')).toEqual([[1], [2], [3]]);
    expect(buildSpreadLayout(4, 'two-page')).toEqual([[1, 2], [3, 4]]);
    expect(buildSpreadLayout(5, 'two-page')).toEqual([[1, 2], [3, 4], [5]]);
    expect(buildSpreadLayout(1, 'book')).toEqual([[1]]);
    expect(buildSpreadLayout(5, 'book')).toEqual([[1], [2, 3], [4, 5]]);
    expect(buildSpreadLayout(4, 'book')).toEqual([[1], [2, 3], [4]]);
  });
});

describe('Reader tab store & hashing', () => {
  it('manages tabs, deduplicates matching filePaths, and falls back cleanly on close', () => {
    const store = createReaderTabStore();
    const bytesA = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
    const bytesB = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x32]);

    const t1 = store.openTab({ name: 'a.pdf', bytes: bytesA, filePath: 'C:\\docs\\a.pdf' });
    const t2 = store.openTab({ name: 'b.pdf', bytes: bytesB, filePath: 'C:\\docs\\b.pdf' });
    expect(store.state.tabs).toHaveLength(2);
    expect(store.state.activeTabId).toBe(t2.id);

    const dup = store.openTab({ name: 'a.pdf', bytes: bytesA, filePath: 'C:\\docs\\a.pdf' });
    expect(dup.id).toBe(t1.id);
    expect(store.state.tabs).toHaveLength(2);
    expect(store.state.activeTabId).toBe(t1.id);

    store.setSplitMode('two-tabs');
    expect(store.state.splitSecondTabId).toBe(t2.id);

    store.closeTab(t2.id);
    expect(store.state.tabs).toHaveLength(1);
    expect(store.state.splitMode).toBe('same-doc');

    store.closeTab(t1.id);
    expect(store.state.tabs).toHaveLength(0);
    expect(store.state.activeTabId).toBeNull();
    expect(store.state.splitMode).toBe('off');
  });

  it('produces deterministic SHA-256 document hashes', async () => {
    const a = new TextEncoder().encode('%PDF-1.7 sample');
    const b = new TextEncoder().encode('%PDF-1.7 other!');
    const hashA1 = await computeDocHash(a);
    const hashA2 = await computeDocHash(a);
    const hashB = await computeDocHash(b);
    expect(hashA1).toBe(hashA2);
    expect(hashA1).not.toBe(hashB);
    expect(hashA1).toMatch(/^\d+-[0-9a-f]{24}$/);
  });
});

describe('Reader full-text search', () => {
  it('finds case-insensitive matches across multiple pages and cleans up every page', async () => {
    const cleanups = [vi.fn(), vi.fn()];
    const mockPdf = {
      numPages: 2,
      async getPage(num) {
        return {
          async getTextContent() {
            if (num === 1) {
              return { items: [{ str: 'Hallo Seelig Welt seelig' }, { str: 'Andere Zeile' }] };
            }
            return { items: [{ str: 'SEELIG Designs PDF' }] };
          },
          cleanup: cleanups[num - 1]
        };
      }
    };

    expect(await searchPdfDocument(mockPdf, '   ')).toEqual({ query: '', matches: [] });

    const res = await searchPdfDocument(mockPdf, 'Seelig');
    expect(res.query).toBe('Seelig');
    expect(res.matches).toEqual([
      { pageNumber: 1, itemIndex: 0, offset: 6, length: 6 },
      { pageNumber: 1, itemIndex: 0, offset: 18, length: 6 },
      { pageNumber: 2, itemIndex: 0, offset: 0, length: 6 }
    ]);
    expect(cleanups[0]).toHaveBeenCalledTimes(1);
    expect(cleanups[1]).toHaveBeenCalledTimes(1);
  });
});

describe('Reader print layout geometry & composition', () => {
  it('places an A5 page at actual size centered on A4 by default', () => {
    const p = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'actual',
      positionMode: 'center'
    });
    expect(p.sheetWidthMm).toBe(210);
    expect(p.sheetHeightMm).toBe(297);
    expect(p.isLandscape).toBe(false);
    expect(p.pageClassName).toBe('print-page--a4-p');
    expect(p.scaleFactor).toBe(1);
    expect(p.scalePercent).toBe(100);
    expect(p.drawWidthMm).toBe(148);
    expect(p.drawHeightMm).toBe(210);
    expect(p.xMm).toBeCloseTo(31, 4);
    expect(p.yMm).toBeCloseTo(43.5, 4);
    expect(p.isClipped).toBe(false);
  });

  it('supports manual X/Y offsets, clipping detection, fit/shrink/custom scales, and orientation', () => {
    const manual = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'actual',
      positionMode: 'manual',
      offsetXMm: 12.5,
      offsetYMm: 18
    });
    expect(manual.xMm).toBe(12.5);
    expect(manual.yMm).toBe(18);
    expect(manual.isClipped).toBe(false);

    const clipped = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'actual',
      positionMode: 'manual',
      offsetXMm: -10,
      offsetYMm: 10
    });
    expect(clipped.isClipped).toBe(true);

    const fitMargin = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'fit',
      marginMm: 10,
      positionMode: 'center'
    });
    expect(fitMargin.drawWidthMm).toBeCloseTo(190, 1);
    expect(fitMargin.drawHeightMm).toBeCloseTo(269.6, 1);
    expect(fitMargin.xMm).toBeCloseTo(10, 1);

    const shrinkA5 = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'shrink'
    });
    expect(shrinkA5.scaleFactor).toBe(1);

    const shrinkA3 = computePrintPlacement({ widthMm: 297, heightMm: 420 }, {
      paperFormat: 'A4',
      scaleMode: 'shrink'
    });
    expect(shrinkA3.scaleFactor).toBeCloseTo(210 / 297, 3);

    const customScale = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'custom',
      customScalePercent: 50,
      positionMode: 'center'
    });
    expect(customScale.drawWidthMm).toBe(74);
    expect(customScale.drawHeightMm).toBe(105);
    expect(customScale.xMm).toBe(68);
    expect(customScale.yMm).toBe(96);

    const autoLand = computePrintPlacement({ widthMm: 210, heightMm: 148 }, {
      paperFormat: 'A4',
      orientation: 'auto'
    });
    expect(autoLand.isLandscape).toBe(true);
    expect(autoLand.pageClassName).toBe('print-page--a4-l');

    const forcedPortrait = computePrintPlacement({ widthMm: 210, heightMm: 148 }, {
      paperFormat: 'A4',
      orientation: 'portrait'
    });
    expect(forcedPortrait.isLandscape).toBe(false);
    expect(forcedPortrait.pageClassName).toBe('print-page--a4-p');
  });

  it('computes 9-point alignment snaps, paper detection, and page scopes', () => {
    const base = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'actual'
    });
    expect(computeAlignedOffset('tl', base)).toEqual({ xMm: 0, yMm: 0 });
    expect(computeAlignedOffset('tr', base)).toEqual({ xMm: 62, yMm: 0 });
    expect(computeAlignedOffset('bl', base)).toEqual({ xMm: 0, yMm: 87 });
    expect(computeAlignedOffset('br', base)).toEqual({ xMm: 62, yMm: 87 });
    expect(computeAlignedOffset('mc', base)).toEqual({ xMm: 31, yMm: 43.5 });

    expect(detectKnownPaperLabel(148.2, 209.9)).toBe('DIN A5');
    expect(detectKnownPaperLabel(100, 150)).toBe('Etikett 100 × 150 mm');
    expect(detectKnownPaperLabel(123, 199)).toBeNull();

    expect(resolvePrintPageIndices({ pageScope: 'all' }, 4, 2)).toEqual([0, 1, 2, 3]);
    expect(resolvePrintPageIndices({ pageScope: 'current' }, 4, 2)).toEqual([1]);
    expect(resolvePrintPageIndices({ pageScope: 'custom', pageRangeText: '1, 3-4' }, 4, 2)).toEqual([0, 2, 3]);
  });

  it('computes pdf-lib draw parameters for 0/90/180/270 rotations and composes vector print PDFs', async () => {
    const placement = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      scaleMode: 'actual',
      positionMode: 'center'
    });

    const d0 = computePdfLibDrawParams(placement, 419.53, 595.28, 0);
    expect(d0.rotateCcwDeg).toBe(0);
    expect(d0.xPt).toBeCloseTo(d0.boxLeftPt, 2);
    expect(d0.yPt).toBeCloseTo(d0.boxBottomPt, 2);

    const d90 = computePdfLibDrawParams(placement, 595.28, 419.53, 90);
    expect(d90.rotateCcwDeg).toBe(-90);
    expect(d90.yPt).toBeCloseTo(d90.boxBottomPt + d90.widthPt, 2);

    const d180 = computePdfLibDrawParams(placement, 419.53, 595.28, 180);
    expect(d180.rotateCcwDeg).toBe(180);
    expect(d180.xPt).toBeCloseTo(d180.boxLeftPt + d180.widthPt, 2);

    const d270 = computePdfLibDrawParams(placement, 595.28, 419.53, 270);
    expect(d270.rotateCcwDeg).toBe(90);
    expect(d270.xPt).toBeCloseTo(d270.boxLeftPt + d270.heightPt, 2);

    const srcDoc = await PDFDocument.create();
    const a5Page = srcDoc.addPage([419.53, 595.28]);
    a5Page.drawText('A5 Versandlabel');
    const srcBytes = await srcDoc.save();

    const outCentered = await composePrintPdf(srcBytes, {
      pageIndices: [0],
      settings: { paperFormat: 'A4', scaleMode: 'actual', positionMode: 'center' }
    });
    const outDoc = await PDFDocument.load(outCentered);
    expect(outDoc.getPageCount()).toBe(1);
    const outSize = outDoc.getPage(0).getSize();
    expect(outSize.width).toBeCloseTo(595.28, 0);
    expect(outSize.height).toBeCloseTo(841.89, 0);

    const outManual = await composePrintPdf(srcBytes, {
      pageIndices: [0],
      settings: { paperFormat: 'A4', scaleMode: 'actual', positionMode: 'manual', offsetXMm: 15, offsetYMm: 20, showCutBorder: true }
    });
    const outManualDoc = await PDFDocument.load(outManual);
    expect(outManualDoc.getPageCount()).toBe(1);
    expect(outManualDoc.getPage(0).getSize().width).toBeCloseTo(595.28, 0);
  });

  it('supports free 360-degree rotation, rotated bounding boxes, and multi-tab close preferences', async () => {
    const rot45 = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      contentRotation: 45,
      scaleMode: 'actual',
      positionMode: 'center'
    });
    expect(rot45.angleDeg).toBe(45);
    const expectedBbox = (148 + 210) * Math.SQRT1_2;
    expect(rot45.drawWidthMm).toBeCloseTo(expectedBbox, 1);
    expect(rot45.drawHeightMm).toBeCloseTo(expectedBbox, 1);
    expect(rot45.unrotatedDrawWidthMm).toBe(148);
    expect(rot45.unrotatedDrawHeightMm).toBe(210);
    expect(rot45.centerXMm).toBeCloseTo(105, 1);
    expect(rot45.centerYMm).toBeCloseTo(148.5, 1);

    const rot360 = computePrintPlacement({ widthMm: 148, heightMm: 210 }, {
      paperFormat: 'A4',
      contentRotation: 360
    });
    expect(rot360.angleDeg).toBe(0);

    const d45 = computePdfLibDrawParams(rot45, 419.53, 595.28, 45);
    expect(d45.rotateCcwDeg).toBe(-45);

    const srcDoc = await PDFDocument.create();
    srcDoc.addPage([419.53, 595.28]).drawText('35° Label');
    const srcBytes = await srcDoc.save();
    const out35 = await composePrintPdf(srcBytes, {
      pageIndices: [0],
      settings: {
        paperFormat: 'A4',
        contentRotation: 35,
        scaleMode: 'custom',
        customScalePercent: 80,
        showCutBorder: true
      }
    });
    const out35Doc = await PDFDocument.load(out35);
    expect(out35Doc.getPageCount()).toBe(1);
    expect(out35Doc.getPage(0).getSize().width).toBeCloseTo(595.28, 0);

    expect(normalizeMultiTabCloseBehavior('close-all')).toBe('close-all');
    expect(normalizeMultiTabCloseBehavior('close-current')).toBe('close-current');
    expect(normalizeMultiTabCloseBehavior('ask')).toBe('ask');
    expect(normalizeMultiTabCloseBehavior('invalid')).toBe('ask');
    expect(loadReaderPrefs().multiTabCloseBehavior).toBe('ask');
  });
});
