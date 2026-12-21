import test from 'node:test';
import assert from 'node:assert/strict';
import {qualify} from './backend.mjs';

const hw={adapter:true,software:false,arithmetic:true};
const task={status:'done',operation:'ela.classic',backend:'auto'};
function receipt(actualBackend){
  return {...task,metrics:{usefulWork:{operation:task.operation,schema:'sherloq.useful-operation/1',
    cache:'miss',completedAfterAck:true,numericAdmissible:true,actualBackend,
    actualGpuWork:actualBackend!=='cpu',actualCpuWork:actualBackend!=='webgpu'}}};
}
test('A request, elapsed time or configured provider cannot prove GPU execution',()=>{
  const run={...task,backend:'webgpu',metrics:{backend:'webgpu',gpuMs:1},provenance:{backend:'webgpu'}};
  assert.equal(qualify('webgpu',run,hw).status,'unknown');
  assert.equal(qualify('auto',{...run,metrics:{execution:{sessionRuns:1,noiseprint:[{actualGpuWork:true}]}}},hw).actual,'unknown');
});
test('CPU, GPU and mixed receipts remain distinct',()=>{
  for(const [requested,backend] of [['cpu','cpu'],['webgpu','webgpu'],['mixed','hybrid']]){
    const q=qualify(requested,receipt(backend),hw);
    assert.equal(q.actual,requested);
    assert.equal(q.status,'proven');
    assert.equal(qualify('auto',receipt(backend),hw).status,'proven');
  }
  assert.equal(qualify('webgpu',receipt('hybrid'),hw).status,'mixed-target');
  assert.equal(qualify('webgpu',receipt('cpu'),hw).status,'fallback');
  const run=receipt('webgpu');
  run.metrics.usefulWork.actualCpuWork=true;
  assert.equal(qualify('mixed',run,hw).status,'proven');
});
test('Incomplete, contradictory, reused and unrelated evidence cannot pass',()=>{
  const r=receipt('cpu');
  for(const key of ['numericAdmissible','completedAfterAck','actualCpuWork']){
    const bad=receipt('cpu');bad.metrics.usefulWork[key]=false;
    assert.equal(qualify('auto',bad,hw).status,'unknown');
  }
  assert.equal(qualify('cpu',{...r,status:'partial'},hw).status,'failed');
  assert.equal(qualify('cpu',{...r,operation:'colors.pca'},hw).status,'unknown');
  for(const stale of [{gpuJobs:1},{cache:{result:true}},{analysisCached:true},{cache:{stages:{a:true}}}]){
    assert.equal(qualify('cpu',{...r,metrics:{...r.metrics,...stale}},hw).status,'unknown');
  }
  r.metrics.modelCacheHit=true;
  assert.equal(qualify('cpu',r).status,'proven');
});
test('A single exploratory GPU request distinguishes a pure dispatch from a hybrid path',()=>{
  for (const [backend,actual] of [['hybrid','mixed'],['webgpu','webgpu']]) {
    const r=receipt(backend);
    r.backend='webgpu';
    const answer=qualify('accelerated',r,hw);
    assert.equal(answer.status,'proven');
    assert.equal(answer.actual,actual);
    assert.equal(qualify('accelerated',r,{...hw,software:true}).status,'software');
    assert.equal(qualify('accelerated',r,{...hw,arithmetic:false}).status,'unknown');
  }
  assert.equal(qualify('accelerated',receipt('cpu'),hw).status,'fallback');
});
test('GPU dispatch and hardware are separate observations',()=>{
  assert.equal(qualify('cpu',{...task, metrics:{backend:'cpu',actualCpuWork:false,actualGpuWork:false},
    provenance:{backend:'cpu'}},hw).status,'unknown');
  const mixed={...task,metrics:{gpuRenderCalls:3}};
  assert.equal(qualify('mixed',mixed,hw).status,'proven');
  for(const overrides of [{adapter:false},{software:null},{arithmetic:false}])
    assert.equal(qualify('auto',mixed,{...hw,...overrides}).status,'unknown');
  assert.equal(qualify('webgpu',receipt('webgpu'),{...hw,software:true}).status,'software');
});
test('M2 counters must have known origins, all-zero counters prove nothing',()=>{
  for(const [webgpu,wasm,unknown,status,actual] of [[0,0,0,'unknown','unknown'],[1,2,1,'unknown','unknown'],
    [0,2,0,'proven','cpu'],[1,0,0,'proven','mixed']]){
    const metrics={providerExecutions:{observed:true,webgpu,wasm,unknown}};
    const q=qualify('auto',{...task,operation:'m2.cfa',metrics},hw);
    assert.equal(q.status,status);
    assert.equal(q.actual,actual);
  }
});
test('Deny failed exports, explicit reuse, contradictory counters and unrelated dispatches',()=>{
  const r=receipt('cpu');
  assert.equal(qualify('cpu',{...r,exportError:'error'},hw).status,'failed');
  assert.equal(qualify('cpu',{...r,reused:true},hw).status,'unknown');
  const gpu=receipt('hybrid');
  for(const partial of [{actualCpuWork:false},{actualGpuWork:false},
      {providerExecutions:{observed:true,webgpu:0,wasm:0,unknown:0}}]){
    assert.equal(qualify('mixed',{...gpu,metrics:{...gpu.metrics,...partial}},hw).status,'unknown');
  }
  assert.equal(qualify('mixed',{...task,operation:'x.y',metrics:{gpuRenderCalls:1}},hw).status,'unknown');
  assert.equal(qualify('mixed',gpu,{...hw,fallback:true}).status,'software');
  assert.equal(qualify('auto',{...r,metrics:{...r.metrics,backendFallback:'cpu'}},hw).status,'fallback');
});

test('Segmented CPU paths require a matching source, completed blocks or scanline passes and a cold result',()=>{
  const shape={width:1250,height:800,inputSha256:'c'.repeat(64)};
  function make(operation,native,fields) {
    return {status:'done',operation,backend:'auto',
      metrics:{workers:4,scheduling:{taskExecutions:1,retry:null},cache:{result:false,analysis:false,scalarHits:0},...fields},
      provenance:{native,operation,backend:'cpu',layout:'segmented',originalSha256:shape.inputSha256}};
  }
  const adjust=make('inspection.adjust','adjust.py',{analysisCacheHit:false,rowsPerBlock:200,
    blocks:4,sourceReads:4,workerJobs:4,arithmeticHeapCapacityBytes:65536,retainedResultBytes:3000000});
  const jpeg=make('jpeg.quality','jpeg_quality.py + jpeg_curve.py',{kernel:'global-jpeg-scanlines-pool',
    recompressions:100,sourcePasses:50,rowsPerChunk:128,codecHeapCapacityBytes:65536});
  jpeg.provenance.params={modelId:'quality-model'};
  const otherModel=structuredClone(jpeg);
  otherModel.provenance.params.modelId='unknown';
  assert.equal(qualify('cpu',otherModel,hw,shape).status,'unknown');
  for (const [run,bad] of [[adjust,[{blocks:3},{sourceReads:3},{workerJobs:0},{retainedResultBytes:999},{analysisCacheHit:true}]],
      [jpeg,[{kernel:'unknown'},{recompressions:99},{sourcePasses:49},{sourcePasses:46},{cache:{result:false,scalarHits:1}}]]]){
    assert.equal(qualify('cpu',run,hw,shape).status,'proven');
    assert.equal(qualify('mixed',run,hw,shape).status,'fallback');
    assert.equal(qualify('auto',run,hw,{...shape,inputSha256:'a'.repeat(64)}).status,'unknown');
    for (const change of [...bad,{workers:0},{actualCpuWork:false},{scheduling:{taskExecutions:2}}])
      assert.equal(qualify('cpu',{...run,metrics:{...run.metrics,...change}},hw,shape).status,'unknown');
  }
});

const large={width:4000,height:2500,inputSha256:'d'.repeat(64)};
function storedCurve(pool=true) {
  const operation='jpeg.quality', workers=pool?10:1;
  const batchWorkers=[10,10,8,7,5,10,10,10,10,10,10];
  return {status:'done',operation,backend:'cpu',
    provenance:{operation,backend:'cpu',layout:'segmented',native:'jpeg_quality.py + jpeg_curve.py',
      params:{modelId:'quality-model'},originalSha256:large.inputSha256},
    metrics:{kernel:pool?'global-gray-jpeg-stored-worker-pool':'global-gray-jpeg-stored-serial',
      workers,recompressions:100,sourcePasses:pool?22:200,
      cache:{result:false,scalarHits:0},scheduling:{taskExecutions:1,preflightExecutions:0,ceiling:workers,retry:null},
      maxSourceWindowBytes:384000,codecHeapCapacityBytes:2**24,codecHeapMaximumBytes:2**24,
      encodedStorage:'temporary',maximumEncodedBytes:102400,
      ...(pool&&{elastic:{batchWorkers,batches:11,peakWorkers:10},transportRecoveries:0,totalCodecHeapMaximumBytes:10*2**24})}};
}
test('Stored CPU JPEG receipts distinguish elastic groups, serial work and a reduced pool',()=>{
  for (const pool of [true,false]){
    const r=storedCurve(pool);
    for (const storage of ['memory','temporary','mixed']){
      r.metrics.encodedStorage=storage;
      const q=qualify('auto',r,hw,large);
      assert.equal(q.status,'proven');
      assert.equal(q.actual,'cpu');
      assert.equal(q.jpegReceipt.kernel,r.metrics.kernel);
      assert.equal(q.jpegReceipt.originalSha256,large.inputSha256);
      assert.equal(q.jpegReceipt.encodedStorage,storage);
      assert.deepEqual(q.jpegReceipt.batchWorkers,r.metrics.elastic?.batchWorkers);
      if(pool)assert.notEqual(q.jpegReceipt.batchWorkers,r.metrics.elastic.batchWorkers);
      assert.deepEqual(JSON.parse(JSON.stringify(q)),q);
      assert.equal(qualify('webgpu',r,hw,large).status,'fallback');
      assert.equal(qualify('cpu',{...r,backend:'webgpu'},hw,large).status,'fallback');
    }
  }
  const r=storedCurve();
  Object.assign(r.metrics,{workers:1,sourcePasses:200,totalCodecHeapMaximumBytes:2**24,
    elastic:{peakWorkers:1,batches:100,batchWorkers:Array(100).fill(1)}});
  r.provenance.params.modelId=null;
  assert.equal(qualify('cpu',r,hw,large).status,'proven');
});
test('The padded transition and stored codec capacities come from the actual dimensions',()=>{
  const r=storedCurve(false);
  for (const [height,status] of [[696,'unknown'],[697,'proven']])
    assert.equal(qualify('cpu',r,hw,{...large,height}).status,status);
  r.metrics.maxSourceWindowBytes=576000;
  assert.equal(qualify('cpu',r,hw,{...large,width:6000,height:5000}).status,'proven');
  r.metrics.maxSourceWindowBytes=65500*3*32;
  r.metrics.codecHeapMaximumBytes=2**25;
  assert.equal(qualify('cpu',r,hw,{...large,width:65500,height:60}).status,'proven');
  r.metrics.maxSourceWindowBytes=65501*3*32;
  assert.equal(qualify('cpu',r,hw,{...large,width:65501,height:60}).status,'unknown');
});
test('Stored JPEG counters reject incomplete work, stale inputs, retries and conflicting providers',()=>{
  for(const pool of [true,false]){
    const r=storedCurve(pool),m=r.metrics,s=m.scheduling;
    const bad=pool?[{transportRecoveries:1},{transportRecoveries:undefined},{totalCodecHeapMaximumBytes:2**24},
      {elastic:{}},...([{peakWorkers:9},{batches:10},{batchWorkers:Array(11).fill(9)},
        {batchWorkers:[11,9,8,7,5,10,10,10,10,10,10]},{batchWorkers:'10'}].map(e=>({elastic:{...m.elastic,...e}}))),
      {workers:1,scheduling:{...s,ceiling:1}}]:
      [{workers:2},{sourcePasses:198},{elastic:{}},{transportRecoveries:0},{totalCodecHeapMaximumBytes:2**24},
       {scheduling:{...s,ceiling:2}}];
    for(const delta of [...bad,{cache:{result:false,scalarHits:1}},{recompressions:99},{workers:0},
        {codecHeapMaximumBytes:2**25},{codecHeapCapacityBytes:65536},{codecHeapCapacityBytes:2**24+1},
        {maxSourceWindowBytes:384001},{maximumEncodedBytes:0},{maximumEncodedBytes:4000*2504*2+2049},
        {encodedStorage:'disk'},{experimentalRecompression:true},{qualityZeroAlias:'Q0'},{rowsPerChunk:32},
        {kernel:'global-jpeg-scanlines',rowsPerChunk:32},{actualCpuWork:false},{gpuJobs:1},
        {actualCpuWork:'false'},{gpuExecution:{actualGpuWork:true}},{execution:{sessionRuns:1}},
        {providerExecutions:{observed:true,wasm:1,webgpu:0,unknown:0}},
        {backend:'cpu',sourcePasses:0},{backend:'webgpu'},{scheduling:{...s,taskExecutions:2}},
        {scheduling:{...s,preflightExecutions:1}},{scheduling:{...s,retry:{remainingQualities:3}}}]){
      const q=qualify('cpu',{...r,metrics:{...m,...delta}},hw,large);
      assert.equal(q.status,'unknown',JSON.stringify(delta));
      assert.equal(q.jpegReceipt,undefined);
    }
    for(const patch of [{originalSha256:'a'.repeat(64)},{native:'other'},{params:{modelId:'external'}},
        {params:{modelId:null,recompression:{}}},{layout:'flat'},{backend:'webgpu'}])
      assert.equal(qualify('cpu',{...r,provenance:{...r.provenance,...patch}},hw,large).status,'unknown');
  }
});
