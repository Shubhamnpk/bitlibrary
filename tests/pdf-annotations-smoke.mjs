import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
const sheet = pdf.addPage([400, 560]);
sheet.drawText('Annotation test words', { x: 30, y: 500, font, size: 20 });
const bytes = Buffer.from(await pdf.save());
const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'annotation-test', configureServer(vite) {
    vite.middlewares.use('/pdf-regression', (_req, res) => {
      res.setHeader('Content-Type', 'application/pdf');
      res.end(bytes);
    });
  }}],
});
let browser;
try {
  await server.listen();
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1200, height: 800, deviceScaleFactor: 1 });
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/tests/pdf-reader-fixture.html');
  await page.waitForSelector('.bit-pdf-text-layer span', { visible: true });
  const open = '[aria-label="Open PDF annotation tools"]';
  const close = '[aria-label="Close PDF annotation tools"]';
  const choose = name => page.click('[aria-label="' + name + ' PDF annotation tool"]');
  const at = (x, y) => page.evaluate(({x,y}) => {
    const layer = [...document.querySelectorAll('[data-pdf-annotation-layer]')].find(el => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && r.right > 0 && r.left < innerWidth;
    });
    const r = layer.getBoundingClientRect();
    return { x: r.left + r.width*x, y: r.top + r.height*y };
  }, {x,y});
  const clickAt = async (x,y) => {
    const p = await at(x,y);
    await page.mouse.click(p.x,p.y);
  };
  const drag = async (x,y,x2,y2) => {
    const a = await at(x,y), b = await at(x2,y2);
    await page.mouse.move(a.x,a.y);
    await page.mouse.down();
    await page.mouse.move(b.x,b.y,{steps:12});
    await page.mouse.up();
  };
  const ink = '[aria-label="Select ink annotation"]';
  const note = '[aria-label="PDF text annotation"]';
  await page.click(open);
  await page.evaluate(() => {
    const span = [...document.querySelectorAll('.bit-pdf-text-layer span')].find(s => s.textContent.includes('Annotation test words'));
    const range = document.createRange();
    range.selectNodeContents(span);
    const sel = getSelection();
    sel.removeAllRanges(); sel.addRange(range);
    span.dispatchEvent(new PointerEvent('pointerup', {bubbles:true, pointerType:'touch', isPrimary:true, button:0}));
  });
  await page.waitForFunction(() => window.pdfSnapshot.highlightCount === 1);
  console.log('Text highlight saved');
  await page.click('[aria-label="Zoom in"]');
  await page.waitForFunction(() => parseInt(document.querySelector('[aria-label="Reset zoom to 100%"]').textContent)>100);
  await choose('Pen');
  await drag(.25,.32,.55,.40);
  await page.waitForSelector(ink);
  await choose('Text');
  await clickAt(.25,.53);
  await page.waitForSelector(note);
  await page.waitForFunction(s => document.activeElement?.matches(s), {}, note);
  await page.keyboard.type('A real note');
  assert.equal(await page.$eval(note,el=>el.value),'A real note');
  await choose('Erase');
  await clickAt(.40,.36);
  await page.waitForFunction(s=>!document.querySelector(s),{},ink);
  assert.equal(await page.$eval(note,el=>el.value),'A real note');
  await clickAt(.30,.55);
  await page.waitForFunction(s=>!document.querySelector(s),{},note);
  assert.equal(await page.evaluate(()=>window.pdfSnapshot.highlightCount),1);
  const highlight = await page.evaluate(()=>window.pdfSnapshot.textHighlights[0].rects[0]);
  await clickAt((highlight.x+highlight.width/2)/100,(highlight.y+highlight.height/2)/100);
  await page.waitForFunction(()=>window.pdfSnapshot.highlightCount===0);
  await page.click(close);
  await page.waitForSelector(open);
  assert.equal(await page.$('[aria-label="Erase PDF annotation tool"]'),null);
  console.log('Zoomed desktop: draw, type, erase ink/note/highlight and close tools passed');

  await page.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
  await page.click('[aria-label="Reset zoom to 100%"]');
  await page.waitForFunction(()=>!document.querySelector('.bit-turn-book'));
  await page.click(open);
  await choose('Pen');
  const a=await at(.2,.3), b=await at(.5,.4);
  const cdp=await page.createCDPSession();
  const dispatch=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts});
  await dispatch('touchStart',[{x:a.x,y:a.y}]);
  for(let i=1;i<=10;i++) await dispatch('touchMove',[{x:a.x+(b.x-a.x)*i/10,y:a.y+(b.y-a.y)*i/10}]);
  await dispatch('touchEnd',[]);
  await page.waitForSelector(ink);
  await choose('Erase');
  const p=await at(.2,.4), end=await at(.5,.3);
  await dispatch('touchStart',[p]);
  for(let i=1;i<=12;i++) await dispatch('touchMove',[{x:p.x+(end.x-p.x)*i/12,y:p.y+(end.y-p.y)*i/12}]);
  await dispatch('touchEnd',[]);
  await page.waitForFunction(s=>!document.querySelector(s),{},ink);
  await page.click(close);
  await page.waitForSelector(open);
  assert.deepEqual(errors,[]);
  console.log('Mobile touch: draw, drag erase, close tools passed');
} finally {
  await browser?.close();
  await server.close();
}
