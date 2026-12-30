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
  // Direct page navigation and release-to-commit slider behavior.
  const pageInput = '[aria-label="Go to PDF page"]';
  await page.click(pageInput);
  await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await waitPage(2, 5);
  const slider = await page.$('[aria-label="Navigate PDF page"]');
  const sliderBounds = await slider.boundingBox();
  await page.mouse.move(sliderBounds.x + sliderBounds.width * 0.27, sliderBounds.y + sliderBounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(sliderBounds.x + sliderBounds.width - 10, sliderBounds.y + sliderBounds.height / 2, {steps: 7});
  assert.equal(await page.evaluate(() => window.pdfSnapshot.currentPage), 2, 'Slider must not render each intermediate page while dragging');
  await page.mouse.up();
  await waitPage(5,5);
  await page.click('[aria-label="Switch wheel to navigation and pan"]');
  await page.evaluate(() => {
    const shell = document.querySelector('[data-pdf-reader-shell]');
    for (let i=0;i<8;i++) shell.dispatchEvent(new WheelEvent('wheel',{deltaY:-18,bubbles:true,cancelable:true}));
  });
  await waitPage(4,5);
  await page.click('[aria-label="Switch wheel to zoom"]');
  await page.evaluate(() => window.switchPdf('nepali'));
  await waitPage(1, 1);
  await page.waitForFunction(() => [...document.querySelectorAll('.bit-pdf-text-layer span')].some(span => span.textContent.includes('नेपाल')));
  await page.waitForFunction(() => [...document.querySelectorAll('.bit-pdf-text-layer span')].some(span => span.textContent.includes('कवितामा')));
  // Zoom must keep the same backing canvas and text layer mounted, and must
  // handle a two-finger pinch even over the selectable text layer.
  await page.evaluate(() => {
    window.stableCanvas = document.querySelector('.bit-pdf-page canvas');
    window.stableSpan = [...document.querySelectorAll('.bit-pdf-text-layer span')].find(span => span.textContent.includes('कवितामा'));
    window.stableCanvasSize = [window.stableCanvas.width, window.stableCanvas.height];
  });
  const currentZoom = () => page.$eval('[aria-label="Reset zoom to 100%"]', el => parseInt(el.textContent));
  await page.click('[aria-label="Zoom in"]');
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) > 100);
  await page.click('[aria-label="Zoom out"]');
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) === 100);
  const cdp = await page.createCDPSession();
  const point = await page.$eval('.bit-pdf-text-layer', element => { const r = element.getBoundingClientRect(); return {x: Math.round(r.left+r.width/2), y: Math.round(r.top+r.height/2)}; });
  const touches = spread => [{ x: point.x-spread, y: point.y, id: 1 }, { x: point.x+spread, y: point.y, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:touches(28)});
  for (const spread of [34, 42, 50, 58]) {
    await cdp.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:touches(spread)});
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) > 100);
  await page.click('[aria-label="Reset zoom to 100%"]');
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) === 100);
  assert.equal(await page.evaluate(() => window.stableCanvas === document.querySelector('.bit-pdf-page canvas') && window.stableSpan.isConnected && JSON.stringify(window.stableCanvasSize) === JSON.stringify([window.stableCanvas.width,window.stableCanvas.height])), true);
  assert.equal(await currentZoom(), 100);
  // Trackpad packet bursts use their accumulated target, and eased mouse
  // wheel zoom presents intermediate frames without rebuilding PDF layers.
  await page.evaluate(() => {
    window.zoomFrames=[];
    const sample = () => {
      window.zoomFrames.push(parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent));
      if (window.zoomFrames.length < 35) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    const layer = document.querySelector('.bit-pdf-text-layer');
    const rect = layer.getBoundingClientRect();
    for (let i=0; i<10; i++) layer.dispatchEvent(new WheelEvent('wheel',{deltaY:-8,ctrlKey:true,bubbles:true,cancelable:true, clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2}));
  });
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) >= 122);
  await page.waitForFunction(() => window.zoomFrames.length === 35);
  assert.ok(await page.evaluate(() => new Set(window.zoomFrames).size >= 4), 'Wheel animation must render intermediate zoom levels');
  await page.click('[aria-label="Reset zoom to 100%"]');
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) === 100);

  const select = (needle, start, end) => page.evaluate(({ needle, start, end }) => {
    const spans = [...document.querySelectorAll('.bit-pdf-text-layer span')];
    const span = spans.find(span => span.textContent === needle) || spans.find(span => span.textContent.includes(needle));
    const node = span.firstChild;
    const offset = node.data.indexOf(needle);
    const range = document.createRange();
    range.setStart(node, offset + start); range.setEnd(node, offset + end);
    const selection = window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    const nativeText = selection.toString();
    span.dispatchEvent(new PointerEvent('pointerup', {pointerType: 'touch', bubbles: true, isPrimary: true}));
    return nativeText;
  }, { needle, start, end });
  await select('नेपाल', 1, 2);
  await page.waitForSelector('[aria-label="Look up selected word"]', { visible: true });
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'ने');
  assert.equal(await select('English text café', 0, 12), 'English text');
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'English text');
  await page.waitForFunction(() => [...document.querySelectorAll('.bit-pdf-text-layer span')].some(span => span.textContent.includes('“आमा”')));
  assert.equal(await select('“आमा”', 1, 4), 'आमा');
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'आमा');
  assert.equal(await select('‘छोरा’', 0, '‘छोरा’'.length), '‘छोरा’');
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === '‘छोरा’');
  assert.equal(await select('कवितामा', 0, 'कवितामा'.length), 'कवितामा');
  await page.click('[aria-label="Look up selected word"]');
  await page.waitForFunction(() => window.lookedUpText === 'कवितामा');
  // Verify the decoded word reaches both the clipboard and the speech engine.
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => {window.copiedText = text;} }});
    window.speechSynthesis.speak = utterance => {window.spokenText = utterance.text; window.spokenLang = utterance.lang;};
  });
  await select('कवितामा', 0, 'कवितामा'.length);
  await page.click('[aria-label="Copy selected text"]');
  await page.waitForFunction(() => window.copiedText === 'कवितामा');
  await select('कवितामा', 0, 'कवितामा'.length);
  await page.click('[aria-label="Read selected text"]');
  await page.waitForFunction(() => window.spokenText === 'कवितामा' && window.spokenLang.startsWith('ne'));
  await page.evaluate(() => window.updatePdfSearch('कवितामा', true));
  await page.waitForFunction(() => window.pdfResults?.total === 2 && !window.pdfResults.loading);
  // Genuine mouse-wheel input on a non-touch desktop viewport. A mobile
  // emulation viewport treats wheel input differently at the browser level.
  await page.setViewport({width:1200,height:800,deviceScaleFactor:1,isMobile:false,hasTouch:false});
  await page.waitForFunction(() => typeof window.switchPdf === 'function');
  await page.evaluate(() => window.switchPdf('nepali'));
  await waitPage(1,1);
  await page.waitForSelector('.bit-pdf-text-layer span');
  const wheelPoint = await page.$eval('[data-pdf-reader-shell]', shell => {
    const r = shell.getBoundingClientRect();
    const x = Math.round((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2);
    const y = Math.round((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);
    return {x,y,within:shell.contains(document.elementFromPoint(x,y))};
  });
  assert.equal(wheelPoint.within,true,'Mouse must be over the visible reader');
  await page.evaluate(() => {
    window.desktopCanvas = document.querySelector('.bit-pdf-page canvas');
    window.receivedWheel = null;
    document.addEventListener('wheel',event => {window.receivedWheel = {delta:event.deltaY,cancelable:event.cancelable,target:event.target?.className};},{capture:true,once:true});
  });
  await page.mouse.move(wheelPoint.x,wheelPoint.y);
  await page.mouse.wheel({deltaY:-120});
  await page.waitForFunction(() => window.receivedWheel?.delta === -120,{timeout:5000});
  assert.equal(await page.evaluate(() => window.receivedWheel.cancelable),true);
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent) >= 134,{timeout:5000});
  assert.equal(await page.evaluate(() => window.desktopCanvas === document.querySelector('.bit-pdf-page canvas')),true);
  assert.deepEqual(pageErrors, []);
  console.log('PDF browser regression passed: render, navigation, search, chapter isolation, restored position, and desktop/mobile transitions, page jump, slider, wheel navigation, trackpad, mouse, button and pinch zoom without canvas rebuilds, Unicode and anonymous legacy Nepali selection, dictionary lookup, clipboard, speech input and search.');
} finally {
  await browser?.close();
  await server.close();
}
