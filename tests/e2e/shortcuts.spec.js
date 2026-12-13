import { test, expect } from '@playwright/test';
import { createCleanSamplePdf } from '../fixtures/malicious-pdfs.js';

const ORIGIN = 'http://127.0.0.1:4173/';

test.describe('Keyboard Shortcuts, Ctrl+Wheel Zoom & Shortcut Settings', () => {
  test('supports Ctrl+Wheel zoom, PDF navigation/view/tab shortcuts, Markdown shortcuts, and customizable shortcut settings', async ({ page }) => {
    const externalRequests = [];
    const errors = [];

    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(ORIGIN) && !url.startsWith('blob:') && !url.startsWith('data:')) {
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

    const pdfA = await createCleanSamplePdf({
      pages: 3,
      title: 'Alpha',
      secretLine: 'Seelig Alpha Treffer'
    });
    const pdfB = await createCleanSamplePdf({
      pages: 2,
      title: 'Bravo',
      secretLine: 'Seelig Bravo Text'
    });
    const mdBytes = Buffer.from('# Notiz\n\nHallo Markdown Welt\n', 'utf8');

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/#/reader');
    await page.setInputFiles('#reader-open-input', [
      { name: 'alpha.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfA) },
      { name: 'bravo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdfB) },
      { name: 'notiz.md', mimeType: 'text/markdown', buffer: mdBytes }
    ]);

    const tabs = page.locator('.reader-tablist [role="tab"]');
    await expect(tabs).toHaveCount(3);

    // Jump to first tab via Alt+1
    await page.keyboard.press('Alt+1');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('.reader-page-canvas').first()).toBeVisible();

    // Ctrl+Wheel zoom in on viewport
    const scroller = page.locator('.reader-viewport-scroller').first();
    const box = await scroller.boundingBox();
    const initialWidth = await page.locator('.reader-page-frame').first().evaluate((el) => parseFloat(el.style.width));

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');

    await page.waitForFunction((prevW) => {
      const frame = document.querySelector('.reader-page-frame');
      return frame && parseFloat(frame.style.width) > prevW + 5;
    }, initialWidth);

    const zoomedWidth = await page.locator('.reader-page-frame').first().evaluate((el) => parseFloat(el.style.width));
    expect(zoomedWidth).toBeGreaterThan(initialWidth);

    // Ctrl+1 (100 %), Ctrl+2 (Seite), Ctrl+0 (Breite)
    const pdfToolbar = page.getByRole('toolbar', { name: 'PDF-Reader-Werkzeugleiste' });
    await page.keyboard.press('Control+1');
    await expect(pdfToolbar).toContainText('100 %');

    await page.keyboard.press('Control+2');
    await expect(pdfToolbar).toContainText('Seite');

    await page.keyboard.press('Control+0');
    await expect(pdfToolbar).toContainText('Breite');

    // R and Shift+R rotation
    const beforeRot = await page.locator('.reader-page-frame').first().evaluate((el) => ({
      w: parseFloat(el.style.width),
      h: parseFloat(el.style.height)
    }));
    await page.keyboard.press('r');
    await page.waitForFunction(({ w, h }) => {
      const f = document.querySelector('.reader-page-frame');
      if (!f) return false;
      const nw = parseFloat(f.style.width);
      const nh = parseFloat(f.style.height);
      return (w < h ? nw > nh : nw < nh);
    }, beforeRot);
    await page.keyboard.press('Shift+R');
    await page.waitForFunction(({ w, h }) => {
      const f = document.querySelector('.reader-page-frame');
      if (!f) return false;
      const nw = parseFloat(f.style.width);
      const nh = parseFloat(f.style.height);
      return (w < h ? nw < nh : nw > nh);
    }, beforeRot);

    // F9 toggles sidebar
    await expect(page.locator('.reader-sidebar')).toBeVisible();
    await page.keyboard.press('F9');
    await expect(page.locator('.reader-sidebar')).toBeHidden();
    await page.keyboard.press('F9');
    await expect(page.locator('.reader-sidebar')).toBeVisible();

    // Ctrl+G focuses page input
    await page.keyboard.press('Control+g');
    await expect(page.locator('.tb-page-input')).toBeFocused();

    // Search open, step with F3 outside input, close with Esc outside input
    const pdfSearchBar = page.locator('.reader-shell > .reader-search-bar');
    await page.keyboard.press('Control+f');
    await expect(page.locator('#reader-search-input')).toBeVisible();
    await page.fill('#reader-search-input', 'Testseite');
    await expect(pdfSearchBar).toContainText('1 / 3');
    await scroller.click();
    await page.keyboard.press('F3');
    await expect(pdfSearchBar).toContainText('2 / 3');
    await page.keyboard.press('Escape');
    await expect(pdfSearchBar).toBeHidden();

    // Close second tab with Ctrl+W and reopen with Ctrl+Shift+T
    await page.keyboard.press('Alt+2');
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Control+w');
    await expect(tabs).toHaveCount(2);
    await page.keyboard.press('Control+Shift+T');
    await expect(tabs).toHaveCount(3);

    // Markdown tab shortcuts: Ctrl+F opens Markdown search, Ctrl+K opens Link dialog, Ctrl+Shift+M toggles source
    await tabs.filter({ hasText: 'notiz.md' }).click();
    await expect(page.locator('.md-editor-surface')).toBeVisible();

    await page.keyboard.press('Control+f');
    const mdSearchInput = page.locator('.md-document:not([hidden]) .reader-search-bar input[type="search"]');
    await expect(mdSearchInput).toBeVisible();
    await mdSearchInput.fill('Markdown');
    await expect(page.locator('.md-document:not([hidden]) .reader-search-bar')).toContainText('1 / 1');
    await page.keyboard.press('Escape');
    await expect(mdSearchInput).toBeHidden();

    await page.keyboard.press('Control+k');
    const linkDialog = page.locator('.md-link-dialog');
    await expect(linkDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(linkDialog).toBeHidden();

    await page.keyboard.press('Control+Shift+M');
    await expect(page.locator('.md-document:not([hidden]) .md-source')).toBeVisible();
    await page.keyboard.press('Control+Shift+M');
    await expect(page.locator('.md-document:not([hidden]) .md-editor-surface')).toBeVisible();

    // Switch back to PDF tab & open Shortcut Settings via F1
    await page.keyboard.press('Alt+1');
    await page.keyboard.press('F1');
    const settingsDialog = page.locator('#settings-dialog');
    await expect(settingsDialog).toBeVisible();
    await expect(page.locator('#settings-tab-shortcuts')).toHaveAttribute('aria-selected', 'true');

    // Filter shortcuts and test Escape cancels recording without closing settings dialog
    await page.fill('#shortcut-search-input', 'Seitenleiste');
    const sidebarEditBtn = page.locator('[data-shortcut-edit="view-sidebar"]');
    await expect(sidebarEditBtn).toBeVisible();
    await sidebarEditBtn.click();
    await expect(sidebarEditBtn).toContainText('Taste drücken');
    await page.keyboard.press('Escape');
    await expect(settingsDialog).toBeVisible();
    await expect(sidebarEditBtn).toContainText('Ändern');

    // Rebind view-sidebar to Alt+B
    await sidebarEditBtn.click();
    await page.keyboard.press('Alt+b');
    await expect(page.locator('[data-shortcut-id="view-sidebar"] .shortcut-binding-cell')).toContainText(/Alt|⌥/);
    await expect(page.locator('[data-shortcut-id="view-sidebar"] .shortcut-binding-cell')).toContainText('B');

    // Test conflict banner when binding to Mod+P (conflicts with file-print)
    await sidebarEditBtn.click();
    await page.keyboard.press('Control+p');
    await expect(page.locator('.shortcut-conflict')).toBeVisible();
    await page.click('#shortcut-conflict-cancel');
    await expect(page.locator('.shortcut-conflict')).toBeHidden();

    // Close settings and verify Alt+B now toggles sidebar & menu hint updated
    await page.click('#settings-done-btn');
    await expect(settingsDialog).toBeHidden();
    await expect(page.locator('[data-shortcut-hint="view-sidebar"]')).toHaveText(/^(?:Alt|⌥)\+B$/);
    await page.keyboard.press('Alt+b');
    await expect(page.locator('.reader-sidebar')).toBeHidden();
    await page.keyboard.press('Alt+b');
    await expect(page.locator('.reader-sidebar')).toBeVisible();

    // Open Hilfe -> Tastaturkürzel … and reset all
    await page.click('#menu-help-trigger');
    await page.click('[data-menu-action="open-shortcuts"]');
    await expect(settingsDialog).toBeVisible();
    await page.click('#shortcuts-reset-all-btn');
    await expect(page.locator('[data-shortcut-id="view-sidebar"] .shortcut-binding-cell')).toContainText('F9');
    await page.click('#settings-done-btn');
    await expect(page.locator('[data-shortcut-hint="view-sidebar"]')).toHaveText('F9');

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
});
