import test from 'node:test';
import assert from 'node:assert/strict';
import {isDeepStrictEqual} from 'node:util';
import {collectCloneWork} from './traces.mjs';

const dense='tampering.copyMove.dense',sparse='tampering.copyMove.sparse',sha='a'.repeat(64);
function fixture(operation=sparse){
  const params=operation===dense?{profile:'PatchMatch SIFT'}:{algorithm:'SIFT'};
  const provenance={operation,originalSha256:sha,params,backend:'cpu'};
  const stages={features:false,normalized:false,matches:false,groups:false};
  const metrics={cache:{result:false,stages},backend:'cpu'};
  if(operation===dense)Object.assign(metrics,{cache:{result:false,field:false},completedJobs:1,
    completedGpuJobs:0,fieldExecutions:[{coherence:'native-cpu',reusedField:false,matching:{backend:'native-paged'}}]});
  const run={operation:sparse,status:'done',metrics,provenance,params,effectiveParams:params,
    files:['run.json','run.png','run.npz','run-reprise.json']};
  const extraction={family:'SIFT',inputLayout:'source-rows-gray',executions:1,workers:1,retries:0,
    arithmeticModes:['exact-f32-fused-simd-qualified'],recovery:[]};
  const matching={transport:{cpuPairs:991,gpuPairs:0}};
  const detail={method:'sparse',stageCache:stages,extraction,matching};
  const metadata={backend:'cpu',params,candidate_comparisons:991,metadata:detail};
  const doc={schema:'sherloq.batch-evidence/1',operation:sparse,params,effectiveParams:params,
    scientificArrays:'run.npz',provenance,metadata};
  const info={operation,inputSha256:sha,actual:'unknown',declaration:{actual:'unknown',signals:{}}};
  const hybrid=()=>{metrics.backend=provenance.backend=metadata.backend='hybrid'};
  const image={};
  async function check(actual,state,blob){
    await collectCloneWork(info,run,image,blob??new Blob([JSON.stringify(doc)]),isDeepStrictEqual);
    assert.equal(info.actual,actual);
    assert.equal(info.declaration.actual,actual);
    const proof=info.declaration.signals.cloneExecution;
    assert.equal(proof.state,state,JSON.stringify(proof));
    assert(!JSON.stringify(proof).includes('secret'));
    return proof;
  }
  return {run,metrics,stages,extraction,matching,metadata,doc,info,image,check,hybrid};
}

test('ordinary SIFT only accepts completed native work and consistent pair counts',async()=>{
  const f=fixture();
  assert.equal((await f.check('cpu','observed')).cpuPairs,991);
  f.hybrid();
  f.info.declaration.actual='unknown';
  f.matching.transport={cpuPairs:1,gpuPairs:990};
  f.matching.gpu={calls:1,pairs:990,readbackBytes:3960};
  assert.equal((await f.check('mixed','observed')).gpuCalls,1);
  f.matching.gpu.readbackBytes--;
  await f.check('unknown','unknown');
});

test('paged extraction requires evidence of Gaussian work, not the provider alone',async()=>{
  const f=fixture();
  f.hybrid();
  const stage={gaussianProvider:'webgpu',executions:1,pyramidBuilds:1};
  Object.assign(f.extraction,{inputLayout:'global-octave-bases',provider:'webgpu',jobs:[{stages:[stage]}]});
  await f.check('mixed','observed');
  stage.pyramidBuilds=0;
  await f.check('unknown','unknown');
});

test('incomplete and inconsistent observations never promote a CPU label',async()=>{
  for(const change of [
    f=>delete f.extraction.arithmeticModes,f=>f.extraction.executions=0,
    f=>f.extraction.recovery.push({action:'bounded-extraction'}),
    f=>f.doc.scientificArrays='secret.npz',f=>f.doc.schema='other',
    f=>f.doc.provenance={originalSha256:'b'.repeat(64)},f=>f.doc.effectiveParams={},
    f=>f.metadata.candidate_comparisons++,f=>f.run.partial=true,
    f=>f.run.sourceRegionDomain={},f=>f.image.preparation={},
    f=>f.metrics.cache.stages={},f=>f.matching.gpu={calls:1},f=>f.hybrid(),
    f=>f.info.declaration.actual='mixed'
  ]){
    const f=fixture();change(f);await f.check('unknown','unknown');
  }
  class Large extends Blob{get size(){return 2**21}async text(){throw Error('forbidden')}}
  const big=await fixture().check('unknown','unknown',new Large());
  assert.equal(big.omitted,'evidence-size');
});

test('unrelated, reused and cached evidence cannot claim a fresh GPU result',async()=>{
  for(const edit of [f=>f.run.reused=true,f=>f.image.reused=true,f=>f.metrics.cache.result=true,
    f=>f.stages.features=true,f=>f.stages.matches=true]){
    const f=fixture();edit(f);await f.check('unknown','cached');
  }
});

test('dense catalog aliases, fresh dispatch counts and cache boundaries',async()=>{
  const f=fixture(dense),m=f.metrics;
  assert.equal((await f.check('cpu','observed')).cpuFields,1);
  const job={coherence:'native-cpu',reusedField:false,
    matching:{backend:'webgpu-causal16-fronts',propagation:'webgpu',dispatches:6}};
  m.fieldExecutions.push(job);m.completedJobs++;m.completedGpuJobs++;
  f.info.declaration.actual='unknown';
  assert.equal((await f.check('mixed','observed')).dispatches,6);
  m.completedGpuJobs=0;
  await f.check('unknown','unknown');
  job.reusedField=true;
  const cached=await f.check('unknown','cached');
  assert.equal(cached.reusedFields,1);
  assert.equal(cached.dispatches,0);
  job.reusedField=false;m.completedGpuJobs=1;job.matching.dispatches=0;
  await f.check('unknown','unknown');
});
