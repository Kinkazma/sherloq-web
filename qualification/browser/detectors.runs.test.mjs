import test from 'node:test';
import assert from 'node:assert/strict';
import {observeRoute} from './backend.mjs';
import {runMode} from './engine.mjs';
import {hashFile} from './inputs.mjs';
const operation='ai.generation.detect';
const cpu={stage:'not-for-export',backend:'cpu',computeMs:0};
const gpu={...cpu,backend:'webgpu',computeMs:1.75};
const metrics={backend:'webgpu',cache:{hit:false},stages:[cpu,gpu,gpu,cpu],inferenceMs:9};
const recorded={detectorSource:'metrics.stages',sessionRuns:4,wasmOnlyRuns:2,webgpuWithWasmRuns:2,
  resultReused:false,inferenceMs:9};
const inspect=(patch={},rest={},image)=>observeRoute({operation,metrics:{...metrics,...patch},...rest},image);

test('Four aliases through runMode with small synthetic JSON, no model invocation',async()=>{
  const blob=new Blob(['sample']),sourceSha256=await hashFile(blob);
  for(const method of ['dda','prl','gapl','community-forensics']){
    const params={method},config='ai.generation.'+method;
    const provenance={operation,originalSha256:sourceSha256,params,backend:'webgpu',modelManifestSha256:'c'.repeat(64)};
    const file=new Blob([JSON.stringify({operation,status:'ok',provenance,data:{method,score:0.5,logit:0}})]);
    const run={operation,toolId:config,effectiveParams:params,status:'done',provenance,backend:'auto',
      metrics,files:['result.json']};
    const image={width:512,height:512,sourceSha256,blob,hash:'d'.repeat(64),runs:[run]};
    const client={
      createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){},
        artifacts:{get:()=>file,dispose(){}}}),
      createBatchRunner:({onProgress})=>({clear(){},run(){onProgress({phase:'tool',image});}})
    };
    const mode=await runMode({timeout:null,collect:true,progress(){},row:{operation,config,params,sizeMP:.262144},
      input:{files:[blob],hashes:[sourceSha256],truths:[{}]},recipe:{operation},
      entry:{requested:'auto',backend:'auto'}},client);
    assert.equal(mode.functional,'reported');
    const [out]=mode.outputs;
    assert.equal(out.actual,'unknown');
    assert.equal(out.providerExecutions,null);
    assert.deepEqual(out.execution,recorded);
    assert.deepEqual(out.execution,out.declaration.signals.execution);
    assert.equal(out.files[0].detector.method,method);
    assert.doesNotMatch(JSON.stringify(mode),/not-for-export/);
  }
});

test('A resident model can still run, a restored result cannot borrow those calls',()=>{
  for(const hit of [true,false]){
    const value=inspect({modelCache:{hit,blocks:2}}).signals.execution;
    assert.deepEqual(value,{...recorded,modelCacheHit:hit});
  }
  for(const [read,source] of [
    [inspect({cache:{hit:true},stages:[],modelCache:{used:false,inferenceSkipped:true}}),'cache.hit'],
    [inspect({}, {reused:true}),'run.reused'],[inspect({}, {}, {reused:true}),'image.reused']
  ])assert.deepEqual(read.signals.execution,{detectorSource:source,resultReused:true,sessionRuns:0});
});

test('A failed GPU attempt does not add calls to the returned WASM stage records',()=>{
  const route=inspect({backend:'cpu',stages:[cpu,cpu],backendFallback:{from:'webgpu',to:'cpu',reason:'GPU_DEVICE_LOST'}});
  assert.equal(route.signals.execution.webgpuWithWasmRuns,0);
  assert.equal(route.signals.execution.wasmOnlyRuns,2);
  assert.equal(route.fallbacks[0].reason,'GPU_DEVICE_LOST');
  assert.equal(route.actual,'unknown');
});

test('Missing records, inconsistencies and unrelated operations never imply a measured zero',()=>{
  assert.equal(inspect({stages:undefined}).signals.execution,undefined);
  assert.equal(inspect({cache:undefined}).signals.execution,undefined);
  for(const operation of ['ai.generation.spai','ai.generation.bfree','other'])
    assert.equal(inspect({}, {operation}).signals.execution,undefined);
  for(const patch of [{cache:{hit:true}},{stages:[]},{stages:[cpu]},{stages:Array(33).fill(cpu)},
      {stages:[cpu,null]},{stages:[cpu,{...gpu,backend:'test'}]},{stages:[cpu,{...gpu,computeMs:NaN}]}]){
    const observed=inspect(patch).signals.execution;
    assert(observed.detectorOmitted);
    assert.equal(observed.sessionRuns,undefined);
  }
});
