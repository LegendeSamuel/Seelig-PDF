import { parsePageRanges } from '../security/sanitize.js';

export const PT_TO_MM = 25.4 / 72;
export const MM_TO_PT = 72 / 25.4;
export const MAX_DIRECT_PRINT_PAGES = 100;

const PRINT_PREFS_STORAGE_KEY = 'seelig-pdf-print-prefs';

export const PAPER_FORMATS = {
  A4: { id: 'A4', label: 'DIN A4 (210 × 297 mm)', widthMm: 210, heightMm: 297, pageBase: 'a4' },
  A5: { id: 'A5', label: 'DIN A5 (148 × 210 mm)', widthMm: 148, heightMm: 210, pageBase: 'a5' },
  A3: { id: 'A3', label: 'DIN A3 (297 × 420 mm)', widthMm: 297, heightMm: 420, pageBase: 'a3' },
  A6: { id: 'A6', label: 'DIN A6 (105 × 148 mm)', widthMm: 105, heightMm: 148, pageBase: 'a6' },
  Letter: { id: 'Letter', label: 'US Letter (215,9 × 279,4 mm)', widthMm: 215.9, heightMm: 279.4, pageBase: 'letter' },
  Label100x150: { id: 'Label100x150', label: 'Etikett 100 × 150 mm (4×6″)', widthMm: 100, heightMm: 150, pageBase: 'label100x150' },
  document: { id: 'document', label: 'Dokumentgröße (Originalformat)', widthMm: null, heightMm: null, pageBase: 'auto' },
  custom: { id: 'custom', label: 'Benutzerdefiniert (mm)', widthMm: 210, heightMm: 297, pageBase: 'auto' }
};

const KNOWN_PAPER_LABELS = [
  { label: 'DIN A4', widthMm: 210, heightMm: 297, pageBase: 'a4' },
  { label: 'DIN A5', widthMm: 148, heightMm: 210, pageBase: 'a5' },
  { label: 'DIN A3', widthMm: 297, heightMm: 420, pageBase: 'a3' },
  { label: 'DIN A6', widthMm: 105, heightMm: 148, pageBase: 'a6' },
  { label: 'US Letter', widthMm: 215.9, heightMm: 279.4, pageBase: 'letter' },
  { label: 'Etikett 100 × 150 mm', widthMm: 100, heightMm: 150, pageBase: 'label100x150' }
];

export const DEFAULT_PRINT_SETTINGS = {
  pageScope: 'all',
  pageRangeText: '',
  paperFormat: 'A4',
  customPaperWidthMm: 210,
  customPaperHeightMm: 297,
  orientation: 'auto',
  contentRotation: 0,
  scaleMode: 'actual',
  customScalePercent: 100,
  marginMm: 0,
  positionMode: 'center',
  offsetXMm: 0,
  offsetYMm: 0,
  showCutBorder: false,
  dpi: 300
};

function clampNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

export function normalizePrintSettings(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const pageScope = ['all', 'current', 'custom'].includes(src.pageScope) ? src.pageScope : DEFAULT_PRINT_SETTINGS.pageScope;
  const paperFormat = Object.hasOwn(PAPER_FORMATS, src.paperFormat) ? src.paperFormat : DEFAULT_PRINT_SETTINGS.paperFormat;
  const orientation = ['auto', 'portrait', 'landscape'].includes(src.orientation) ? src.orientation : DEFAULT_PRINT_SETTINGS.orientation;
  const rawRot = Number(src.contentRotation);
  const normRot = Number.isFinite(rawRot) ? Math.round((((rawRot % 360) + 360) % 360) * 10) / 10 : 0;
  const contentRotation = normRot >= 360 ? 0 : normRot;
  const scaleMode = ['actual', 'fit', 'shrink', 'custom'].includes(src.scaleMode) ? src.scaleMode : DEFAULT_PRINT_SETTINGS.scaleMode;
  const positionMode = ['center', 'manual'].includes(src.positionMode) ? src.positionMode : DEFAULT_PRINT_SETTINGS.positionMode;
  const rawDpi = Number(src.dpi);
  const dpi = [150, 300, 600].includes(rawDpi) ? rawDpi : DEFAULT_PRINT_SETTINGS.dpi;

  return {
    pageScope,
    pageRangeText: typeof src.pageRangeText === 'string' ? src.pageRangeText : '',
    paperFormat,
    customPaperWidthMm: clampNumber(src.customPaperWidthMm, 20, 2000, DEFAULT_PRINT_SETTINGS.customPaperWidthMm),
    customPaperHeightMm: clampNumber(src.customPaperHeightMm, 20, 2000, DEFAULT_PRINT_SETTINGS.customPaperHeightMm),
    orientation,
    contentRotation,
    scaleMode,
    customScalePercent: clampNumber(src.customScalePercent, 10, 400, DEFAULT_PRINT_SETTINGS.customScalePercent),
    marginMm: clampNumber(src.marginMm, 0, 100, DEFAULT_PRINT_SETTINGS.marginMm),
    positionMode,
    offsetXMm: clampNumber(src.offsetXMm, -500, 1000, DEFAULT_PRINT_SETTINGS.offsetXMm),
    offsetYMm: clampNumber(src.offsetYMm, -500, 1000, DEFAULT_PRINT_SETTINGS.offsetYMm),
    showCutBorder: Boolean(src.showCutBorder),
    dpi
  };
}

export function loadPrintPrefs() {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PRINT_SETTINGS };
    const raw = localStorage.getItem(PRINT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINT_SETTINGS };
    const parsed = JSON.parse(raw);
    return normalizePrintSettings({
      ...parsed,
      pageScope: 'all',
      pageRangeText: '',
      contentRotation: 0
    });
  } catch {
    return { ...DEFAULT_PRINT_SETTINGS };
  }
}

export function savePrintPrefs(settings) {
  const norm = normalizePrintSettings(settings);
  const toPersist = {
    paperFormat: norm.paperFormat,
    customPaperWidthMm: norm.customPaperWidthMm,
    customPaperHeightMm: norm.customPaperHeightMm,
    orientation: norm.orientation,
    scaleMode: norm.scaleMode,
    customScalePercent: norm.customScalePercent,
    marginMm: norm.marginMm,
    positionMode: norm.positionMode,
    offsetXMm: norm.offsetXMm,
    offsetYMm: norm.offsetYMm,
    showCutBorder: norm.showCutBorder,
    dpi: norm.dpi
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PRINT_PREFS_STORAGE_KEY, JSON.stringify(toPersist));
    }
  } catch {
    // ignore storage quota errors
  }
  return toPersist;
}

export function clearPrintPrefs() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(PRINT_PREFS_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

function matchPresetBySize(widthMm, heightMm, toleranceMm) {
  const shortSide = Math.min(widthMm, heightMm);
  const longSide = Math.max(widthMm, heightMm);
  for (const preset of KNOWN_PAPER_LABELS) {
    const pShort = Math.min(preset.widthMm, preset.heightMm);
    const pLong = Math.max(preset.widthMm, preset.heightMm);
    if (Math.abs(shortSide - pShort) <= toleranceMm && Math.abs(longSide - pLong) <= toleranceMm) {
      return preset;
    }
  }
  return null;
}

export function detectKnownPaperLabel(widthMm, heightMm) {
  if (!Number.isFinite(widthMm) || !Number.isFinite(heightMm) || widthMm <= 0 || heightMm <= 0) {
    return null;
  }
  const match = matchPresetBySize(widthMm, heightMm, 3);
  return match ? match.label : null;
}

export function resolvePrintPageIndices(settings, pageCount, currentPage = 1) {
  const safeCount = Math.max(1, Math.trunc(Number(pageCount) || 1));
  const norm = normalizePrintSettings(settings);

  if (norm.pageScope === 'current') {
    const clampedPage = Math.max(1, Math.min(safeCount, Math.trunc(Number(currentPage) || 1)));
    return [clampedPage - 1];
  }
  if (norm.pageScope === 'custom') {
    return parsePageRanges(norm.pageRangeText, safeCount);
  }
  return Array.from({ length: safeCount }, (_, idx) => idx);
}

export function computePrintPlacement(page, rawSettings = {}) {
  const norm = normalizePrintSettings(rawSettings);
  const docWidthMm = Math.max(1, Number(page?.widthMm) || 210);
  const docHeightMm = Math.max(1, Number(page?.heightMm) || 297);

  const angleDeg = norm.contentRotation;
  const rad = (angleDeg * Math.PI) / 180;
  const cosA = Math.abs(Math.cos(rad));
  const sinA = Math.abs(Math.sin(rad));
  const unitBboxW = docWidthMm * cosA + docHeightMm * sinA;
  const unitBboxH = docWidthMm * sinA + docHeightMm * cosA;

  let baseW;
  let baseH;
  let pageBase;

  if (norm.paperFormat === 'document') {
    baseW = unitBboxW;
    baseH = unitBboxH;
    pageBase = matchPresetBySize(baseW, baseH, 1)?.pageBase || 'auto';
  } else if (norm.paperFormat === 'custom') {
    baseW = norm.customPaperWidthMm;
    baseH = norm.customPaperHeightMm;
    pageBase = matchPresetBySize(baseW, baseH, 1)?.pageBase || 'auto';
  } else {
    const fmt = PAPER_FORMATS[norm.paperFormat] || PAPER_FORMATS.A4;
    baseW = fmt.widthMm;
    baseH = fmt.heightMm;
    pageBase = fmt.pageBase;
  }

  let sheetWidthMm;
  let sheetHeightMm;
  if (norm.orientation === 'portrait') {
    sheetWidthMm = Math.min(baseW, baseH);
    sheetHeightMm = Math.max(baseW, baseH);
  } else if (norm.orientation === 'landscape') {
    sheetWidthMm = Math.max(baseW, baseH);
    sheetHeightMm = Math.min(baseW, baseH);
  } else if (norm.paperFormat === 'document') {
    sheetWidthMm = baseW;
    sheetHeightMm = baseH;
  } else if (unitBboxW > unitBboxH) {
    sheetWidthMm = Math.max(baseW, baseH);
    sheetHeightMm = Math.min(baseW, baseH);
  } else {
    sheetWidthMm = Math.min(baseW, baseH);
    sheetHeightMm = Math.max(baseW, baseH);
  }

  const isLandscape = sheetWidthMm > sheetHeightMm;
  const pageClassName = `print-page--${pageBase}-${isLandscape ? 'l' : 'p'}`;

  const effectiveMarginMm = norm.scaleMode === 'fit' || norm.scaleMode === 'shrink' ? norm.marginMm : 0;
  const availW = Math.max(10, sheetWidthMm - 2 * effectiveMarginMm);
  const availH = Math.max(10, sheetHeightMm - 2 * effectiveMarginMm);
  const fitScale = Math.min(availW / unitBboxW, availH / unitBboxH);

  let scaleFactor = 1;
  if (norm.scaleMode === 'fit') {
    scaleFactor = fitScale;
  } else if (norm.scaleMode === 'shrink') {
    scaleFactor = Math.min(1, fitScale);
  } else if (norm.scaleMode === 'custom') {
    scaleFactor = norm.customScalePercent / 100;
  }

  const scalePercent = Math.round(scaleFactor * 1000) / 10;
  const unrotatedDrawWidthMm = docWidthMm * scaleFactor;
  const unrotatedDrawHeightMm = docHeightMm * scaleFactor;
  const drawWidthMm = unitBboxW * scaleFactor;
  const drawHeightMm = unitBboxH * scaleFactor;
  const centeredXMm = (sheetWidthMm - drawWidthMm) / 2;
  const centeredYMm = (sheetHeightMm - drawHeightMm) / 2;

  const xMm = norm.positionMode === 'manual' ? norm.offsetXMm : centeredXMm;
  const yMm = norm.positionMode === 'manual' ? norm.offsetYMm : centeredYMm;
  const centerXMm = xMm + drawWidthMm / 2;
  const centerYMm = yMm + drawHeightMm / 2;

  const isClipped =
    xMm < -0.25 ||
    yMm < -0.25 ||
    xMm + drawWidthMm > sheetWidthMm + 0.25 ||
    yMm + drawHeightMm > sheetHeightMm + 0.25;

  return {
    sheetWidthMm,
    sheetHeightMm,
    isLandscape,
    pageClassName,
    angleDeg,
    scaleFactor,
    scalePercent,
    unrotatedDrawWidthMm,
    unrotatedDrawHeightMm,
    drawWidthMm,
    drawHeightMm,
    centeredXMm,
    centeredYMm,
    xMm,
    yMm,
    centerXMm,
    centerYMm,
    marginMm: effectiveMarginMm,
    isClipped
  };
}

export function computeAlignedOffset(anchor, placement, marginMm = 0) {
  const m = Math.max(0, Number(marginMm) || 0);
  const vPos = anchor[0]; // 't' | 'm' | 'b'
  const hPos = anchor[1]; // 'l' | 'c' | 'r'

  let xMm = placement.centeredXMm;
  if (hPos === 'l') xMm = m;
  else if (hPos === 'r') xMm = placement.sheetWidthMm - placement.drawWidthMm - m;

  let yMm = placement.centeredYMm;
  if (vPos === 't') yMm = m;
  else if (vPos === 'b') yMm = placement.sheetHeightMm - placement.drawHeightMm - m;

  return {
    xMm: round1(xMm),
    yMm: round1(yMm)
  };
}

export function computePdfLibDrawParams(placement, embWidthPt, embHeightPt, totalRotCW = 0) {
  const sheetWidthPt = placement.sheetWidthMm * MM_TO_PT;
  const sheetHeightPt = placement.sheetHeightMm * MM_TO_PT;
  const widthPt = embWidthPt * placement.scaleFactor;
  const heightPt = embHeightPt * placement.scaleFactor;

  const boxLeftPt = placement.xMm * MM_TO_PT;
  const boxWidthPt = placement.drawWidthMm * MM_TO_PT;
  const boxHeightPt = placement.drawHeightMm * MM_TO_PT;
  const boxBottomPt = sheetHeightPt - placement.yMm * MM_TO_PT - boxHeightPt;

  const rotCW = (((Number(totalRotCW) || 0) % 360) + 360) % 360;
  const rotateCcwDeg = rotCW === 0 ? 0 : rotCW === 180 ? 180 : rotCW === 270 ? 90 : -rotCW;
  const rad = (rotateCcwDeg * Math.PI) / 180;
  const cosT = Math.cos(rad);
  const sinT = Math.sin(rad);

  const centerXPt = placement.centerXMm * MM_TO_PT;
  const centerYPt = sheetHeightPt - placement.centerYMm * MM_TO_PT;
  const xPt = centerXPt - ((widthPt / 2) * cosT - (heightPt / 2) * sinT);
  const yPt = centerYPt - ((widthPt / 2) * sinT + (heightPt / 2) * cosT);

  return {
    sheetWidthPt,
    sheetHeightPt,
    xPt,
    yPt,
    widthPt,
    heightPt,
    rotateCcwDeg,
    boxLeftPt,
    boxBottomPt,
    boxWidthPt,
    boxHeightPt
  };
}

export function formatMm(val, decimals = 1) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0';
  return num.toFixed(decimals).replace('.', ',');
}
