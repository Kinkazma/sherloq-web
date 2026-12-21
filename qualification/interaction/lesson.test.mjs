import test from 'node:test';
import assert from 'node:assert/strict';
import {secondLesson,verifySecondLesson} from './lesson.mjs';

const edited='4b717b1433db5a52e00f9f7d1b75dd642c7964a5d9273f185f8c86a4bca08dff';
const media='/wp-content/plugins/sherloq-browser/assets/tutorial-ela-media/';
const guides={
 '3':[['witness',3400,1490,970,770]],
 '4':[['outline',210,850,720,660]],
 '5':[['witness',522,2504,129,83],['outline',697,2465,128,84]]
};
async function simulate(fault='',recordOnly=false){
 const location={origin:fault==='remote'?'https://example.invalid':'http://127.0.0.1:12345',pathname:'/lab/'};
 const state={language:'fr',active:null,documents:new Map()};
 const buttons=[{textContent:'1'},{textContent:'2'}];
 const stages=['1','2','3.1','3.2','4.1','4.2','5.1','5.2'];
 const geometry={viewportWidth:1200,viewportHeight:850,width:4988,height:3325,scale:.2,x:15,y:12};
 let i=0,held=false,stored=false,clicked,signal,disposed=false,requests=[],busy=fault==='long'?3:0;
 const emit=(target,isTrusted)=>clicked({composedPath:()=>[target],isTrusted});
 const show={getClientRects:()=>[{}]};
 const run={},next={...show,get disabled(){return held},
  getAttribute:()=>fault==='retry'?'Réessayer':i===7?'Terminer':'Continuer'};
 const sample={...show,currentSrc:location.origin+media+'lion-original.jpg',naturalWidth:4988,naturalHeight:3325,
  complete:true,get hidden(){return !stages[i].endsWith('.2')},
  style:{left:'15px',top:'12px',width:'997.6px',height:fault==='offset'?'664px':'665px'}};
 const overlay={getAttribute:()=> 'visible',querySelectorAll(){
  return (guides[stages[i][0]]??[]).map(([kind,x,y,w,h])=>({
   getAttribute:k=>String(({x:15+x/5,y:12+y/5,width:w/5,height:h/5})[k]),
   classList:{contains:c=>c==='ela-course-'+kind}
  }));
 }};
 const shadowRoot={getElementById:()=>run,querySelector:s=>({
  '.ela-course-status':{hidden:true},'.ela-course-next':next,'.ela-course-overlay':overlay,
  '.ela-course-sample':sample,'.ela-course-progress':{textContent:stages[i]+' / 5'}
 })[s]};
 const record={kind:'tutorial',lessonKey:'ela-2',panel:{shadowRoot},element:{isConnected:true},course:{},
  controller:{
   input:()=>({source:geometry,file:{size:13269205},hash:fault==='corrupt'?'bad':edited}),
   tutorial:{result:()=>i>0||fault==='prior',geometry:()=>geometry},
   settings:()=>({current:{quality:95,scale:50,contrast:77,linear:true,equalization:{method:'histogram'}}}),
   snapshot:()=>({hasReport:true,busy:busy-- > 0})
  }};
 const globals={
  location,labWorkspace:{state},localStorage:{getItem:key=>key==='sherloq.tutorial.progress'&&stored?'{"ela-2":true}':null},
  document:{querySelectorAll:()=>buttons,addEventListener:(name,fn,opt)=>{clicked=fn;signal=opt.signal}},
  getComputedStyle:node=>({visibility:node===sample&&held?'hidden':'visible'}),
  fetch:async(url,options)=>{
   requests.push({url,options});
   if(fault==='digest'&&options.integrity)throw Error('private data');
   return {ok:true,status:fault==='missing'?404:200,
    headers:{get:()=>url.endsWith('edited.jpg')?'13269205':'6381504'}};
  }
 };
 const page={
  async evaluateHandle(fn,args){
   const context=await fn(args);
   return {async evaluate(cb,param){return structuredClone(cb(context,param))},async dispose(){disposed=true}};
  },
  locator(selector){return {
   first(){return this},nth(n){assert.equal(n,1);return this},
   async click(options){
    if(options.trial)return;
    if(selector==='.tutorial-menu-lessons button'){
     emit(buttons[1],true);state.active='tutorial.ela-2';state.documents.set(state.active,record);
     emit(run,fault==='manual');if(fault==='twice')emit(run,false);i++;
    }else if(selector==='.ela-course-next'){
     assert.equal(held,false);emit(next,true);
     if(++i===stages.length){
      record.element.isConnected=false;state.documents.clear();buttons[1].textContent+=' ✓';stored=fault!=='persistence';
     }
    }else assert.ok(['#open-tutorials','.tutorial-menu-group>summary'].includes(selector));
   }
  }},
  keyboard:{async down(key){assert.equal(key,'o');held=true;if(fault==='keyboard')throw Error('private data')},
   async up(key){assert.equal(key,'o');held=false}}
 };
 const saved=new Map(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 try{
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{configurable:true,value});
  const doc=await secondLesson(page,async()=>{}, {recordOnly});
  assert.equal(held,false);assert.equal(disposed,true);if(signal)assert.equal(signal.aborted,true);
  return {doc:JSON.parse(JSON.stringify(doc)),requests};
 }finally{
  for(const [key,desc] of saved)if(desc)Object.defineProperty(globalThis,key,desc);else delete globalThis[key];
 }
}

test('a tutorial waits through a long automatic computation before moving on',async t=>{
 let clock=0;
 t.mock.method(Date,'now',()=>clock);
 t.mock.method(performance,'now',()=>clock);
 t.mock.method(globalThis,'setTimeout',fn=>{clock+=240000;queueMicrotask(fn);});
 const {doc}=await simulate('long',true);
 assert.equal(doc.status,'passed',doc.reason);
 assert.equal(doc.steps.length,7);
 assert.equal(clock,3*240000);
});

test('simulated course follows all seven clickable states after the automatic launch',async()=>{
 const {doc,requests}=await simulate();
 assert.equal(doc.status,'passed',doc.reason);assert.equal(verifySecondLesson(doc),true);
 assert.deepEqual(doc.steps.map(s=>s.id),['2','3.1','3.2','4.1','4.2','5.1','5.2']);
 assert.deepEqual(doc.held,[true,false,true]);assert.equal(doc.completion.nextClicks,7);
 assert.deepEqual(requests.map(x=>x.url),['lion-edited.jpg','lion-original.jpg','lion-original.jpg'].map(s=>media+s));
 assert.ok(requests.every(x=>x.options.mode==='same-origin'&&x.options.redirect==='error'));
 assert.equal(requests[2].options.integrity,'sha256-'+Buffer.from(doc.originalSha256,'hex').toString('base64'));
});

test('source mismatch, wrong control, interrupted comparison, persistent marker and disposal',async()=>{
 for(const [fault,reason] of Object.entries({
  corrupt:'source-changed',digest:'media-integrity',prior:'evidence',twice:'interrupted',
  manual:'evidence',offset:'misaligned',keyboard:'hold-original',persistence:'evidence',retry:'retry'
 })){
  const {doc}=await simulate(fault);
  assert.equal(doc.status,'failed',fault);assert.equal(doc.reason,reason,fault);
  assert.equal(verifySecondLesson(doc),false);assert.doesNotMatch(JSON.stringify(doc),/private data/);
 }
});

test('recording stores signed offsets and continues, including repeated launches',async()=>{
 for(const fault of ['','offset','twice']){
  const {doc}=await simulate(fault,true);
  assert.equal(doc.reason,null);
  assert.equal(doc.steps.length,7);
  assert.equal(doc.completion.closed,true);
  assert.equal(doc.launch.autoClicks,fault==='twice'?2:1);
  for(const s of doc.steps){
   assert.equal(s.sample.visible,s.original);
   if(!s.original)assert.equal(s.sample.deltaCssPx,null);
   else{
    assert.ok(s.sample.deltaCssPx.slice(0,3).every(n=>Math.abs(n)<1e-8));
    assert.equal(s.sample.deltaCssPx[3],fault==='offset'?-1:0);
   }
  }
  assert.equal(verifySecondLesson(doc),!fault);
 }
});

test('missing or non-local media remain excluded and are never accepted',async()=>{
 for(const fault of ['remote','missing']){
  const {doc,requests}=await simulate(fault);
  assert.equal(doc.status,'excluded');assert.equal(requests.length,fault==='remote'?0:1);
  assert.equal(verifySecondLesson(doc),false);
 }
});

test('offline verification recomputes all outcomes and refuses extra fields',async()=>{
 const {doc}=await simulate();
 for(const modify of [
  d=>d.originalSha256=d.sourceSha256,d=>d.width--,d=>d.steps.splice(2,1),d=>d.steps.reverse(),
  d=>d.held[1]=true,d=>d.steps[2].original=false,d=>d.steps[5].overlay[1][1]++,
  d=>d.steps[1].frame[0]=1,d=>d.steps[2].frame[3]++,d=>d.steps[3].report=false,d=>d.steps[3].painted=false,
  d=>d.launch.autoClicks++,d=>d.launch.atStep='2',d=>d.settings[2]--,
  d=>d.completion.closed=false,d=>d.completion.firstUnchanged=false,d=>d.steps[1].raw='leak',
  d=>d.completion.nextClicks--,d=>d.steps[2]=null
 ]){
  const copy=structuredClone(doc);modify(copy);assert.equal(verifySecondLesson(copy),false,modify.toString());
 }
 assert.equal(verifySecondLesson(null),false);
});
