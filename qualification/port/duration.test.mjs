// Protocol, control and byte-only doubles. No browser, HTTP service or product.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Channel,wire,validJob} from './channel.mjs';
import {uiCase,validTiming} from './frame.mjs';
import {runMode,testCase} from '../browser/engine.mjs';
import {testBatch} from '../browser/batch.mjs';
import {exerciseResidence} from '../browser/residence.mjs';
import {exerciseArchives} from '../browser/archives.mjs';
import {fake,request} from '../tests/archives-doubles.mjs';
import {testStudio} from '../browser/studio.mjs';
import {testViews} from '../browser/views.mjs';
import {testProxy} from '../browser/proxy.mjs';

const attempt='a'.repeat(32),hash='b'.repeat(64),pause=2**32;
const job={attempt,collect:true,timeout:null,modes:['auto'],
  row:{id:'probe',runnable:true,kind:'analysis',config:'file.similarity',fixtureSource:'synthetic'}};
const control=(kind,config,fixture,params)=>({...job,row:{...job.row,kind,config,operation:config,
  fixture,params,sizeMP:1}});
const studio=control('studio','inspection.histogram','color-chart',{scenario:'resize'});
const views=control('views','ela.classic','jpeg-edit',{scenario:'ela-auto'});
const proxy=control('proxy','detail.echo','edges',{});
proxy.row.gesture={field:'radius',values:[1,2]};
const batch={...job,modes:['cpu'],progress:async()=>{},row:{id:'batch.resume-nominal-1mp',
  config:'batch.resume',operation:'batch.resume',kind:'batch',fixture:'noise-chart',series:[112,113,114],
  sizeMP:1,runnable:true,params:{scenario:'nominal',tools:['file.digest','file.hex']}}};
const residence={...job,modes:['cpu'],row:{id:'residence-aba-1mp',kind:'residence',config:'colors.pca',
  operation:'colors.pca',fixture:'color-chart',sizeMP:1,runnable:true,params:{scenario:'aba',sizes:[1,10,1]}}};
const archive={...request('grouped'),timeout:null,collect:true};

function install(t,key,value){
  const saved=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,value});
  t.after(()=>saved?Object.defineProperty(globalThis,key,saved):delete globalThis[key]);
}
function clock(t){
  const delays=[];
  let time=0;
  const advance=()=>{time+=pause;};
  install(t,'performance',{now:()=>time});
  install(t,'labProgress',async()=>advance());
  install(t,'setTimeout',(fn,ms)=>{
    delays.push(ms);
    if(delays.length>20)throw Error('Unexpected repeated poll');
    advance();
    queueMicrotask(fn);
  });
  return {advance,delays};
}

test('null survives JSON, assignment and redelivery only for explicit collection',async t=>{
  install(t,'labProgress',async()=>{});
  for(const [timeout,collect,ok] of [[null,true,true],[null,false,false],[null,undefined,false],
    [null,1,false],[null,'true',false],[undefined,true,false],[0,true,false],[1.5,true,false],
    [2**31,true,false],[Infinity,true,false],[1,false,true],[1,true,true],[2147483647,undefined,true]]){
    const input={...job,timeout,collect};
    assert.equal(validTiming(input),ok);
    assert.equal(validJob(input),ok);
    if(ok)assert.equal((await testCase(input)).results[0].reason,'external-only');
    else await assert.rejects(testCase(input),RangeError);
  }
  const c=new Channel({emit(){}});
  const key=c.open({schema:wire,page:'1'.repeat(32),ready:{}});
  c.assign(job);
  for(let i=0;i<2;i++)assert.deepEqual(JSON.parse(JSON.stringify(c.delivery(key))).job,job);
  c.detach();
});

test('an unrestricted frame still validates the payload and retires the document',async t=>{
  const {advance,delays}=clock(t);
  const host=Object.assign(new EventTarget(),{location:new URL('http://127.0.0.1:8123/lab/')});
  let removed=0;
  host.document={createElement:()=>Object.assign(new EventTarget(),{style:{},remove(){removed++;}}),
    body:{append(frame){
      frame.isConnected=true;
      frame.contentWindow=Object.assign(new EventTarget(),{parent:host,frameElement:frame,location:new URL(frame.src),
        async __sherloqUIFrame(payload,relay){
          advance();
          assert.equal(payload.timeout,null);
          assert.equal(payload.collect,true);
          await relay(attempt,{phase:'watch'});
          return {id:payload.row.id,results:[{requested:'auto'}]};
        }});
      frame.dispatchEvent(new Event('load'));
    }}};
  install(t,'window',host);
  await assert.rejects(uiCase({...studio,collect:false},{},async()=>{}),/FRAME_INPUT/);
  const result=await uiCase(studio,{},globalThis.labProgress);
  assert.equal(result.id,studio.row.id);
  assert.equal(removed,1);
  assert.deepEqual(delays,[]);
});

test('a cancellation by the batch model is not a timer firing in an unrestricted analysis',async t=>{
  const {advance,delays}=clock(t);
  let cancelled=0;
  const input={files:[{}],truths:[{}]};
  const client={
    createBatchImporter:()=>({images:[{width:1000,height:1000,runs:[]}],import:()=>({errors:[]}),
      clear(){this.images.length=0;},artifacts:{dispose(){}}}),
    createBatchRunner:()=>({cancel(){cancelled++;},clear(){},async run(model){
      advance();await Promise.resolve();model.cancelled=true;
    }})
  };
  const args={timeout:null,collect:true,progress:async()=>{},row:{sizeMP:1,config:'file.digest'},input,
    recipe:{},entry:{requested:'cpu',backend:'cpu'}};
  await assert.rejects(runMode({...args,collect:false},client),RangeError);
  const mode=await runMode(args,client);
  assert.equal(mode.error.code,'CANCELLED');
  assert.ok(mode.elapsedMs>=pause);
  assert.equal(cancelled,0);
  assert.deepEqual(delays,[]);
  const timed=await runMode({...args,timeout:123},client);
  assert.equal(timed.error.code,'TIMEOUT');
  assert.equal(cancelled,1);
  assert.deepEqual(delays,[123]);
});

test('batch, residence and archive install no calculation timer, including on early return',async t=>{
  const {advance,delays}=clock(t);
  const missing=async()=>{advance();return null;};
  const {api,ports}=fake(archive,{});
  const b=await testBatch(batch,{makeInputs:missing});
  const r=await exerciseResidence(residence,{}, {input:missing});
  const a=await exerciseArchives({...archive,progress:async()=>advance()},api,ports);
  assert.deepEqual([b,r,a].map(output=>output.results[0].functional),['not-run','not-run','reported']);
  assert.ok([b,r,a].every(output=>output.elapsedMs>=pause&&!output.results[0].error));
  assert.deepEqual(delays,[]);
  await assert.rejects(testBatch({...batch,collect:false}),/BATCH_TIMEOUT/);
  await assert.rejects(exerciseResidence({...residence,collect:false}),/UNSUPPORTED_RESIDENCE_CASE/);
  await assert.rejects(exerciseArchives({...archive,collect:false}),/ARCHIVE_TIMEOUT/);
});

test('UI polling may outlast timer range without overwriting an actual cancellation',async t=>{
  const {delays}=clock(t);
  for(const [operation,input] of [[testStudio,studio],[testViews,views],[testProxy,proxy]]){
    await assert.rejects(operation({...input,collect:false}),RangeError);
    let seen=0;
    const active=input.row.config;
    const controller={input:()=>({source:{width:1000,height:1000},hash}),
      snapshot:()=>({busy:seen++===0,hasReport:true})};
    const shadowRoot={getElementById:id=>id==='canvas'?{getContext:()=>({})}:
      id==='provenance'?{textContent:'{"status":"cancelled"}'}:null};
    const documents=new Map([[active,{controller,panel:{shadowRoot}}]]);
    const mount=()=>({openImage(){},state:{active,documents},closeAll(){documents.clear();}});
    const doubles={mount,openWorkspace:mount,makeInputs:()=>({files:[{}],hashes:[hash],truth:{synthetic:true}})};
    const [mode]=(await operation(input,doubles)).results;
    assert.equal(mode.error?.code,'REPORT_CANCELLED');
    assert.ok(mode.elapsedMs>=pause);
    assert.equal(documents.size,0);
    assert.equal(seen,2);
  }
  assert.deepEqual(delays,[25,25,20]);
});
