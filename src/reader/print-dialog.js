import { clear, el } from '../ui/dom.js';
import { getPdfPagePhysicalSizeMm, renderPdfPageToCanvas } from '../engine/pdf-render.js';
import { runWorkerOp } from '../engine/worker-client.js';
import { savePdfFile } from '../platform/bridge.js';
import { sanitizeDisplayText, sanitizeFilename } from '../security/sanitize.js';
import {
  DEFAULT_PRINT_SETTINGS,
  MAX_DIRECT_PRINT_PAGES,
  PAPER_FORMATS,
  computeAlignedOffset,
  computePrintPlacement,
  detectKnownPaperLabel,
  formatMm,
  loadPrintPrefs,
  normalizePrintSettings,
  resolvePrintPageIndices,
  savePrintPrefs
} from './print-layout.js';

const ALIGN_CELLS = [
  { id: 'tl', label: 'Oben links' },
  { id: 'tc', label: 'Oben mittig' },
  { id: 'tr', label: 'Oben rechts' },
  { id: 'ml', label: 'Mitte links' },
  { id: 'mc', label: 'Mittig zentriert' },
  { id: 'mr', label: 'Mitte rechts' },
  { id: 'bl', label: 'Unten links' },
  { id: 'bc', label: 'Unten mittig' },
  { id: 'br', label: 'Unten rechts' }
];

const RESIZE_CORNERS = [
  { id: 'nw', label: 'Oben links frei skalieren', rotateLabel: 'Oben links zum Drehen ziehen (Umschalt: 90°-Schritte)' },
  { id: 'ne', label: 'Oben rechts frei skalieren', rotateLabel: 'Oben rechts zum Drehen ziehen (Umschalt: 90°-Schritte)' },
  { id: 'sw', label: 'Unten links frei skalieren', rotateLabel: 'Unten links zum Drehen ziehen (Umschalt: 90°-Schritte)' },
  { id: 'se', label: 'Unten rechts frei skalieren', rotateLabel: 'Unten rechts zum Drehen ziehen (Umschalt: 90°-Schritte)' }
];

function cleanNumStr(val) {
  const rounded = Math.round(Number(val) * 10) / 10;
  return Number.isFinite(rounded) ? String(rounded) : '0';
}

function normalizeAngleDeg(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  const mod = Math.round((((num % 360) + 360) % 360) * 10) / 10;
  return mod >= 360 ? 0 : mod;
}

function syncSliderVars(sliderEl) {
  sliderEl.style.setProperty('--attr-min', sliderEl.min || '0');
  sliderEl.style.setProperty('--attr-max', sliderEl.max || '100');
  sliderEl.style.setProperty('--control-value', sliderEl.value || '0');
}

export function createPrintDialogController({
  onAnnouncePolite = () => {},
  onAnnounceAlert = () => {}
} = {}) {
  const dialog = document.getElementById('print-dialog');
  const body = document.getElementById('print-dialog-body');

  let activeTab = null;
  let activeDoc = null;
  let settings = { ...DEFAULT_PRINT_SETTINGS };
  let pageSizeCache = new Map();
  let previewListPos = 0;
  let renderSeq = 0;
  let renderedCanvasKey = '';
  let lastPlacement = null;
  let lastSizeInfo = null;
  let isBusy = false;

  async function getCachedPageSize(pageNumber) {
    if (pageSizeCache.has(pageNumber)) return pageSizeCache.get(pageNumber);
    const info = await getPdfPagePhysicalSizeMm(activeDoc, pageNumber, 0);
    pageSizeCache.set(pageNumber, info);
    return info;
  }

  function close() {
    if (dialog && dialog.open) {
      dialog.close();
    }
  }

  async function open({ tab, doc }) {
    if (!dialog || !body || !tab || !doc) return;
    activeTab = tab;
    activeDoc = doc;
    pageSizeCache = new Map();
    previewListPos = 0;
    renderedCanvasKey = '';
    lastPlacement = null;
    lastSizeInfo = null;
    isBusy = false;

    const saved = loadPrintPrefs();
    settings = normalizePrintSettings({
      ...DEFAULT_PRINT_SETTINGS,
      ...saved,
      pageScope: 'all',
      pageRangeText: '',
      contentRotation: normalizeAngleDeg(tab.rotation || 0)
    });

    buildDialogContent();
    if (!dialog.open) {
      dialog.showModal();
    }
    await updatePreview();
  }

  function buildDialogContent() {
    clear(body);
    const numPages = activeDoc.numPages;
    const currentPage = Math.max(1, Math.min(numPages, Math.trunc(Number(activeTab.currentPage) || 1)));

    // --- Left: Interactive Preview & Telemetry ---
    const docSummary = el('div', { className: 'print-preview-header' },
      el('strong', { className: 'print-doc-name' }, sanitizeDisplayText(activeTab.name, 70)),
      el('span', { className: 'caption-copy', id: 'print-selected-count' }, `${numPages} ${numPages === 1 ? 'Seite' : 'Seiten'}`)
    );

    const guidesEl = el('div', { className: 'print-preview-guides', 'aria-hidden': 'true' },
      el('span', { className: 'print-guide-v' }),
      el('span', { className: 'print-guide-h' })
    );
    const marginBoxEl = el('div', { className: 'print-preview-margin-box', hidden: true, 'aria-hidden': 'true' });
    const previewCanvas = el('canvas', { className: 'print-preview-canvas' });
    const pageWrapEl = el('div', {
      className: 'print-preview-page-wrap',
      title: 'Ziehen zum freien Positionieren auf dem Blatt'
    }, previewCanvas);

    const clipLayerEl = el('div', { className: 'print-preview-clip-layer' },
      guidesEl,
      marginBoxEl,
      pageWrapEl
    );

    const handlesFrameEl = el('div', { className: 'print-preview-transform-frame' },
      ...RESIZE_CORNERS.map((corner) =>
        el('button', {
          type: 'button',
          className: `print-corner-rotate-zone print-corner-rotate-zone--${corner.id}`,
          dataset: { rotateCorner: corner.id },
          'aria-label': corner.rotateLabel,
          title: 'Ziehen zum Drehen (Umschalt: 90°-Raster)'
        })
      ),
      ...RESIZE_CORNERS.map((corner) =>
        el('button', {
          type: 'button',
          className: `print-resize-handle print-resize-handle--${corner.id}`,
          dataset: { corner: corner.id },
          'aria-label': corner.label,
          title: 'Ziehen zum freien Skalieren'
        })
      )
    );
    const handlesLayerEl = el('div', { className: 'print-preview-handles-layer' }, handlesFrameEl);

    const sheetEl = el('div', { className: 'print-preview-sheet' }, clipLayerEl, handlesLayerEl);
    const previewStage = el('div', { className: 'print-preview-stage' }, sheetEl);

    const clipAlert = el('div', {
      className: 'alert-banner alert-banner--error print-clip-alert',
      hidden: true,
      role: 'status'
    }, 'Hinweis: Der Druckbereich ragt über das gewählte Papierformat hinaus und wird am Rand abgeschnitten.');

    const prevPageBtn = el('button', {
      type: 'button',
      className: 'tb-btn',
      'aria-label': 'Vorherige Vorschauseite',
      onClick: () => {
        previewListPos = Math.max(0, previewListPos - 1);
        updatePreview();
      }
    }, '‹');
    const pageStatusSpan = el('span', { className: 'caption-copy' }, 'Seite 1 / 1');
    const nextPageBtn = el('button', {
      type: 'button',
      className: 'tb-btn',
      'aria-label': 'Nächste Vorschauseite',
      onClick: () => {
        previewListPos += 1;
        updatePreview();
      }
    }, '›');
    const pagerEl = el('div', { className: 'print-preview-pager' }, prevPageBtn, pageStatusSpan, nextPageBtn);

    const metaDocVal = el('dd', {}, '—');
    const metaPaperVal = el('dd', {}, '—');
    const metaPrintVal = el('dd', {}, '—');
    const metaPosVal = el('dd', {}, '—');

    const metaGrid = el('dl', { className: 'print-meta-grid' },
      el('div', { className: 'print-meta-item' }, el('dt', {}, 'Dokument'), metaDocVal),
      el('div', { className: 'print-meta-item' }, el('dt', {}, 'Zielpapier'), metaPaperVal),
      el('div', { className: 'print-meta-item' }, el('dt', {}, 'Druckgröße'), metaPrintVal),
      el('div', { className: 'print-meta-item' }, el('dt', {}, 'Position'), metaPosVal)
    );

    const previewPane = el('div', { className: 'print-preview-pane' },
      docSummary,
      previewStage,
      clipAlert,
      pagerEl,
      metaGrid
    );

    // --- Right: Controls Form ---
    const formErrorBanner = el('div', {
      className: 'alert-banner alert-banner--error',
      hidden: true,
      role: 'alert'
    });
    const progressBar = el('progress', { max: 100, value: 0 });
    const progressLabel = el('span', { className: 'muted-copy' }, 'Druck wird vorbereitet …');
    const progressBox = el('div', { className: 'progress-box', hidden: true }, progressLabel, progressBar);

    function setFormError(msg) {
      if (!msg) {
        formErrorBanner.hidden = true;
        formErrorBanner.textContent = '';
        return;
      }
      formErrorBanner.textContent = msg;
      formErrorBanner.hidden = false;
      onAnnounceAlert(msg);
    }

    // 1. Page Scope
    const rangeErrorEl = el('span', { id: 'print-page-range-error', className: 'form-error', hidden: true });
    const pageRangeInput = el('input', {
      type: 'text',
      id: 'print-page-range',
      name: 'pageRangeText',
      value: settings.pageRangeText,
      placeholder: `z. B. 1-3, 5 (max. ${numPages})`,
      autocorrect: 'off',
      autocapitalize: 'none',
      spellcheck: 'false',
      'aria-describedby': 'print-page-range-hint print-page-range-error'
    });
    const pageRangeWrap = el('div', { className: 'form-group', hidden: settings.pageScope !== 'custom' },
      el('label', { htmlFor: 'print-page-range' }, 'Seitenbereich'),
      pageRangeInput,
      el('span', { id: 'print-page-range-hint', className: 'form-hint' }, `Einzelne Seiten oder Bereiche wie 1-3, 5 (Dokument: ${numPages} Seiten).`),
      rangeErrorEl
    );

    const scopeRadios = new Map();
    const scopeFieldset = el('fieldset', { className: 'radio-fieldset' }, el('legend', {}, 'Zu druckende Seiten'));
    [
      { value: 'all', label: `Alle Seiten (1–${numPages})` },
      { value: 'current', label: `Aktuelle Seite (Seite ${currentPage})` },
      { value: 'custom', label: 'Benutzerdefinierter Bereich' }
    ].forEach((opt, idx) => {
      const id = `print-scope-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'pageScope',
        value: opt.value,
        checked: settings.pageScope === opt.value,
        onChange: () => {
          settings.pageScope = opt.value;
          pageRangeWrap.hidden = opt.value !== 'custom';
          if (opt.value !== 'custom') {
            clearFieldInvalid(pageRangeInput, rangeErrorEl);
          } else {
            pageRangeInput.focus();
          }
          previewListPos = 0;
          updatePreview();
        }
      });
      scopeRadios.set(opt.value, radio);
      scopeFieldset.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });
    scopeFieldset.appendChild(pageRangeWrap);

    // 2. Paper format, Orientation & Free 360° Rotation
    const paperSelect = el('select', {
      id: 'print-paper-format',
      name: 'paperFormat',
      autofocus: true,
      onChange: () => {
        settings.paperFormat = paperSelect.value;
        customPaperWrap.hidden = settings.paperFormat !== 'custom';
        updatePreview();
      }
    });
    for (const fmt of Object.values(PAPER_FORMATS)) {
      paperSelect.appendChild(el('option', {
        value: fmt.id,
        selected: settings.paperFormat === fmt.id
      }, fmt.label));
    }

    const customPaperWInput = el('input', {
      type: 'number',
      id: 'print-custom-w',
      name: 'customPaperWidthMm',
      min: 20,
      max: 2000,
      step: 0.5,
      value: String(settings.customPaperWidthMm)
    });
    const customPaperHInput = el('input', {
      type: 'number',
      id: 'print-custom-h',
      name: 'customPaperHeightMm',
      min: 20,
      max: 2000,
      step: 0.5,
      value: String(settings.customPaperHeightMm)
    });
    const customPaperWrap = el('div', { className: 'two-col-inputs', hidden: settings.paperFormat !== 'custom' },
      el('div', { className: 'form-group' }, el('label', { htmlFor: 'print-custom-w' }, 'Papierbreite (mm)'), customPaperWInput),
      el('div', { className: 'form-group' }, el('label', { htmlFor: 'print-custom-h' }, 'Papierhöhe (mm)'), customPaperHInput)
    );

    const orientationFieldset = el('fieldset', { className: 'radio-fieldset' }, el('legend', {}, 'Papierausrichtung'));
    const orientationRow = el('div', { className: 'print-radio-inline' });
    const orientationRadios = new Map();
    [
      { value: 'auto', label: 'Automatisch' },
      { value: 'portrait', label: 'Hochformat' },
      { value: 'landscape', label: 'Querformat' }
    ].forEach((opt, idx) => {
      const id = `print-orient-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'orientation',
        value: opt.value,
        checked: settings.orientation === opt.value,
        onChange: () => {
          settings.orientation = opt.value;
          updatePreview();
        }
      });
      orientationRadios.set(opt.value, radio);
      orientationRow.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });
    orientationFieldset.appendChild(orientationRow);

    const rotationTicks = el('datalist', { id: 'print-rotation-ticks' },
      ...[0, 90, 180, 270, 360].map((v) => el('option', { value: String(v) }))
    );

    const rotationRangeInput = el('input', {
      type: 'range',
      id: 'print-rotation-range',
      min: 0,
      max: 360,
      step: 1,
      list: 'print-rotation-ticks',
      value: String(Math.round(settings.contentRotation)),
      'aria-valuetext': `${cleanNumStr(settings.contentRotation)} Grad`
    });
    syncSliderVars(rotationRangeInput);

    const rotationNumInput = el('input', {
      type: 'number',
      id: 'print-rotation-input',
      name: 'contentRotation',
      className: 'print-compact-num',
      min: 0,
      max: 360,
      step: 0.5,
      value: cleanNumStr(settings.contentRotation),
      'aria-label': 'Drehwinkel in Grad'
    });

    const rotationGroup = el('div', { className: 'form-group' },
      el('label', { htmlFor: 'print-rotation-range' }, 'Inhalt drehen (0°–360°)'),
      el('div', { className: 'range-row' }, rotationRangeInput, rotationNumInput),
      rotationTicks,
      el('div', { className: 'print-preset-row' },
        ...[0, 90, 180, 270].map((deg) =>
          el('button', {
            type: 'button',
            className: 'tb-btn',
            onClick: () => {
              applyRotationPreservingCenter(deg);
              clearFieldInvalid(rotationNumInput);
              updatePreview();
            }
          }, `${deg}°`)
        )
      ),
      el('span', { className: 'form-hint' }, 'Rastet bei 0°/90°/180°/270° ein · Umschalt gedrückt halten für reine 90°-Schritte (auch an den Ecken der Vorschau).')
    );

    const paperSection = el('div', { className: 'form-stack' },
      el('div', { className: 'form-group' },
        el('label', { htmlFor: 'print-paper-format' }, 'Zielpapier / Blattgröße'),
        paperSelect
      ),
      customPaperWrap,
      orientationFieldset
    );

    // 3. Scale Mode + Free Scaling Slider & Presets
    const scaleRangeInput = el('input', {
      type: 'range',
      id: 'print-scale-range',
      min: 10,
      max: 400,
      step: 1,
      value: String(Math.round(settings.customScalePercent)),
      'aria-valuetext': `${cleanNumStr(settings.customScalePercent)} Prozent`
    });
    syncSliderVars(scaleRangeInput);

    const customScaleInput = el('input', {
      type: 'number',
      id: 'print-custom-scale',
      name: 'customScalePercent',
      className: 'print-compact-num',
      min: 10,
      max: 400,
      step: 1,
      value: cleanNumStr(settings.customScalePercent),
      'aria-label': 'Freier Maßstab in Prozent'
    });

    const customScalePresets = el('div', { className: 'print-preset-row' },
      ...[50, 75, 100, 141].map((pct) =>
        el('button', {
          type: 'button',
          className: 'tb-btn',
          onClick: () => {
            applyScalePreservingCenter(pct);
            clearFieldInvalid(customScaleInput);
            updatePreview();
          }
        }, `${pct} %`)
      )
    );

    const freeScaleGroup = el('div', { className: 'form-group' },
      el('label', { htmlFor: 'print-scale-range' }, 'Freier Maßstab (%)'),
      el('div', { className: 'range-row' }, scaleRangeInput, customScaleInput),
      customScalePresets
    );

    const marginInput = el('input', {
      type: 'number',
      id: 'print-margin-mm',
      name: 'marginMm',
      min: 0,
      max: 100,
      step: 1,
      value: String(settings.marginMm)
    });
    const marginWrap = el('div', {
      className: 'form-group',
      hidden: settings.scaleMode !== 'fit' && settings.scaleMode !== 'shrink'
    },
      el('label', { htmlFor: 'print-margin-mm' }, 'Sicherheitsrand beim Einpassen (mm)'),
      marginInput
    );

    const scaleRadios = new Map();
    const scaleFieldset = el('fieldset', { className: 'radio-fieldset' }, el('legend', {}, 'Größe & Skalierung'));
    [
      { value: 'actual', label: 'Tatsächliche Größe (100 % Originalmaß)' },
      { value: 'fit', label: 'Auf Papier einpassen' },
      { value: 'shrink', label: 'Übergroße Seiten verkleinern' },
      { value: 'custom', label: 'Benutzerdefinierter Maßstab (%)' }
    ].forEach((opt, idx) => {
      const id = `print-scale-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'scaleMode',
        value: opt.value,
        checked: settings.scaleMode === opt.value,
        onChange: () => {
          settings.scaleMode = opt.value;
          marginWrap.hidden = opt.value !== 'fit' && opt.value !== 'shrink';
          updatePreview();
        }
      });
      scaleRadios.set(opt.value, radio);
      scaleFieldset.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });
    scaleFieldset.append(freeScaleGroup, marginWrap);

    // 4. Position on Paper (Center default + Manual X / Y + 3x3 Snap Grid)
    const offsetXInput = el('input', {
      type: 'number',
      id: 'print-offset-x',
      name: 'offsetXMm',
      min: -500,
      max: 1000,
      step: 0.5,
      value: cleanNumStr(settings.offsetXMm)
    });
    const offsetYInput = el('input', {
      type: 'number',
      id: 'print-offset-y',
      name: 'offsetYMm',
      min: -500,
      max: 1000,
      step: 0.5,
      value: cleanNumStr(settings.offsetYMm)
    });

    const alignButtons = [];
    const alignGrid = el('div', {
      className: 'print-align-grid',
      role: 'group',
      'aria-label': 'Schnellausrichtung auf dem Blatt'
    });
    for (const cell of ALIGN_CELLS) {
      const btn = el('button', {
        type: 'button',
        className: 'print-align-btn',
        'aria-label': cell.label,
        title: cell.label,
        dataset: { anchor: cell.id },
        onClick: () => {
          if (!lastPlacement) return;
          if (cell.id === 'mc') {
            settings.positionMode = 'center';
            posRadios.get('center').checked = true;
            settings.offsetXMm = Math.round(lastPlacement.centeredXMm * 10) / 10;
            settings.offsetYMm = Math.round(lastPlacement.centeredYMm * 10) / 10;
          } else {
            const snapped = computeAlignedOffset(cell.id, lastPlacement, 0);
            settings.positionMode = 'manual';
            posRadios.get('manual').checked = true;
            settings.offsetXMm = snapped.xMm;
            settings.offsetYMm = snapped.yMm;
            offsetXInput.value = cleanNumStr(snapped.xMm);
            offsetYInput.value = cleanNumStr(snapped.yMm);
          }
          clearFieldInvalid(offsetXInput);
          clearFieldInvalid(offsetYInput);
          updatePreview();
        }
      }, el('span', { className: 'print-align-dot', 'aria-hidden': 'true' }));
      alignButtons.push(btn);
      alignGrid.appendChild(btn);
    }

    const posRadios = new Map();
    const posFieldset = el('fieldset', { className: 'radio-fieldset' }, el('legend', {}, 'Position auf dem Blatt'));
    [
      { value: 'center', label: 'Mittig zentriert (Standard)' },
      { value: 'manual', label: 'Manuelle Position (X / Y in mm)' }
    ].forEach((opt, idx) => {
      const id = `print-pos-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'positionMode',
        value: opt.value,
        checked: settings.positionMode === opt.value,
        onChange: () => {
          settings.positionMode = opt.value;
          if (opt.value === 'manual' && lastPlacement) {
            const xVal = Number(offsetXInput.value);
            const yVal = Number(offsetYInput.value);
            settings.offsetXMm = Number.isFinite(xVal) ? xVal : Math.round(lastPlacement.centeredXMm * 10) / 10;
            settings.offsetYMm = Number.isFinite(yVal) ? yVal : Math.round(lastPlacement.centeredYMm * 10) / 10;
          }
          updatePreview();
        }
      });
      posRadios.set(opt.value, radio);
      posFieldset.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });

    const posControlsRow = el('div', { className: 'print-position-row' },
      el('div', { className: 'two-col-inputs', style: { flex: '1 1 auto' } },
        el('div', { className: 'form-group' }, el('label', { htmlFor: 'print-offset-x' }, 'X von links (mm)'), offsetXInput),
        el('div', { className: 'form-group' }, el('label', { htmlFor: 'print-offset-y' }, 'Y von oben (mm)'), offsetYInput)
      ),
      alignGrid
    );
    posFieldset.appendChild(posControlsRow);

    // 5. Cut border & DPI
    const cutBorderCheck = el('input', {
      type: 'checkbox',
      id: 'print-cut-border',
      name: 'showCutBorder',
      checked: Boolean(settings.showCutBorder),
      onChange: () => {
        settings.showCutBorder = cutBorderCheck.checked;
        updatePreview();
      }
    });

    const dpiFieldset = el('fieldset', { className: 'radio-fieldset' }, el('legend', {}, 'Druckqualität (Direktdruck)'));
    const dpiRow = el('div', { className: 'print-radio-inline' });
    const dpiRadios = new Map();
    [
      { value: 150, label: '150 DPI' },
      { value: 300, label: '300 DPI (Standard)' },
      { value: 600, label: '600 DPI (Fein)' }
    ].forEach((opt, idx) => {
      const id = `print-dpi-${idx}`;
      const radio = el('input', {
        type: 'radio',
        id,
        name: 'dpi',
        value: String(opt.value),
        checked: settings.dpi === opt.value,
        onChange: () => {
          settings.dpi = opt.value;
        }
      });
      dpiRadios.set(opt.value, radio);
      dpiRow.appendChild(el('label', { htmlFor: id, className: 'choice-row' }, radio, opt.label));
    });
    dpiFieldset.appendChild(dpiRow);

    const tipNote = el('div', { className: 'legal-note' },
      'Tipp im System-Druckdialog: Skalierung auf „100 % / Tatsächliche Größe“ und Ränder auf „Keine“ belassen – Seelig PDF setzt Format und Position bereits millimetergenau.'
    );

    const submitBtn = el('button', {
      type: 'submit',
      id: 'print-submit-btn',
      className: 'cta-button cta-button--filled'
    }, 'Jetzt drucken');
    const exportPdfBtn = el('button', {
      type: 'button',
      id: 'print-export-pdf-btn',
      className: 'cta-button cta-button--ghost',
      onClick: () => executeExportPrintPdf()
    }, 'Als Druck-PDF speichern');
    const resetBtn = el('button', {
      type: 'button',
      id: 'print-reset-btn',
      className: 'cta-button cta-button--ghost',
      onClick: () => {
        settings = normalizePrintSettings({
          ...DEFAULT_PRINT_SETTINGS,
          contentRotation: normalizeAngleDeg(activeTab?.rotation || 0)
        });
        syncControlsFromSettings();
        setFormError('');
        previewListPos = 0;
        renderedCanvasKey = '';
        updatePreview();
      }
    }, 'Zurücksetzen');
    const cancelBtn = el('button', {
      type: 'button',
      className: 'cta-button cta-button--ghost',
      command: 'close',
      commandfor: 'print-dialog'
    }, 'Abbrechen');

    const actionsRow = el('div', { className: 'result-actions' },
      submitBtn,
      exportPdfBtn,
      resetBtn,
      cancelBtn
    );

    const transformBlock = el('div', { className: 'print-transform-block' },
      scaleFieldset,
      el('hr', { className: 'print-transform-divider' }),
      posFieldset,
      el('hr', { className: 'print-transform-divider' }),
      rotationGroup
    );

    const form = el('form', {
      id: 'print-form',
      className: 'print-controls-pane form-stack',
      novalidate: true,
      'aria-labelledby': 'print-dialog-title',
      onSubmit: (e) => {
        e.preventDefault();
        executeDirectPrint();
      }
    },
      scopeFieldset,
      paperSection,
      transformBlock,
      el('label', { htmlFor: 'print-cut-border', className: 'choice-row' }, cutBorderCheck, 'Schnitt-/Rahmenlinie um Dokument drucken'),
      dpiFieldset,
      tipNote,
      formErrorBanner,
      progressBox,
      actionsRow
    );

    // --- Center-Preserving Transform Helpers ---
    function preserveCenterAfterChange(prevCenter) {
      if (settings.positionMode !== 'manual' || !prevCenter || !lastSizeInfo) return;
      const nextP = computePrintPlacement(lastSizeInfo, settings);
      settings.offsetXMm = Math.round((prevCenter.x - nextP.drawWidthMm / 2) * 10) / 10;
      settings.offsetYMm = Math.round((prevCenter.y - nextP.drawHeightMm / 2) * 10) / 10;
      offsetXInput.value = cleanNumStr(settings.offsetXMm);
      offsetYInput.value = cleanNumStr(settings.offsetYMm);
    }

    function applyRotationPreservingCenter(deg, { syncNumInput = true } = {}) {
      const prevCenter = lastPlacement ? { x: lastPlacement.centerXMm, y: lastPlacement.centerYMm } : null;
      const norm = normalizeAngleDeg(deg);
      settings.contentRotation = norm;
      rotationRangeInput.value = String(Math.round(norm));
      rotationRangeInput.setAttribute('aria-valuetext', `${cleanNumStr(norm)} Grad`);
      syncSliderVars(rotationRangeInput);
      if (syncNumInput) {
        rotationNumInput.value = cleanNumStr(norm);
      }
      preserveCenterAfterChange(prevCenter);
    }

    function applyScalePreservingCenter(pct, { syncNumInput = true } = {}) {
      const prevCenter = lastPlacement ? { x: lastPlacement.centerXMm, y: lastPlacement.centerYMm } : null;
      const clamped = Math.max(10, Math.min(400, Math.round(Number(pct) * 10) / 10));
      settings.scaleMode = 'custom';
      scaleRadios.get('custom').checked = true;
      marginWrap.hidden = true;
      settings.customScalePercent = clamped;
      scaleRangeInput.value = String(Math.round(clamped));
      scaleRangeInput.setAttribute('aria-valuetext', `${cleanNumStr(clamped)} Prozent`);
      syncSliderVars(scaleRangeInput);
      if (syncNumInput) {
        customScaleInput.value = cleanNumStr(clamped);
      }
      preserveCenterAfterChange(prevCenter);
    }

    // --- Validation & Live Sync Handlers ---
    function clearFieldInvalid(input, errEl = null) {
      input.removeAttribute('aria-invalid');
      input.setCustomValidity('');
      if (errEl) {
        errEl.hidden = true;
        errEl.textContent = '';
      }
    }

    function setFieldInvalid(input, message, errEl = null) {
      input.setAttribute('aria-invalid', 'true');
      input.setCustomValidity(message);
      if (errEl) {
        errEl.textContent = message;
        errEl.hidden = false;
      }
    }

    function validatePageRangeField() {
      if (settings.pageScope !== 'custom') {
        clearFieldInvalid(pageRangeInput, rangeErrorEl);
        return true;
      }
      try {
        resolvePrintPageIndices({ ...settings, pageRangeText: pageRangeInput.value }, numPages, currentPage);
        clearFieldInvalid(pageRangeInput, rangeErrorEl);
        return true;
      } catch (err) {
        setFieldInvalid(pageRangeInput, err instanceof Error ? err.message : 'Ungültiger Seitenbereich.', rangeErrorEl);
        return false;
      }
    }

    function validateNumberInput(input, min, max, labelText) {
      if (input.closest('[hidden]')) {
        clearFieldInvalid(input);
        return true;
      }
      const raw = input.value.trim();
      const num = Number(raw);
      if (raw === '' || !Number.isFinite(num) || num < min || num > max) {
        setFieldInvalid(input, `${labelText} muss zwischen ${min} und ${max} liegen.`);
        return false;
      }
      clearFieldInvalid(input);
      return true;
    }

    function validateAllFields() {
      setFormError('');
      const checks = [
        { ok: validatePageRangeField(), el: pageRangeInput, msg: rangeErrorEl.textContent },
        { ok: validateNumberInput(customPaperWInput, 20, 2000, 'Papierbreite'), el: customPaperWInput, msg: customPaperWInput.validationMessage },
        { ok: validateNumberInput(customPaperHInput, 20, 2000, 'Papierhöhe'), el: customPaperHInput, msg: customPaperHInput.validationMessage },
        { ok: validateNumberInput(rotationNumInput, 0, 360, 'Drehwinkel (°)'), el: rotationNumInput, msg: rotationNumInput.validationMessage },
        { ok: validateNumberInput(customScaleInput, 10, 400, 'Skalierung (%)'), el: customScaleInput, msg: customScaleInput.validationMessage },
        { ok: validateNumberInput(marginInput, 0, 100, 'Sicherheitsrand'), el: marginInput, msg: marginInput.validationMessage },
        { ok: validateNumberInput(offsetXInput, -500, 1000, 'X-Position'), el: offsetXInput, msg: offsetXInput.validationMessage },
        { ok: validateNumberInput(offsetYInput, -500, 1000, 'Y-Position'), el: offsetYInput, msg: offsetYInput.validationMessage }
      ];
      const firstFail = checks.find((c) => !c.ok);
      if (firstFail) {
        setFormError(firstFail.msg || 'Bitte überprüfe die markierten Eingaben.');
        firstFail.el.focus();
        return false;
      }
      return true;
    }

    pageRangeInput.addEventListener('input', () => {
      clearFieldInvalid(pageRangeInput, rangeErrorEl);
      settings.pageRangeText = pageRangeInput.value;
      updatePreview();
    });
    pageRangeInput.addEventListener('blur', () => {
      if (pageRangeInput.value.trim() !== '' || settings.pageScope === 'custom') {
        validatePageRangeField();
      }
    });

    function wireNumberInput(input, min, max, labelText, onValid) {
      input.addEventListener('input', () => {
        clearFieldInvalid(input);
        const val = Number(input.value);
        if (input.value.trim() !== '' && Number.isFinite(val) && val >= min && val <= max) {
          onValid(val);
        }
      });
      input.addEventListener('blur', () => {
        validateNumberInput(input, min, max, labelText);
      });
    }

    wireNumberInput(customPaperWInput, 20, 2000, 'Papierbreite', (val) => {
      settings.customPaperWidthMm = val;
      updatePreview();
    });
    wireNumberInput(customPaperHInput, 20, 2000, 'Papierhöhe', (val) => {
      settings.customPaperHeightMm = val;
      updatePreview();
    });

    let shiftHeld = false;
    rotationRangeInput.addEventListener('pointerdown', (e) => { shiftHeld = e.shiftKey; });
    rotationRangeInput.addEventListener('pointermove', (e) => { shiftHeld = e.shiftKey; });
    rotationRangeInput.addEventListener('keydown', (e) => { if (e.key === 'Shift') shiftHeld = true; });
    rotationRangeInput.addEventListener('keyup', (e) => { if (e.key === 'Shift') shiftHeld = false; });

    rotationRangeInput.addEventListener('input', () => {
      clearFieldInvalid(rotationNumInput);
      let deg = Number(rotationRangeInput.value);
      if (shiftHeld) {
        deg = Math.round(deg / 90) * 90;
      } else {
        const snapTargets = [0, 90, 180, 270, 360];
        const snapped = snapTargets.find((t) => Math.abs(deg - t) <= 4);
        if (snapped !== undefined) deg = snapped;
      }
      const normDeg = deg >= 360 ? 0 : deg;
      applyRotationPreservingCenter(normDeg, { syncNumInput: true });
      if (deg === 360) {
        rotationRangeInput.value = '360';
        syncSliderVars(rotationRangeInput);
      }
      updatePreview();
    });
    wireNumberInput(rotationNumInput, 0, 360, 'Drehwinkel (°)', (val) => {
      applyRotationPreservingCenter(val, { syncNumInput: false });
      updatePreview();
    });

    scaleRangeInput.addEventListener('input', () => {
      clearFieldInvalid(customScaleInput);
      applyScalePreservingCenter(Number(scaleRangeInput.value), { syncNumInput: true });
      updatePreview();
    });
    wireNumberInput(customScaleInput, 10, 400, 'Skalierung (%)', (val) => {
      applyScalePreservingCenter(val, { syncNumInput: false });
      updatePreview();
    });

    wireNumberInput(marginInput, 0, 100, 'Sicherheitsrand', (val) => {
      settings.marginMm = val;
      updatePreview();
    });

    function switchToManualXY() {
      if (settings.positionMode !== 'manual') {
        settings.positionMode = 'manual';
        posRadios.get('manual').checked = true;
      }
    }

    offsetXInput.addEventListener('input', () => {
      clearFieldInvalid(offsetXInput);
      switchToManualXY();
      const val = Number(offsetXInput.value);
      if (offsetXInput.value.trim() !== '' && Number.isFinite(val) && val >= -500 && val <= 1000) {
        settings.offsetXMm = val;
        if (offsetYInput.value.trim() !== '' && Number.isFinite(Number(offsetYInput.value))) {
          settings.offsetYMm = Number(offsetYInput.value);
        }
        updatePreview();
      }
    });
    offsetXInput.addEventListener('blur', () => validateNumberInput(offsetXInput, -500, 1000, 'X-Position'));

    offsetYInput.addEventListener('input', () => {
      clearFieldInvalid(offsetYInput);
      switchToManualXY();
      const val = Number(offsetYInput.value);
      if (offsetYInput.value.trim() !== '' && Number.isFinite(val) && val >= -500 && val <= 1000) {
        settings.offsetYMm = val;
        if (offsetXInput.value.trim() !== '' && Number.isFinite(Number(offsetXInput.value))) {
          settings.offsetXMm = Number(offsetXInput.value);
        }
        updatePreview();
      }
    });
    offsetYInput.addEventListener('blur', () => validateNumberInput(offsetYInput, -500, 1000, 'Y-Position'));

    // --- Pointer Interactions on Preview Sheet (Move, Rotate Handle, Corner Scale) ---
    let dragState = null;

    function getSheetCenterPx(sheetRect, placement) {
      return {
        x: sheetRect.left + (placement.centerXMm / placement.sheetWidthMm) * sheetRect.width,
        y: sheetRect.top + (placement.centerYMm / placement.sheetHeightMm) * sheetRect.height
      };
    }

    pageWrapEl.addEventListener('pointerdown', (e) => {
      if (!lastPlacement || isBusy || e.button !== 0) return;
      const rect = sheetEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      dragState = {
        mode: 'move',
        target: pageWrapEl,
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startXMm: lastPlacement.xMm,
        startYMm: lastPlacement.yMm,
        sheetRect: rect,
        sheetW: lastPlacement.sheetWidthMm,
        sheetH: lastPlacement.sheetHeightMm
      };
      pageWrapEl.classList.add('is-dragging');
      pageWrapEl.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    });

    handlesFrameEl.querySelectorAll('.print-corner-rotate-zone').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (!lastPlacement || isBusy || e.button !== 0) return;
        const rect = sheetEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const centerPx = getSheetCenterPx(rect, lastPlacement);
        const startPointerAngle = Math.atan2(e.clientY - centerPx.y, e.clientX - centerPx.x) * (180 / Math.PI);
        dragState = {
          mode: 'rotate',
          target: btn,
          pointerId: e.pointerId,
          centerPx,
          startPointerAngle,
          startRotation: settings.contentRotation
        };
        pageWrapEl.classList.add('is-dragging');
        btn.setPointerCapture?.(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
      });
    });

    handlesFrameEl.querySelectorAll('.print-resize-handle').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => {
        if (!lastPlacement || isBusy || e.button !== 0) return;
        const rect = sheetEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const centerPx = getSheetCenterPx(rect, lastPlacement);
        const startDist = Math.max(10, Math.hypot(e.clientX - centerPx.x, e.clientY - centerPx.y));
        dragState = {
          mode: 'scale',
          target: btn,
          pointerId: e.pointerId,
          centerPx,
          startDist,
          startScalePercent: lastPlacement.scalePercent
        };
        pageWrapEl.classList.add('is-dragging');
        btn.setPointerCapture?.(e.pointerId);
        e.preventDefault();
        e.stopPropagation();
      });
    });

    function onPointerMove(e) {
      if (!dragState || e.pointerId !== dragState.pointerId) return;

      if (dragState.mode === 'move') {
        const dxMm = ((e.clientX - dragState.startClientX) / dragState.sheetRect.width) * dragState.sheetW;
        const dyMm = ((e.clientY - dragState.startClientY) / dragState.sheetRect.height) * dragState.sheetH;
        const snapHalf = (v) => Math.max(-500, Math.min(1000, Math.round(v * 2) / 2));

        settings.positionMode = 'manual';
        posRadios.get('manual').checked = true;
        settings.offsetXMm = snapHalf(dragState.startXMm + dxMm);
        settings.offsetYMm = snapHalf(dragState.startYMm + dyMm);
        offsetXInput.value = cleanNumStr(settings.offsetXMm);
        offsetYInput.value = cleanNumStr(settings.offsetYMm);
        clearFieldInvalid(offsetXInput);
        clearFieldInvalid(offsetYInput);
        updatePreview();
        return;
      }

      if (dragState.mode === 'rotate') {
        const curAngle = Math.atan2(e.clientY - dragState.centerPx.y, e.clientX - dragState.centerPx.x) * (180 / Math.PI);
        let delta = curAngle - dragState.startPointerAngle;
        if (delta > 180) delta -= 360;
        if (delta < -180) delta += 360;
        let deg = (((dragState.startRotation + delta) % 360) + 360) % 360;
        if (e.shiftKey) {
          deg = (Math.round(deg / 90) * 90) % 360;
        } else {
          const snapTargets = [0, 90, 180, 270, 360];
          const snapped = snapTargets.find((t) => Math.abs(deg - t) <= 3);
          deg = snapped !== undefined ? snapped % 360 : Math.round(deg * 2) / 2;
        }
        clearFieldInvalid(rotationNumInput);
        applyRotationPreservingCenter(deg);
        updatePreview();
        return;
      }

      if (dragState.mode === 'scale') {
        const dist = Math.hypot(e.clientX - dragState.centerPx.x, e.clientY - dragState.centerPx.y);
        const rawScale = dragState.startScalePercent * (dist / dragState.startDist);
        const snappedScale = Math.max(10, Math.min(400, Math.round(rawScale)));
        clearFieldInvalid(customScaleInput);
        applyScalePreservingCenter(snappedScale);
        updatePreview();
      }
    }

    function onPointerEnd(e) {
      if (dragState && e.pointerId === dragState.pointerId) {
        pageWrapEl.classList.remove('is-dragging');
        dragState.target?.releasePointerCapture?.(e.pointerId);
        dragState = null;
      }
    }

    pageWrapEl.addEventListener('pointermove', onPointerMove);
    pageWrapEl.addEventListener('pointerup', onPointerEnd);
    pageWrapEl.addEventListener('pointercancel', onPointerEnd);
    handlesFrameEl.querySelectorAll('.print-corner-rotate-zone').forEach((btn) => {
      btn.addEventListener('pointermove', onPointerMove);
      btn.addEventListener('pointerup', onPointerEnd);
      btn.addEventListener('pointercancel', onPointerEnd);
    });
    handlesFrameEl.querySelectorAll('.print-resize-handle').forEach((btn) => {
      btn.addEventListener('pointermove', onPointerMove);
      btn.addEventListener('pointerup', onPointerEnd);
      btn.addEventListener('pointercancel', onPointerEnd);
    });

    function syncControlsFromSettings() {
      scopeRadios.get(settings.pageScope).checked = true;
      pageRangeInput.value = settings.pageRangeText;
      pageRangeWrap.hidden = settings.pageScope !== 'custom';
      clearFieldInvalid(pageRangeInput, rangeErrorEl);

      paperSelect.value = settings.paperFormat;
      customPaperWInput.value = String(settings.customPaperWidthMm);
      customPaperHInput.value = String(settings.customPaperHeightMm);
      customPaperWrap.hidden = settings.paperFormat !== 'custom';

      orientationRadios.get(settings.orientation).checked = true;

      rotationRangeInput.value = String(Math.round(settings.contentRotation));
      rotationRangeInput.setAttribute('aria-valuetext', `${cleanNumStr(settings.contentRotation)} Grad`);
      syncSliderVars(rotationRangeInput);
      rotationNumInput.value = cleanNumStr(settings.contentRotation);
      clearFieldInvalid(rotationNumInput);

      scaleRadios.get(settings.scaleMode).checked = true;
      scaleRangeInput.value = String(Math.round(settings.customScalePercent));
      scaleRangeInput.setAttribute('aria-valuetext', `${cleanNumStr(settings.customScalePercent)} Prozent`);
      syncSliderVars(scaleRangeInput);
      customScaleInput.value = cleanNumStr(settings.customScalePercent);
      clearFieldInvalid(customScaleInput);

      marginInput.value = String(settings.marginMm);
      marginWrap.hidden = settings.scaleMode !== 'fit' && settings.scaleMode !== 'shrink';

      posRadios.get(settings.positionMode).checked = true;
      offsetXInput.value = cleanNumStr(settings.offsetXMm);
      offsetYInput.value = cleanNumStr(settings.offsetYMm);

      cutBorderCheck.checked = settings.showCutBorder;
      dpiRadios.get(settings.dpi).checked = true;
    }

    function setBusyState(busy, pct = 0, label = '') {
      isBusy = busy;
      submitBtn.disabled = busy;
      exportPdfBtn.disabled = busy;
      resetBtn.disabled = busy;
      progressBox.hidden = !busy;
      if (busy) {
        if (pct === null) progressBar.removeAttribute('value');
        else progressBar.value = Math.max(0, Math.min(100, Math.round(pct * 100)));
        progressLabel.textContent = label;
      }
    }

    function getPreviewIndicesSafe() {
      if (settings.pageScope === 'current') {
        return [currentPage - 1];
      }
      if (settings.pageScope === 'custom') {
        try {
          return resolvePrintPageIndices(settings, numPages, currentPage);
        } catch {
          return [currentPage - 1];
        }
      }
      return Array.from({ length: numPages }, (_, i) => i);
    }

    updatePreviewRef = async () => {
      const seq = ++renderSeq;
      if (!activeDoc) return;

      const selectedIndices = getPreviewIndicesSafe();
      if (previewListPos >= selectedIndices.length) previewListPos = selectedIndices.length - 1;
      if (previewListPos < 0) previewListPos = 0;

      const pageIndex = selectedIndices[previewListPos];
      const pageNum = pageIndex + 1;

      const countSpan = document.getElementById('print-selected-count');
      if (countSpan) {
        countSpan.textContent = `${selectedIndices.length} von ${numPages} ${numPages === 1 ? 'Seite' : 'Seiten'}`;
      }
      prevPageBtn.disabled = previewListPos <= 0;
      nextPageBtn.disabled = previewListPos >= selectedIndices.length - 1;
      pageStatusSpan.textContent = `Seite ${pageNum} von ${numPages} (Blatt ${previewListPos + 1}/${selectedIndices.length})`;

      const sizeInfo = await getCachedPageSize(pageNum);
      if (seq !== renderSeq) return;

      lastSizeInfo = sizeInfo;
      const placement = computePrintPlacement(sizeInfo, settings);
      lastPlacement = placement;

      // Scale preview sheet cleanly inside 310x340 viewport box (room for rotate handle above)
      const boxScale = Math.min(310 / placement.sheetWidthMm, 340 / placement.sheetHeightMm);
      sheetEl.style.width = `${(placement.sheetWidthMm * boxScale).toFixed(1)}px`;
      sheetEl.style.height = `${(placement.sheetHeightMm * boxScale).toFixed(1)}px`;

      guidesEl.hidden = settings.positionMode !== 'center';

      if (placement.marginMm > 0) {
        marginBoxEl.hidden = false;
        marginBoxEl.style.left = `${((placement.marginMm / placement.sheetWidthMm) * 100).toFixed(3)}%`;
        marginBoxEl.style.top = `${((placement.marginMm / placement.sheetHeightMm) * 100).toFixed(3)}%`;
        marginBoxEl.style.width = `${(((placement.sheetWidthMm - 2 * placement.marginMm) / placement.sheetWidthMm) * 100).toFixed(3)}%`;
        marginBoxEl.style.height = `${(((placement.sheetHeightMm - 2 * placement.marginMm) / placement.sheetHeightMm) * 100).toFixed(3)}%`;
      } else {
        marginBoxEl.hidden = true;
      }

      const leftPct = `${((placement.centerXMm / placement.sheetWidthMm) * 100).toFixed(3)}%`;
      const topPct = `${((placement.centerYMm / placement.sheetHeightMm) * 100).toFixed(3)}%`;
      const widthPct = `${((placement.unrotatedDrawWidthMm / placement.sheetWidthMm) * 100).toFixed(3)}%`;
      const heightPct = `${((placement.unrotatedDrawHeightMm / placement.sheetHeightMm) * 100).toFixed(3)}%`;
      const transformCss = `translate(-50%, -50%) rotate(${placement.angleDeg}deg)`;

      pageWrapEl.style.left = leftPct;
      pageWrapEl.style.top = topPct;
      pageWrapEl.style.width = widthPct;
      pageWrapEl.style.height = heightPct;
      pageWrapEl.style.transform = transformCss;
      pageWrapEl.classList.toggle('is-cut-border', settings.showCutBorder);

      handlesFrameEl.style.left = leftPct;
      handlesFrameEl.style.top = topPct;
      handlesFrameEl.style.width = widthPct;
      handlesFrameEl.style.height = heightPct;
      handlesFrameEl.style.transform = transformCss;

      clipAlert.hidden = !placement.isClipped;

      if (settings.positionMode === 'center') {
        offsetXInput.value = cleanNumStr(placement.centeredXMm);
        offsetYInput.value = cleanNumStr(placement.centeredYMm);
      }

      if (settings.scaleMode !== 'custom') {
        const clampedLive = Math.max(10, Math.min(400, Math.round(placement.scalePercent)));
        scaleRangeInput.value = String(clampedLive);
        scaleRangeInput.setAttribute('aria-valuetext', `${cleanNumStr(placement.scalePercent)} Prozent`);
        syncSliderVars(scaleRangeInput);
        if (document.activeElement !== customScaleInput) {
          customScaleInput.value = cleanNumStr(placement.scalePercent);
        }
      }

      for (const btn of alignButtons) {
        const isCenterBtn = btn.dataset.anchor === 'mc';
        btn.setAttribute('aria-pressed', String(settings.positionMode === 'center' && isCenterBtn));
      }

      const knownDocLabel = detectKnownPaperLabel(sizeInfo.widthMm, sizeInfo.heightMm);
      metaDocVal.textContent = knownDocLabel
        ? `${formatMm(sizeInfo.widthMm)} × ${formatMm(sizeInfo.heightMm)} mm (≈ ${knownDocLabel})`
        : `${formatMm(sizeInfo.widthMm)} × ${formatMm(sizeInfo.heightMm)} mm`;

      const fmtName = settings.paperFormat === 'document'
        ? 'Dokument'
        : settings.paperFormat === 'custom'
          ? 'Benutzerdefiniert'
          : (PAPER_FORMATS[settings.paperFormat]?.label.split(' (')[0] || settings.paperFormat);
      metaPaperVal.textContent = `${fmtName} · ${formatMm(placement.sheetWidthMm)} × ${formatMm(placement.sheetHeightMm)} mm (${placement.isLandscape ? 'Querformat' : 'Hochformat'})`;

      const rotSuffix = placement.angleDeg !== 0 ? ` · ${formatMm(placement.angleDeg)}°` : '';
      metaPrintVal.textContent = `${formatMm(placement.drawWidthMm)} × ${formatMm(placement.drawHeightMm)} mm (${String(placement.scalePercent).replace('.', ',')} %${rotSuffix})`;
      metaPosVal.textContent = `X ${formatMm(placement.xMm)} mm · Y ${formatMm(placement.yMm)} mm (${settings.positionMode === 'center' ? 'mittig zentriert' : 'manuell'})`;

      const key = String(pageNum);
      if (renderedCanvasKey !== key) {
        const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
        const targetPxW = Math.max(240, placement.unrotatedDrawWidthMm * boxScale * dpr);
        const renderScale = Math.max(0.75, Math.min(2.2, targetPxW / Math.max(1, sizeInfo.ptWidth)));
        await renderPdfPageToCanvas(activeDoc, pageNum, previewCanvas, {
          scale: renderScale,
          rotation: 0
        });
        if (seq !== renderSeq) return;
        renderedCanvasKey = key;
      }
    };

    async function executeDirectPrint() {
      if (isBusy || !activeDoc) return;
      if (!validateAllFields()) return;

      let indices;
      try {
        indices = resolvePrintPageIndices(settings, numPages, currentPage);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Ungültige Seitenauswahl.');
        return;
      }

      if (indices.length > MAX_DIRECT_PRINT_PAGES) {
        setFormError(`Direktdruck unterstützt maximal ${MAX_DIRECT_PRINT_PAGES} Seiten auf einmal (${indices.length} gewählt). Bitte Seitenbereich eingrenzen oder „Als Druck-PDF speichern“ nutzen.`);
        return;
      }

      const stage = document.getElementById('print-stage');
      if (!stage) {
        window.print();
        return;
      }

      setBusyState(true, 0, 'Druckseiten werden vorbereitet …');
      savePrintPrefs(settings);

      try {
        stage.querySelectorAll('canvas').forEach((c) => {
          c.width = 0;
          c.height = 0;
        });
        clear(stage);

        const renderDpiScale = settings.dpi / 72;
        for (let i = 0; i < indices.length; i++) {
          const pageNum = indices[i] + 1;
          setBusyState(true, (i + 1) / indices.length, `Seite ${i + 1} von ${indices.length} wird gerendert …`);

          const sizeInfo = await getCachedPageSize(pageNum);
          const placement = computePrintPlacement(sizeInfo, settings);

          const sheet = el('div', {
            className: `print-sheet ${placement.pageClassName}`,
            style: {
              width: `${placement.sheetWidthMm.toFixed(2)}mm`,
              height: `${Math.max(10, placement.sheetHeightMm - 0.4).toFixed(2)}mm`
            }
          });

          const canvasStyle = placement.angleDeg === 0
            ? {
                left: `${placement.xMm.toFixed(2)}mm`,
                top: `${placement.yMm.toFixed(2)}mm`,
                width: `${placement.unrotatedDrawWidthMm.toFixed(2)}mm`,
                height: `${placement.unrotatedDrawHeightMm.toFixed(2)}mm`
              }
            : {
                left: `${placement.centerXMm.toFixed(2)}mm`,
                top: `${placement.centerYMm.toFixed(2)}mm`,
                width: `${placement.unrotatedDrawWidthMm.toFixed(2)}mm`,
                height: `${placement.unrotatedDrawHeightMm.toFixed(2)}mm`,
                transform: `translate(-50%, -50%) rotate(${placement.angleDeg}deg)`,
                transformOrigin: 'center center'
              };

          const canvas = el('canvas', {
            className: settings.showCutBorder ? 'print-page-canvas is-cut-border' : 'print-page-canvas',
            style: canvasStyle
          });

          await renderPdfPageToCanvas(activeDoc, pageNum, canvas, {
            scale: renderDpiScale,
            rotation: 0
          });

          sheet.appendChild(canvas);
          stage.appendChild(sheet);
        }

        window.addEventListener('afterprint', () => {
          stage.querySelectorAll('canvas').forEach((c) => {
            c.width = 0;
            c.height = 0;
          });
          clear(stage);
        }, { once: true });

        setBusyState(false);
        if (dialog.open) dialog.close();
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        window.print();
      } catch (err) {
        setBusyState(false);
        setFormError(err instanceof Error ? err.message : 'Druckvorbereitung fehlgeschlagen.');
      }
    }

    async function executeExportPrintPdf() {
      if (isBusy || !activeTab || !activeDoc) return;
      if (!validateAllFields()) return;

      let indices;
      try {
        indices = resolvePrintPageIndices(settings, numPages, currentPage);
      } catch (err) {
        setFormError(err instanceof Error ? err.message : 'Ungültige Seitenauswahl.');
        return;
      }

      setBusyState(true, null, 'Druckfertige Vektor-PDF wird erstellt …');
      savePrintPrefs(settings);

      try {
        const outBytes = await runWorkerOp('composePrintPdf', {
          bytes: new Uint8Array(activeTab.bytes),
          pageIndices: indices,
          settings
        });
        const baseName = activeTab.name.replace(/\.pdf$/i, '') || 'dokument';
        const res = await savePdfFile({
          bytes: outBytes,
          defaultName: sanitizeFilename(`${baseName}-druck`, '.pdf'),
          forceSaveAs: true
        });
        setBusyState(false);
        if (res.saved) {
          onAnnouncePolite('Druckfertige PDF gespeichert.');
        }
      } catch (err) {
        setBusyState(false);
        setFormError(err instanceof Error ? err.message : 'Export der Druck-PDF fehlgeschlagen.');
      }
    }

    const layout = el('div', { className: 'print-dialog-layout' }, previewPane, form);
    body.appendChild(layout);
  }

  let updatePreviewRef = async () => {};
  function updatePreview() {
    return updatePreviewRef();
  }

  return {
    open,
    close
  };
}
