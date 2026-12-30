import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer as createHttpServer, request } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { resolve } from 'node:path';

let vite, search, proxy, selection, provider, unicode, zoom, releases, dictionary, nepaliDict;
before(async () => {
  vite = await createViteServer({ configFile: false, resolve: {alias: {'@': resolve('src')}}, optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, ws: false }, appType: 'custom' });
  search = await vite.ssrLoadModule('/src/lib/reader-search.ts');
  proxy = (await vite.ssrLoadModule('/api/pdf-proxy.ts')).default;
  selection = await vite.ssrLoadModule('/src/lib/pdf-text-selection.ts');
  provider = await vite.ssrLoadModule('/src/lib/provider-request.ts');
  unicode = await vite.ssrLoadModule('/src/lib/nepali-unicode.ts');
  zoom = await vite.ssrLoadModule('/src/lib/pdf-zoom.ts');
  releases = await vite.ssrLoadModule('/src/lib/github-releases.ts');
  dictionary = await vite.ssrLoadModule('/src/services/dictionaryLookupService.ts');
  nepaliDict = await vite.ssrLoadModule('/src/services/nepaliDictionaryService.ts');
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

test('font-specific digits, conjuncts, reph and quotes convert without corrupting real Unicode', () => {
  assert.equal(unicode.convertPreetiToUnicode('sljtfdf'), 'कवितामा');
  assert.equal(unicode.convertPreetiToUnicode('æcfdfÆ …5f]/fÚ'), '“आमा” ‘छोरा’');
  assert.equal(unicode.convertPreetiToUnicode('!@#$%^&*()'), '१२३४५६७८९०');
  assert.equal(unicode.convertLegacyNepaliToUnicode('1234567890', 'himali'), '१२३४५६७८९०');
  assert.equal(unicode.convertLegacyNepaliToUnicode('F', 'kantipur'), 'ा');
  assert.equal(unicode.convertLegacyNepaliToUnicode('F', 'sagarmatha'), 'ँ');
  assert.equal(unicode.convertLegacyNepaliToUnicode('ƒ„', 'gorkhapatra'), 'र।');
  assert.equal(unicode.convertPreetiToUnicode('s{'), 'र्क');
  assert.equal(unicode.convertPreetiToUnicode('lzIff'), 'शिक्षा');
  assert.equal(unicode.convertPreetiToUnicode('¥'), 'र्‍');
  assert.equal(unicode.convertPreetiToUnicode('“नेपाल”'), '“नेपाल”');
  assert.equal(unicode.normalizeNepaliTextToUnicode('“café”'), '“café”');
  assert.equal(unicode.getLegacyNepaliEncoding('ABCDEF+FONTASY_HIMALI_TT'), 'himali');
  assert.equal(unicode.getLegacyNepaliEncoding('KrutiDev10'), null);
  assert.equal(dictionary.normalizeDictionaryQuery('“आमा”'), 'आमा');
  assert.equal(dictionary.normalizeDictionaryQuery('‘कवितामा’'), 'कवितामा');
});

test('dictionary strips source sense numbers once, in every format Yo Shabdakosh uses', () => {
  const strip = dictionary.stripLeadingDefinitionNumber;
  // The reported case: UI numbering plus source numbering must not stack twice.
  assert.equal(strip('१. कसैलाई दुई हात जोरेर सम्मान देखाउने काम।', 1), 'कसैलाई दुई हात जोरेर सम्मान देखाउने काम।');
  assert.equal(strip('२. निहुरेर वा शिर झुकाएर मान्यजनलाई अभिवादन गर्ने काम।', 2), 'निहुरेर वा शिर झुकाएर मान्यजनलाई अभिवादन गर्ने काम।');
  // Nested numbering strips both levels, then a bare number at the expected position.
  assert.equal(strip('२. १. कूपयन्त्र।', 1), 'कूपयन्त्र।');
  assert.equal(strip('१ अरघट्ठी; इनारबाट पानी झिक्ने यन्त्र।', 1), 'अरघट्ठी; इनारबाट पानी झिक्ने यन्त्र।');
  // Numbers that belong to the definition itself survive.
  assert.equal(strip('१८० डिग्रीको देशान्तर रेखा।', 1), '१८० डिग्रीको देशान्तर रेखा।');
  assert.equal(strip('६ वटा बिस; एक सय बिस।', 1), '६ वटा बिस; एक सय बिस।');
  assert.equal(strip('२. ७ मिटर अग्लो विशाल प्रस्तर स्तम्भ।', 2), '७ मिटर अग्लो विशाल प्रस्तर स्तम्भ।');
  // The nepali service exports the same single implementation.
  assert.equal(nepaliDict.stripLeadingSenseNumber('१. ढोग्ने काम।', 1), 'ढोग्ने काम।');
});

test('packed Nepali senses split into separate numbered senses', () => {
  const packed = '१ जिम्मेवारी; अभिभारा; शिरोपर; जिम्मा। २ प्रतिज्ञा; कबुल। ३ वाचा।';
  const pieces = nepaliDict.expandPackedNepaliSense(packed)
    .map((piece, index) => nepaliDict.stripLeadingSenseNumber(piece, index + 1));
  assert.deepEqual(pieces, ['जिम्मेवारी; अभिभारा; शिरोपर; जिम्मा।', 'प्रतिज्ञा; कबुल।', 'वाचा।']);
  // Ordinary senses with numbers in prose stay whole.
  assert.deepEqual(nepaliDict.expandPackedNepaliSense('२०५२/०५३ तिर तत्कालीन नेपाल सरकारले काम गर्यो।'), ['२०५२/०५३ तिर तत्कालीन नेपाल सरकारले काम गर्यो।']);
  assert.deepEqual(nepaliDict.expandPackedNepaliSense('१. कसैलाई दुई हात जोरेर सम्मान देखाउने काम।'), ['१. कसैलाई दुई हात जोरेर सम्मान देखाउने काम।']);
});

test('adjacent glyph fragments decode together and anonymous font evidence carries across pages', () => {
  const item = (str, x, width, fontName = 'anonymous', hasEOL = false) =>
    ({fontName, str, hasEOL, width, height: 10, transform:[10,0,0,10,x,20], dir:'ltr'});
  const page = {commonObjs:{has:()=>false}};
  const content = {styles:{}, items:[item('g',0,5), item(']',5,3), item('kfn',8,15,'anonymous',true), item('English',0,35,'english',true)]};
  const decoded = selection.decodePdfTextItems(page, content);
  assert.deepEqual(decoded.map(item => item.str), ['नेपाल','English']);
  assert.equal(decoded[0].width, 23);
  assert.equal(selection.decodePdfTextItems(page, {styles:{},items:[item('sljtfdf',0,35)]})[0].str, 'कवितामा');
  assert.equal(selection.decodePdfTextItems({commonObjs:{has:()=>false}}, {styles:{},items:[item('sljtfdf',0,35)]})[0].str, 'sljtfdf');
});

test('wheel modes normalize device deltas and ease predictably to the requested zoom', () => {
  assert.equal(zoom.wheelDeltaPixels(3, 1), 48);
  assert.equal(zoom.wheelDeltaPixels(1, 2, 600), 600);
  assert.ok(zoom.wheelZoomFactor(-120) > 1);
  assert.ok(Math.abs(zoom.wheelZoomFactor(-8)*zoom.wheelZoomFactor(8)-1)<1e-10);
  let value = 1;
  let frames=0;
  while(value!==2 && frames++<100) { const next = zoom.easePdfZoom(value, 2, 16.7); assert.ok(next>=value && next<=2); value=next; }
  assert.equal(value, 2);
  assert.equal(zoom.clampPdfZoom(12), 5);
});

test('GitHub releases exclude drafts, keep full Markdown, prefer live duplicate tags and retain older local history', () => {
  const remote = releases.parseGitHubReleases([
    {tag_name:'v0.8.0', name:'Latest', prerelease:true,published_at:'2026-12-01T00:00:00Z',body:'## Notes'},
    {tag_name:'v0.7.0', name:'Released',published_at:'2026-10-01T00:00:00Z',body:'- change'},
    {tag_name:'v0.9.0', draft:true}, {tag_name:'V0.7.0'}, null
  ]);
  assert.equal(remote.length,2);
  assert.equal(remote[0].status,'Pre-release');
  assert.equal(remote[0].markdown,'## Notes');
  assert.equal(remote[0].githubUrl,'https://github.com/Shubhamnpk/bitlibrary/releases/tag/v0.8.0');
  assert.deepEqual(releases.mergeReleaseHistory(remote,[{version:'v0.7.0',title:'Old'}, {version:'v0.6.0',title:'History'}]).map(note=>note.version), ['v0.8.0','v0.7.0','v0.6.0']);
  assert.throws(()=>releases.parseGitHubReleases({message:'Rate limited'}),/Invalid/);
});
