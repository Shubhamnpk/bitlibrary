import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer as createHttpServer, request } from 'node:http';
import { createServer as createViteServer } from 'vite';

let vite, search, proxy, selection, provider;
before(async () => {
  vite = await createViteServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  search = await vite.ssrLoadModule('/src/lib/reader-search.ts');
  proxy = (await vite.ssrLoadModule('/api/pdf-proxy.ts')).default;
  selection = await vite.ssrLoadModule('/src/lib/pdf-text-selection.ts');
  provider = await vite.ssrLoadModule('/src/lib/provider-request.ts');
});
after(async () => { await vite?.close(); });

test('whole-word search works for Nepali and preserves case sensitivity', () => {
  const text = 'नेपाल नेपाली नेपाल Alpha alpha';
  assert.deepEqual(search.findReaderSearchRanges(text, 'नेपाल', false, true).map(r => text.slice(r.start, r.end)), ['नेपाल', 'नेपाल']);
  assert.equal(search.findReaderSearchRanges(text, 'Alpha', true).length, 1);
  assert.equal(search.findReaderSearchRanges(text, 'Alpha', false).length, 2);
});

test('search maps astral Unicode characters to correct DOM UTF-16 offsets', () => {
  const first = { data: '🌏  Nepal' };
  const second = { data: 'Book' };
  const { normalizedText, points } = search.buildNormalizedPoints([first, second], { separateNodes: true });
  assert.equal(normalizedText, '🌏 Nepal Book');
  const [match] = search.findReaderSearchRanges(normalizedText, 'Nepal', true);
  assert.equal(points[match.start].offset, 4);
  assert.equal(points[match.end - 1].offset + 1, 9);
  assert.equal(points[match.start].node, first);
  assert.equal(points.length, normalizedText.length);
});

test('inline search preserves whitespace and combines split text nodes', () => {
  assert.equal(search.buildNormalizedPoints([{data:'Some'}, {data:' '}, {data:'text'}]).normalizedText, 'Some text');
  assert.equal(search.buildNormalizedPoints([{data:'Bit'}, {data:'Library'}]).normalizedText, 'BitLibrary');
});

async function withProxy(upstream, { url = 'https://example.com/file.pdf', range } = {}) {
  const originalFetch = globalThis.fetch;
  let upstreamHeaders;
  globalThis.fetch = async (_url, options) => {
    upstreamHeaders = options.headers;
    return upstream();
  };
  const server = createHttpServer(proxy);
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const result = await new Promise((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port: server.address().port,
        path: '/api/pdf-proxy?url=' + encodeURIComponent(url),
        headers: range ? { range } : {},
      }, res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString(), upstreamHeaders }));
        res.on('error', reject);
      });
      req.on('error', reject);
      req.end();
    });
    return result;
  } finally {
    globalThis.fetch = originalFetch;
    await new Promise(resolve => server.close(resolve));
  }
}

test('proxy does not invent byte-range support', async () => {
  const r = await withProxy(() => new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf', 'content-length': '8' } }));
  assert.equal(r.status, 200);
  assert.equal(r.headers['accept-ranges'], 'none');
  assert.equal(r.headers['content-length'], '8');
  assert.equal(r.body, '%PDF-1.7');
  assert.equal(r.upstreamHeaders.get('accept-encoding'), 'identity');
});

test('proxy forwards genuine range responses, but clears ranges when ignored', async () => {
  const partial = await withProxy(() => new Response('PDF', { status: 206, headers: { 'content-type': 'application/pdf', 'content-range': 'bytes 1-3/8', 'content-length': '3' } }), { range: 'bytes=1-3' });
  assert.equal(partial.status, 206);
  assert.equal(partial.headers['accept-ranges'], 'bytes');
  assert.equal(partial.headers['content-range'], 'bytes 1-3/8');
  assert.equal(partial.body, 'PDF');
  assert.equal(partial.upstreamHeaders.get('range'), 'bytes=1-3');
  const ignored = await withProxy(() => new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf', 'accept-ranges': 'bytes' } }), { range: 'bytes=1-3' });
  assert.equal(ignored.status, 200);
  assert.equal(ignored.headers['accept-ranges'], 'none');
  assert.equal(ignored.headers['content-range'], undefined);
});

test('proxy omits a compressed upstream length after fetch has decoded the body', async () => {
  const r = await withProxy(() => new Response('%PDF-1.7', { headers: { 'content-type':'application/pdf', 'content-encoding':'gzip', 'content-length':'3', 'accept-ranges':'bytes' } }));
  assert.equal(r.body, '%PDF-1.7');
  assert.equal(r.headers['content-length'], undefined);
  assert.equal(r.headers['accept-ranges'], 'none');
});

test('proxy rejects HTML masquerading as PDF and accepts binary PDF query links', async () => {
  const html = await withProxy(() => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } }));
  assert.equal(html.status, 415);
  const binary = await withProxy(() => new Response('%PDF-1.7', { headers: { 'content-type': 'application/octet-stream' } }), { url: 'https://example.com/download?format=pdf' });
  assert.equal(binary.status, 200);
  assert.equal(binary.headers['content-type'], 'application/pdf');
});

test('mixed PDF selection decodes joined legacy runs but preserves English and Unicode', () => {
  assert.equal(selection.normalizePdfSelectionPieces([
    { text: 'English café ', legacy: false },
    { text: 'g', legacy: true }, { text: ']kfn', legacy: true, breakAfter: true },
    { text: 'शिक्षा', legacy: false }
  ]), 'English café नेपाल शिक्षा');
});

test('PDF selections preserve Unicode graphemes and entire legacy tokens', () => {
  assert.deepEqual(selection.expandPdfTextOffsets('नेपाल', 1, 2), [0, 2]);
  assert.deepEqual(selection.expandPdfTextOffsets('🌏 Nepal', 1, 2), [0, 2]);
  assert.deepEqual(selection.expandPdfTextOffsets('g]kfn lzIff', 1, 2, true), [0, 5]);
  assert.deepEqual(selection.expandPdfTextOffsets('English text', 1, 3), [1, 3]);
});

test('provider deadlines and navigation cancellation reach body parsing', async () => {
  const work = signal => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  await assert.rejects(provider.withProviderDeadline(work, undefined, 10), /timed out/);
  const controller = new AbortController();
  const pending = provider.withProviderDeadline(work, controller.signal, 1000);
  controller.abort(new Error('Navigated away'));
  await assert.rejects(pending, /Navigated away/);
});

test('font-aware PDF decoding recovers the reported ASCII-only Nepali word', () => {
  const item = (fontName, str) => ({fontName, str, hasEOL: true, width: 1, height: 1, transform: [1,0,0,1,0,0], dir: 'ltr'});
  const page = { commonObjs: { has: name => name === 'known', get: () => ({name:'ABCDEE+PreetiNormal'}) } };
  const content = {
    items: [item('english','English café'), item('unicode','नेपाल'), item('unknown','g]kfn'), item('unknown','sljtfdf'), item('known','sljtfdf')],
    styles: {}
  };
  assert.deepEqual([...selection.resolvePdfLegacyFonts(page, content)], ['unknown','known']);
  assert.deepEqual(selection.decodePdfTextItems(page, content).map(item => item.str),
    ['English café','नेपाल','नेपाल','कवितामा','कवितामा']);
});
