import {manifest,withManifest} from './edition-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const assets=new URL('../sherloq-browser/assets/',import.meta.url).href,web=new URL('../../',import.meta.url).href;
const {createBatchRunner}=await import(assets+'batch-runner.js');
const {Budget}=await import(web+'/engine-source/src/cache.js');
const {createBatchDiagnostics}=await import(assets+'batch-errors.js');
const {batchProgressStatus}=await import(assets+'batch-ui.js');
const hash=value=>createHash('sha256').update(value).digest('hex');
const original=globalThis.fetch;
globalThis.fetch=withManifest(async()=>({ok:true,json:async()=>({engineVersion:'0.35',engineCommit:'fixture',runtimeSourceIncrementSha256:'fixture'})}));
test.after(()=>{globalThis.fetch=original});
function fixture(count,decide,ids=['a','b','c']){
 const images=Array.from({length:count},(_,i)=>({id:String(i),name:'PRIVATE'+i+'.png',width:8,height:8,blob:new Blob(['original'+i]),hash:hash('pixels'+i),sourceSha256:hash('original'+i),selected:true,state:'ready',runs:[],occurrences:[{studyId:'first'}]}));
 const recipes=ids.map(id=>({id,fr:id,operation:'test.'+id,params:{},signal:{},kind:'summary',backend:'cpu'}));
 const model={images,studies:[{id:'first',errors:[]}],artifacts:new Map()};
 const calls=[],progress=[],unload=[];let live=0,opened=0,revision=0;
 const runner=createBatchRunner({scientificFiltering:false,evidenceFactory:()=>({budget:new Budget(1024**2),maximum:async()=>0,dispose(){}}),
  onProgress:e=>{if(e.phase==='pass-progress')progress.push(e.completed/e.total)},
  async toolFactory(options){
   assert.equal(options.batchModelReuse,true);assert.equal(++live,1);opened++;
   let source,operation;
   return {
    get source(){return source;},
    async load(input){source={id:input.id,sha256:images[Number(input.id)].sourceSha256};},
    async run(task){
     operation=task.operation;const id=operation.slice(5),i=Number(source.id);
     calls.push(id+i);
     const state=decide?.(id,i,revision);
     if(state==='stop')runner.cancel();
     if(state)throw Object.assign(Error('PRIVATE /local/filename.png'),{code:'MODEL_ERROR'});
     return {operation:task.operation,data:{},provenance:{originalSha256:source.sha256}};
    },
    async export(){return new Blob(['{}']);},async dispose(){live--;unload.push(operation);},cancel(){}
   };
  }
 });
 return {runner,model,recipes,calls,progress,unload,get opened(){return opened},get live(){return live},
  async run(resume=false){progress.length=0;await runner.run(model,recipes,{resume});revision++;}};
}
test('tool-major order, one client per tool, no overlap, no clean report',async()=>{
 const f=fixture(3);await f.run();
 assert.deepEqual(f.calls,['a0','a1','a2','b0','b1','b2','c0','c1','c2']);
 assert.deepEqual(f.unload,['test.a','test.b','test.c']);assert.equal(f.live,0);
 assert.equal(f.model.batchErrorReport,null);assert.equal(f.progress.at(-1),1);
 assert.ok(f.progress.every((v,i,a)=>i===0||v>a[i-1]));
 assert.ok(f.model.images.every(i=>i.state==='done'&&!i.score.incomplete));
});
test('12 failed images skip the rest, one success anywhere protects a tool, no diagnostics leak',async()=>{
 const f=fixture(28,(id,i,rev)=>!rev&&(id==='a'||id==='b'&&i!==8));
 await f.run();const report=f.model.batchErrorReport;
 assert.equal(f.calls.filter(v=>v.startsWith('a')).length,12);
 assert.equal(f.calls.filter(v=>v.startsWith('b')).length,28);
 assert.equal(f.calls.filter(v=>v.startsWith('c')).length,28);
 assert.equal(report.errorCount,39);assert.equal(report.batch.passes[0].skipped,16);
 assert.equal(report.batch.passes[1].successful,1);assert.equal(report.batch.passes[2].successful,28);
 assert.doesNotMatch(JSON.stringify(report),/PRIVATE|filename|original|\.png/);
 assert.equal(report.schema,'sherloq.session/1');assert.ok(report.events.every(e=>e.time&&e.kind&&e.error.code==='MODEL_ERROR'));
 assert.equal(f.model.images[12].runs[0].status,'skipped');
 assert.ok(f.model.images.every(i=>i.score.incomplete));
 assert.ok(f.runner.canResume(f.model,f.recipes));
 f.calls.length=0;await f.run(true);assert.equal(f.calls.length,55);assert.ok(!f.calls.includes('b8'));
 assert.ok(f.model.images.every(i=>i.runs.every(r=>r.status==='done')));assert.equal(f.model.batchErrorReport,null);
});
test('cancel during pass 2 then resume preserves output bytes and does not reload pass 1',async()=>{
 const f=fixture(3,(id,i,rev)=>!rev&&id==='b'&&i===1?'stop':false);
 await f.run();assert.equal(f.model.cancelled,true);assert.equal(f.model.batchErrorReport,null);
 assert.deepEqual(f.calls,['a0','a1','a2','b0','b1']);assert.equal(f.live,0);
 const path=f.model.images[0].runs[0].files[0],file=f.model.artifacts.get(path);
 assert.equal(f.runner.canResume(f.model,f.recipes),true);
 f.calls.length=0;await f.run(true);assert.deepEqual(f.calls,['b1','b2','c0','c1','c2']);
 assert.equal(f.model.artifacts.get(path),file);assert.ok(f.model.images.every(i=>!i.score.incomplete));
});
test('successful image later in a resumed pass protects all retries',async()=>{
 const f=fixture(19,(id,i,rev)=>id==='a'&&(rev?true:i!==0&&i!==18));
 await f.run();f.calls.length=0;await f.run(true);
 assert.equal(f.calls.length,17);assert.equal(f.model.batchErrorReport.batch.passes[0].skipped,0);
});
test('partial groups, warnings and failure codes are counted separately from skipped work',()=>{
 const d=createBatchDiagnostics();d.start([{id:'automatic',operation:'analysis.complete'}],4,{version:'test'});
 const pass=d.passes[0];
 d.record(pass,{status:'partial',partial:true,error:{code:'PARTIAL_ANALYSIS',groups:{states:{a:'done',b:'failed'}}}},0);
 d.record(pass,{status:'partial',partial:true,noResult:true,error:{code:'PARTIAL_ANALYSIS'}},1);
 d.record(pass,{status:'done',exportError:{code:'EXPORT_ERROR'}},2);
 assert.equal(pass.failed,1);assert.equal(pass.partial,1);assert.equal(d.report(false).errorCount,3);
 assert.match(batchProgressStatus({toolIndex:1,toolTotal:3,imageIndex:2,imageTotal:10}),/Outil 2\/3.*3\/10/);
});
test('a late archived success prevents skipping the earlier images',async()=>{
 const f=fixture(17,(_id,_i,revision)=>revision>0,['a']);
 await f.run();for(const image of f.model.images.slice(0,-1))image.score.incomplete=true;
 f.calls.length=0;await f.runner.run(f.model,f.recipes,{reuse:true});
 assert.equal(f.calls.length,16);assert.equal(f.model.batchErrorReport.batch.passes[0].skipped,0);
 assert.equal(f.model.batchErrorReport.batch.passes[0].reused,1);
});
test('a batch archive includes one consolidated report without adding it to clean archives',async()=>{
 const {batchArchive}=await import(assets+'batch-export.js');
 const f=fixture(14,id=>id==='a',['a','b']);
 await f.run();
 const {model}=f;
 const archive=()=>batchArchive({...model,studies:[],results:[]},{dependencies:{
   libraryLoader:async()=>({}),report:async()=>new Blob(['PDF']),
   imageExporterFactory:()=>({convert:async blob=>({blob,conversion:{}}),dispose(){}}),
   zipWriter:async entries=>entries
 }});
 const reports=rows=>rows.filter(r=>r.path==='rapport-erreurs-SHERLOQ.json');
 const entries=await archive();assert.equal(reports(entries).length,1);
 const json=JSON.parse(await (await reports(entries)[0].read()).text());
 assert.deepEqual(json,JSON.parse(JSON.stringify(model.batchErrorReport)));
 assert.equal(json.batch.passes[0].skipped,2);
 model.batchErrorReport=null;assert.equal(reports(await archive()).length,0);
});
test('two segmenter windows keep their own positions and release the masks',async()=>{
 const {cloneEvidence}=await import(assets+'batch-evidence.js');
 const context={budget:new Budget(16*1024**2)},operation='ai.clones.segmentation',cloneWindowMode='independent';
 const source={width:31,height:20},provenance={cloneWindowMode,originalSha256:hash('original')};
 const windowResults=[[4,7],[20,12]].map((origin,i)=>{
  const fingerprint=hash('window'+i),surface={width:6,height:4,id:'field-'+i};
  return {id:'zone-'+i,origin,fingerprint,kind:'region',status:'complete',output:{
   operation,cloneWindowMode,provenance,analysisWindow:{fingerprint},surface,maskSurfaces:{mask:surface}
  }};
 });
 const readScalar=async(d,{x,y,width,height},kind)=>{
  assert.equal(kind,'mask');assert.ok(x>=0&&y>=0&&x+width<=6&&y+height<=4);
  return new Uint8Array(width*height).fill(1);
 };
 const native={operation,cloneWindowMode,provenance,windowResults,sourceRegionSourceSurface:source};
 const data=await cloneEvidence(native,{operation,kind:'clones',params:{variant:'mgcfdn'}},{readScalar},source,context);
 try{
  assert.deepEqual(data.entries.map(e=>e.origin),[[4,7],[20,12]]);
  assert.deepEqual(data.entries.map(e=>e.analysisWindow),['zone-0','zone-1']);
  assert.ok(data.entries.every(e=>e.count===24&&e.methodKey==='mgcfdn'));
 }finally{data.release();}
 assert.equal(context.budget.total(),0);
});
test('all catalog recipes reach the sequential scheduler, including unavailable models',async()=>{
 const {batchCatalog,catalogRecipe}=await import(assets+'batch-catalog.js');
 const recipes=batchCatalog.map(x=>catalogRecipe(x.id)),seen=[];
 const {model}=fixture(2);
 const fail=async()=>{throw Object.assign(Error('Intentionally missing fixture'),{code:'MODEL_UNAVAILABLE'});};
 const runner=createBatchRunner({scientificFiltering:false,toolFactory:fail,truforFactory:fail,automaticFactory:fail,
  evidenceFactory:()=>({budget:new Budget(1024**2),maximum:async()=>0,dispose(){}}),
  onProgress:e=>{if(e.phase==='tool')seen.push([e.recipe.id,e.image.id]);}});
 await runner.run(model,recipes);
 assert.deepEqual(seen,recipes.flatMap(r=>[[r.id,'0'],[r.id,'1']]));
 assert.equal(model.batchErrorReport.batch.passes.length,recipes.length);
 assert.ok(model.batchErrorReport.batch.passes.every(p=>p.failed===2&&p.skipped===0));
 assert.equal(model.batchErrorReport.errorCount,recipes.length*2);
});
test('the SPAI allowance follows the selected resource profile and is isolated to that tool',async()=>{
 const {batchModelBudget}=await import(assets+'batch-runner.js');
 const base=4*1024**3,tool='ai.generation.spai';
 assert.equal(batchModelBudget('ai.generation.dda','maximum',{deviceMemoryGiB:32}),base);
 assert.equal(batchModelBudget(tool,'maximum',{deviceMemoryGiB:4}),base);
 const ample=batchModelBudget(tool,'maximum',{deviceMemoryGiB:32});
 assert.ok(ample>base&&ample<6*1024**3);
 assert.ok(batchModelBudget(tool,'aggressive',{deviceMemoryGiB:8})<=.65*8*1024**3);
});
test('reclaimable research graph cache is keyed only by verified identity and expires with its owner',async()=>{
 const {researchGraph}=await import(assets+'unified-engine/src/m3-asset.js');
 const budget=new Budget(2048),bytes=new TextEncoder().encode('mock, not model data');
 const id={sha256:hash(bytes),bytes:bytes.length},source={url:'graph.bin'};
 const oldFetch=globalThis.fetch,location=globalThis.location;
 let loads=0;globalThis.fetch=async()=>{loads++;return new Response(bytes)};
 const owner={budget,profile:{batchGraphPrefix:'test-1/'}};
 try{
  globalThis.location={href:'https://synthetic.invalid/'};
  const first=await researchGraph(owner,source,id);
  assert.deepEqual(first,bytes);assert.equal(await researchGraph(owner,source,id),first);assert.equal(loads,1);
  budget.reserve(2048)();assert.equal(budget.total(),0);
  assert.deepEqual(await researchGraph(owner,source,id),bytes);assert.equal(loads,2);
  await assert.rejects(researchGraph(owner,source,{...id,sha256:hash('wrong')}),{code:'ASSET_INTEGRITY'});
  budget.clearPrefix(owner.profile.batchGraphPrefix);assert.equal(budget.total(),0);
  await researchGraph({budget,profile:{}},source,id);assert.equal(budget.total(),0);
 }finally{globalThis.fetch=oldFetch;if(!location)delete globalThis.location;else globalThis.location=location;}
});
