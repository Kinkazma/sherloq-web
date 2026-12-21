import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createOutputDiagnostic,verifyOutputDiagnostic,DIAGNOSTIC} from './diagnostic.mjs';

const cli=fileURLToPath(new URL('./diagnostic.mjs',import.meta.url));
const root=fileURLToPath(new URL('../../',import.meta.url));
const digest=body=>createHash('sha256').update(JSON.stringify(body)).digest('hex');
const original=await createOutputDiagnostic();
const sample=id=>original.cases.find(x=>x.id===id);
const run=(args,input='')=>spawnSync(process.execPath,[cli,...args],
  {input,encoding:'utf8',cwd:root,timeout:15000,maxBuffer:131072});
const verified=proc=>{
  assert.equal(proc.status,0,proc.stderr);
  assert.equal(proc.stderr,'');
  const doc=JSON.parse(proc.stdout);
  assert.equal(doc.verified,true);
  assert.equal(doc.summary.status,'CONTROL_PASSED');
  return doc;
};
const rejected=(proc,reason)=>{
  assert.equal(proc.status,1);
  assert.equal(proc.stdout,'');
  assert.deepEqual(JSON.parse(proc.stderr),{schema:DIAGNOSTIC,verified:false,reason});
};

test('fixed suite distinguishes expected failures from a failed control',async()=>{
  const {sha256,...body}=original;
  assert.equal(sha256,digest(body));
  assert.equal(original.schema,DIAGNOSTIC);
  assert.equal(original.summary.exitCode,0);
  assert.equal(original.summary.cases,13);
  assert.equal(new Set(original.cases.map(c=>c.id)).size,13);
  assert.deepEqual(original.summary.failed,[]);
  assert.deepEqual(original.summary.statuses,{AGREEMENT:3,DIFFERENCE:3,INCONCLUSIVE:7});
  assert.equal(original.usage.modelsExecuted,0);
  assert.equal(original.usage.imagesRead,0);
  assert.equal(original.usage.deployment,'NOT_ASSESSED');
  assert.equal(original.usage.independentReference,false);
  assert.ok(original.cases.every(c=>c.matched && c.resources.valid));
  assert.ok(JSON.stringify(original).length<16384);
  assert.doesNotMatch(JSON.stringify(original),/Float32Array|\.mjs|\/Users\/|file:|data:|readInto/);
  assert.deepEqual(original,await createOutputDiagnostic());
  assert.deepEqual((await verifyOutputDiagnostic(original)).summary,original.summary);
});

test('bitwise equality, inclusive tolerance and a constant field are distinguished',()=>{
  const exact=sample('exact'),boundary=sample('boundary'),constant=sample('constant');
  assert.equal(exact.measures.map.bitwiseEqual,true);
  assert.equal(exact.measures.score.maxAbs,0);
  assert.equal(exact.reviewRequired,false);
  assert.equal(boundary.measures.map.bitwiseEqual,false);
  assert.equal(boundary.measures.map.maxAbs,original.contract.map.tolerance);
  assert.equal(boundary.measures.map.overTolerance,0);
  assert.equal(boundary.decisions,'UNCHANGED');
  assert.equal(constant.status,'AGREEMENT');
  assert.equal(constant.reviewRequired,true);
  assert.deepEqual(constant.constantMaps,['confidence.reference','confidence.candidate']);
});

test('one FP64 step can change the decision even when FP32 would hide it',()=>{
  const c=sample('decision-only');
  assert.equal(c.fidelity,'PASSED');
  assert.equal(c.status,'DIFFERENCE');
  assert.equal(c.measures.score.maxAbs,2**-54);
  assert.equal(Math.fround(.5-c.measures.score.maxAbs),.5);
  assert.equal(c.measures.map.maxAbs,2**-25);
  assert.deepEqual(c.inversions.map(e=>[e.field,e.index,e.xy,e.reference,e.candidate]),[
    ['map',2,[2,0],true,false],['confidence',3,[0,1],false,true],['score',0,null,true,false]
  ]);
  assert.ok(c.inversions.every(e=>e.threshold===.5 && e.withinTolerance));
});

test('one position can change two decisions, with field-specific denominators',()=>{
  const c=sample('localized');
  assert.deepEqual(c.measures.map.firstOverTolerance,{index:5,xy:[2,1]});
  assert.equal(c.measures.map.maxAbs,.875);
  assert.equal(c.measures.map.mae,.875/6);
  assert.equal(c.measures.map.changedSamples,1);
  assert.deepEqual(c.inversions.map(e=>[e.threshold,e.withinTolerance]),[[.5,false],[.75,false]]);
  const {map,confidence,score}=original.summary.byMeasure;
  assert.equal(map.overTolerance,1);
  assert.equal(map.changedSamples,2);
  assert.equal(map.decisionChanges,3);
  assert.deepEqual(map.thresholds,[{threshold:.5,negativeToPositive:0,positiveToNegative:2,
    withinTolerance:1},{threshold:.75,negativeToPositive:0,positiveToNegative:1,withinTolerance:0}]);
  assert.equal(confidence.thresholds[0].negativeToPositive,1);
  assert.equal(score.thresholds[0].positiveToNegative,1);
  assert.deepEqual([map.elements,confidence.elements,score.elements],[42,42,8]);
  for(const field of [map,confidence,score])assert.equal(field.measured+field.unavailable,13);
});

test('invalid data, missing raw fields and mismatched inputs stay distinguishable',()=>{
  const invalid=sample('invalid-candidate'),reference=sample('invalid-reference');
  assert.equal(invalid.status,'DIFFERENCE');
  assert.equal(invalid.measures.map,null);
  assert.equal(invalid.invalid[0].nan,1);
  assert.equal(invalid.invalid[1].outOfRange,1);
  assert.equal(reference.status,'INCONCLUSIVE');
  assert.equal(reference.invalid[0].side,'reference');
  assert.equal(reference.invalid[0].negativeInfinity,1);
  const mismatch=sample('different-domain'),missing=sample('missing-fields');
  for(const c of [mismatch,missing]){
    assert.equal(c.resources.reads,0);
    assert.deepEqual(c.measures,{map:null,confidence:null,score:null});
  }
  assert.equal(missing.resultSha256,null);
  assert.match(mismatch.resultSha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(sample('wrong-hash').issues,['confidence.candidate.hash-mismatch']);
  assert.deepEqual(sample('short-read').issues,['map.candidate.hash-mismatch','map.candidate.invalid-values']);
  assert.equal(sample('short-read').invalid[0].first.index,5);
});

test('cancellation and rejected cleanup cannot produce a positive comparison',()=>{
  assert.equal(sample('exact').resources.buffers,2);
  assert.equal(sample('exact').resources.reads,8);
  assert.equal(sample('interrupted').resources.reads,2);
  assert.equal(sample('release-error').resources.rejected,1);
  for(const c of [sample('interrupted'),sample('release-error')]){
    assert.equal(c.status,'INCONCLUSIVE');
    assert.equal(c.resources.closed,4);
    assert.equal(c.resultSha256,null);
  }
  assert.deepEqual(original.summary.resources,{valid:13,readersClosed:50,releaseErrors:1});
});

test('all raw reports are invariant across tail, single-value and oversized windows',async()=>{
  for(const n of [1,3,5,262144]){
    const doc=await createOutputDiagnostic({blockElements:n});
    assert.notEqual(doc.sha256,original.sha256);
    assert.deepEqual(doc.summary,original.summary);
    assert.deepEqual(doc.cases.map(c=>c.resultSha256),original.cases.map(c=>c.resultSha256));
    assert.equal(doc.cases[0].resources.reads,4*Math.ceil(6/n));
  }
  for(const n of [0,null,'4',1.25,262145])
    await assert.rejects(createOutputDiagnostic({blockElements:n}),/invalid-block-size/);
});

test('replay rejects changed cases, measurements and claims even after a fresh hash',async()=>{
  const changed=structuredClone(original);
  changed.summary.status='CONTROL_FAILED';
  await assert.rejects(verifyOutputDiagnostic(changed),/changed-receipt/);
  for(const mutate of [
    d=>d.cases.pop(),d=>d.cases.reverse(),d=>d.cases[0].measures.map.maxAbs=1,
    d=>d.cases[2].inversions[0].withinTolerance=false,d=>d.contract.score.thresholds[0]=.4,
    d=>d.usage.deployment='PASSED',d=>d.summary.resources.releaseErrors=0,
    d=>d.cases[0].vectorSha256='a'.repeat(64),d=>d.implementationSha256='b'.repeat(64),
    d=>d.cases[0].unexpected='sensitive'
  ]){
    const {sha256,...body}=structuredClone(original);mutate(body);
    await assert.rejects(verifyOutputDiagnostic({...body,sha256:digest(body)}),/replay-mismatch/);
  }
});

test('CLI validates a bounded stdin receipt and rejects ambiguous or truncated data',()=>{
  const proc=run(['run','--block-elements','1']);
  assert.equal(proc.status,0);
  const result=verified(run(['verify','-'],proc.stdout));
  assert.equal(result.blockElements,1);
  assert.equal(result.replayBlockElements,4);
  assert.equal(result.sha256,JSON.parse(proc.stdout).sha256);
  assert.equal(verified(run(['check'])).sha256,original.sha256);
  rejected(run(['verify','-'],proc.stdout.replace('{"schema":','{"schema":"bad","schema":')),
    'noncanonical-receipt');
  rejected(run(['verify','-'],proc.stdout.slice(0,-2)),'invalid-json');
  rejected(run(['verify','-'],' '.repeat(65537)),'receipt-too-large');
  rejected(run(['run','--block-elements','0']),'invalid-arguments');
  rejected(run(['run','--block-elements','262145']),'invalid-block-size');
});

test('CLI writes one small receipt, verifies it on disk and never overwrites it',async()=>{
  const dir=await mkdtemp(fileURLToPath(new URL('./.output-control-',import.meta.url)));
  const path=join(dir,'receipt.json');
  try{
    const generated=verified(run(['run','--out',path]));
    assert.equal(generated.sha256,original.sha256);
    assert.deepEqual(verified(run(['verify',path])),generated);
    rejected(run(['run','--out',path]),'file-exists');
    assert.equal(await readFile(path,'utf8'),JSON.stringify(original)+'\n');
  }finally{await rm(path,{force:true});await rm(dir,{recursive:true});}
});
