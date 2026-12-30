import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { resolve } from 'node:path';

let vite, service;
const record = (id, grade, country = 'np', source = 'cehrd-learning') => ({ id, title: 'Mathematics Grade ' + grade, grade, country, source, downloadUrl: 'https://example.org/book.pdf' });
const response = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const originalFetch = globalThis.fetch;
before(async () => {
  vite = await createServer({configFile: false, resolve: {alias: {'@': resolve('src')}}, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, ws: false}, appType: 'custom'});
  service = await vite.ssrLoadModule('/src/services/bookService.ts');
});
after(async () => { globalThis.fetch = originalFetch; await vite?.close(); });

test('partial curriculum successes are retained and not cached as complete', async () => {
  let fail = true;
  globalThis.fetch = async url => {
    const page = Number(new URL(url).searchParams.get('page'));
    if (page === 2 && fail) return response({}, 503);
    return response({data: [record('guide-' + page, page)], meta:{pages:3}});
  };
  const first = await service.fetchYoBookGuideCollection();
  assert.equal(first.availability, 'partial');
  assert.ok(first.rows[1]);
  assert.ok(first.rows[3]);
  assert.equal(first.rows[2], undefined);
  fail = false;
  const second = await service.fetchYoBookGuideCollection();
  assert.equal(second.availability, undefined);
  assert.ok(second.rows[2]);
});

test('textbook API failure falls back to bounded authoritative source files', async () => {
  const requests = [];
  globalThis.fetch = async url => {
    requests.push(String(url));
    if (String(url).includes('vercel.app/api/textbooks')) return response({}, 404);
    if (String(url).endsWith('cehrd_learning.json')) return response([record('nepal',1)]);
    if (String(url).endsWith('pus_textbooks.json')) return response([record('nepal',1)]);
    if (String(url).endsWith('ncert_textbooks.json')) return response([{...record('india',2,'in','ncert-official'), chapterPdfUrls:[{title:'Chapter 1',pdfUrl:'https://example.org/chapter.pdf'}]}]);
    throw Error('Unexpected fallback URL: ' + url);
  };
  const collection = await service.fetchYoBookTextbookCollection();
  assert.equal(collection.availability, 'fallback');
  assert.equal(collection.rows[1].length, 1);
  assert.equal(collection.rows[2][0].curriculum, 'NCERT');
  assert.equal(collection.rows[2][0].chapterPdfUrls[0].pdfUrl,'https://example.org/chapter.pdf');
  assert.equal(requests.length,4);
  requests.length=0;
  const cached = await service.fetchYoBookTextbookCollection();
  assert.equal(cached.availability,'fallback');
  assert.equal(requests.length,0);
});
