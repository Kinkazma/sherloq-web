import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compareReferencePng,inspectPng} from './scientific.mjs';
import {hash,png,OK,BAD,UNKNOWN} from './tests/vectors.mjs';
import {examples,witness} from './tests/reference-examples.mjs';

async function rejected(supplied,candidate,reason) {
  const r=await compareReferencePng(supplied,candidate);
  assert.equal(r.scientific,UNKNOWN,JSON.stringify(r));
  assert.equal(r.status,'inconclusive');
  if(reason)assert.equal(r.reason,reason);
  assert.ok(!JSON.stringify(r).includes('secret'));
}

test('Known-answer reference accepts a different PNG coding and detects one code after a band boundary',async()=>{
  assert.equal((await examples()).length,2);
  const {supplied,candidate,proof}=await witness();
  const r=await compareReferencePng(supplied,candidate);
  assert.equal(r.provenance.evidenceSha256,hash(proof));
  assert.equal(r.contract,'sherloq.png-exact/1');
  assert.equal(r.role,'native');
  assert.equal(r.referenceId,supplied.contract.referenceId);
  assert.equal(r.candidateId,'run-A');
  const copy=new Blob([supplied.file]);
  const b=await compareReferencePng(supplied,{...candidate,id:'run-B',file:copy,png:await inspectPng(copy)});
  assert.equal(b.status,'identical-file');
  assert.equal(b.scientific,OK);
  assert.equal(b.referenceId,r.referenceId);
  assert.equal(b.candidateId,'run-B');
});

test('Qualified Web reference matches a mixed-mode candidate without deriving qualification from its backend',async()=>{
  const {supplied,candidate}=await witness();
  supplied.contract.referenceRole='qualified-web';
  candidate.mode='mixed';candidate.actual='mixed';
  const report=await compareReferencePng(supplied,candidate);
  assert.equal(report.scientific,OK);
  assert.equal(report.referenceBackend,'cpu');
  assert.equal(report.candidateBackend,'mixed');
  assert.equal(report.sameBackend,false);
  candidate.actual='unknown';
  const unseen=await compareReferencePng(supplied,candidate);
  assert.equal(unseen.sameBackend,null);
  assert.equal(unseen.scientific,OK);
});

test('No current run, duplicate identity, missing contract field or forged reference role receives a pass',async()=>{
  const {supplied,candidate}=await witness(),c=supplied.contract;
  await rejected(null,candidate,'missing-reference');
  await rejected(candidate,candidate);
  await rejected({...supplied,role:'current'},candidate,'conflicting-reference-role');
  await rejected({...supplied,file:candidate.file},candidate,'missing-or-reused-reference');
  await rejected(supplied,{...candidate,id:c.referenceId},'missing-or-reused-reference');
  await rejected(supplied,{...candidate,role:'native'},'invalid-candidate');
  for(const field of Object.keys(c)){
    const contract={...c};delete contract[field];
    await rejected({...supplied,contract},candidate,'invalid-reference-contract');
  }
  for(const overrides of [
    {type:'png'}, {version:'1'}, {extra:'secret'}, {referenceRole:'current'}, {referenceRole:'truth'},
    {referenceId:'secret/path'}, {operation:''}, {params:[]}, {params:{channel:NaN}}, {domain:'whole'},
    {model:'v1'}, {auxiliarySha256:'not-a-sha'}, {width:0}, {height:65536}, {bitDepth:16}, {colorType:3},
    {domain:hash('domain')+':16-1-result'}, {domain:hash('domain')+':0-64-mask'},
    {domain:hash('domain')+':0-0-scope'}
  ])await rejected({...supplied,contract:{...c,...overrides}},candidate);
});

test('Origin must be declared separately and cannot be the PNG digest or an unverified backend label',async()=>{
  const {supplied,candidate}=await witness(),c=supplied.contract;
  for(const overrides of [{independent:false},{backend:'unknown'},{backend:'AUTO'},{backend:'current'},
    {producer:'secret/address'},{revision:''},{evidenceSha256:c.referenceSha256},
    {evidenceSha256:'abc'}, {path:'secret'}]){
    const provenance={...c.provenance,...overrides};
    await rejected({...supplied,contract:{...c,provenance}},candidate,'invalid-reference-provenance');
  }
});

test('A valid PNG for a different source, view, model, auxiliary or export remains outside the contract',async()=>{
  const {supplied,candidate}=await witness(),c=supplied.contract;
  for(const overrides of [{operation:'other'},{variant:'other'}, {params:{space:'rgb',channel:1}},
    {params:{space:'rgb',channel:0,extra:true}}, {inputSha256:hash('other')},
    {domain:hash('view')+':0-1-result'}, {domain:c.domain.replace('result','mask')},
    {domain:c.domain.replace(':0-1-',':0-2-')}, {domain:c.domain.replace(':0-1-',':1-1-')},
    {auxiliarySha256:hash('database')}, {model:hash('weights')},{modelRequired:true},
    {partial:true},{stale:true},{error:'secret'},{complete:false}])
    await rejected(supplied,{...candidate,...overrides});
  const identity={operation:'comparison.image',variant:'comparison.image'};
  Object.assign(candidate,identity);
  Object.assign(c,identity);
  await rejected(supplied,candidate,'mismatch-auxiliarySha256');
  c.auxiliarySha256=candidate.auxiliarySha256=hash('second');
  assert.equal((await compareReferencePng(supplied,candidate)).scientific,OK);
});

test('Invalid reference bytes or geometry never penalize a candidate, even if the bytes differ',async()=>{
  const {supplied,candidate}=await witness({changed:true}),c=supplied.contract;
  const corrupt=new Blob([supplied.file.slice(0,-1)]);
  await rejected({...supplied,file:corrupt},candidate,'unreadable-reference-png');
  await rejected({...supplied,contract:{...c,width:5}},candidate,'reference-layout-mismatch');
  await rejected({...supplied,contract:{...c,referenceSha256:hash('stale')}},candidate,'reference-sha256-mismatch');
  await rejected(supplied,{...candidate,file:corrupt},'unreadable-candidate-png');
  await rejected(supplied,{...candidate,png:{...candidate.png,hash:hash('stale')}},'stale-export');
});

test('Wrong candidate bounds, type or an isolated alpha change fail an otherwise complete pair',async()=>{
  const {supplied,candidate}=await witness();
  async function check(file){
    const r=await compareReferencePng(supplied,{...candidate,file,png:await inspectPng(file)});
    assert.equal(r.scientific,BAD);
    return r;
  }
  assert.equal((await check(png(33,4,Array(33*4*3).fill(0)))).status,'wrong-shape');
  const rgba=Array(4*33*4).fill(255);
  const file=png(4,33,rgba,4);
  assert.equal((await check(file)).status,'different-png-type');
  supplied.file=file;
  supplied.contract.colorType=6;
  supplied.contract.referenceSha256=(await inspectPng(file)).hash;
  rgba[3]=254;
  const diff=await check(png(4,33,rgba,4));
  assert.equal(diff.alphaChanged,1);
  assert.equal(diff.changedPixels,1);
  assert.equal(diff.rmse,0);
});

test('Admission snapshots contract data and candidate parameters before asynchronous reads',async()=>{
  const {supplied,candidate}=await witness();
  const pending=compareReferencePng(supplied,candidate);
  supplied.contract.provenance.producer='secret';
  supplied.contract.params.channel=1;
  candidate.params.channel=2;
  const r=await pending;
  assert.equal(r.scientific,OK);
  assert.equal(r.provenance.producer,'node-known-answers');
});
