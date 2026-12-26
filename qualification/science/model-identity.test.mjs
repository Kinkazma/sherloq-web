import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {observeRoute} from '../browser/backend.mjs';
import {standaloneIdentity,compositeIdentity,dinolizerRecord} from './model-identity.mjs';

const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const graph='1'.repeat(64),code='a'.repeat(64),weights='2'.repeat(64),program='3'.repeat(64);

test('DinoLizer retains the declared map identity only for the matching completed input',()=>{
  const op='m2.dinolizer',n=355550464;
  const run={operation:op,status:'done',provenance:{operation:op,weights,sourceSha256:graph,checkpoint:code,
    stride:128,precision:'FP32',bytes:n,probabilitySha256:program,other:'omit'},
    metrics:{modelBytes:n,actualBackend:'webgpu',gpuExecution:{observed:true,actualGpuWork:true,dispatches:92},
      dispatches:92,readbackBytes:96}};
  const packet=dinolizerRecord(op,run,graph);
  assert.deepEqual(packet,{weights,record:{checkpoint:code,stride:128,precision:'FP32',
    probabilitySha256:program,dispatches:92,readbackBytes:96}});
  assert.equal(dinolizerRecord(op+'-mini',run,graph),undefined);
  assert.equal(dinolizerRecord(op,run,program),undefined);
  for(const partial of [{partial:true},{status:'cancelled'},{error:{}},{exportError:{}},
      {provenance:{...run.provenance,probabilitySha256:null}},
      {metrics:{...run.metrics,dispatches:0}}]){
    assert.equal(dinolizerRecord(op,{...run,...partial},graph),undefined);
  }
});

test('Composite binds the executed model and statistical program without reporting private metadata',async()=>{
  const run={operation:'composite',status:'done',partial:false,params:{quality:0},
    provenance:{modelSha256:'129bafe4f968948b81d7d7cf038f75e3b0d872eee3c309578c4c8b87ec95bbdf',
      checkpointSha256:'746408f6c2b5a197c4a52caea2b978148b7553a41cf4012be388f43995616e11',
      statisticsSourceSha256:'d3f5386ec00efb11cb27d1a7be1b78b6a35b1399341f95f76f9bd5bcd7250899',
      statisticsPolicy:'covariance-floor-v1',other:'do not send'}};
  const model=await compositeIdentity(run,100,hash);
  assert.equal(model.hash,'7668597fb6af39a04cd13539f58e8e355fda7271e62a7e8ff61d6f9af0e7dc90');
  assert.equal(model.identity.quality,100);
  assert(!JSON.stringify(model).includes('do not send'));
  for(const q of [0,50,102,NaN,null,undefined,true,'100'])
    assert.equal(await compositeIdentity(run,q,hash),undefined);
  for(const field of ['modelSha256','checkpointSha256','statisticsSourceSha256','statisticsPolicy']){
    const r=structuredClone(run);delete r.provenance[field];
    assert.equal(await compositeIdentity(r,100,hash),undefined);
  }
  for(const invalid of [{operation:'jpeg.comprint'},{status:'error'},{partial:true},{exportError:'error'}])
    assert.equal(await compositeIdentity({...run,...invalid},100,hash),undefined);
});

for(const [operation,key,id] of [
  ['m2.trufor-mini2p','truforMini2P','trufor-mini2p'],['m2.trufor-v3','truforV3','trufor-v3-r48']
]){
  function run(){
    return {operation,status:'done',partial:false,
      metrics:{execution:{sessionRuns:1,graphVerifiedSha256:graph}},
      provenance:{[key]:{id,operation,graphSha256:graph,
        codeIdentity:{schema:'sherloq.useful-work-code/1',sha256:code}},
        noiseprintAssetSha256:weights,noiseprintProgramSha256:program}};
  }
  test(operation+' binds model inputs independently of implementation',async()=>{
    const r=run(),base=await standaloneIdentity(operation,r,hash);
    assert.equal(base.hash,hash([id,graph,weights,program]));
    assert.equal(base.identity.code,code);
    r.provenance[key].codeIdentity.sha256='b'.repeat(64);
    const changed=await standaloneIdentity(operation,r,hash);
    assert.equal(changed.hash,base.hash);
    assert.notEqual(changed.identity.code,base.identity.code);
  });
  test(operation+' needs a complete, matching execution',async()=>{
    for(const change of [
      r=>r.status='error',r=>r.partial=true,r=>r.operation='other',
      r=>r.metrics.execution.sessionRuns=0,r=>r.metrics.execution.graphVerifiedSha256=code,
      r=>r.provenance[key].id='other',r=>r.provenance[key].operation='other',
      r=>r.provenance[key].codeIdentity.schema='unrelated',r=>delete r.provenance.noiseprintAssetSha256
    ]){
      const r=run();change(r);assert.equal(await standaloneIdentity(operation,r,hash),undefined);
    }
  });
}
test('queue, provider statistics and requested route do not attest a backend',()=>{
  const counts={submitted:10,confirmed:8,providerBufferCreates:7,providerBufferBytes:8192,
    gpuPeakBytes:1024,bufferReuses:6,intermediateReuses:5};
  const providers={observed:true,webgpu:4,wasm:0,unknown:0};
  const r=observeRoute({backend:'webgpu',metrics:{providerExecutions:providers,
    execution:{sessionRuns:1,v3Queue:{...counts,diagnostic:'omit',scratch:new Uint8Array(8)}}}});
  assert.equal(r.actual,'unknown');
  assert.deepEqual(r.signals.providerExecutions,providers);
  assert.deepEqual(r.signals.v3Queue,counts);
  assert(!('v3Queue' in observeRoute({}).signals));
});
