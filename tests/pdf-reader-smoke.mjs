import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

async function makePdf(labels) {
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (const [index, label] of labels.entries()) {
    const page = pdf.addPage([400, 560]);
    page.drawRectangle({ x: 0, y: 0, width: 400, height: 100, color: rgb(index === 0 ? 0.9 : 0.1, 0.2, index === 0 ? 0.1 : 0.9) });
    page.drawText(label, { x: 30, y: 480, font, size: 21 });
  }
  return Buffer.from(await pdf.save());
}
const pdfs = {
  one: await makePdf(['Alpha First', 'Alpha Second', 'Other Third', 'Alpha Fourth', 'Fifth']),
  two: await makePdf(['Different PDF', 'Other PDF']),
  nepali: await readFile(new URL('./fixtures/nepali-selection.pdf', import.meta.url)),
};
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{
    name: 'pdf-regression-fixtures',
    configureServer(vite) {
      vite.middlewares.use('/pdf-regression', (req, res) => {
        const name = req.url.match(/^\/([a-z]+)\.pdf$/)?.[1];
        const pdf = pdfs[name];
        if (!pdf) { res.statusCode = 404; res.end(); return; }
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Length', pdf.length);
        res.end(pdf);
      });
    },
  }],
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  page.on('console', message => { if (message.type() === 'error' || message.type() === 'warn') console.log('browser:', message.text()); });
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.goto(`http://127.0.0.1:${address.port}/tests/pdf-reader-fixture.html`);
  const waitPage = (number, count) => page.waitForFunction((n, c) => {
    if (window.pdfSnapshot?.currentPage !== n || window.pdfSnapshot?.pageCount !== c) return false;
    return [...document.querySelectorAll('.bit-pdf-page canvas')].some(canvas => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || !canvas.width || !canvas.height) return false;
      const pixel = canvas.getContext('2d').getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height * 0.91), 1, 1).data;
      return pixel[3] > 0 && pixel[1] < 150;
    });
  }, { timeout: 20000 }, number, count);
  await waitPage(1, 5);
  assert.equal(await page.evaluate(() => document.querySelector('.bit-pdf-page canvas').width * document.querySelector('.bit-pdf-page canvas').height <= 3_000_000), true);
  await page.click('[aria-label="Save current page"]');
  await page.waitForFunction(() => window.pdfSnapshot?.currentPageBookmarked);
  await page.click('[aria-label="Next page"]');
  await waitPage(2, 5);
  await page.evaluate(() => window.updatePdfSearch('Alpha', true));
  await page.waitForFunction(() => window.pdfResults?.total === 1 && window.pdfResults.matches[0].page === 2 && !window.pdfResults.loading);
  await page.click('[aria-label="Next page"]');
  await waitPage(3, 5);
  await page.waitForFunction(() => window.pdfResults?.total === 0 && !window.pdfResults.loading);
  await page.evaluate(() => window.switchPdf('two'));
  await waitPage(1, 2);
  assert.equal(await page.evaluate(() => window.pdfSnapshot.bookmarkCount), 0);
  await page.evaluate(() => window.switchPdf('one'));
  await waitPage(3, 5);
  assert.equal(await page.evaluate(() => window.pdfSnapshot.bookmarkCount), 1);
  await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.waitForSelector('.bit-turn-book');
  await page.waitForFunction(() => document.querySelector('.bit-turn-book .page-wrapper'));
  await page.evaluate(() => window.updatePdfSearch('Alpha', false));
  await page.waitForFunction(() => window.pdfResults?.total === 3 && !window.pdfResults.loading);
  await page.evaluate(() => window.jumpToMatch(2));
  await waitPage(4, 5);
  assert.equal(await page.evaluate(() => window.pdfSnapshot.bookmarkCount), 1);
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  await page.waitForFunction(() => !document.querySelector('.bit-turn-book'));
  await waitPage(4, 5);
  assert.equal(await page.evaluate(() => window.pdfSnapshot.bookmarkCount), 1);
  await page.reload();
  await waitPage(4, 5);
  assert.equal(await page.evaluate(() => window.pdfSnapshot.bookmarkCount), 1);
  await page.evaluate(() => window.switchPdf('nepali'));
  await waitPage(1, 1);
  await page.waitForFunction(() => [...document.querySelectorAll('.bit-pdf-text-layer span')].some(span => span.textContent.includes('नेपाल')));
  const selectAndCopy = (needle, start, end) => page.evaluate(({ needle, start, end }) => {
    const span = [...document.querySelectorAll('.bit-pdf-text-layer span')].find(span => span.textContent.includes(needle));
    const node = span.firstChild;
    const offset = node.data.indexOf(needle);
    const range = document.createRange();
    range.setStart(node, offset + start); range.setEnd(node, offset + end);
    const selection = window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    document.dispatchEvent(event);
    return event.clipboardData.getData('text/plain');
  }, { needle, start, end });
  assert.equal(await selectAndCopy('नेपाल', 1, 2), 'ने');
  await page.waitForSelector('[aria-label="Look up selected word"]', { visible: true });
  assert.equal(await page.evaluate(() => window.getSelection().isCollapsed), false);
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'ने');
  assert.equal(await selectAndCopy('English text', 0, 7), 'English');
  assert.equal(await selectAndCopy('g]kfn', 1, 2), 'नेपाल');
  await page.waitForSelector('[aria-label="Look up selected word"]', { visible: true });
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'नेपाल');
  assert.deepEqual(pageErrors, []);
  console.log('PDF browser regression passed: render, navigation, search, chapter isolation, restored position, and desktop/mobile transitions, Unicode and legacy Nepali selection, English copying, and lookup.');
} finally {
  await browser?.close();
  await server.close();
}
