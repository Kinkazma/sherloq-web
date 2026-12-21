// Fabricated traces exercise the verifier only. Browser jobs exercise SHERLOQ.
import test from 'node:test';
import assert from 'node:assert/strict';
import {validScenario,checkBatch,batchTiming} from './batch.mjs';

const hashes=['a','b','c'].map(c=>c.repeat(64));
const finals=Array.from({length:6},(_,slot)=>({slot,inputSha256:hashes[slot%3],
  exportSha256:String(slot).repeat(64),evidenceSha256:(10+slot).toString(16).repeat(64)}));
const tools=['file.digest','file.hex'];
test('Input preparation is charged exactly once, including failed starts',()=>{
  assert.deepEqual(batchTiming(1750.5,50),{total:1750.5,mode:1700.5});
  assert.deepEqual(batchTiming(40),{total:40,mode:40});
  for (const n of [-1,101,NaN]) assert.throws(()=>batchTiming(100,n),RangeError);
});
function trace(scenario){
  const error=scenario==='error-resume',cancel=scenario==='cancel-resume',resume=cancel||error;
  const initial=cancel?[0,1,2,3]:[0,1,2,3,4,5];
  const before=finals.filter(c=>initial.includes(c.slot)&&!(error&&c.slot===4));
  return structuredClone({schema:'sherloq.batch-check/1',scenario,tools,initial,before,
    firstTicks:initial.map(i=>i+1),resumeTicks:resume?[1,2,3,4,5,6]:[],
    retried:error?[4]:cancel?[4,5]:[],retained:resume?before.map(c=>c.slot):[],
    incomplete:error?[1]:cancel?[1,2]:[],failed:error?[4]:[],interventions:resume?1:0,cancelled:cancel,
    diagnostics:error?[{slot:4,code:'QUALIFICATION_WRITE_FAILURE'}]:[],complete:true,
    guardCalls:0,wrongPlan:'BATCH_RESUME_MISMATCH',samePlan:true,
    final:finals.map(x=>({...x,oracle:'PASSED'}))});
}

test('Fixed front door excludes private sources, unplanned tasks, oversized or non-CPU cases',()=>{
  const row={kind:'batch',config:'batch.resume',operation:'batch.resume',runnable:true,
    id:'batch.resume-error-resume-1mp',fixture:'noise-chart',series:[112,113,114],sizeMP:1,
    params:{tools,scenario:'error-resume'}};
  const good={row,modes:['cpu']};
  assert(validScenario(good));
  for (const change of [{sizeMP:10},{series:[1,2,3]},{sample:'x'},{fixture:'photo'},
      {params:{scenario:'other',tools}},{params:{scenario:'error-resume',tools:tools.toReversed()}}])
    assert(!validScenario({...good,row:{...row,...change}}));
  assert(!validScenario({...good,sample:{}}));
  assert(!validScenario({...good,modes:['auto']}));
});

test('Success, one failed export and cancellation have distinct expected traces',()=>{
  for (const scenario of ['nominal','error-resume','cancel-resume']) {
    const sample=trace(scenario);
    assert(checkBatch(sample,hashes).every(c=>c.ok));
    sample.scenario=scenario==='nominal'?'error-resume':'nominal';
    assert(checkBatch(sample,hashes).some(c=>!c.ok));
  }
});

test('Individually reject replay, digest drift, wrong tools, stale evidence and failed oracles',()=>{
  const alterations=[
    ['first-order',b=>b.initial.reverse()],['initial-artifacts',b=>b.before.splice(1,1)],
    ['single-intervention',b=>b.interventions++],['retry-order',b=>b.retried.push(0)],
    ['plan-guard',b=>b.guardCalls++],['same-plan',b=>b.samePlan=false],
    ['reuse-events',b=>b.retained.push(1)],['first-status',b=>b.incomplete.push(2)],
    ['incident',b=>b.diagnostics[0].slot=5],['case',b=>b.tools.reverse()],
    ['preserved-bytes',b=>b.final[0].exportSha256='f'.repeat(64)],
    ['preserved-bytes',b=>b.final[1].evidenceSha256='c'.repeat(64)],
    ['final-status',b=>b.final[4].inputSha256=hashes[0]],
    ['final-oracles',b=>b.final[5].oracle='INCONCLUSIVE']];
  for (const [id,mutate] of alterations) {
    const b=trace('error-resume');mutate(b);
    assert(checkBatch(b,hashes).some(c=>c.id===id&&!c.ok),id);
  }
});
