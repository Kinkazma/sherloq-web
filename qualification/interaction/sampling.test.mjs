import test from 'node:test';
import assert from 'node:assert/strict';
import {untilSignal,reading,sampleHistory,finishPending} from './sampling.mjs';

test('a late signal remains reachable and history is constant-size',async()=>{
  const pulses=[];
  const out=await untilSignal(async n=>n===10000?{signal:'publication'}:
    {signal:'sample',busy:n%2===0,preparing:n<40,ms:n*10000,progress:n/10000,
      peak:n===27?1:null,private:'never-returned'},v=>pulses.push(v.ms),3);
  assert.deepEqual(pulses,[0,10000,20000]);
  assert.deepEqual(out.samples,{count:10000,busy:5000,pending:40,min:0,max:1,
    first:{ms:0,busy:true,pending:true,progress:0},last:{ms:99990000,busy:false,pending:false,progress:0.9999}});
  assert.ok(JSON.stringify(out).length<300);
  assert.deepEqual(reading(out),{signal:'publication'});
});

test('immediate and interrupted observations, no artificial deadline or invented progress',async()=>{
  const stopped={signal:'ownership'};
  assert.equal(await untilSignal(()=>stopped),stopped);
  await assert.rejects(untilSignal(n=>{if(n)throw Error('lost');return {signal:'sample'};}),/lost/);
  const history=sampleHistory();
  history.add({ms:NaN,busy:true,progress:Infinity,peak:5});
  const item=history.attach(stopped);
  assert.equal(item.samples.min,null);assert.equal(item.samples.first.ms,null);
  assert.deepEqual(reading(item),stopped);
  for(const change of [{busy:0},{count:0},{max:0.2},{extra:true},{last:{...item.samples.last,pending:true}}])
    assert.throws(()=>reading({...item,samples:{...item.samples,...change}}));
});

test('a late rejected click leaves an already running controller alone through release',async()=>{
  let probes=0;
  const record={controller:{snapshot:()=>({busy:++probes<=240})}};
  const handle={evaluate:(fn,args)=>fn({ownedPanel:()=>record},{...args,interval:0})};
  const answer={status:'failed',reason:'click'};
  await finishPending(handle,answer);
  assert.equal(probes,241);
  assert.equal(answer.releaseSamples.busy,240);
  assert.equal(answer.reason,'click');
  await finishPending({evaluate(){throw Error('private');}},answer);
  assert.equal(answer.releaseUnconfirmed,true);assert.equal(answer.reason,'click');
});
