import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { resolve } from 'node:path';

let vite, mapBook;
before(async () => {
  vite = await createServer({configFile: false, resolve: {alias: {'@': resolve('src')}}, optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, ws: false}, appType: 'custom'});
  mapBook = (await vite.ssrLoadModule('/src/services/bookService.ts')).mapYoBookToBook;
});
after(async () => { await vite?.close(); });

test('YoBook multi-format catalog records retain individual download links and clean subjects', () => {
  const base = 'https://standardebooks.org/ebooks/example/novel';
  const downloads = [base + '/downloads/novel.epub', base + '/downloads/novel_advanced.epub', base + '/downloads/novel.azw3', base + '/downloads/novel.kepub.epub'];
  const book = mapBook({ id: 'se-example', title: 'Novel', source: 'standard-ebooks', country: 'us', downloadUrl: downloads, readUrl: base + '/text/single-page', sourceUrl: base, coverUrl: '/covers/example.jpg' });
  assert.equal(book.downloadUrl, downloads[0]);
  assert.equal(book.externalUrl, base + '/text/single-page');
  assert.equal(book.coverUrl, 'https://yobook-api.vercel.app/covers/example.jpg');
  assert.deepEqual(book.resourceLinks.filter(link => downloads.includes(link.url)).map(link => link.url), downloads);
  assert.ok(book.resourceLinks.find(link => link.url === downloads[2]).downloadable);
  assert.ok(book.resourceLinks.find(link => link.url === downloads[0]).downloadable);
  assert.ok(!book.subjects.includes('Nepali Curriculum'));
  assert.ok(book.subjects.includes('Standard Ebooks'));
});

test('YoBook continues to support single PDFs, current chapter downloads, and legacy chapters', () => {
  const pdf = 'https://example.org/textbook.pdf';
  const book = mapBook({ id: 'cehrd-g5', source: 'cehrd-learning', grade: 5, country: 'np', downloadUrl: pdf });
  assert.equal(book.downloadUrl, pdf);
  assert.equal(book.externalUrl, pdf);
  assert.equal(book.curriculum, 'CDC Nepal');
  const current = mapBook({ id: 'ncert-book', source: 'ncert-official', country: 'in', chapterDownloadUrls: [{title: 'Chapter 1', downloadUrl: pdf}] });
  assert.deepEqual(current.chapterPdfUrls, [{title: 'Chapter 1', pdfUrl: pdf}]);
  const legacy = mapBook({ id: 'legacy-book', source: 'ncert-official', chapterPdfUrls: [{title: 'Chapter 1', pdfUrl: pdf}] });
  assert.deepEqual(legacy.chapterPdfUrls, current.chapterPdfUrls);
});

test('YoBook format arrays ignore invalid data and prefer a PDF for textbooks', () => {
  const pdf = 'https://example.org/download?type=pdf';
  const epub = 'https://example.org/book.epub';
  const book = mapBook({id: 'bccampus-book', source: 'bccampus', downloadUrl: [null, epub, 'javascript:alert(1)', pdf, epub]});
  assert.equal(book.downloadUrl, pdf);
  assert.deepEqual(book.resourceLinks.map(link => link.url), [epub, pdf]);
});
