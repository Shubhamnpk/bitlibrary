import assert from 'node:assert/strict';
import {createServer} from 'vite';
import puppeteer from 'puppeteer';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
    } else if(url.hostname==='yobook-api.vercel.app' && url.pathname.startsWith('/api/research/')){
      const id=url.pathname.split('/').at(-1);
      const index=Number(id.split('-').at(-1));
      void respond({data:fixtureBook(id.slice(0,id.lastIndexOf('-')),index)});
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
  assert.deepEqual(await page.$$eval('[aria-label="Research sources filter"] button',buttons=>buttons.map(b=>b.textContent.trim())),['All sources','YoBook Research']);
  assert.deepEqual(await page.$$eval('[aria-label="Research format filter"] button',buttons=>buttons.map(b=>b.textContent.trim())),['All formats','PDF']);
  const first='[data-research-paper="yobook-research-alpha-0"]';
  await page.waitForSelector('[data-research-view="cards"]');
  const cardPositions=await page.$$eval('[data-research-paper]',rows=>rows.slice(0,2).map(row=>({x:row.getBoundingClientRect().x,y:row.getBoundingClientRect().y})));
  assert.ok(cardPositions[1].x>cardPositions[0].x && Math.abs(cardPositions[1].y-cardPositions[0].y)<2,'Desktop cards share a row');
  await page.click(first+' [aria-label="Save bookmark"]');
  await page.waitForSelector(first+' [aria-label="Remove bookmark"]');
  const storedResources=await page.evaluate(async()=>{const {readLocalUserState}=await import('/src/lib/local-user.ts');return readLocalUserState().savedBooks.find(book=>book.id==='yobook-research-alpha-0')?.resourceLinks});
  assert.ok(storedResources?.some(link=>link.format==='pdf' && link.url==='https://example.com/paper.pdf'));
  assert.ok(storedResources?.some(link=>link.relation==='source'));
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Saved in results')).click());
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===1);
  assert.equal(await page.$eval(first, el=>el.textContent.includes('Read in BitLibrary')),true);
  assert.deepEqual(await page.$eval(first+' h3[title] button',el=>({whiteSpace:getComputedStyle(el).whiteSpace,ellipsis:getComputedStyle(el).textOverflow,label:el.getAttribute('aria-label'),title:el.title})),{whiteSpace:'nowrap',ellipsis:'ellipsis',label:'alpha paper 0',title:'alpha paper 0'});
  assert.equal(await page.$eval(first, el=>el.textContent.includes('Copy citation')),false);
  assert.equal(await page.$(first+' [aria-label^="Source for"]'),null);
  assert.equal(await page.$('[aria-label="Connected sources"]'),null);
  assert.equal(await page.$('a[href="/mylibrary"]'),null);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('button')].some(button=>button.textContent.includes('Copy shown references'))),false);
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('[aria-label="Research format filter"] button')].some(button=>button.textContent.trim()==='Web text')),false);  await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.includes('Saved in results')).click());
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===12);
  await page.evaluate(selector=>[...document.querySelector(selector).querySelectorAll('button')].find(button=>button.textContent.trim()==='Read in BitLibrary').click(),first);
  await page.waitForFunction(()=>window.read==='yobook-research-alpha-0');
  await page.select('[aria-label="Filter research year"]','2022');
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===1);
  await search('beta');
  await page.waitForFunction(()=>document.querySelector('[data-research-paper]')?.textContent.includes('beta paper'));
  assert.equal(await page.$eval('[aria-label="Filter research year"]',el=>el.value),'all');
  await page.waitForFunction(()=>document.querySelector('[role=status]')?.textContent.includes('8 sources checked'));
  assert.match(await page.$eval('[role=status]',el=>el.textContent),/1 unavailable/);
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.length),12);
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Show more ·')).click());
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===13);
  assert.equal(await page.$$eval('[data-research-paper]',rows=>rows.some(row=>row.textContent.includes('alpha paper')||row.textContent.includes('alpha delayed'))),false);
  await page.setViewport({width:1280,height:550});
  await page.evaluate(()=>window.scrollTo(0,650));
  await page.waitForFunction(()=>window.scrollY>500);
  const sidebar=await page.$eval('aside[aria-label="Research tools"]',el=>({top:el.getBoundingClientRect().top,position:getComputedStyle(el).position,inner:el.clientHeight,content:el.scrollHeight}));
  assert.equal(sidebar.position,'sticky');
  assert.ok(sidebar.top>=0 && sidebar.top<=100,'Sidebar stays visible when results scroll: '+JSON.stringify(sidebar));
  assert.ok(sidebar.content>=sidebar.inner,'Short viewport keeps sidebar content inside the scroll area');
  await page.$eval('aside[aria-label="Research tools"]',el=>{el.scrollTop=el.scrollHeight});
  if (sidebar.content>sidebar.inner) assert.ok(await page.$eval('aside[aria-label="Research tools"]',el=>el.scrollTop>0));
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.setViewport({width:1280,height:900});
  await page.evaluate(()=>[...document.querySelectorAll('button')].find(button=>button.textContent.trim()==='arXiv').click());
  await page.waitForFunction(()=>document.querySelectorAll('[data-research-paper]').length===1 && document.querySelector('[data-research-paper]').textContent.includes('beta delayed preprint'));
  await page.setViewport({width:390,height:844});
  await page.waitForSelector('[data-research-view="cards"]');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewport({width:320,height:700});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Filter research year"]').getBoundingClientRect().height>0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow at 320px with filters open');
  await page.setViewport({width:390,height:844});
  await page.screenshot({path:join(tmpdir(),'bitlibrary-research-mobile.png'),fullPage:true});
  await page.setViewport({width:1280,height:900});
  await page.screenshot({path:join(tmpdir(),'bitlibrary-research-desktop.png')});
  await page.goto(origin+'/sources',{waitUntil:'domcontentloaded'});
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
  await page.screenshot({path:join(tmpdir(),'bitlibrary-sources-mobile.png'),fullPage:true});
  await page.setViewport({width:1280,height:900});
  await page.screenshot({path:join(tmpdir(),'bitlibrary-sources-desktop.png')});
  await page.goto(origin+'/research?q=gamma&view=cards&year=2022',{waitUntil:'domcontentloaded'});
  await page.waitForSelector('[data-research-paper="yobook-research-gamma-0"]');
  await page.waitForSelector('[data-research-view="cards"]');
  assert.equal(await page.$eval('[aria-label="Filter research year"]',select=>select.value),'2022');
  await page.click('[data-research-paper="yobook-research-gamma-0"] h3 button');
  await page.waitForFunction(()=>location.pathname.includes('/book/yobook-research-gamma-0'));
  await page.waitForSelector('[aria-label="Research source and citation"]');
  assert.match(await page.$eval('[aria-label="Open original source"]',el=>el.href),/example.com\/gamma\/0/);
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.citation=text}}});[...document.querySelectorAll('[aria-label="Research source and citation"] button')].find(b=>b.textContent.includes('Copy citation')).click()});
  await page.waitForFunction(()=>window.citation?.includes('gamma paper 0') && window.citation.includes('A. Researcher'));
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw new Error('Unavailable')}}});document.querySelector('[aria-label="Research source and citation"] button').click()});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Research source and citation"] [role="status"]')?.textContent.includes('Clipboard unavailable'));
  await page.goBack();
  await page.waitForSelector('[data-research-paper="yobook-research-gamma-0"]');
  assert.equal(new URL(page.url()).searchParams.get('view'),'cards');
  assert.equal(new URL(page.url()).searchParams.get('year'),'2022');
  await page.waitForSelector('[data-research-view="cards"]');
  // Test actual saved-state reload, plus validation against untrusted stored links.
  const persistedLinks=await page.evaluate(async()=>{
    const {readLocalUserState,saveBook}=await import('/src/lib/local-user.ts');
    const original=readLocalUserState().savedBooks.find(book=>book.id==='yobook-research-alpha-0');
    saveBook({...original,id:'research-storage-fixture',resourceLinks:[
      {url:'https://doi.org/10.1234/example',format:'source',provider:'Crossref',relation:'doi',downloadable:false},
      {url:'https://example.com/supplement.xml',format:'xml',provider:'Archive',relation:'download',embeddable:true,downloadable:true},
      {url:'https://example.com/supplement.xml',format:'xml',provider:'Duplicate'},
      {url:'javascript:alert(1)',format:'pdf',provider:'Unsafe'},
      {url:'https://user:pass@example.com/file.pdf',format:'pdf',provider:'Unsafe'},
      {url:'https://example.com/file',format:'invalid',provider:'Unsafe'},
      ...Array.from({length:20},(_,i)=>({url:'https://example.com/attachment-'+i,format:'package',provider:'Source'}))
    ]});
    return {original:original?.resourceLinks,links:readLocalUserState().savedBooks.find(book=>book.id==='research-storage-fixture')?.resourceLinks};
  });
  assert.ok(persistedLinks.original?.some(link=>link.relation==='source'),'Academic resource links survive real app navigation/reload');
  assert.equal(persistedLinks.links?.length,16,'Stored resource list is bounded');
  assert.equal(persistedLinks.links[0].relation,'doi');
  assert.equal(persistedLinks.links[0].downloadable,false);
  assert.equal(persistedLinks.links[1].embeddable,true);
  assert.equal(persistedLinks.links.filter(link=>link.url.includes('supplement.xml')).length,1);
  assert.equal(persistedLinks.links.some(link=>link.provider==='Unsafe'),false);
  assert.deepEqual(errors,[]);
  console.log('Research and credits browser regression passed: progressive providers, cancellation, access, save, detail citation, simplified cards, dynamic filters, load more, sticky scrollable sidebar, 320px responsiveness, source directory, real route return and Drishti link.');
} finally {
  await browser?.close();
  await server.close();
}
