import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { resolve } from 'node:path';
let vite, helper;
before(async()=>{
  vite=await createServer({configFile:false,resolve:{alias:{'@':resolve('src')}},server:{middlewareMode:true,ws:false},appType:'custom'});
  helper=await vite.ssrLoadModule('/src/lib/research-results.ts');
});
after(async()=>{await vite?.close()});
const book=(id,source,year,formats)=>({id,source,year,title:'A paper',author:'Researcher',resourceLinks:formats.map(format=>({format,url:'https://example.com/file.'+format,relation:'download'}))});
const pdf=book('pdf','arXiv',2024,['pdf']);
const html=book('html','OpenAlex',2025,['html']);
const data=book('data','DataCite',2025,['package']);
const inputs=[pdf,html,data];
const selection={source:'all',format:'all',access:'all',year:'all',savedOnly:false,savedIds:new Set(['html'])};
const sources=['arXiv','OpenAlex','DataCite','Crossref'];
const formats=['pdf','html','package','xml','epub'];
const rows=()=>inputs.map(book=>({book,formats:helper.researchFormats(book),access:book.id==='data'?'download':'read'}));
test('facets list only available formats, sources and access, accounting for other active filters',()=>{
 const initial=helper.researchFacets(rows(),selection,sources,formats);
 assert.deepEqual(initial,{sources:['arXiv','OpenAlex','DataCite'],formats:['pdf','html','package'],access:['read','download'],years:[2025,2024]});
 const openalex=helper.researchFacets(rows(),{...selection,source:'OpenAlex'},sources,formats);
 assert.deepEqual(openalex.formats,['html']);
 assert.deepEqual(openalex.access,['read']);
 const saved=helper.researchFacets(rows(),{...selection,savedOnly:true},sources,formats);
 assert.deepEqual(saved.sources,['OpenAlex']);assert.deepEqual(saved.formats,['html']);
 const stale=helper.researchFacets(rows(),{...selection,source:'OpenAlex',format:'pdf'},sources,formats);
 assert.deepEqual(stale.formats,['html']);assert.deepEqual(stale.sources,['arXiv']);
 assert.equal(rows().filter(row=>helper.matchesResearchRow(row,{...selection,source:'OpenAlex',format:'pdf'})).length,0);
 assert.deepEqual(helper.researchFacets([],selection,sources,formats),{sources:[],formats:[],access:[],years:[]});
});
test('format availability validates links and avoids classifying a source-only HTML landing as reader format',()=>{
 assert.deepEqual(helper.researchFormats({resourceLinks:[{url:'https://example.com/source.html',format:'html',relation:'source'},{url:'javascript:alert(1)',format:'pdf'}],externalUrl:'https://example.com/source.html'}),[]);
 assert.deepEqual(helper.researchFormats({downloadUrl:'https://example.com/file.pdf'}),['pdf']);
});
test('detail citation prefers DOI, preserves bibliographic data and ignores unsafe sources',()=>{
 const record={...pdf,resourceLinks:[{relation:'doi',url:'javascript:alert(1)'},{relation:'doi',url:'https://doi.org/10.1234/example'}],sourceUrl:'https://example.com/original'};
 assert.equal(helper.researchSourceUrl(record),'https://doi.org/10.1234/example');
 assert.equal(helper.researchCitation(record),'Researcher (2024). A paper. https://doi.org/10.1234/example');
 assert.equal(helper.researchSourceUrl({...record,resourceLinks:[],sourceUrl:'https://user:pass@example.com'}),undefined);
 assert.equal(helper.isResearchBook(record),true);
 assert.equal(helper.isResearchBook({...record,id:'yobook-abc',source:'YoBook'}),false);
});
