import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrace,cloneBoxes} from './traces.mjs';
import {inspectPng} from './scientific.mjs';
import {runMode} from '../browser/engine.mjs';
import {png,hash} from './tests/vectors.mjs';

const pixels=(count)=>Uint8Array.from({length:count},(_,i)=>(i*31+Math.floor(i/41))&255);
test('streamed trace is independent of coding, strips, channels and borrowed memory',async()=>{
  for(const c of [1,2,3,4]){
    const w=143,h=145, data=pixels(w*h*c);
    const a=await inspectPng(png(w,h,data,c),{trace:true});
    const b=await inspectPng(png(w,h,data,c,true),{trace:true});
    assert.notEqual(a.hash,b.hash);
    assert.equal(b.sampleSha256,hash(data));
    assert.deepEqual(b.trace,a.trace);
    assert.equal(a.trace.sum.reduce((u,v)=>u+v),data.reduce((u,v)=>u+v));
    assert.equal(a.trace.energy.reduce((u,v)=>u+v),data.reduce((u,v)=>u+v*v,0));
    const s=createTrace(w,h,c), strip=new Uint8ClampedArray(w*c);
    for(let i=0;i<h;i++){strip.set(data.subarray(i*w*c,(i+1)*w*c));s.add(strip);}
    strip.fill(0);
    assert.deepEqual(s.finish(),b.trace);
    assert.throws(()=>s.finish());
    assert(JSON.stringify(a.trace).length<=5200);
  }
});
test('one changed alpha code after a strip boundary appears in the exact digest and one cell',async()=>{
  const data=pixels(128*128*4);
  const a=await inspectPng(png(128,128,data,4),{trace:true});
  data[4*(128*32+17)+3]^=1;
  const file=png(128,128,data,4);
  const {trace,...b}=await inspectPng(file,{trace:true});
  assert.deepEqual(await inspectPng(file),b);
  assert.notEqual(b.sampleSha256,a.sampleSha256);
  assert.deepEqual(trace.local.flatMap((v,i)=>v!==a.trace.local[i]?[i]:[]),[17]);
  assert.equal(trace.sketch.reduce((s,v,i)=>s+(v-a.trace.sketch[i])**2,0),1);
});
test('tiny traces are omitted, invalid layouts and unfinished inputs are rejected',()=>{
  const t=createTrace(31,2,1);t.add(pixels(62));
  assert.equal(t.finish().omitted,'small-raster');
  assert.throws(()=>createTrace(10,30,5));
  const short=createTrace(75,129,1);
  assert.throws(()=>short.add(pixels(88)));
  assert.throws(()=>short.finish());
  assert.throws(()=>createTrace(80,80,1).finish());
});
test('clone support records boxes only and signals missing or truncated pairs',()=>{
  const p=[[10,20],[30,40],[50,60]],entry={methodKey:'private',polygons:[p,p]};
  const run={entries:[{polygons:[[],[]]},...Array(65).fill(entry)]};
  const r=cloneBoxes(run,100,100);
  assert.deepEqual(r.pairs[0],[[10,20,51,61],[10,20,51,61]]);
  assert.equal(r.invalid,1);assert.equal(r.omitted,2);
  assert(!JSON.stringify(r).includes('private'));
  assert.equal(cloneBoxes({...run,pairSelection:{}},100,100).omitted,'unbound-geometry');
});
test('real collect mode skips local comparison, bounds the trace count and retires the result',async()=>{
  const source=new Blob(['input']), id=hash('input'), files=Array.from({length:9},(_,i)=>'work'+i+'.png');
  const op='detail.gradient', params={a:1};
  const out=png(100,100,pixels(30000)),calls=[];
  const image={blob:source,width:100,height:100,hash:hash('pixels'),sourceSha256:id,
    runs:[{status:'done',operation:op,toolId:op,params,files,metrics:{actualBackend:'cpu'}}]};
  const client={createBatchImporter:()=>({images:[image],import:()=>({errors:[]}),
    artifacts:{get:()=>out,dispose(){calls.push('disposed');}},clear(){calls.push('cleared');}}),
    createBatchRunner:({onProgress})=>({run(){onProgress({phase:'tool',image});},
      clear(){calls.push('unloaded');}})};
  const result=await runMode({progress:async()=>{},row:{config:op,operation:op,params,sizeMP:.01},
    input:{files:[source],hashes:[id],truths:[{}]},entry:{requested:'auto',backend:'auto'},
    recipe:{operation:op},compare(){throw Error('must not compare');},more:true,timeout:null,collect:true},client);
  assert.equal(result.functional,'reported',JSON.stringify(result.error));
  const observed=result.outputs[0].files;
  assert(observed.every(f=>!f.comparison&&!f.readError&&f.sampleSha256===hash(pixels(30000))));
  assert.equal(observed.filter(f=>f.trace).length,8);
  assert.equal(observed.at(-1).traceOmitted,'mode-limit');
  assert.deepEqual(calls,['unloaded','cleared','disposed']);
});
