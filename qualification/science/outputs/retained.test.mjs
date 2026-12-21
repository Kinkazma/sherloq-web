import assert from 'node:assert/strict';
import test from 'node:test';
import {simulateRetained} from './retained-double.mjs';
import {demonstrate,verifyReceipt} from './retained-demo.mjs';

test('same simulated surface codes, independent numerical witnesses, and release failure',async()=>{
  const doc=await demonstrate();
  assert.equal(doc.summary.status,'CONTROL_PASSED');
  assert.equal(doc.summary.accepted,1);
  assert.equal(doc.controls.modelExecutionVerified,false);
  const get=id=>doc.cases.find(c=>c.id===id);
  assert.deepEqual(get('exact').observed,['map','map_alternative','neuron333']);
  assert.equal(get('exact').summary.checkpoints,9);
  assert.equal(get('same-display').codeSha256,get('exact').codeSha256);
  const map=get('same-display').measures.map;
  assert.ok(map.maxAbs>.001);
  assert.equal(map.overTolerance,1);
  assert.equal(map.changedSamples,0);
  assert.equal(map.first.index,12345);
  const score=get('score-drift').measures.score;
  assert.ok(Math.abs(score.maxAbs-.002)<1e-14);
  assert.equal(score.changedSamples,1);
  assert.equal(get('release-failure').summary.numerical,'AGREEMENT');
  assert.equal(get('release-failure').cleanup.candidate,'FAILED');
  assert.equal(get('release-failure').summary.accepted,false);
  assert.ok(!JSON.stringify(doc).includes('private'));
  doc.summary.accepted=7;
  await assert.rejects(verifyReceipt(JSON.stringify(doc)+'\n'),/Replay mismatch/);
});

test('wrong execution, pair, evidence or contract never reads the output fields',async()=>{
  for(const id of ['no-pin','no-evidence','current-reference','evidence-drift','reference-drift',
    'threshold-drift','model-drift','graph-drift','provenance-drift','same-run','domain-drift',
    'rerun','swapped-owner','different-score','missing-field']){
    const {diagnostic:d,totals}=await simulateRetained(id);
    assert.equal(d.summary.accepted,false,id);
    assert.equal(d.summary.numerical,'INCONCLUSIVE',id);
    assert.deepEqual(totals,{reference:1,candidate:1,reads:0,elements:0,workspace:1},id);
    if(id==='same-run')assert.ok(d.summary.outputIssues.includes('same-run'));
    if(id==='model-drift')assert.ok(d.summary.outputIssues.includes('candidate.unbound-modelSha256'));
    if(id==='domain-drift')assert.ok(d.summary.outputIssues.includes('mismatch-domainSha256'));
    if(id==='rerun'||id==='swapped-owner')assert.equal(d.summary.linked,false);
  }
  const {diagnostic:d,totals}=await simulateRetained('no-release');
  assert.equal(totals.reference,1);
  assert.equal(totals.reads,0);
  assert.equal(d.cleanup.candidate,'UNCONFIRMED');
  assert.equal(d.summary.accepted,false);
});

test('a late owner change or an invalid stream defeats an apparent agreement',async()=>{
  const {diagnostic:late}=await simulateRetained('late-change');
  assert.equal(late.summary.numerical,'AGREEMENT');
  assert.equal(late.summary.linked,false);
  assert.equal(late.summary.accepted,false);
  const {diagnostic:bad}=await simulateRetained('stream-drift');
  assert.ok(bad.summary.outputIssues.includes('map.candidate.hash-mismatch'));
  assert.equal(bad.summary.accepted,false);
});

test('a missing public choice stays partial even with complete agreeing arrays',async()=>{
  const {diagnostic:d}=await simulateRetained('partial');
  assert.deepEqual(d.views.observed,['map','map_alternative']);
  assert.deepEqual(d.views.missing,['neuron333']);
  assert.equal(d.views.partial,true);
  assert.equal(d.summary.numerical,'AGREEMENT');
  assert.equal(d.summary.accepted,false);
});

test('FP64 threshold change is refused even inside tolerance',async()=>{
  const {diagnostic:d}=await simulateRetained('decision');
  assert.equal(d.comparison.outputs.score.fidelity,'PASSED');
  assert.equal(d.comparison.outputs.score.decisions,'CHANGED');
  assert.equal(d.summary.accepted,false);
});

test('read interruption, wrong value and failed releases retain independent diagnoses',async()=>{
  for(const id of ['interrupted','release-and-drift','false-release','workspace-failure']){
    const {diagnostic:d,totals:t}=await simulateRetained(id,65521);
    assert.equal(d.summary.accepted,false,id);
    assert.deepEqual([t.workspace,t.reference,t.candidate],[1,1,1]);
    if(id==='interrupted'){
      assert.equal(t.reads,1);
      assert.ok(d.summary.issues.includes('INTERRUPTED'));
    }
    if(id==='release-and-drift'){
      assert.equal(d.summary.numerical,'DIFFERENCE');
      assert.equal(d.cleanup.candidate,'FAILED');
    }
    if(id==='false-release')assert.equal(d.cleanup.reference,'FAILED');
    if(id==='workspace-failure')assert.equal(d.cleanup.workspace,'FAILED');
  }
});
