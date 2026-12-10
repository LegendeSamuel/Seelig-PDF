import { test, expect } from '@playwright/test';
import { createCleanSamplePdf } from '../fixtures/malicious-pdfs.js';

const ORIGIN = 'http://127.0.0.1:4173/';

const SAMPLE_MD = [
  '---',
  'title: Projektstand',
  '---',
  '',
  '# Überschrift',
  '',
  'Ein **fetter** und _kursiver_ Text mit [Link](https://example.com).',
  '',
  '* Punkt eins',
  '* Punkt zwei',
  '',
  '- [ ] offen',
  '',
  '| A | B |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '![Fernes Bild](https://example.com/tracker.png)',
  '',
  '<img src=x onerror="window.__MDXSS=1">',
  ''
].join('\n');

test.describe('Markdown-Tabs im Reader', () => {
  test('öffnet .md neben PDF, rendert sicher, bearbeitet und speichert nur die geänderte Zeile', async ({ page }) => {
    const externalRequests = [];
    const errors = [];
    page.on('request', (req) => {
      const url = req.url();
      if (!url.startsWith(ORIGIN) && !url.startsWith('blob:') && !url.startsWith('data:')) externalRequests.push(url);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error' && /Content Security Policy|Trusted Type|unsafe/i.test(msg.text())) {
        errors.push(`console.error: ${msg.text()}`);
      }
    });

    // Speichern-Dialog des Browsers durch einen Fake-Handle ersetzen, der den Inhalt mitschreibt.
    await page.addInitScript(() => {
      window.__savedMarkdown = [];
      window.showSaveFilePicker = async ({ suggestedName }) => ({
        name: suggestedName,
        createWritable: async () => {
          const chunks = [];
          return {
            write: async (blob) => chunks.push(await blob.text()),
            close: async () => window.__savedMarkdown.push({ name: suggestedName, text: chunks.join('') })
          };
        }
      });
    });

    const pdf = await createCleanSamplePdf({ pages: 1, title: 'Alpha', secretLine: 'Seelig Alpha Testtext' });
    await page.setViewportSize({ width: 1280, height: 860 });
    await page.goto('/#/reader');
    await page.setInputFiles('#reader-open-input', [
      { name: 'alpha.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf) },
      { name: 'notiz.md', mimeType: 'text/markdown', buffer: Buffer.from(SAMPLE_MD, 'utf8') }
    ]);

    const tabs = page.locator('.reader-tablist [role="tab"]');
    await expect(tabs).toHaveCount(2);
    await expect(tabs.nth(1)).toContainText('notiz.md');
    await expect(tabs.nth(1).locator('.reader-tab-kind')).toHaveText('MD');

    // Gerendert statt Quelltext: keine #/** sichtbar, Bild nur als Platzhalter, kein HTML ausgeführt.
    const surface = page.locator('.md-editor-surface');
    await expect(surface.locator('h1')).toHaveText('Überschrift');
    await expect(surface.locator('strong')).toHaveText('fetter');
    await expect(surface.locator('table')).toBeVisible();
    await expect(surface.locator('.md-image-placeholder')).toContainText('Fernes Bild');
    await expect(surface.locator('img.md-image')).toHaveCount(0);
    await expect(surface).not.toContainText('**');
    await expect(page.locator('.reader-body')).toBeHidden();
    expect(await page.evaluate(() => window.__MDXSS)).toBeUndefined();

    // PDF-Tab zeigt weiter das PDF, Markdown-Ansicht ist weg.
    await tabs.first().click();
    await expect(page.locator('.reader-page-canvas').first()).toBeVisible();
    await expect(page.locator('.md-workspace')).toBeHidden();
    await tabs.nth(1).click();
    await expect(surface).toBeVisible();

    // Am Ende des ersten Absatzes tippen.
    await surface.locator('p', { hasText: 'Ein fetter' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Neu.');
    await expect(tabs.nth(1)).toContainText('ungespeichert');

    await page.keyboard.press('Control+s');
    await expect(tabs.nth(1)).not.toContainText('ungespeichert');
    const saved = await page.evaluate(() => window.__savedMarkdown);
    expect(saved).toHaveLength(1);
    expect(saved[0].name).toBe('notiz.md');
    expect(saved[0].text).toBe(
      SAMPLE_MD.replace(
        'Text mit [Link](https://example.com).',
        'Text mit [Link](https://example.com). Neu.'
      )
    );

    // Quelltext-Ansicht zeigt dieselbe Datei.
    await page.getByRole('button', { name: 'Quelltext' }).click();
    await expect(page.locator('.md-source')).toHaveValue(saved[0].text);

    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);
  });
});
