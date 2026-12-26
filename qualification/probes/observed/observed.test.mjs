// Isolated tests of the recorder. No real data, web server, browser or product API.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {allowed} from './worker.mjs';
import {inspectSurface,declaredRows,examine} from './examine.mjs';
import {createLifecycle} from '../../browser/lifecycle.mjs';

const origin='http://127.0.0.1:48232';
const request=(url,method='GET',type='xhr')=>({url:()=>url,method:()=>method,resourceType:()=>type});
test('observer only reads its private pages and local result handles',()=>{
  const blob='blob:'+origin+'/12345678-1000-4321-a000-123456789abc';
  for(const s of [origin+'/lab/',origin+'/wp-content/plugins/sherloq-browser/assets/app.js',blob])
    assert.equal(allowed(request(s),origin),true);
  for(const r of [request('https://outside.invalid/'),request('file:///lab/'),request(origin+'/other'),
    request(origin+'/lab/','POST'),request(blob,'GET','document'),request(blob+'?x=true'),
    request('http://127.0.0.1:12345/lab/'),request('bad url')])
    assert.equal(allowed(r,origin),false);
  assert.equal(allowed(request('https://outside.invalid/lab/'),'https://outside.invalid'),false);
});

const h=(w,n,rgba)=>createHash('sha256').update(w+'x'+n+' rgba8\n').update(rgba).digest('hex');
const bytes=(count)=>new Uint8Array(count).fill(192);
const helpers={openHash:async()=>createHash('sha256'),signatures:(rgba,w,n)=>({pixelSha256:h(w,n,rgba)})};
const owner=()=>({source:{sha256:'src',surface:{width:3,height:33}},
  readWindow:async(_,q)=>({...q,data:bytes(q.width*q.height*3)})});
test('read back the exact surface in strips, with RGBA alpha and a short last strip',async()=>{
  const device=owner(),calls=[];
  const base=device.readWindow;
  device.readWindow=(s,q)=>{calls.push(q);return base(s,q)};
  const rgba=bytes(3*33*4);
  for(let i=3;i<rgba.length;i+=4)rgba[i]=255;
  const answer=await inspectSurface(device,'src',3,33,helpers,true);
  assert.deepEqual(answer,{pixelSha256:h(3,33,rgba),reads:2});
  assert.deepEqual(calls.map(q=>[q.y,q.height]),[[0,32],[32,1]]);
  assert.deepEqual(await inspectSurface(owner(),'src',3,33,helpers,false),answer);
});
test('stale or malformed readback must never be attached to a measurement',async()=>{
  await assert.rejects(inspectSurface(owner(),'different',3,33,helpers,true),/source/);
  const a=owner(),read=a.readWindow;
  a.readWindow=(s,q)=>{a.source.surface={...s};return read(s,q)};
  await assert.rejects(inspectSurface(a,'src',3,33,helpers,true),/stale-source/);
  const b=owner();
  b.readWindow=(_,q)=>({...q,data:bytes(5)});
  await assert.rejects(inspectSurface(b,'src',3,33,helpers,true),/window/);
  await assert.rejects(inspectSurface(owner(),'src',3,33,{...helpers,signatures:()=>({})},true),/hash-disagreement/);
});
test('do not invent hidden gradient boundaries from height alone',()=>{
  const sample={analysisCacheHit:false,gradientMethod:'sobel',rowsPerBlock:32,blocks:4,sourceReads:4};
  const get=m=>declaredRows(m,{method:'sobel'},100);
  assert.equal(get(sample),32);
  for(const x of [{analysisCacheHit:true},{gradientMethod:'other'},{blocks:3},{sourceReads:3},
                  {rowsPerBlock:0},{rowsPerBlock:2.5}])assert.equal(get({...sample,...x}),undefined);
});

const row={operation:'inspect',config:'op',params:{},nativeControl:{pixelSha256:'expected'},inputHashes:['src']};
const input={row,width:3,height:33,requested:'cpu',sample:'test',hardware:{}};
function mocks({stale=false,closed=true,error=false}={}){
 const file={},source=owner();
 const image={id:'n',blob:file,hash:'imported',sourceSha256:'src',width:3,height:33,runs:[],
              resumeState:{pixelHash:'imported',sourceSha256:'src'}};
 const mode={toolId:'op',operation:'inspect',backend:'cpu',status:'done',metrics:{
   execution:{sessionReused:false,sessionRuns:1},memory:{budgetBytes:777,peakAccountedBytes:432}}};
 const actions=[];
 const api={...helpers,createLifecycle:()=>createLifecycle({sample:async()=>({heapUsedBytes:83})}),
   makeInputs:()=>({files:[file],hashes:['src']}),hashFile:()=>'src',
   pixelIdentity:()=>({width:3,height:33,hash:'imported'}),
   createBatchImporter:({identify})=>({images:[image],artifacts:{dispose:()=>actions.push('dispose')},
      async import(){await identify(file);return {errors:[]}},clear(){this.images=[];actions.push('clear')}}),
   createToolClient:()=>({...source,run:()=>{actions.push('kernel');if(error)throw Error('kernel');image.runs.push(mode);
     return {operation:mode.operation,status:'ok',imageId:'n',metrics:mode.metrics};}}),
   createBatchRunner:({toolFactory})=>({async run(){const client=await toolFactory();
     await client.run({operation:'inspect',imageId:stale?'old':'n',backend:'cpu'},{file});},
     clear(){actions.push('unload');return closed}}),
   catalogRecipe:()=>({operation:'inspect',id:'op'}),effectiveMatch:()=>true,
   qualify:()=>assert.fail('offline classifier'),validateRun:()=>assert.fail('offline oracle'),
   observeRoute:()=>({actual:'cpu'}),measurePhoto:()=>({exportSha256:'actual',reference:{exportSha256:'expected'}})};
 return {api,actions};
}
test('a full observation queue preserves waits and releases before retirement',async t=>{
  const {api}=mocks(),seen=[];
  let release,retire,inFlight=0,peak=0;
  const blocked=new Promise(done=>{release=done;});
  const stopped=new Promise(done=>{retire=done;});
  const slots=Array.from({length:32},(_,i)=>i+1);
  const edges=[
    ...slots.map(pending=>({phase:'dependency-wait',pending})),
    ...slots.map(slot=>({phase:'resource-wait',waitStage:'waiting',slot})),
    ...slots.map(slot=>({phase:'resource-wait',waitStage:slot%2?'cleared':'resumed',slot})),
    ...slots.map(i=>({phase:i===32?'dependency-cleared':'dependency-wait',pending:32-i}))
  ];
  api.workReporter=()=>()=>{};
  api.followDependencies=send=>{
    for(let i=0;i<6;i++)send({phase:'kernel',completed:i});
    for(const detail of edges)send(detail);
    return retire;
  };
  globalThis.instrumentMilestone=async(phase,detail)=>{
    if(phase!=='tool-activity')return;
    seen.push(detail);
    peak=Math.max(peak,++inFlight);
    await blocked;
    inFlight--;
  };
  t.after(()=>{release();delete globalThis.instrumentMilestone;});
  const running=examine(input,api);
  await stopped;
  assert.deepEqual(seen.map(d=>d.completed),[0,1,2,3]);
  release();
  await running;
  assert.deepEqual(seen.slice(4),edges);
  assert.equal(peak,4);
  assert.equal(inFlight,0);
});

test('missing adapter is kept separate from a CPU dispatch with timings',async()=>{
 const {api,actions}=mocks();
 const doc=await examine({...input,row:{...row,gpu:true},requested:'accelerated'},api);
 assert.equal(doc.unsupported,'no-verified-dispatch');
 assert.equal(doc.timing.batchMs,null);
 assert(!doc.route);
 assert.deepEqual(actions,[]);
});
test('observer keeps phase boundaries, counters, unknowns and disagreements',async()=>{
 const {api,actions}=mocks();
 const marks=[];
 globalThis.instrumentMilestone=async(p,d)=>marks.push([p,d]);
 try{
  const a=await examine(input,api);
  assert.deepEqual(actions,['kernel','unload','clear','dispose']);
  assert.deepEqual(a.closed,{runner:true,importer:true,artifacts:true});
  assert.deepEqual(a.photo,{exportSha256:'actual',reference:{exportSha256:'expected'}});
  assert.equal(a.lifecycle.runs[0].policy.peakAccountedBytes,432);
  assert.equal(a.lifecycle.runs[0].sessionReused,false);
  assert.equal(a.lifecycle.phases.cleaned.host.heapUsedBytes,83);
  assert(a.lifecycle.unknown.includes('rssBytes')&&a.lifecycle.unknown.includes('physicalGpuBytes'));
  assert.equal(a.timing.scope,'batch-with-source-readback');
  for(const m of ['importMs','batchMs','readbackMs','forwardedMs','elapsedMs'])
     assert(Number.isFinite(a.timing[m])&&a.timing[m]>=0);
  assert(a.timing.batchMs>=a.timing.readbackMs+a.timing.forwardedMs);
  assert.deepEqual(marks.map(([s])=>s),['input','import','recipe','run','dispatch','readback','kernel','receipt','export','finished']);
  assert.equal(marks[6][1].client,a.client.pixelSha256);
 }finally{delete globalThis.instrumentMilestone;}
});
test('a different task is never forwarded and its last phase is recorded',async()=>{
 const {api,actions}=mocks({stale:true});
 const doc=await examine(input,api);
 assert.equal(doc.phase,'dispatch');assert.equal(doc.fault,'different-task');
 assert.equal(doc.timing.forwardedMs,null);
 assert.deepEqual(actions,['unload','clear','dispose']);
});
test('kernel error and negative cleanup acknowledgement can coexist',async()=>{
 const {api,actions}=mocks({error:true,closed:false});
 const doc=await examine(input,api);
 assert.equal(doc.phase,'kernel');assert.equal(doc.closed.runner,false);
 assert.equal(doc.lifecycle.failures.length,1);assert.equal(doc.cleanupFault,'release');
 assert(Number.isFinite(doc.timing.batchMs));assert(Number.isFinite(doc.timing.forwardedMs));
 assert.equal(doc.issue.stage,'kernel');assert.equal(doc.issue.code,'Error');
 assert.deepEqual(actions,['kernel','unload','clear','dispose']);
});

// Model the batch runner ordering. JSON export can fail before the runner
// copies output.metrics, even after the client produced useful work.
const family='inspection.histogram';
const params={channel:3,start:0,end:255};
const query={...input,row:{...row,operation:family,config:family,params}};
function failure(code='BATCH_EXPORT_ERROR'){
 const error=Object.assign(new Error('private: secret.png'),{code,details:{private:true}});
 error.stack='Error: secret.png\n at exportFile (/private/secret/batch-runner.js?v=0.35:159:93)';
 error.cause={code:'MEMORY_LIMIT',site:'/private/secret/errors.js:31:5',cause:error};
 return error;
}
async function trial(problem=''){
 const {api,actions}=mocks();
 const make=api.createBatchImporter;
 api.createBatchImporter=options=>{
   const model=make(options),start=model.import;
   model.import=async()=>{
     if(problem==='import-reject')throw failure('IMPORT_FAILED');
     if(problem==='import-report')return {errors:[failure('IMPORT_FAILED')]};
     return start();
   };
   return model;
 };
 let qualifications=0;
 api.catalogRecipe=()=>({operation:family,id:family});
 api.effectiveMatch=(row,recipe,image,p)=>p?.channel===3&&p.start===0&&p.end===255;
 api.qualify=()=>{qualifications++;return {status:'proven',actual:'cpu'}};
 const metrics={totalMs:15,workers:2,storage:'memory',memory:{budgetBytes:1234,peakAccountedBytes:432},
   usefulWork:{schema:'sherloq.useful-operation/1',operation:family,actualBackend:'cpu',actualCpuWork:true,
     actualGpuWork:false,completedAfterAck:true,numericAdmissible:true,cache:'miss'},
   cache:{result:false,analysis:false},gpuExecution:{observed:false,dispatches:0},
   private:'secret.png',gpuJobs:Infinity,wasmHeapBytes:2**58,workerJobs:bytes(5)};
 api.createToolClient=()=>({...owner(),async run(task){
   actions.push('kernel');
   return {id:task.id,imageId:problem==='wrong-kernel'?'secret':'n',status:'ok',operation:family,metrics,
     provenance:{originalSha256:problem==='wrong-digest'?'secret':'src',params,backend:'cpu',operation:family}};
 },async export(){if(problem==='early')throw failure();}});
 api.createBatchRunner=({toolFactory})=>({async run(model){
    const image=model.images[0];
    const run={operation:family,toolId:family,backend:'cpu',params,effectiveParams:params,status:'running'};
    image.runs.push(run);
    const client=await toolFactory();
    const output=await client.run({id:'job',operation:family,imageId:'n',backend:'cpu',params},{file:image.blob});
    try{await client.export('json');}
    catch(e){
      run.status='error';
      run.error=failure('BATCH_TOOL_ERROR');
      output.metrics.totalMs=27;
      return;
    }
    Object.assign(run,{status:'done',metrics,provenance:output.provenance});
    if(problem==='late')run.exportError=failure();
    if(problem==='partial')Object.assign(run,{partial:true,status:'partial',error:failure('PARTIAL_ANALYSIS')});
    if(problem==='wrong-source')image.sourceSha256='secret';
    if(problem==='wrong-size')image.width++;
    if(problem==='wrong-params')run.effectiveParams={...params,channel:0,path:'private',end:'secret'};
    if(problem==='overread')run.metrics={...metrics,storage:'secret'.repeat(10000)};
    if(problem==='batch-reject')throw failure('BATCH_TOOL_ERROR');
  },clear:()=>{actions.push('unload');return true}});
 const doc=await examine(query,api);
 assert.doesNotMatch(JSON.stringify(doc),/secret|private/);
 assert.ok(JSON.stringify(doc.declaration).length<4096);
 assert.equal(doc.declaration.status,'unverified');
 assert.equal(actions.at(-1),'dispose');
 if(problem&&problem!=='overread'){
   assert.equal(qualifications,0,problem);
   assert.equal(doc.route,undefined);assert.equal(doc.backend,undefined);
   assert.equal(doc.work,undefined);assert.equal(doc.parameters,undefined);
   assert.equal(doc.photo,undefined);assert.equal(doc.lifecycle.runs.length,0);
 }
 return doc;
}
test('capture client counters before an export failure or a rejected batch',async()=>{
 for(const problem of ['early','late','batch-reject']){
   const a=await trial(problem),raw=a.declaration;
   assert.equal(raw.task.sameImage,true);
   assert.equal(raw.kernel.metrics.totalMs,15);
   assert.equal(raw.kernel.metrics.usefulWork.actualBackend,'cpu');
   assert.equal(raw.kernel.metrics.gpuJobs,undefined);
   assert.equal(raw.kernel.metrics.wasmHeapBytes,undefined);
   assert.equal(raw.kernel.metrics.workerJobs,undefined);
   assert.equal(raw.receipt.effectiveParams.channel,3);
   if(problem==='early'){
     assert.equal(raw.receipt.metrics,undefined);
     assert.equal(raw.receipt.error.code,'BATCH_TOOL_ERROR');
   }else assert.equal(raw.receipt.metrics.workers,2);
   assert.equal(a.issue.stage,problem==='batch-reject'?'batch':'export');
   assert.equal(a.issue.code,problem==='batch-reject'?'BATCH_TOOL_ERROR':'BATCH_EXPORT_ERROR');
   assert.equal(a.issue.site,'batch-runner.js:159:93');
   assert.deepEqual(a.issue.cause,{code:'MEMORY_LIMIT',site:'errors.js:31:5'});
   assert(Number.isFinite(a.timing.forwardedMs)&&Number.isFinite(a.timing.batchMs));
 }
});
test('an incomplete batch or contradictory provenance is never a route',async()=>{
 const a=await trial('partial');
 assert.equal(a.reported.partial,true);assert.equal(a.declaration.receipt.status,'partial');
 assert.equal(a.issue.stage,'analysis');assert.equal(a.issue.code,'PARTIAL_ANALYSIS');
 assert.equal((await trial('wrong-kernel')).declaration.kernel.matches.image,false);
 assert.equal((await trial('wrong-source')).declaration.receipt.matches.input,false);
 assert.equal((await trial('wrong-size')).declaration.receipt.matches.dimensions,false);
 assert.equal((await trial('wrong-digest')).declaration.kernel.matches.source,false);
 const bad=await trial('wrong-params');
 assert.deepEqual(bad.declaration.receipt.effectiveParams,{channel:0,start:0,end:'other'});
});
test('attempted import duration survives both rejection and an error receipt',async()=>{
 for(const problem of ['import-reject','import-report']){
   const a=await trial(problem);
   assert.equal(a.issue.code,'IMPORT_FAILED');assert.equal(a.issue.stage,'import');
   assert(Number.isFinite(a.timing.importMs));assert.equal(a.timing.forwardedMs,null);
   assert.equal(a.timing.batchMs,null);assert.equal(a.timing.readbackMs,null);
 }
});
test('validated observations keep the qualified route alongside the raw declarations',async()=>{
 const a=await trial();
 assert.equal(a.phase,'finished');assert.equal(a.fault,undefined);assert.equal(a.issue,undefined);
 assert.equal(a.route.actual,'cpu');assert.equal(a.work.actualBackend,'cpu');
 assert.deepEqual(a.parameters,params);assert.equal(a.resumeBound,true);
 assert.equal(a.lifecycle.runs[0].policy.peakAccountedBytes,432);
 assert.deepEqual(a.declaration.receipt.metrics.usefulWork,a.work);
 assert.equal((await trial('overread')).declaration.receipt.metrics.storage,'other');
});
