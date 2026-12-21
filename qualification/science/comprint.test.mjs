import {test} from 'node:test';
import assert from 'node:assert/strict';
import {comprintFingerprint} from './model-identity.mjs';
import {runMode} from '../browser/engine.mjs';
import {hashFile} from '../browser/inputs.mjs';

const operation='jpeg.comprint',schema='sherloq.comprint-fingerprint/1';
const blob=new Blob(['encoded']),originalSha256=await hashFile(blob);
const shape={width:512,height:512,inputSha256:originalSha256};
const config={operation,toolId:operation,status:'done',params:{},provenance:{operation,originalSha256},
  files:['result.json']};
const part={index:0,x:0,y:0,width:512,height:512,sha256:'b'.repeat(64)};
const plane={schema,dtype:'f32le',scope:'plane',width:512,height:512,parts:[part]};
const contexts={...plane,scope:'contexts',width:256,height:128,parts:[
  {...part,width:100,height:64},{...part,width:100,height:64,x:110,y:32,index:1}]};
const take=(v,extra={},run={})=>comprintFingerprint({...config,...run,
  metrics:{comprintFingerprint:v,...extra}},shape);

test('only allowlisted scalar metadata identifies the FP32 plane or its contexts',()=>{
  assert.deepEqual(take({...plane,private:'forbidden',parts:[{...part,data:['forbidden']}]}),
    {...plane,source:'execution'});
  assert.deepEqual(take(contexts),{...contexts,source:'execution'});
  assert.equal(take({...plane,dtype:'f32be'}).dtype,'f32be');
  for(const item of [{status:'error'},{partial:true},{operation:'different'},{exportError:'error'}])
    assert.equal(take(plane,{},item),undefined);
  assert.equal(take(undefined),undefined);
  assert.equal(take(plane,{}, {provenance:{operation,originalSha256:'c'.repeat(64)}}).omitted,'unbound');
});

test('the origin distinguishes both kinds of reuse from a direct observation',()=>{
  const hit={cachedComputation:{comprintFingerprint:plane}};
  assert.equal(take(undefined,hit).source,'cachedComputation');
  assert.equal(take(plane,{cache:{neural:true},execution:[]}).source,'cachedComputation');
  assert.equal(take(plane,{cache:{neural:true},execution:[{}]}).source,'execution');
  assert.equal(take(plane,hit).omitted,'ambiguous-source');
});

test('part limits, nonlocal, missing or malformed pieces never leak arrays',()=>{
  const {parts,...base}=contexts;
  const omission={...base,omitted:'part-limit',count:17};
  assert.deepEqual(take(omission),{...omission,source:'execution'});
  for(const v of [null,{},base,{...omission,count:16},{...omission,parts},{...plane,scope:'unknown'},
    {...plane,width:513},{...plane,width:511},{...plane,dtype:'raw'},{...plane,parts:[]},
    {...contexts,parts:Array(17).fill(part)},...[
      {x:1},{y:-1},{width:511},{height:1.5},{sha256:'bad'},{index:1}
    ].map(delta=>({...plane,parts:[{...part,...delta}]}))])
    assert.deepEqual(take(v),{schema,source:'execution',omitted:'invalid-metadata'});
});

test('the real collector attaches direct and cached identities to their own output, without comparing',async()=>{
  for(const cached of [false,true]){
    const data={comprintFingerprint:plane};
    const metrics={usefulWork:{modelShas:['e'.repeat(64)]},...(cached?{cachedComputation:data}:data)};
    const image={width:512,height:512,blob,sourceSha256:originalSha256,hash:'d'.repeat(64),
      runs:[{...config,metrics}]};
    const client={createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),clear(){},
      artifacts:{get:()=>new Blob(['{}']),dispose(){}}}),
      createBatchRunner:({onProgress})=>({clear(){},run(){onProgress({phase:'tool',image});}})};
    const result=await runMode({timeout:null,collect:true,progress:()=>{},
      row:{config:operation,operation,sizeMP:.262144,params:{}},recipe:{operation},
      input:{files:[blob],hashes:[originalSha256],truths:[{}]},entry:{requested:'auto',backend:'auto'},
      compare(){throw Error('comparison on station');}},client);
    assert.equal(result.functional,'reported');
    assert.deepEqual(result.outputs[0].comprintFingerprint,
      {...plane,source:cached?'cachedComputation':'execution'});
    assert.equal(result.actual,'unknown');
  }
});
