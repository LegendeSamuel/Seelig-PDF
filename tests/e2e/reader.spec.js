import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { createCleanSamplePdf } from '../fixtures/malicious-pdfs.js';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'tests', 'screenshots');

test.describe('Seelig PDF Reader, Split-View, Search, Handoff & Security', () => {
  test.beforeAll(() => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  });

  test('opens multi-tab PDFs, renders safely without XSS, searches, switches modes, hands off & captures screenshots', async ({ page }) => {
    const externalRequests = [];
    const errors = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (/Content Security Policy|TrustedScriptURL|Trusted Type|unsafe/i.test(text)) {
          errors.push(`console.error: ${text}`);
        }
      }
    });

    const alphaPdf = await createCleanSamplePdf({
      pages: 3,
      title: 'Alpha Bericht',
      secretLine: 'Seelig Alpha Testtext'
    });
    const xssPdf = await createCleanSamplePdf({
      pages: 1,
      title: 'XSS Probe',
      secretLine: '<img src=x onerror="window.__XSS=77"> Seelig Bravo'
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/reader');
    await expect(page.locator('#reader-heading')).toBeAttached();

    // Upload 2 PDFs -> opens 2 tabs
    await page.setInputFiles('#reader-open-input', [
      { name: 'alpha.pdf', mimeType: 'application/pdf', buffer: Buffer.from(alphaPdf) },
      { name: 'xss.pdf', mimeType: 'application/pdf', buffer: Buffer.from(xssPdf) }
    ]);

    const tabs = page.locator('.reader-tablist [role="tab"]');
    await expect(tabs).toHaveCount(2);

    // Wait for active PDF (xss.pdf) canvas & safe text layer to render
    await expect(page.locator('.reader-page-canvas').first()).toBeVisible();
    await page.waitForFunction(() => {
      const spans = document.querySelectorAll('.reader-text-layer span');
      return Array.from(spans).some((s) => s.textContent.includes('Seelig Bravo'));
    });

    const xssTriggered = await page.evaluate(() => window.__XSS);
    expect(xssTriggered).toBeUndefined();

    // Switch back to alpha.pdf tab and verify 3 thumbnails + desktop screenshot
    await tabs.first().click();
    await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
    await page.waitForFunction(() => {
      const spans = document.querySelectorAll('.reader-text-layer span');
      return Array.from(spans).some((s) => s.textContent.includes('Seelig Alpha Testtext'));
    });
    await expect(page.locator('.sidebar-thumb-btn')).toHaveCount(3);

    // Assert zero outer page scrolling & full-width fluid Reader layout
    const layoutMetrics = await page.evaluate(() => {
      const bodyRect = document.querySelector('.reader-body')?.getBoundingClientRect();
      return {
        docScrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
        bodyWidth: bodyRect?.width || 0,
        innerW: window.innerWidth
      };
    });
    expect(layoutMetrics.docScrollH).toBeLessThanOrEqual(layoutMetrics.innerH + 1);
    expect(layoutMetrics.bodyWidth).toBeGreaterThanOrEqual(layoutMetrics.innerW - 2);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '06-reader-desktop.png') });

    // Verify top-left Adobe/Apple-style menubar, hover-switching, keyboard ArrowRight & Vollansicht
    await page.locator('#menu-view-trigger').click();
    await expect(page.locator('#menu-view-trigger')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#menu-view')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '09-reader-menubar-open.png') });

    // Hover switches directly from Ansicht to Datei when open
    await page.locator('#menu-file-trigger').hover();
    await expect(page.locator('#menu-file-trigger')).toHaveAttribute('aria-expanded', 'true');
    // Keyboard ArrowRight switches back to Ansicht preview
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#menu-view-trigger')).toHaveAttribute('aria-expanded', 'true');

    // Click Vollansicht inside Ansicht menu -> hides topbar/toolbar cleanly & Esc restores
    await page.locator('[data-menu-action="view-fullscreen"]').click();
    await expect(page.locator('html.is-fullscreen-reading')).toHaveCount(1);
    await expect(page.locator('.app-topbar')).toBeHidden();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '10-reader-fullscreen.png') });
    await page.keyboard.press('Escape');
    await expect(page.locator('html.is-fullscreen-reading')).toHaveCount(0);
    await expect(page.locator('.app-topbar')).toBeVisible();

    // Full-document Ctrl+F search with highlighted <mark>
    await page.keyboard.press('Control+f');
    await expect(page.locator('#reader-search-input')).toBeVisible();
    await page.fill('#reader-search-input', 'Alpha');
    await expect(page.locator('.reader-text-layer mark.reader-match')).toHaveCount(1);

    // Sidebar bookmarks tab roundtrip
    await page.getByRole('tab', { name: 'Lesezeichen' }).click();
    await expect(page.locator('.reader-sidebar-scroll')).toContainText('Keine Lesezeichen');
    await page.getByRole('tab', { name: 'Seiten' }).click();
    await expect(page.locator('.sidebar-thumb-btn')).toHaveCount(3);

    // Reading mode Night + Two-Page + Split-View
    await page.selectOption('select[aria-label="Lesemodus wählen"]', 'night');
    await expect(page.locator('.reader-pages-host').first()).toHaveAttribute('data-reading-mode', 'night');
    await page.selectOption('select[aria-label="Seitenlayout wählen"]', 'two-page');
    await page.getByRole('button', { name: 'Split-View' }).click();
    const visiblePanes = page.locator('.reader-pane:not([hidden])');
    await expect(visiblePanes).toHaveCount(2);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '07-reader-split-night.png') });

    // Reset Split-View back to single pane + original theme + single layout for mobile check
    while ((await page.getByRole('button', { name: 'Split-View' }).getAttribute('aria-pressed')) !== 'false') {
      await page.getByRole('button', { name: 'Split-View' }).click();
    }
    await expect(visiblePanes).toHaveCount(1);
    await page.selectOption('select[aria-label="Lesemodus wählen"]', 'original');
    await page.selectOption('select[aria-label="Seitenlayout wählen"]', 'single');

    // Mobile responsive layout
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '08-reader-mobile.png') });

    // Back to desktop and verify 1-click tool handoff -> compress -> Im Reader öffnen
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.selectOption('select[aria-label="Geöffnete PDF in Werkzeug bearbeiten"]', 'compress');
    await expect(page).toHaveURL(/#\/tool\/compress$/);
    await page.getByRole('button', { name: 'PDF komprimieren' }).click();
    await expect(page.locator('.result-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Im Reader öffnen' }).click();
    await expect(page).toHaveURL(/#\/reader$/);
    await expect(tabs).toHaveCount(3);

    // Updates button is hidden in Web mode; GitHub Releases banner is visible on Hub
    await expect(page.locator('#nav-updates-btn')).toBeHidden();
    await page.goto('/#/');
    const ghLink = page.locator('#app-root a[href="https://github.com/LegendeSamuel/Seelig-PDF/releases"]').first();
    await expect(ghLink).toBeVisible();

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('opens print layout dialog for an A5 label on A4 with actual size, centering, and manual X/Y placement', async ({ page }) => {
    const externalRequests = [];
    const errors = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (/Content Security Policy|TrustedScriptURL|Trusted Type|unsafe/i.test(text)) {
          errors.push(`console.error: ${text}`);
        }
      }
    });

    // Create exact A5 label PDF (148 x 210 mm = 419.53 x 595.28 pt)
    const labelDoc = await PDFDocument.create();
    const font = await labelDoc.embedFont(StandardFonts.HelveticaBold);
    const labelPage = labelDoc.addPage([419.53, 595.28]);
    labelPage.drawText('SEELIG A5 VERSANDLABEL', { x: 40, y: 520, size: 18, font });
    const labelBytes = await labelDoc.save();

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/reader');
    await expect(page.locator('#reader-heading')).toBeAttached();

    await page.setInputFiles('#reader-open-input', {
      name: 'a5-label.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(labelBytes)
    });

    await expect(page.locator('.reader-page-canvas').first()).toBeVisible();
    await expect(page.locator('#reader-print-btn')).toBeEnabled();

    // Open print layout dialog via Ctrl+P (and verify repeated Ctrl+P while dialog is open does not throw/reopen)
    await page.keyboard.press('Control+p');
    const dialog = page.locator('#print-dialog');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Control+p');
    await expect(dialog).toBeVisible();

    // Verify defaults: A4 paper, actual size (100%), centered on sheet
    await expect(page.locator('#print-paper-format')).toHaveValue('A4');
    await expect(page.locator('input[name="scaleMode"][value="actual"]')).toBeChecked();
    await expect(page.locator('input[name="positionMode"][value="center"]')).toBeChecked();

    await expect(page.locator('.print-meta-grid')).toContainText('DIN A5');
    await expect(page.locator('.print-meta-grid')).toContainText('100 %');
    await expect(page.locator('.print-meta-grid')).toContainText('X 31,0 mm · Y 43,5 mm');
    await expect(page.locator('#print-offset-x')).toHaveValue('31');
    await expect(page.locator('#print-offset-y')).toHaveValue('43.5');

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, '11-reader-print-dialog.png') });

    // Verify 4 corner rotation zones and unified transform block (Scaling -> Position -> Rotation)
    await expect(page.locator('.print-corner-rotate-zone')).toHaveCount(4);
    await expect(page.locator('.print-transform-block #print-scale-range')).toBeVisible();
    await expect(page.locator('.print-transform-block #print-offset-y')).toBeVisible();
    await expect(page.locator('.print-transform-block #print-rotation-range')).toBeVisible();

    // Slider snaps magnetically near 90° (e.g. 89 -> 90), while direct number input keeps exact 89°
    await page.locator('#print-rotation-range').evaluate((el) => {
      el.value = '89';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(page.locator('#print-rotation-input')).toHaveValue('90');

    await page.fill('#print-rotation-input', '89');
    await expect(page.locator('#print-rotation-input')).toHaveValue('89');
    await page.fill('#print-rotation-input', '0');

    // Verify free scale slider/input (75%) and free 360-degree rotation (45°)
    await page.fill('#print-custom-scale', '75');
    await expect(page.locator('input[name="scaleMode"][value="custom"]')).toBeChecked();
    await expect(page.locator('.print-meta-grid')).toContainText('111,0 × 157,5 mm (75 %)');

    await page.fill('#print-custom-scale', '100');
    await page.fill('#print-rotation-input', '45');
    await expect(page.locator('.print-meta-grid')).toContainText('45,0°');
    await expect(page.locator('.print-preview-page-wrap')).toHaveAttribute('style', /rotate\(45deg\)/);

    // Switch to manual X/Y placement (15 mm, 20 mm)
    await page.fill('#print-offset-x', '15');
    await page.fill('#print-offset-y', '20');
    await expect(page.locator('input[name="positionMode"][value="manual"]')).toBeChecked();
    await expect(page.locator('.print-meta-grid')).toContainText('X 15,0 mm · Y 20,0 mm (manuell)');

    // Stub window.print to capture #print-stage DOM geometry synchronously
    await page.evaluate(() => {
      window.__printCalls = 0;
      window.__capturedStage = null;
      window.print = () => {
        window.__printCalls += 1;
        const sheet = document.querySelector('#print-stage .print-sheet');
        const canvas = sheet?.querySelector('canvas');
        window.__capturedStage = {
          sheetClass: sheet?.className || '',
          sheetWidth: sheet?.style.width || '',
          sheetHeight: sheet?.style.height || '',
          canvasLeft: canvas?.style.left || '',
          canvasTop: canvas?.style.top || '',
          canvasWidth: canvas?.style.width || '',
          canvasHeight: canvas?.style.height || '',
          canvasTransform: canvas?.style.transform || ''
        };
      };
    });

    await page.click('#print-submit-btn');
    await expect(dialog).toBeHidden();
    await page.waitForFunction(() => window.__printCalls === 1);

    const captured = await page.evaluate(() => window.__capturedStage);
    expect(captured.sheetClass).toContain('print-page--a4-p');
    expect(captured.sheetWidth).toMatch(/mm$/);
    expect(parseFloat(captured.sheetWidth)).toBeCloseTo(210, 1);
    expect(parseFloat(captured.canvasWidth)).toBeCloseTo(148, 1);
    expect(parseFloat(captured.canvasHeight)).toBeCloseTo(210, 1);
    expect(captured.canvasTransform).toContain('rotate(45deg)');

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('prompts before closing multiple tabs, remembers choice, and lets user change it in Settings', async ({ page }) => {
    const externalRequests = [];
    const errors = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith('http://127.0.0.1:4173/') && !url.startsWith('blob:') && !url.startsWith('data:')) {
        externalRequests.push(url);
      }
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        if (/Content Security Policy|TrustedScriptURL|Trusted Type|unsafe/i.test(text)) {
          errors.push(`console.error: ${text}`);
        }
      }
    });

    const pdfA = await createCleanSamplePdf({ pages: 1, title: 'Dok A' });
    const pdfB = await createCleanSamplePdf({ pages: 1, title: 'Dok B' });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/reader');
    await page.setInputFiles('#reader-open-input', [
      { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfA) },
      { name: 'b.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfB) }
    ]);

    const tabs = page.locator('.reader-tablist [role="tab"]');
    await expect(tabs).toHaveCount(2);

    // 1. Trigger close guard -> shows dialog, remember "close-current"
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('seelig:request-close')));
    const closeDialog = page.locator('#close-tabs-dialog');
    await expect(closeDialog).toBeVisible();
    await page.check('#close-tabs-remember');
    await page.click('#close-tabs-current-btn');
    await expect(closeDialog).toBeHidden();
    await expect(tabs).toHaveCount(1);

    // 2. Open 2nd tab again -> next close request applies remembered decision without dialog
    await page.locator('.reader-shell > input[type="file"]').setInputFiles({
      name: 'c.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(pdfB)
    });
    await expect(tabs).toHaveCount(2);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('seelig:request-close')));
    await expect(closeDialog).toBeHidden();
    await expect(tabs).toHaveCount(1);

    // 3. Open Settings via Ctrl+, shortcut and switch back to "ask"
    await page.keyboard.press('Control+,');
    const settingsDialog = page.locator('#settings-dialog');
    await expect(settingsDialog).toBeVisible();
    await expect(page.locator('input[name="multiTabCloseBehavior"][value="close-current"]')).toBeChecked();
    await page.check('input[name="multiTabCloseBehavior"][value="ask"]');
    await page.click('#settings-done-btn');
    await expect(settingsDialog).toBeHidden();

    // 4. Open 2nd tab again -> close request prompts again, choose "Alle Tabs schließen"
    await page.locator('.reader-shell > input[type="file"]').setInputFiles({
      name: 'd.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(pdfB)
    });
    await expect(tabs).toHaveCount(2);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('seelig:request-close')));
    await expect(closeDialog).toBeVisible();
    await page.click('#close-tabs-all-btn');
    await expect(closeDialog).toBeHidden();
    await expect(tabs).toHaveCount(0);

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
});
