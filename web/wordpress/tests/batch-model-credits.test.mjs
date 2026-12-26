import assert from 'node:assert/strict';
import test from 'node:test';
import {batchModelCredits} from '../sherloq-browser/assets/batch-runner.js';
import {createToolClient} from '../sherloq-browser/assets/tool-client.js';
import {IMPORT_LIMITS,pixelIdentity} from '../sherloq-browser/assets/batch-import.js';

const MiB=1024**2,GiB=1024**3;
const unknown={deviceMemoryGiB:0,heapLimitBytes:0,form:'desktop'};
const credits=(hints,operation='m2.rita')=>batchModelCredits(operation,'maximum',hints);

test('batch M2 uses its parent grant when RAM is unknown and respects smaller explicit limits',()=>{
  assert.deepEqual(credits(unknown),{memoryBudgetBytes:4*GiB,m2MemoryBudgetBytes:4*GiB});
  assert.equal(credits({...unknown,workerLimitBytes:768*MiB}).m2MemoryBudgetBytes,768*MiB);
  assert.deepEqual(credits({...unknown,form:'phone'}),
    {memoryBudgetBytes:4_000_000_000,m2MemoryBudgetBytes:4_000_000_000});
  assert.deepEqual(credits({...unknown,form:'phone',workerLimitBytes:256*MiB}),
    {memoryBudgetBytes:256*MiB,m2MemoryBudgetBytes:256*MiB});
});

test('known resources can lower the M2 grant or raise it up to the pass allowance',()=>{
  assert.equal(credits({deviceMemoryGiB:1}).m2MemoryBudgetBytes,819*MiB);
  assert.equal(credits({deviceMemoryGiB:3}).m2MemoryBudgetBytes,2457*MiB);
  assert.equal(credits({deviceMemoryGiB:32}).m2MemoryBudgetBytes,4*GiB);
  assert.equal(credits({deviceMemoryGiB:32,form:'phone'}).m2MemoryBudgetBytes,4_000_000_000);
  assert.equal(credits({deviceMemoryGiB:32,form:'phone',workerLimitBytes:GiB}).m2MemoryBudgetBytes,GiB);
  const ample=credits({deviceMemoryGiB:32},'ai.generation.spai');
  assert.equal(ample.memoryBudgetBytes,4*GiB+1_815_029_294);
  assert.equal(ample.m2MemoryBudgetBytes,ample.memoryBudgetBytes);
});

// Use the real tool client, substituting only memory counters and the model.
// Neither the declared budget nor the photograph size allocates that many bytes.
async function exercise(t,{budget,expected,form='tablet',limit,fail=false}){
  t.mock.method(globalThis,'fetch',async url=>{
    assert.equal(new URL(url).pathname.split('/').pop(),'integrated-config.json');
    return {json:async()=>({assetBase:'./'})};
  });
  const hints={...unknown,form,workerLimitBytes:limit};
  const file=new Blob(['fixture']);
  const source={id:'original',sha256:'a'.repeat(64),surface:{id:'s',revision:1,width:12,height:10,format:'rgb8'}};
  const memory={budgetBytes:budget,knownHeapCapacityBytes:64*MiB,activeReservationBytes:32*MiB,
    retainedBytes:80*MiB,cacheBytes:16*MiB};
  const events=[];
  const engine={
    capabilities:async()=>({sourceRegions:{},memory:{...memory}}),loadBlob:async()=>source,
    async reserveExternalMemory({bytes}){
      assert.equal(bytes,expected);
      events.push('reserve');
      memory.activeReservationBytes+=bytes;
      return {id:1,bytes};
    },
    async releaseExternalMemory(id){
      assert.equal(id,1);
      events.push('release');
      memory.activeReservationBytes-=expected;
      return true;
    },
    async unload(){},async dispose(){}
  };
  const client=await createToolClient({...credits(hints),resourceHints:hints,engineFactory:()=>engine,
    m2Projection:()=>0,
    async m2Factory({memoryBudgetBytes}){
      assert.equal(memoryBudgetBytes,expected);
      events.push('open');
      if(fail)throw Error('fixture opening failure');
      return {ready:{windowBytes:4*MiB},async analyzeBlob(){
        return {id:1,width:12,height:10,fields:{map:{type:'Float32Array',length:120}}};
      },async metadata(){return {provenance:{originalSourceSha256:source.sha256},metrics:{modelCalls:1}};},
      async release(){},async dispose(){events.push('close');}};
    }});
  try{
    await client.load({id:source.id,blob:file});
    const request=client.run({id:'m2-test',operation:'m2.rita',params:{},backend:'cpu'},{file});
    if(fail)await assert.rejects(request,/fixture opening failure/);
    else if(!expected)await assert.rejects(request,{code:'MEMORY_LIMIT'});
    else await request;
  }finally{await client.dispose();}
  assert.equal(memory.activeReservationBytes,32*MiB);
  assert.deepEqual(events,!expected?[]:form==='desktop'?['open','close']:
    fail?['reserve','open','release']:['reserve','open','close','release']);
}

for(const side of [-1,1]){
  test('tablet deducts heap, owners, cache, reservations and 64 MiB presentation margin '+(side<0?'below':'above')+' 2 GiB',
    t=>exercise(t,{budget:2*GiB+256*MiB+side,expected:2*GiB+side}));
}
test('desktop fast path observes the same deductions without an external lease',
  t=>exercise(t,{form:'desktop',budget:3*GiB,expected:3*GiB-256*MiB}));
test('phone returns the actual grant after an opening failure',
  t=>exercise(t,{form:'phone',budget:3*GiB,limit:GiB,expected:GiB,fail:true}));
test('an exhausted parent grants no minimum and opens no worker',
  t=>exercise(t,{budget:256*MiB,expected:0}));

test('the 150 MP import boundary rejects larger grids before allocation and closes both bitmaps',async()=>{
  assert.equal(IMPORT_LIMITS.pixels,150_000_000);
  const bitmap=globalThis.createImageBitmap,canvas=globalThis.OffscreenCanvas;
  let width=15000,closes=0,attempts=0;
  globalThis.createImageBitmap=async()=>({width,height:10000,close(){closes++;}});
  globalThis.OffscreenCanvas=class {constructor(){attempts++;throw Error('fixture allocation boundary');}};
  try{
    await assert.rejects(pixelIdentity(new Blob()),/fixture allocation boundary/);
    width++;
    await assert.rejects(pixelIdentity(new Blob()),/150 MP/);
    assert.equal(attempts,1);
    assert.equal(closes,2);
  }finally{
    if(bitmap===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=bitmap;
    if(canvas===undefined)delete globalThis.OffscreenCanvas;else globalThis.OffscreenCanvas=canvas;
  }
});
