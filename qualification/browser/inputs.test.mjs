import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {importAnalysis} from './inputs.mjs';

const hash='b'.repeat(64);
const row={sample:'album-005',kind:'analysis',native:[128,96],inputHashes:[hash]};
const input=ext=>({files:[{name:'sample-0.'+ext}],hashes:[hash]});
const state=options=>({snapshot:()=>options});
const legacy=()=>({});
const current=()=>({isImportImage:name=>name==='sample-0.dng'});

test('route every advertised extension without replacing the input',async()=>{
  const keys=JSON.parse(await readFile(new URL('../port/image-extensions.json',import.meta.url)));
  assert.equal(new Set(keys).size,keys.length);
  for(const ext of keys){
    const files=input(ext);
    const calls=[];
    const model={
      images:[{blob:files.files[0],width:128,height:96}],
      import(source){assert.equal(source,files.files); calls.push('batch'); return {errors:[]};}
    };
    const registry=()=>({isImportImage:name=>name==='sample-0.'+ext});
    const receipt=await importAnalysis(model,row,files,state,registry);
    assert.deepEqual(calls,['batch'],ext);
    assert.equal(receipt.automaticOriginal,undefined);
  }
});

test('reject a changed digest, a changed grid and any unbound region',async()=>{
  const source=input('dng');
  for(const patch of [{width:96,height:128},{sourceSha256:'c'.repeat(64)}]){
    const model={importSource:({sourceRegions})=>({...sourceRegions,...patch})};
    await assert.rejects(importAnalysis(model,row,source,state,legacy),/grid or digest/);
  }
  for(const patch of [{width:96,height:128},{blob:{...source.files[0]}}]){
    const model={images:[{width:128,height:96,blob:source.files[0],...patch}],import:()=>({errors:[]})};
    await assert.rejects(importAnalysis(model,row,source,state,current),/grid or digest/);
  }
  for(const patch of [{regions:{}},{files:[...source.files,...source.files]},{hashes:['0'.repeat(64)]}])
    await assert.rejects(importAnalysis({},row,{...source,...patch},state,current),/Unbound/);
  const control=input('png');
  assert.equal(await importAnalysis({import:f=>f},{kind:'analysis'},control,state),control.files);
});

test('only an older importer needs the full-original bridge',async()=>{
  const source=input('dng');
  let calls=0;
  const failed={errors:[{message:'decode failed'}]};
  const model={errors:[],import:()=>failed,importSource({file,sourceRegions}){
    calls++;
    assert.equal(file,source.files[0]);
    assert.deepEqual(sourceRegions,{sourceSha256:hash,width:128,height:96});
    return sourceRegions;
  }};
  await assert.rejects(importAnalysis(model,row,input('zip'),state,current),/format unavailable/);
  assert.equal(await importAnalysis(model,row,source,state,current),failed);
  assert.equal(calls,0);
  assert.equal((await importAnalysis(model,row,source,state,legacy)).automaticOriginal,true);
  assert.equal(calls,1);
});
