import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLifecycle,endurance} from './lifecycle.mjs';

const registry=()=>({domains:Object.fromEntries(['array-buffer','wasm','gpu','gpu-mapped'].map(key=>
  [key,{owners:{shared:{}},materializedBytes:32,reservedBytes:64,pinnedBytes:0,backings:1}]))});

test('one-use batch retirement, disposal and snapshots remain ordered even on repeated cleanup',async()=>{
  const events=[];
  const life=createLifecycle({sample:async stage=>{events.push(stage);return {heapUsedBytes:10,private:'secret'};}});
  const runner={running:false,async clear(){events.push('unload');}};
  const model={images:[{name:'secret'}],studies:[{}],clear(){
    events.push('clear');this.images=[];this.studies=[];
  },artifacts:{snapshot(){return {backend:'opfs',files:model.images.length,bytes:40*model.images.length};},
    async dispose(){events.push('dispose');}}};
  await life.snapshot('before');
  await life.snapshot('after',{runner,model});
  await Promise.all([life.cleanup(runner,model),life.cleanup(runner,model)]);
  const result=life.report();
  assert.deepEqual(events,['before','after','unload','unloaded','clear','dispose','cleaned']);
  assert.equal(result.phases.unloaded.batch.artifacts.bytes,40);
  assert.equal(result.phases.cleaned.batch.artifacts.files,0);
  assert.equal(result.cleanup.length,3);
  assert.deepEqual(result.anomalies,[]);
  assert.equal(JSON.stringify(result).includes('secret'),false);
});

test('backing, policy and scheduler are separate, retirement is not an allocation retry',()=>{
  const life=createLifecycle();
  const resources=registry();
  resources.lastAllocationReclaim={kind:'gpu',requestedBytes:99,targetedReleasedBytes:0,
    otherAccountedBytes:25,completed:true,owners:[{kind:'wasm',retiredBytes:25}]};
  const row=life.observe({operation:'ela.classic',input:'secret',metrics:{raw:'secret',resources,
    execution:{sessionReused:false,sessionRuns:1},
    memory:{budgetBytes:100,cacheBytes:45,activeReservationBytes:40,retainedBytes:16},
    scheduler:{active:{cpu:2,gpu:1},capacity:{cpu:1,gpu:1},gpuLeaseMs:1.75}}});
  assert.equal(row.policy.accountedBytes,101);
  assert.equal(row.scheduler.gpuLeaseMs,1.75);
  assert.equal(row.registry.distinctOwnerLabels,1);
  assert.equal(row.sessionReused,false);
  assert.deepEqual(row.registry.recovery.retiredDomains,['wasm']);
  assert.equal(row.registry.recovery.retrySucceeded,undefined);
  assert.ok(life.report().unknown.includes('allocationRetrySucceeded'));
  assert.deepEqual(life.report().anomalies,['run0:over-policy-budget','run0:over-capacity:cpu']);
  assert.equal(JSON.stringify(row).includes('secret'),false);
});

test('primary error is retained and cleanup continues after failed acknowledgements',async()=>{
  const primary=Object.assign(new Error('secret'),{code:'UNLOAD_ERROR'});
  const life=createLifecycle({sample:()=>({})});
  const model={clear:()=>false,artifacts:{dispose:()=>true}};
  await assert.rejects(life.cleanup({clear(){throw primary;}},model),e=>e===primary);
  const result=life.report();
  assert.deepEqual(result.cleanup.map(x=>x.ok),[false,false,true]);
  assert.deepEqual(result.failures.map(x=>x.code),['UNLOAD_ERROR','RETIREMENT_NACK']);
  assert.ok(result.phases.cleaned);
  assert.equal(JSON.stringify(result).includes('secret'),false);
});

test('denied or unavailable samples never become zero or a successful release',async()=>{
  const life=createLifecycle({sample:()=>{throw Error('denied');}});
  await life.cleanup();
  const result=life.report();
  assert.deepEqual(result.phases.cleaned.host,{});
  for(const key of ['rssBytes','originUsageBytes','postCleanupOwnership','postCleanupPolicy','unload'])
    assert.ok(result.unknown.includes(key));
  assert.ok(result.anomalies.includes('cleaned:sample-unavailable'));
  assert.deepEqual(result.cleanup,[]);
});

test('residual reservations and pins compare against live pre-run counters',async()=>{
  const data=registry();
  let activeReservationBytes=5;
  const budget={snapshot:()=>({activeReservationBytes}),resourceSnapshot:()=>data};
  const life=createLifecycle({sample:()=>({}),budget});
  await life.snapshot('before');
  activeReservationBytes+=6;
  data.domains.gpu.pinnedBytes=34;
  await life.cleanup();
  const result=life.report();
  assert.equal(result.phases.before.registry.domains.gpu.pinnedBytes,0);
  for(const key of ['inconsistent-backing:gpu','pins:gpu','residual-activeReservationBytes'])
    assert.ok(result.anomalies.includes('cleaned:'+key));
});

test('slope excludes warmup and preserves holes, JS heap drift alone does not raise an ownership warning',()=>{
  const reports=[1000,800,0,2,null,6].map(v=>v==null?null:{phases:{
    cleaned:{host:{heapUsedBytes:v},registry:{domains:{gpu:{pinnedBytes:v}}}}
  }});
  const out=endurance(reports,{warmup:2});
  assert.deepEqual(out.series.heapUsedBytes,{n:3,slope:2,delta:6});
  assert.deepEqual(out.series.rssBytes,{n:0,slope:null,delta:null});
  assert.deepEqual(out.watch,['gpu.pinnedBytes']);
  assert.equal(endurance(reports.slice(0,1),{warmup:0}).series.heapUsedBytes.slope,null);
  assert.throws(()=>endurance(reports,{warmup:-1}),RangeError);
});
