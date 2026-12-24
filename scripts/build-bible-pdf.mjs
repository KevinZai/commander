#!/usr/bin/env node
// scripts/build-bible-pdf.mjs
// Print the guide (bible.html in the commanderplugin.com site repo) to docs/bible.pdf, which is not committed.
// Requires: playwright with Chromium, and network access for the page's CDN scripts.
// Run:      node scripts/build-bible-pdf.mjs <path to bible.html> [output.pdf]

import { chromium } from 'playwright';
import { stat, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// ─── paths ───────────────────────────────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const ROOT       = path.resolve(__dirname, '..');
const SRC_HTML   = process.argv[2] ? path.resolve(process.argv[2]) : '';
const OUT_PDF    = path.resolve(process.argv[3] || path.join(ROOT, 'docs/bible.pdf'));

// ─── log helper ──────────────────────────────────────────────────────
const t0 = Date.now();
const elapsed = () => ((Date.now() - t0) / 1000).toFixed(2) + 's';
const log = (msg) => console.log(`[build-bible-pdf ${elapsed()}] ${msg}`);
const warn = (msg) => console.warn(`[build-bible-pdf ${elapsed()}] ⚠  ${msg}`);

// ─── inject script (runs in page) ────────────────────────────────────
// Prepends a cover page built from the guide's own block letters and release label, so the name, version
// and date cannot drift from the page.
function injectPrintEnhancements() {
  const text = (sel) => (document.querySelector(sel)?.textContent || '').trim();
  const art = document.querySelector('.hero-art');
  const version = text('.hero [data-stat="version_label"]');
  const updated = (text('.content').match(/Stats generated:\s*(\d{4}-\d{2}-\d{2})/) || [])[1];
  if (!art || !version || !updated) throw new Error('bible.html has no block letters, version or date to build the cover from');

  const cover = document.createElement('section');
  cover.id = '__pdf_cover';
  cover.innerHTML = `
    <p class="__cover-title">The Commander</p>
    <div class="__cover-art" aria-label="Bible" role="img">${art.innerHTML}</div>
    <p class="__cover-tag">The complete guide to Claude Code, by Kevin Z.</p>
    <p class="__cover-meta">CC Commander ${version} · ${updated} · commanderplugin.com/bible</p>
    <p class="__cover-legal">An independent project, not affiliated with Anthropic. Claude and Claude Code are trademarks of Anthropic.</p>
  `;
  document.body.prepend(cover);

  const style = document.createElement('style');
  style.textContent = `
    @media print {
      .hero { display: none !important; }
      #__pdf_cover {
        box-sizing: border-box;
        height: 8.9in;
        padding: 1.5in 0.6in 0.5in;
        display: flex;
        flex-direction: column;
        break-after: page;
        border-radius: 14pt;
        color: #EEF3FB;
        background: radial-gradient(90% 45% at 50% 0, rgba(0,200,255,.20), transparent 70%), #080B12;
      }
      #__pdf_cover p { margin: 0; color: #A9B6CB; font-size: 12pt; }
      #__pdf_cover .__cover-title { font: 700 36pt var(--mono); color: #EEF3FB; }
      #__pdf_cover .__cover-art { margin: 0.25in 0 0.5in; }
      #__pdf_cover .__cover-art svg { display: block; width: 100%; height: auto; }
      #__pdf_cover .__cover-tag { font-size: 16pt; color: #EEF3FB; }
      #__pdf_cover .__cover-meta { margin-top: 0.2in; font: 10pt var(--mono); color: #FFA629; }
      #__pdf_cover .__cover-legal { margin-top: auto; font-size: 9pt; }
    }
  `;
  document.head.appendChild(style);

  // The page is read from disk, so its site links would print as file:// links.
  document.querySelectorAll('a[href^="/"]').forEach((a) => {
    a.href = new URL(a.getAttribute('href'), 'https://commanderplugin.com').href;
  });

  return {
    h2Count: document.querySelectorAll('.content h2[id]').length,
    h3Count: document.querySelectorAll('.content h3[id]').length,
  };
}

// ─── playwright header/footer templates ──────────────────────────────
const headerTemplate = `
<div style="
  width: 100%;
  padding: 0 0.75in;
  font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace;
  font-size: 8pt;
  color: #6e6e68;
  display: flex;
  justify-content: space-between;
  -webkit-print-color-adjust: exact;
">
  <span style="color: #6e6e68;">The Commander Bible</span>
</div>
`;

const footerTemplate = `
<div style="
  width: 100%;
  padding: 0 0.75in;
  font-family: 'JetBrains Mono', ui-monospace, Menlo, monospace;
  font-size: 8pt;
  color: #6e6e68;
  display: flex;
  justify-content: space-between;
  -webkit-print-color-adjust: exact;
">
  <span style="color: #9a4a00;">commanderplugin.com/bible</span>
  <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
</div>
`;

// ─── main ────────────────────────────────────────────────────────────
async function main() {
  if (!SRC_HTML || !(await stat(SRC_HTML).catch(() => null))?.isFile()) {
    throw new Error('usage: node scripts/build-bible-pdf.mjs <path to bible.html> [output.pdf]');
  }

  log(`Source : ${SRC_HTML}`);
  log(`Output : ${OUT_PDF}`);

  // Ensure output dir exists (it will, but idempotent)
  await mkdir(path.dirname(OUT_PDF), { recursive: true });

  // Boot chromium
  log('Launching Chromium…');
  const browser = await chromium.launch({
    args: [
      '--enable-blink-features=CSSPaintAPI',
      '--font-render-hinting=none',
    ],
  });
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 1720 },
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();

  // Surface in-page errors
  page.on('pageerror', (err) => warn(`page error: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error') warn(`console error: ${msg.text()}`);
  });

  // Load HTML
  log('Loading HTML…');
  await page.goto(pathToFileURL(SRC_HTML).href, {
    waitUntil: 'networkidle',
    timeout: 60000,
  });

  // Wait for marked.js to render content
  log('Waiting for content render…');
  try {
    await page.waitForFunction(
      () => !!document.querySelector('.content h2[id]') &&
            document.querySelectorAll('.content h2').length >= 4 &&
            !document.querySelector('.content .loading'),
      { timeout: 20000 }
    );
  } catch {
    throw new Error('the guide did not render: are its CDN scripts reachable?');
  }

  // Let webfonts settle
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.waitForTimeout(500);

  // Inject cover page + print CSS
  log('Adding the cover page…');
  const stats = await page.evaluate(injectPrintEnhancements);
  log(`Indexed ${stats.h2Count} chapters, ${stats.h3Count} sections`);

  // Switch to print media
  log('Switching to print media…');
  await page.emulateMedia({ media: 'print' });

  // Give the engine a tick to apply print styles
  await page.waitForTimeout(400);

  // Generate PDF
  log('Rendering PDF (this can take 15-45s for 100+ pages)…');
  const pdfOpts = {
    path: OUT_PDF,
    format: 'Letter',
    landscape: false,
    printBackground: true,
    preferCSSPageSize: false,
    margin: {
      top:    '1in',
      bottom: '1in',
      left:   '0.75in',
      right:  '0.75in',
    },
    displayHeaderFooter: true,
    headerTemplate,
    footerTemplate,
    // Playwright ≥1.42 — emit a PDF outline from heading IDs
    outline: true,
    // Tag the PDF (Chromium feature; helps screen readers)
    tagged: true,
  };

  // Try with the modern outline/tagged options; fall back gracefully
  // for older Playwright versions.
  try {
    await page.pdf(pdfOpts);
  } catch (e) {
    if (/Unknown option|outline|tagged/.test(e.message)) {
      warn('Playwright < 1.42 detected — generating PDF without outline/tagged');
      delete pdfOpts.outline;
      delete pdfOpts.tagged;
      await page.pdf(pdfOpts);
    } else {
      throw e;
    }
  }

  await browser.close();
  log('Browser closed');

  // Report size
  const out = await stat(OUT_PDF);
  const mb = out.size / 1024 / 1024;
  log(`Wrote ${path.relative(ROOT, OUT_PDF)} (${mb.toFixed(2)} MB)`);

  if (mb > 5) {
    warn(`Size ${mb.toFixed(2)} MB exceeds 5 MB target.`);
    warn(`Try: reduce code-block syntax highlighting, or strip embedded fonts via Ghostscript:`);
    warn(`  gs -sDEVICE=pdfwrite -dCompatibilityLevel=1.5 -dPDFSETTINGS=/printer \\`);
    warn(`     -dNOPAUSE -dQUIET -dBATCH -sOutputFile=bible.compact.pdf ${path.relative(process.cwd(), OUT_PDF)}`);
  } else {
    log(`✓ Within size target (<5 MB)`);
  }

  log(`Done in ${elapsed()}`);
}

main().catch((err) => {
  console.error(`\n[build-bible-pdf] ✗ Failed: ${err.message}`);
  if (process.env.DEBUG) console.error(err.stack);
  process.exit(1);
});
