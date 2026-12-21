// Controlled export envelopes through the actual collection path. No inference.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runMode} from './engine.mjs';
import {hashFile} from './inputs.mjs';
import {detectorScalars} from '../science/traces.mjs';

const blob=new Blob(['encoded input']);
const originalSha256=await hashFile(blob);
const common=['dda','gapl','community-forensics','prl'];
const scalar={score:.25,logit:-1.0986122886681098};
function example(method){
  const alias=common.includes(method);
  const config='ai.generation.'+method,params=alias?{method}:{},operation=alias?'ai.generation.detect':config;
  const row={operation,config,params,sizeMP:1};
  const provenance={operation,originalSha256,backend:'cpu',...(alias&&{params,modelManifestSha256:'c'.repeat(64)})};
  const run={operation,toolId:config,effectiveParams:params,status:'done',provenance,backend:'cpu',
    metrics:{backend:'cpu',usefulWork:{modelShas:['e'.repeat(64)]}},files:['result.json','result-reprise.json']};
  const data={method,decision:true,decisionOperator:'>=',threshold:0.1,private:'forbidden',
    ...(alias?scalar:{scores:{global_logit:scalar.logit,sigmoid_score_uncalibrated:scalar.score,
      global_decision_at_default_threshold:'forbidden'},window_logits:[1,2,3]})};
  return {row,run,doc:{operation,provenance,data,status:'ok',imageId:'forbidden',metrics:{raw:'forbidden'}}};
}
async function collect({row,run,doc}){
  const primary=new Blob([JSON.stringify(doc)]),resume=new Blob(['{"score":0.95,"private":"forbidden"}']);
  const image={width:1000,height:1000,blob,sourceSha256:originalSha256,hash:'d'.repeat(64),runs:[]};
  const artifacts=new Map([[run.files[0],primary],[run.files[1],resume]]);
  const client={
    createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){this.images.length=0;},
      artifacts:{get:key=>artifacts.get(key),dispose:()=>artifacts.clear()}}),
    createBatchRunner:({onProgress})=>({clear(){},run(){
      onProgress({phase:'tool',image});
      image.runs.push(run);
    }})
  };
  const mode=await runMode({timeout:null,collect:true,progress:()=>{},row,
    input:{files:[blob],hashes:[originalSha256],truths:[{}]},recipe:{operation:row.operation},
    entry:{requested:'cpu',backend:'cpu'}},client);
  assert.equal(artifacts.size,0);
  assert.equal(mode.functional,'reported');
  assert.equal(mode.actual,'unknown');
  assert.deepEqual(mode.outputs[0].files.map(f=>f.hash),[await hashFile(primary),await hashFile(resume)]);
  assert(!('detector' in mode.outputs[0].files[1]));
  assert.doesNotMatch(JSON.stringify(mode),/forbidden|decisionOperator|window_logits|threshold/);
  return mode.outputs[0].files[0].detector;
}

test('six scalar exports retain only the native score and logit alongside their file digest',async()=>{
  for(const method of [...common,'spai','bfree']){
    const observed=await collect(example(method));
    assert.deepEqual(observed,{schema:'sherloq.detector-scalars/1',method,...scalar});
  }
});

test('missing evidence, changed identities and malformed exports never borrow another score',async()=>{
  const ex=example('dda'),{row,run,doc}=ex;
  const read=value=>detectorScalars(row,run,new Blob([JSON.stringify(value)]),originalSha256);
  for(const invalid of [{...doc,operation:'wrong'},{...doc,status:'partial'},
    {...doc,data:{...doc.data,method:'prl'}},
    ...[{originalSha256:'a'.repeat(64)},{modelManifestSha256:'e'.repeat(64)},{params:{method:'prl'}}]
      .map(change=>({...doc,provenance:{...doc.provenance,...change}}))]){
    assert.equal((await read(invalid)).omitted,'unbound');
  }
  assert.equal((await read(null)).omitted,'unbound');
  for(const change of [{score:null},{score:'0.3'},{logit:Infinity},{score:true}]){
    assert.equal((await read({...doc,data:{...doc.data,...change}})).omitted,'missing-or-nonfinite');
  }
  assert.equal((await collect({...ex,doc:{...doc,data:{...doc.data,score:null}}})).omitted,'missing-or-nonfinite');
  assert.equal((await detectorScalars(row,run,new Blob(['{']),originalSha256)).omitted,'unreadable');
  const noRead={size:65537,text(){throw Error('should not parse');}};
  assert.equal((await detectorScalars(row,run,noRead,originalSha256)).omitted,'size-limit');
  assert.equal(await detectorScalars({...row,config:'other'},run,noRead,originalSha256),undefined);
  assert.equal(await detectorScalars({...row,operation:'file.digest'},run,noRead,originalSha256),undefined);
});
