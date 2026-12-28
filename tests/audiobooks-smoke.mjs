import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1200, height: 800 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let archiveReady = false, metadataCount = 0, pendingMetadata = 0, peakMetadata = 0;
  let nextId = 1000;
  const catalogOffsets = new Map();
  const makeBook = (title, id) => ({ id, title, authors: [{ first_name: 'Test', last_name: 'Author' }], genres: [{ name: 'Fiction' }], description: 'Fiction test catalog', language: 'English', sections: [], num_sections: 1 });
  await page.setRequestInterception(true);
  page.on('request', request => {
    const url = new URL(request.url());
    const respond = (body, contentType = 'application/json') => request.respond({ status: 200, contentType, headers: { 'Access-Control-Allow-Origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) }).catch(() => {});
    if (url.hostname === 'librivox.org') {
      const title = url.searchParams.get('title');
      const offset = url.searchParams.get('offset');
      if (!title) catalogOffsets.set(offset, (catalogOffsets.get(offset) || 0) + 1);
      const books = title ? [makeBook('Fast ' + title, nextId++)] : Array.from({ length: 12 }, (_, index) => makeBook('Catalog fiction ' + offset + '-' + index, nextId++));
      void respond(url.searchParams.get('callback') + '(' + JSON.stringify({ books }) + ');', 'application/javascript');
    } else if (url.hostname === 'archive.org' && url.pathname === '/advancedsearch.php') {
      setTimeout(() => {
        archiveReady = true;
        void respond({ response: { docs: Array.from({ length: 18 }, (_, i) => ({ identifier: 'fixture-' + i, title: 'Slow archive ' + i })) } });
      }, 4000);
    } else if (url.hostname === 'archive.org' && url.pathname.startsWith('/metadata/')) {
      metadataCount++; pendingMetadata++; peakMetadata = Math.max(peakMetadata, pendingMetadata);
      setTimeout(() => {
        pendingMetadata--;
        void respond({ metadata: { title: 'Slow archive ' + url.pathname.split('-').pop(), creator: 'Fixture' }, files: [{ name: 'sample.mp3', format: 'VBR MP3', length: 60 }] });
      }, 100);
    } else if (url.origin === origin && url.pathname === '/api/gutenberg-audio') {
      setTimeout(() => void respond({ id: url.searchParams.get('id'), title: 'Fixture Gutenberg', pageUrl: 'https://example.com', tracks: [{ title: 'Fixture', url: 'https://example.com/fixture.mp3' }] }), 4000);
    } else if (url.hostname === 'yobook-api.vercel.app') {
      void respond({ books: [], data: [], total: 0 });
    } else if (url.origin === origin || url.protocol === 'data:') {
      void request.continue().catch(() => {});
    } else {
      void request.abort().catch(() => {});
    }
  });
  await page.goto(origin + '/tests/audiobooks-fixture.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => [...document.querySelectorAll('h3')].some(h => h.textContent.startsWith('Fast ')), { timeout: 15000 });
  assert.equal(archiveReady, false, 'First shelf must not wait for slow providers');
  await page.waitForFunction(() => [...document.querySelectorAll('h3')].some(h => h.textContent.startsWith('Slow archive ')), { timeout: 15000 });
  assert.equal(metadataCount, 8, 'Stop requesting metadata once six playable cards are found');
  assert.ok(peakMetadata <= 4, 'Limit concurrent metadata requests');
  assert.equal(catalogOffsets.size, 3);
  assert.ok([...catalogOffsets.values()].every(count => count === 1), 'Share catalog requests across category shelves');
  const fictionLink = await page.evaluateHandle(() => [...document.querySelectorAll('a')].find(a => a.textContent.trim() === 'Fiction'));
  await fictionLink.asElement().click();
  await page.waitForFunction(() => document.querySelector('h1')?.textContent.includes('Fiction Audiobooks'));
  await page.waitForFunction(() => document.querySelectorAll('h3').length === 6);
  await page.evaluate(() => [...document.querySelectorAll('button')].find(button => button.textContent.includes('Load more')).click());
  await page.waitForFunction(() => document.querySelectorAll('h3').length === 30);
  assert.deepEqual(errors, []);
  console.log('Audiobook browser regression passed: early rendering before a 4s provider delay, bounded metadata fan-out, shared categories, and load more.');
} finally {
  await browser?.close();
  await server.close();
}
