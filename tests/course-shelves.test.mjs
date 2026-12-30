import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {createServer} from 'vite';
import {resolve} from 'node:path';
let vite, lib, service;
before(async()=>{vite=await createServer({configFile:false,resolve:{alias:{'@':resolve('src')}}, optimizeDeps:{noDiscovery:true,include:[]},server:{middlewareMode:true,ws:false},appType:'custom'});lib=await vite.ssrLoadModule('/src/lib/courseShelves.ts');service=await vite.ssrLoadModule('/src/services/bookService.ts');});
after(async()=>vite?.close());
const b=(id,category,attrs={})=>({id,title:id,category,...attrs});
test('actual course source subject works without collection; dedupe grade rows and match only exact paper subject',()=>{
 const shelves=lib.buildCourseShelves([b('one','English'),b('one','english'),b('two','English'),b('three','Course Materials'),b('four','English',{questionPaperCount:1}),b('five','English literature'),b('six','Science',{collection_name:'Physics'})],[{value:'English',label:'English',count:2},{value:'English Literature',label:'English Literature',count:1},{value:'Mathematics',label:'Mathematics',count:1}],[b('supplement','English'),b('unrelated','Story')]);
 assert.equal(shelves.length,3); assert.equal(shelves[0].name,'English'); assert.equal(shelves[0].books.length,3);assert.equal(shelves[0].pastSubjects.length,1);
 assert.equal(lib.coursePaperPath(shelves[0].pastSubjects[0]),'/papers?subject=English&kind=past');
 assert.equal(shelves.find(x=>x.name==='Physics').pastSubjects.length,0);
});
test('fetch course source beyond initial page, preserve partial without caching and retry',async()=>{
 const old=globalThis.fetch;let fail=true; const calls=[];
 globalThis.fetch=async url=>{const page=Number(new URL(url).searchParams.get('page')); calls.push(page);if(fail&&page===2)return new Response('',{status:503});const count=page===1?200:1;return new Response(JSON.stringify({data:Array.from({length:count},(_,i)=>({id:'source-'+page+'-'+i,title:'English',subject:'English'})),meta:{page,limit:200,total:201,pages:2}}));};
 try {const first=await service.fetchYoBookCourseCollection();assert.equal(first.books.length,200);assert.equal(first.partial,true);fail=false;const complete=await service.fetchYoBookCourseCollection();assert.equal(complete.books.length,201);assert.equal(complete.partial,false);assert.deepEqual(calls,[1,2,1,2]);}
 finally{globalThis.fetch=old;}
});
test('textbooks come first, teacher guides stay secondary; a learner reference guide stays with books',()=>{
 const shelf={name:'English',pastSubjects:[],books:[
  b('guide','English',{title:"Teacher's Guide: My English Book Grade 2",grade:2}),
  b('reference','English',{title:'A Reference Guide to English Idioms'}),
  b('np-guide','English',{title:'शिक्षक निर्देशिका: अंग्रेजी'}),
  b('textbook2','English',{title:'English Grade 2',grade:2,subjects:['Textbook']}),
  b('textbook1','English',{title:'English Grade 1',grade:1,subjects:['Textbook']}),
  b('old-guide','English',{title:'Class 3 resource',keywords:['Teachers Guides (Old)']})
 ]};
 const sections=lib.courseResourceSections(shelf);
 assert.deepEqual(sections.books.map(x=>x.id),['textbook1','textbook2','reference']);
 assert.deepEqual(sections.guides.map(x=>x.id),['guide','np-guide','old-guide']);
 assert.equal(shelf.books.length,sections.books.length+sections.guides.length);
 assert.equal(shelf.books[0].id,'guide','do not mutate shelf data');
});
test('grade filters use recorded grades, preserve multi-grade books and keep paper counts separate',()=>{
 const shelf=lib.buildCourseShelves([
  b('primary','English',{grade:5}),b('grade8','English',{grade:8}),b('grade9','English',{grade:9}),
  b('upper','English',{grade:11}),b('other','English',{title:'Book with no recorded grade',level:7}),
  b('guide','English',{title:"Teacher's Guide",grade:12}),b('multigrade','English'),
  b('invalid','English',{grade:13})
 ],[{value:'English',label:'English',count:2}],[b('multigrade','English',{grade:8}),b('multigrade','English',{grade:9})])[0];
 assert.equal(shelf.books.length,8);
 assert.equal(lib.courseGradeCounts(shelf).find(x=>x.value==='basic').count,3);
 assert.equal(lib.courseGradeCounts(shelf).find(x=>x.value==='secondary').count,4);
 assert.equal(lib.courseGradeCounts(shelf).find(x=>x.value==='upper-secondary').count,2);
 assert.equal(lib.courseGradeCounts(shelf).find(x=>x.value==='unrecorded').count,2);
 assert.deepEqual(lib.courseResourceSections(shelf,'grade-9').books.map(x=>x.id).sort(),['grade9','multigrade']);
 assert.deepEqual(lib.courseResourceSections(shelf,'grade-12').guides.map(x=>x.id),['guide']);
 assert.deepEqual(lib.courseResourceSections(shelf,'unrecorded').books.map(x=>x.id).sort(),['invalid','other']);
 assert.equal(shelf.pastSubjects[0].count,2);
});
