import test from 'node:test';
import assert from 'node:assert/strict';
import {observeRoute,batchSnapshot,noiseprintPlan} from './backend.mjs';

test('Noiseprint associates geometry only with the current source, model and useful calls',()=>{
  const inputSha256='a'.repeat(64),shape={inputSha256};
  const recovery={refusals:1,plannedSplits:1,minThreads:2,maxThreads:4,threadChanges:1,
    first:{code:'MEMORY_LIMIT',width:512,height:512,poolCalled:false,completed:0}};
  const execution={noiseprintStep:512,noiseprintWorkers:1,
    noiseprintRecovery:{...recovery,first:{...recovery.first,owner:'PRIVATE'}},
    noiseprint:[{provider:'wasm',name:'100',calls:3,pool:{path:'PRIVATE'}}]};
  const run={operation:'composite',params:{quality:0},provenance:{originalSourceSha256:inputSha256},
    metrics:{execution,cache:{result:false},memory:{budgetBytes:1234,id:'PRIVATE'},
      providerExecutions:{observed:true,webgpu:0,wasm:3,unknown:0}},status:'done'};
  const plan=alt=>noiseprintPlan({...run,...alt},100,shape);
  assert.deepEqual(plan(),{quality:100,step:512,workers:1,calls:3,recovery});
  assert.equal(plan({operation:'jpeg.comprint'}),undefined);
  assert.equal(plan({partial:true}),undefined);
  assert.equal(plan({provenance:{}}).omitted,'unbound');
  assert.equal(plan({params:{quality:99}}).omitted,'unbound');
  assert.equal(plan({sourceRegionDomain:{}}).omitted,'unbound');
  for(const [change,why] of [
    [{cache:{result:true}},'reused'],[{providerExecutions:null},'missing-counters'],
    [{execution:{...execution,noiseprintWorkers:-1}},'missing-grid'],
    [{execution:{...execution,noiseprint:[{provider:'wasm',name:'95',calls:3}]}},'unbound'],
    [{providerExecutions:{observed:true,webgpu:0,wasm:1,unknown:0}},'different-counts'],
    [{providerExecutions:{observed:true,webgpu:0,wasm:0,unknown:0}},'no-current-inference']]){
    const metrics={...run.metrics,...change};
    assert.deepEqual(plan({metrics}),{omitted:why});
    if(why==='no-current-inference')assert.equal(observeRoute({metrics}).signals.inferenceCallsByProvider,undefined);
  }
  assert.equal(observeRoute(run).signals.memory.budgetBytes,1234);
  assert.equal(observeRoute(run).actual,'unknown');
});

test('separate counters for individual calls, stored summaries and current work',()=>{
  const read=metrics=>observeRoute({metrics});
  const gpu={provider:'webgpu',gpuExecution:{observed:true,dispatches:17,submissions:2}};
  const a=read({execution:[gpu,{provider:'wasm'},{provider:'local-path'},{something:0},gpu]});
  assert.equal(a.actual,'unknown');
  assert.deepEqual(a.signals.inferenceCallsByProvider,
    {webgpu:2,wasm:1,cpu:0,unknown:1,dispatches:34,submissions:4});
  const execution={noiseprint:[{provider:'webgpu',calls:9,workerReuses:7,reusedInputBytes:1048576},
                              {provider:'wasm',calls:1,retries:1}]};
  const b=read({execution,providerExecutions:{observed:true,webgpu:8,unknown:1,wasm:1}});
  assert.equal(b.signals.providerExecutions.webgpu,8);
  assert.deepEqual(b.signals.inferenceCallsByProvider,
    {webgpu:9,wasm:1,cpu:0,unknown:0,workerReuses:7,reusedInputBytes:1048576,retries:1});
  for(const metrics of [{execution,cache:{result:true}},{execution:[gpu],cache:{neural:true}},
     {execution:{noiseprint:[{provider:'webgpu',calls:-1}]}},{execution:[]},{execution:[null,{}]}])
    assert.equal(read(metrics).signals.inferenceCallsByProvider,undefined);
});

test('retain machine declarations and counter conflicts without inferring a backend from a preference',()=>{
  const a=observeRoute({backend:'webgpu',provenance:{backend:'webgpu'},metrics:{
    actualGpuWork:true,backend:'webgpu',gpuExecution:{observed:true,dispatches:4,submissions:1},
    providerExecutions:{observed:true,wasm:2,webgpu:1,unknown:0},execution:{sessionRuns:3}}});
  assert.equal(a.actual,'unknown');
  assert.equal(a.source,null);
  assert.equal(a.signals.providerExecutions.wasm,2);
  assert.equal(a.signals.execution.sessionRuns,3);
  assert.equal(a.signals.gpuExecution.dispatches,4);
  const b=observeRoute({metrics:{actualBackend:'webgpu',usefulWork:{actualBackend:'wasm-workers',cache:'hit'}}});
  assert.equal(b.actual,'cpu');
  assert.equal(b.source,'usefulWork.actualBackend');
  assert.equal(b.signals.actualBackend,'webgpu');
  assert.equal(b.signals.usefulWork.cache,'hit');
  assert.equal(b.signals.usefulWork.actualBackend,'wasm-workers');
  assert.equal(b.reportedFallback,undefined);
  assert.equal(b.status,undefined);
});

test('record explicit structured and string fallbacks, without inferring whole-operation CPU execution',()=>{
  const gpu={from:'webgpu',to:'cpu',reason:'MEMORY_LIMIT'},archive={code:'GPU_FAILED',
    policy:'native-scanlines-after-acknowledged-GPU-refusal'};
  const a=observeRoute({metrics:{actualBackend:'hybrid',backendFallback:{...gpu,message:'a private path'},
    archiveGpuFallback:archive}});
  assert.equal(a.reportedFallback,true);
  assert.equal(a.actual,'mixed');
  assert.deepEqual(a.fallbacks,[{owner:'metrics',field:'backendFallback',...gpu},
                                {owner:'metrics',field:'archiveGpuFallback',...archive}]);
  assert.equal(observeRoute({archiveFallback:'unavailable'}).reportedFallback,true);
  assert.equal(observeRoute({metrics:{backendFallback:null,archiveFallback:false}}).reportedFallback,undefined);
});

test('the early pulse never opens a file, distinguishes no run and counts duplicates beyond the detail bound',()=>{
  const missing=batchSnapshot([{runs:[]}],'one');
  assert.equal(missing.runs,0);
  const row={toolId:'one',status:'done',backend:'auto',partial:true,
    files:[{get name(){throw Error('No file reads allowed');}}],exportError:{code:'NO_SPACE',path:'/private'},
    metrics:{actualBackend:'cpu-wasm',backendFallback:{from:'webgpu',to:'cpu',reason:'DEVICE_LOST'}}};
  const b=batchSnapshot([{runs:[{toolId:'other'},...Array(10).fill(row)]}],'one');
  assert.equal(b.runs,10);
  assert.equal(b.limited,true);
  assert.equal(b.outputs.length,8);
  assert.deepEqual(b.outputs[0],{index:0,state:'done',actual:'cpu',files:1,partial:true,command:'auto',
    source:'metrics.actualBackend',fallbacks:[{owner:'metrics',field:'backendFallback',...row.metrics.backendFallback}],
    exportError:'NO_SPACE'});
  assert.doesNotMatch(JSON.stringify(b),/private/);
});
