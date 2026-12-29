
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844 });
  const errors = [];
  const catalogRequests = [];
  let historyStarted = false;
  page.on('pageerror', error => errors.push(error.message));
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    const respond = (body, contentType = 'application/json') =>
      request.respond({ status: 200, contentType, headers: { 'Access-Control-Allow-Origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) }).catch(() => {});
    const idFor = category => ({ Poetry: 1, Fiction: 2, 'Nepali Literature': 3, History: 4 }[category] ?? 100);
    if (url.hostname === 'yobook-api.vercel.app' && url.pathname === '/api/textbooks') {
      void respond({ data: [{ id: 'cehrd-g5', title: 'Fixture curriculum', grade: 5, country: 'np', source: 'cehrd-learning', subject: 'Science', downloadUrl: 'https://example.org/fixture.pdf' }], meta: { pages: 1, page: 1 } });
    } else if (url.hostname === 'yobook-api.vercel.app' && url.pathname === '/api/books') {
      const category = url.searchParams.get('q') || url.searchParams.get('subject') || 'All';
      catalogRequests.push({ provider: 'YoBook', category });
      const result = { data: [], meta: { pages: 1, page: 1 } };
      if (category === 'History') {
        historyStarted = true;
        setTimeout(() => void respond(result), 1200);
      } else {
        void respond(result);
      }
    } else if ((url.origin === origin && url.pathname.startsWith('/api/gutendex/books')) || url.hostname === 'gutendex.com') {
      const category = url.searchParams.get('topic') || 'All';
      catalogRequests.push({ provider: 'Gutendex', category });
      const result = { results: [{ id: idFor(category), title: category + ' fixture', authors: [{ name: 'Test, Reader' }], subjects: [category], formats: { 'text/html': 'https://example.org/book.html' }, download_count: 123 }], next: null };
      if (category === 'History') {
        historyStarted = true;
        setTimeout(() => void respond(result), 1200);
      } else {
        void respond(result);
      }
    } else if (url.hostname === 'librivox.org') {
      void respond(url.searchParams.get('callback') + '({"books":[]});', 'application/javascript');
    } else if (url.origin === origin && url.pathname === '/api/gutenberg-audio') {
      void respond({ tracks: [] });
    } else if (url.origin === origin || url.protocol === 'data:') {
      void request.continue().catch(() => {});
    } else {
      void request.abort().catch(() => {});
    }
  });
  const hasBook = title => page.waitForFunction(title => [...document.querySelectorAll('h3')].some(h => h.textContent.trim() === title), {}, title);
  const choose = label => page.evaluate(label => {
    const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    if (!button) throw new Error('Category button missing: ' + label);
    button.click();
  }, label);
  const start = Date.now();
  await page.goto(origin + '/library', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await hasBook('Poetry fixture');
  const firstShelfMs = Date.now() - start;
  await hasBook('Fixture curriculum');
  await page.waitForFunction(() => document.body.innerText.includes('Featured audiobooks are unavailable right now'), { timeout: 15000 });
  assert.equal(await page.evaluate(() => Boolean([...document.querySelectorAll('[role=status]')].find(node => node.textContent.includes('Loading featured audiobooks')))), false);
  assert.equal(catalogRequests.filter(r => r.provider === 'YoBook' && r.category === 'All').length, 0, 'Never request a hidden All grid from YoBook');
  // App still preloads homepage featured books; development StrictMode can run it twice.
  assert.ok(catalogRequests.filter(r => r.provider === 'Gutendex' && r.category === 'All').length <= 2, 'Library should not add All grid requests beyond the app-wide sync');
  const categoryStart = Date.now();
  await choose('POETRY');
  await page.waitForFunction(() => location.pathname === '/library/Poetry');
  await hasBook('Poetry fixture');
  const categoryMs = Date.now() - categoryStart;
  // Rapid switching from an uncached slow category must not let its result overwrite the new route.
  await choose('HISTORY');
  await page.waitForFunction(() => location.pathname === '/library/History');
  for (let attempt = 0; attempt < 100 && !historyStarted; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(historyStarted, 'Slow category load was started before switching.');
  await choose('FICTION');
  await page.waitForFunction(() => location.pathname === '/library/Fiction');
  await hasBook('Fiction fixture');
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.ok(await page.evaluate(() => [...document.querySelectorAll('h3')].some(h => h.textContent.trim() === 'Fiction fixture')));
  assert.ok(await page.evaluate(() => ![...document.querySelectorAll('h3')].some(h => h.textContent.trim() === 'History fixture')));
  assert.deepEqual(errors, []);
  console.log('Library browser regression passed: no hidden All grid, visible curriculum, settled empty audio, category prefill, stale category ignored. First shelf ' + firstShelfMs + 'ms, first category ' + categoryMs + 'ms (local mobile fixtures; not live network timings).');
} finally {
  await browser?.close();
  await server.close();
}
