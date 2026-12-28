import assert from 'node:assert/strict';
import {createServer} from 'vite';
import puppeteer from 'puppeteer';
const server = await createServer({server:{host:'127.0.0.1',port:0}});
let browser;
try {
  await server.listen();
  const origin = 'http://127.0.0.1:'+server.httpServer.address().port;
  browser = await puppeteer.launch({headless:true,executablePath:process.env.PUPPETEER_EXECUTABLE_PATH || undefined,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page = await browser.newPage();
  await page.setViewport({width:1280,height:900});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let slowDone = false;
  const fixtureBook = (query,i) => ({id:query+'-'+i,title:query+' paper '+i,author:'A. Researcher, B. Writer',publishedYear:i===0?'2022':'2025',category:'Education',description:'A structured abstract. '.repeat(18),readUrl:'https://example.com/paper.pdf',downloadUrl:'https://example.com/paper.pdf',sourceUrl:'https://example.com/'+query+'/'+i});
  await page.setRequestInterception(true);
  page.on('request',req=>{
    const url = new URL(req.url());
    const respond = (body,status=200,contentType='application/json')=>req.respond({status,contentType,headers:{'Access-Control-Allow-Origin':'*'},body:typeof body==='string'?body:JSON.stringify(body)}).catch(()=>{});
    if(url.hostname==='yobook-api.vercel.app' && url.pathname==='/api/research'){
      const q=url.searchParams.get('q');
      setTimeout(()=>void respond({data:Array.from({length:12},(_,i)=>fixtureBook(q,i))}),100);
    } else if(url.origin===origin && url.pathname==='/api/research-proxy'){
      const provider=url.searchParams.get('provider');
      if(provider==='arxiv'){
        const q=url.searchParams.get('search_query')?.replace(/^all:/,'') || '';
        setTimeout(()=>{
          slowDone=true;
          void respond(`<feed xmlns="http://www.w3.org/2005/Atom"><entry><id>https://arxiv.org/abs/1234.00001</id><title>${q} delayed preprint</title><summary>Abstract from the slow source.</summary><published>2024-01-01T00:00:00Z</published><author><name>Jane Author</name></author><link href="https://arxiv.org/pdf/1234.00001" title="pdf" rel="related" type="application/pdf"/></entry></feed>`,200,'application/xml');
        },3500);
      } else if(provider==='europepmc') void respond({message:'rate limited'},429);
      else if(provider==='pmc-search') void respond({esearchresult:{idlist:[]}});
      else if(provider==='openalex') void respond({results:[]});
      else if(provider==='crossref') void respond({message:{items:[]}});
      else void respond({data:[]});
    } else if(url.origin===origin || url.protocol==='data:') void req.continue().catch(()=>{});
    else void req.abort().catch(()=>{});
  });
  await page.goto(origin+'/tests/research-fixture.html',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('[aria-label="Search research"]');
  async function search(query){
    const selector='[aria-label="Search research"]';
    await page.click(selector); await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
    await page.type(selector,query); await page.keyboard.press('Enter');
  }
  await search('alpha');
  await page.waitForFunction(()=>document.querySelector('[data-research-paper]')?.textContent.includes('alpha paper'));
  assert.equal(slowDone,false,'Fast provider should render before slow arXiv');
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.length),12);
  assert.match(await page.$eval('[role=status]',el=>el.textContent),/Checking sources/);
  const first='[data-research-paper="yobook-research-alpha-0"]';
  await page.click(first+' [aria-label="Save to My Library"]');
  await page.waitForSelector(first+' [aria-label="Remove from My Library"]');
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.citation=text}}})});
  await page.evaluate(selector=>[...document.querySelector(selector).querySelectorAll('button')].find(button=>button.textContent.includes('Copy citation')).click(),first);
  await page.waitForFunction(()=>window.citation?.includes('A. Researcher') && window.citation.includes('alpha paper 0'));
  await page.evaluate(selector=>[...document.querySelector(selector).querySelectorAll('button')].find(button=>button.textContent.trim()==='Read').click(),first);
  await page.waitForFunction(()=>window.read==='yobook-research-alpha-0');
  await page.select('[aria-label="Filter research year"]','2022');
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.length),1);
  await search('beta');
  await page.waitForFunction(()=>document.querySelector('[data-research-paper]')?.textContent.includes('beta paper'));
  assert.equal(await page.$eval('[aria-label="Filter research year"]',el=>el.value),'all');
  await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('8 sources checked'));
  assert.match(await page.$eval('[role=status]',el=>el.textContent),/1 unavailable/);
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.length),12);
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Show more ·')).click());
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===13);
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.some(row=>row.textContent.includes('alpha paper')||row.textContent.includes('alpha delayed'))),false);
  await page.select('[aria-label="Filter research source"]','arXiv');
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===1 && document.querySelector('[data-research-paper]').textContent.includes('beta delayed preprint'));
  await page.setViewport({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'/tmp/bitlibrary-research-mobile.png',fullPage:true});
  await page.setViewport({width:1280,height:900});
  await page.screenshot({path:'/tmp/bitlibrary-research-desktop.png'});
  await page.click('a[href="/sources"]');
  await page.waitForSelector('[aria-label="Search sources and credits"]');
  assert.ok(await page.$$eval('[data-source-credit]',cards=>cards.length>=30));
  await page.type('[aria-label="Search sources and credits"]','nepalibhasha');
  await page.waitForFunction(()=>document.querySelectorAll('[data-source-credit]').length===1);
  assert.equal(await page.$eval('[data-source-credit]',el=>el.dataset.sourceCredit),'nepalibhasha / nepali-fonts');
  await page.click('[aria-label="Clear source search"]');
  await page.evaluate(()=>[...document.querySelectorAll('nav[aria-label="Source categories"] button')].find(b=>b.textContent.startsWith('Research')).click());
  await page.waitForFunction(()=>document.querySelector('[data-source-credit]')?.dataset.sourceCredit==='arXiv API');
  assert.equal(await page.$$eval('[data-source-credit]',cards=>cards.length),10);
  assert.ok(await page.$('a[href="https://drishti.bitnepal.net/sources"]'));
  await page.setViewport({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:'/tmp/bitlibrary-sources-mobile.png',fullPage:true});
  await page.setViewport({width:1280,height:900});
  await page.screenshot({path:'/tmp/bitlibrary-sources-desktop.png'});
  assert.deepEqual(errors,[]);
  console.log('Research and credits browser regression passed: progressive providers, cancellation, access, save, citation, filters, load more, source directory, responsive layouts and Drishti link.');
} finally {
  await browser?.close();
  await server.close();
}
