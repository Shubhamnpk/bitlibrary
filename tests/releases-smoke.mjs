import assert from 'node:assert/strict';
import { createServer } from 'vite';
import puppeteer from 'puppeteer';

const server = await createServer({server:{host:'127.0.0.1',port:0}});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  browser = await puppeteer.launch({headless:true, executablePath:process.env.PUPPETEER_EXECUTABLE_PATH || undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
  let offline = false;
  let releasesRequested = 0;
  const errors = [];
  const setup = async page => {
    page.on('pageerror', err => errors.push(err.message));
    await page.setViewport({width:1200,height:800});
    await page.setRequestInterception(true);
    page.on('request', request => {
      const url = new URL(request.url());
      if (url.hostname === 'api.github.com' && url.pathname === '/repos/Shubhamnpk/bitlibrary/releases') {
        releasesRequested++;
        const unavailable = offline;
        setTimeout(() => void request.respond({
          status:unavailable ? 403 : 200, contentType:'application/json',
          headers:{'Access-Control-Allow-Origin':'*'},
          body:JSON.stringify(unavailable ? {message:'Rate limited'} : [
            {tag_name:'v0.7.0',name:'New GitHub version',prerelease:true,published_at:'2026-12-12T00:00:00Z',body:'## Release details\n\n**Improved selection**\n\n<script>window.badReleaseScript = true;</script>'},
            {tag_name:'v0.6.0',name:'GitHub replaces local title',published_at:'2026-10-12T00:00:00Z',body:'- Fixed issue'},
            {tag_name:'v0.8.0',name:'Unpublished version',draft:true}
          ])
        }).catch(()=>{}), 700);
      } else if(url.origin === origin || url.protocol === 'data:') void request.continue().catch(()=>{});
      else void request.abort().catch(()=>{});
    });
    await page.goto(origin+'/tests/releases-fixture.html',{waitUntil:'domcontentloaded'});
    await page.waitForSelector('#release-v0-1-0');
  };
  const page = await browser.newPage();
  await setup(page);
  assert.equal(await page.$('#release-v0-7-0'), null, 'Local release list renders without awaiting network');
  await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('Synced from GitHub'));
  assert.equal(await page.$eval('#release-v0-7-0 h2',h=>h.textContent),'Release details');
  assert.equal(await page.$eval('#release-v0-7-0 strong',h=>h.textContent),'Improved selection');
  assert.equal(await page.$eval('#release-v0-6-0 h3',h=>h.textContent),'GitHub replaces local title');
  assert.equal((await page.$$('#release-v0-6-0')).length,1);
  assert.equal(await page.$('#release-v0-8-0'),null);
  assert.equal(await page.evaluate(()=>window.badReleaseScript),undefined);
  offline = true;
  await page.click('[aria-label="Refresh releases"]');
  await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('showing cached releases'));
  assert.ok(await page.$('#release-v0-7-0'));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('showing cached releases'));
  assert.ok(await page.$('#release-v0-7-0'));
  const fresh = await browser.createBrowserContext();
  const freshPage = await fresh.newPage();
  await setup(freshPage);
  await freshPage.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('showing local release history'));
  assert.ok(await freshPage.$('#release-v0-6-0'));
  assert.equal(await freshPage.$('#release-v0-7-0'),null);
  assert.equal(releasesRequested,4);
  assert.deepEqual(errors,[]);
  console.log('Release browser regression passed: immediate local history, live GitHub Markdown, deduplication, safe HTML, cached offline reload and fresh offline fallback.');
} finally {
  await browser?.close();
  await server.close();
}
