import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const pdf = await PDFDocument.create();
const font = await pdf.embedFont(StandardFonts.Helvetica);
for (let n = 1; n <= 12; n++) {
  const page = pdf.addPage([400,560]);
  page.drawText('Reader seek fixture — page ' + n, { x:30, y:480, font, size:21 });
}
const bytes = Buffer.from(await pdf.save());
const server = await createServer({
  server:{host:'127.0.0.1',port:0},
  plugins:[{name:'slider-fixture', configureServer(vite){
    vite.middlewares.use('/pdf-regression', (req,res)=>{
      res.setHeader('Content-Type','application/pdf');
      res.setHeader('Content-Length',bytes.length);
      res.end(bytes);
    });
  }}]
});
let browser;
try {
  await server.listen();
  const {port}=server.httpServer.address();
  browser=await puppeteer.launch({headless:true, executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage();
  await page.setViewport({width:1200,height:800,deviceScaleFactor:1,isMobile:true,hasTouch:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port+'/tests/pdf-reader-fixture.html');
  const sel='[aria-label="Navigate PDF page"]';
  await page.waitForFunction(()=>window.pdfSnapshot?.pageCount===12 && document.querySelector('.bit-turn-book .page-wrapper'), {timeout:20000});
  await page.waitForFunction(()=>document.querySelector('.bit-pdf-page canvas')?.width>0);
  const target = async n => {
    const bounds=await (await page.$(sel)).boundingBox();
    const inset=10;
    const x=bounds.x+inset+(bounds.width-2*inset)*(n-1)/11;
    await page.mouse.move(x,bounds.y+bounds.height/2);
    await page.mouse.down();
    await page.waitForFunction((sel,n)=>Number(document.querySelector(sel).value)===n,{},sel,n);
    // Observe the actual native pointer release before the flip completes.
    await page.mouse.up();
  };
  const value = ()=>page.$eval(sel, el=>Number(el.value));
  const snapshot = ()=>page.evaluate(()=>window.pdfSnapshot?.currentPage);
  await target(9);
  const immediate=await value();
  if (process.env.SEEK_SCREENSHOT) await page.screenshot({path:process.env.SEEK_SCREENSHOT});
  assert.equal(immediate,9,'Slider must not snap back to page 1 after pointer release');
  const during=[];
  for(let i=0;i<7;i++){during.push(await value()); await new Promise(r=>setTimeout(r,50));}
  assert.ok(during.every(n=>n===9), 'Pending turn lost target: '+during.join(','));
  await page.waitForFunction(()=>window.pdfSnapshot?.currentPage===9, {timeout:5000});
  assert.equal(await value(),9);
  // Keyboard steps use the same pending target; fast seeks must not restore
  // a stale earlier slider position.
  await page.focus(sel);
  await page.keyboard.press('Home');
  assert.equal(await value(),1);
  await page.keyboard.press('End');
  assert.equal(await value(),12);
  await page.waitForFunction(()=>window.pdfSnapshot?.currentPage===12, {timeout:7000});
  assert.equal(await value(),12);
  // A new document must reset slider state even while the old turn runs.
  await target(3);
  await page.evaluate(()=>window.switchPdf('two'));
  await page.waitForFunction(()=>window.pdfSnapshot?.currentPage===1 && Number(document.querySelector('[aria-label="Navigate PDF page"]')?.value)===1, {timeout:20000});
  // Mobile/single page uses immediate navigation and can still seek normally.
  await page.setViewport({width:390,height:844,deviceScaleFactor:1,isMobile:true,hasTouch:true});
  await page.waitForFunction(()=>!document.querySelector('.bit-turn-book'));
  await target(9);
  await page.waitForFunction(()=>window.pdfSnapshot?.currentPage===9, {timeout:5000});
  assert.equal(await value(),9);
  assert.deepEqual(errors,[]);
  console.log('PDF slider regression passed: desktop release stable, rapid keyboard seeks, document switch, mobile single-page seek.');
} finally { await browser?.close(); await server.close(); }
