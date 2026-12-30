import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { resolve } from 'node:path';
let vite, service;
before(async () => {
  vite = await createServer({configFile:false,resolve:{alias:{'@':resolve('src')}},optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false},appType:'custom'});
  service = await vite.ssrLoadModule('/src/services/paperService.ts');
});
after(async()=>vite?.close());
const entry = {id:'p1',title:'Pharmacy past paper',groupId:'legacy-group',groupDetailUrl:'/api/books/modern-group',kind:'past',authority:'Nepal Pharmacy Council',subject:'Pharmacy',year:'2082',yearCalendar:'BS',yearKey:'BS:2082',readUrl:'https://example.org/download?id=7',sourceUrl:'https://example.org/archive',format:'PDF'};
const response = (data=[entry]) => ({success:true,data,facets:{authority:[{value:'Nepal Pharmacy Council',label:'Nepal Pharmacy Council',count:1}],subject:[],year:[],kind:[]},meta:{total:data.length,catalogTotal:1174,page:1,limit:24,pages:Math.ceil(data.length/24)}});
test('Combined API query and URL state preserve exact labels, calendar and page',()=>{
  const query=service.parsePaperQuery(new URLSearchParams('q=pharmacy+%E0%A4%A8%E0%A5%87%E0%A4%AA%E0%A4%BE%E0%A4%B2&authority=Nepal+Pharmacy+Council&subject=Pharmacy&year=BS%3A2082&kind=past&page=3'));
  const url=new URL(service.papersApiUrl(query));
  assert.equal(url.pathname,'/api/papers');
  assert.equal(url.searchParams.get('year'),'BS:2082');
  assert.equal(url.searchParams.get('authority'),'Nepal Pharmacy Council');
  assert.equal(url.searchParams.get('limit'),'24');
  assert.equal(url.searchParams.get('page'),'3');
  assert.deepEqual(service.parsePaperQuery(service.paperQueryParams(query)),query);
  for(const page of ['-1','0','1.5','Infinity','9007199254740992']) assert.equal(service.parsePaperQuery(new URLSearchParams({page})).page,1);
});
test('Explicit filename-less PDF and original source use the existing reader and canonical group',()=>{
  const row=service.parsePaperResponse(response(),1).data[0];
  const book=service.paperReaderBook(row);
  assert.equal(book.externalUrl,entry.readUrl);
  assert.equal(book.resourceLinks[0].format,'pdf');
  assert.equal(book.resourceLinks[1].relation,'source');
  assert.match(book.id,/-question-paper-p1$/);
  assert.equal(service.paperCollectionPath(row),'/book/yobook-modern-group');
});
test('Source-only and image records never masquerade as PDFs; unsafe schemes rejected',()=>{
  const rows=service.parsePaperResponse(response([{...entry,readUrl:null,kind:'unverified'},{...entry,id:'p2',readUrl:'https://example.org/image.png',format:'File'},{...entry,id:'p3',readUrl:'javascript:alert(1)',sourceUrl:'https://user:pass@example.org'}]),1).data;
  assert.equal(rows[0].format,'Source page');
  assert.equal(rows[0].kind,'unknown');
  assert.equal(rows[1].format,'File');
  assert.equal(rows[2].format,null);
  assert.ok(rows.every(row=>service.paperReaderBook(row)===null));
});
test('Malformed or repeated IDs, partial results, and inconsistent page metadata are rejected',()=>{
  assert.throws(()=>service.parsePaperResponse({...response(),meta:{total:30,catalogTotal:1174,page:1,limit:24,pages:2}},1),/pagination/);
  assert.throws(()=>service.parsePaperResponse(response([entry,entry]),1),/Duplicate/);
  assert.throws(()=>service.parsePaperResponse(response(),2),/pagination/);
  assert.throws(()=>service.parsePaperResponse({...response(),facets:{}},1),/facets/);
});
test('Request forwards abort signal and distinguishes errors from empty catalog',async()=>{
  const old=globalThis.fetch;
  const control=new AbortController();
  try {
    globalThis.fetch=async(url,opts)=>{assert.equal(new URL(url).searchParams.get('kind'),'model');assert.equal(opts.signal,control.signal);return new Response(JSON.stringify(response([])))};
    assert.equal((await service.fetchPapers(service.parsePaperQuery(new URLSearchParams({kind:'model'})),control.signal)).meta.total,0);
    globalThis.fetch=async()=>new Response('',{status:503});
    await assert.rejects(service.fetchPapers(service.parsePaperQuery(new URLSearchParams({kind:'model'})),control.signal),/503/);
  } finally {globalThis.fetch=old}
});

test('Cover previews are paper-specific, respect link-only rights and distinguish examiner from archive',()=>{
  const rows=service.parsePaperResponse(response([
    {...entry,coverUrl:'https://example.org/covers/actual.png',groupCoverUrl:'https://example.org/covers/parent.png',publisher:'Archive publisher'},
    {...entry,id:'p2',coverUrl:null,groupCoverUrl:'https://example.org/covers/parent.png',format:'File',readUrl:'https://example.org/scan.jpg'},
    {...entry,id:'p3',coverUrl:'https://example.org/covers/actual.png',rightsNote:'Page link only; no verified redistribution permission'},
    {...entry,id:'p4',authority:null,publisher:'Archive publisher',groupCoverUrl:'https://example.org/covers/parent.png'},
  ]),1).data;
  assert.deepEqual(service.paperImagePreview(rows[0]),{url:'https://example.org/covers/actual.png',label:'Original cover'});
  assert.deepEqual(service.paperImagePreview(rows[1]),{url:'https://example.org/scan.jpg',label:'Original scan'});
  assert.equal(service.paperImagePreview(rows[2]),null);
  assert.equal(service.paperImagePreview(rows[3]),null);
  assert.equal(service.paperReaderBook(rows[0]).author,'Nepal Pharmacy Council');
  assert.equal(service.paperReaderBook(rows[3]).author,'Exam authority not recorded');
});

test('Collection links preserve exact category, omit client browse state and older responses remain compatible',async()=>{
  const query=service.parsePaperQuery(new URLSearchParams('collection=Health+Loksewa&year=BS%3A2082&browse=all&page=2'));
  assert.equal(query.collection,'Health Loksewa');
  const url=new URL(service.papersApiUrl(query));
  assert.equal(url.searchParams.get('collection'),'Health Loksewa');
  assert.equal(url.searchParams.get('browse'),null);
  assert.deepEqual(service.parsePaperQuery(service.paperQueryParams(query)),query);
  assert.deepEqual(service.parsePaperResponse(response(),1).facets.collection,[]);
  const old=globalThis.fetch;
  const selection=service.parsePaperQuery(new URLSearchParams({collection:'Health Loksewa'}));
  try {
    globalThis.fetch=async()=>new Response(JSON.stringify(response()));
    await assert.rejects(service.fetchPapers(selection,new AbortController().signal),/temporarily unavailable/);
    const good=response([{...entry,groupCollection:'Health Loksewa'}]);
    good.facets.collection=[{value:'Health Loksewa',label:'Health Loksewa',count:1}];
    globalThis.fetch=async()=>new Response(JSON.stringify(good));
    assert.equal((await service.fetchPapers(selection,new AbortController().signal)).data[0].groupCollection,'Health Loksewa');
    good.data[0].groupCollection='Other collection';
    await assert.rejects(service.fetchPapers(selection,new AbortController().signal),/unrelated/);
  } finally {globalThis.fetch=old}
});

test('Latest global order and contextual facet counts are requested and retained when supported',()=>{
  const query=service.parsePaperQuery(new URLSearchParams({collection:'Lok Sewa Preparation'}));
  const url=new URL(service.papersApiUrl(query));
  assert.equal(url.searchParams.get('sort'),'latest');
  assert.equal(url.searchParams.get('facetScope'),'filtered');
  const sample=response([{...entry,groupCollection:'Lok Sewa Preparation',availabilityNote:'Archived PDF returned HTTP 404'}]);
  sample.meta.sort='latest'; sample.meta.facetScope='filtered';
  const parsed=service.parsePaperResponse(sample,1);
  assert.equal(parsed.meta.sort,'latest');
  assert.equal(parsed.meta.facetScope,'filtered');
  assert.equal(parsed.data[0].availabilityNote,'Archived PDF returned HTTP 404');
  assert.equal(service.parsePaperResponse(response(),1).meta.facetScope,undefined);
});

test('Sorting persists in URL, default newest, invalid values guarded',()=>{
  for(const sort of ['latest','oldest','title']){
    const query=service.parsePaperQuery(new URLSearchParams({sort,collection:'Health Loksewa'}));
    assert.equal(query.sort,sort);
    assert.equal(new URL(service.papersApiUrl(query)).searchParams.get('sort'),sort);
    assert.deepEqual(service.parsePaperQuery(service.paperQueryParams(query)),query);
    const sample=response(); sample.meta.sort=sort;
    assert.equal(service.parsePaperResponse(sample,1).meta.sort,sort);
  }
  assert.equal(service.parsePaperQuery(new URLSearchParams({sort:'invalid'})).sort,'latest');
});
