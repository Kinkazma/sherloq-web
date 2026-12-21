// Only numeric events and opaque importer doubles, no browser or network.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runMode} from './engine.mjs';
import {trackPanel} from './proxy.mjs';
import {followDependencies,workReporter} from './lifecycle.mjs';

test('engine forwards inner counters and both sides of a wait without forwarding raw event data',async()=>{
  const events=[];
  const client={
    createBatchImporter:()=>({images:[{width:1000,height:1000,runs:[]}],import:()=>({errors:[]}),
      clear(){this.images.length=0;},artifacts:{dispose(){}}}),
    createBatchRunner:({onProgress})=>({clear(){},run(model){
      for(const detail of [{phase:'inference',completed:0,total:8},{phase:'inference',completed:4,total:8},
        {phase:'resource-wait',waitStage:'waiting'},{phase:'resource-wait',waitStage:'resumed'}])
        onProgress({phase:'kernel',detail:{...detail,operation:'private',token:'private',error:{key:'private'}}});
      model.cancelled=true;
    }})
  };
  await runMode({timeout:null,collect:true,progress:d=>events.push(d),row:{sizeMP:1,config:'file.digest'},
    input:{files:[{}],truths:[{}]},recipe:{},entry:{requested:'auto',backend:'cpu'}},client);
  const [a,b,c,d]=events.filter(e=>e.slot);
  assert.equal(a.slot,b.slot);
  assert.deepEqual([a.completed,b.completed,b.total],[0,4,8]);
  assert.deepEqual([c.waitStage,d.waitStage],['waiting','resumed']);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('changes of source or attempt never share a comparison scope',()=>{
  const events=[],send=workReporter(event=>events.push(event));
  send({phase:'x',fraction:.2,groupAttempt:1},0);
  send({phase:'x',fraction:.3,groupAttempt:2},0);
  send({phase:'x',fraction:.4,groupAttempt:2},1);
  send({phase:'x',fraction:NaN},1);
  send({phase:'query',index:56,samples:90,elapsed:50},1);
  assert.deepEqual(events.map(x=>x.slot),[1,2,3]);
});

test('alternating groups keep their own baseline, sampling interval and attempt',t=>{
  t.mock.method(globalThis.performance,'now',()=>40);
  const events=[],send=workReporter(e=>events.push(e));
  const state=n=>send({phase:'automatic-state',state:{
    states:{privateA:'running',privateB:'running'},attempts:{privateA:n,privateB:1}}},2);
  const pulse=(group,completed)=>send({phase:'step',detail:{completed,total:16}},2,{group});
  state(1);
  for(let i=0;i<600;i++){
    pulse('privateA',i===0?0:1);
    pulse('privateB',i===0?8:9);
  }
  state(2);pulse('privateA',2);pulse('privateB',10);
  assert.deepEqual(events.map(e=>[e.slot,e.groupSlot,e.groupAttempt,e.completed]),
    [[1,1,1,0],[2,2,1,8],[1,1,1,1],[2,2,1,9],[3,1,2,2]]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

const running=n=>({phase:'automatic-state',state:{states:{d2prl:'running'},attempts:{d2prl:n}}});
const graph=(n,completed,overrides)=>({phase:'strict-fragment-unet',group:'d2prl',
  groupAttempt:n,attempt:n,fragmentIndex:0,fragments:2,fragmentId:'private-id',
  id:'private-invocation-'+n,completed,total:892,...overrides});

test('one graph keeps an opaque ordinal and sparse evidence for a repeated interval',t=>{
  t.mock.method(globalThis.performance,'now',()=>40);
  const events=[],send=workReporter(e=>events.push(e));
  send(running(1),5);
  for(const n of [1,888])send(graph(1,n),5);
  send(running(2),5);
  for(const n of [1,2,887,888,888,889,890,891,892,892])send(graph(2,n),5);
  assert.deepEqual(events.map(e=>[e.slot,e.seriesSlot,e.completed]),[
    [1,1,1],[1,1,888],[2,1,1],[2,1,2],[2,1,888],[2,1,889],[2,1,892]]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('a fragment, owner, total or graph change cannot reuse a comparison ordinal',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  send(running(1),1);send(running(1),2);
  for(const patch of [{},{fragmentId:'private-other'},{fragmentIndex:1},{fragments:3},
    {total:893},{jobId:'private-job'}])send(graph(1,1,patch),1);
  send(graph(1,1),2);
  assert.deepEqual(events.map(e=>e.seriesSlot),[1,2,3,4,5,6,7]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('ordinary U-Net graphs require the same inference zone and attempt scope',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  const zone=(attempt,name,index)=>send({phase:'unet',group:'d2prl',groupAttempt:attempt,attempt,
    stage:'inference',zone:name,zoneIndex:index,totalZones:2,completed:3,total:892});
  for(const n of [1,2]){
    send(running(n));
    zone(n,'private-a',0);zone(n,'private-b',1);zone(n,undefined,0);
  }
  assert.deepEqual(events.map(e=>e.seriesSlot),[1,2,undefined,1,2,undefined]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('ambiguous and out-of-order attempts leave ordinary samples unpaired',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  send(graph(1,1));
  send(running(1));
  for(const patch of [{fragmentId:null},{fragmentIndex:2},{groupAttempt:undefined},
    {attempt:3},{phase:'patchmatch-iteration'},{completed:null,fraction:.3},
    {total:0},{group:'another-group'}])send(graph(1,2,patch));
  send(running(2));send(running(1));send(graph(2,3));
  assert.ok(events.length>3);
  assert.ok(events.every(e=>!('seriesSlot' in e)));
});

test('at most 32 graph identities, never recycled after stream eviction',t=>{
  let time=0;
  t.mock.method(globalThis.performance,'now',()=>time);
  const events=[],send=workReporter(e=>events.push(e));
  send(running(1));
  for(let i=0;i<34;i++){time+=1100;send(graph(1,1,{fragmentIndex:i,fragmentId:'frag-'+i,fragments:34}));}
  assert.equal(events.length,34);
  assert.deepEqual(events.slice(-3).map(e=>e.seriesSlot),[32,undefined,undefined]);
});

test('V3 reopening twice does not imply two restored units, even with full sample slots',t=>{
  t.mock.method(globalThis.performance,'now',()=>40);
  const events=[],send=workReporter(e=>events.push(e));
  const signal=(phase,completed,total,attempt,rowsDone,restoredUnits,owner=1)=>
    send({phase:'trufor-v3-'+phase,completed,total,attempt,rowsDone,restoredUnits,
      recoveryStage:'private',error:'private'},owner);
  // Only the numerical sequence from a recorded interrupted 30 MP run.
  signal('recover-block-1.0.0',0,1,1,0,0);
  signal('recover-block-1.0.0',1,1,2,0,0);
  signal('attention-1.0.0',38250,1875000,2,17,1);
  signal('recover-block-1.0.0',0,1,2,29,1);
  signal('recover-block-1.0.0',1,1,3,29,1);
  assert.deepEqual(events.map(x=>[x.v3Step,x.attempt,x.rowsDone,x.restoredUnits]),[
    ['recover',1,0,0],['recover',2,0,0],['work',2,17,1],['recover',2,29,1],['recover',3,29,1]]);
  assert.ok(events.every(e=>e.v3Slot===1));
  for(let i=0;i<32;i++)send({phase:'unit'+i,completed:0,total:1});
  signal('recover-block-1.0.0',1,1,2,0,0,2);
  signal('resumed-block-1.0.0',1,1,2,12,1,2);
  assert.deepEqual(events.slice(-2).map(x=>[x.v3Slot,x.v3Step,x.rowsDone,x.restoredUnits]),
    [[2,'recover',0,0],[2,'resumed',12,1]]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('V3 evidence does not inherit unrelated or malformed counters',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  for(const [index,patch] of [{rowsDone:-1},{restoredUnits:NaN},{attempt:0},{phase:'v3-other'}].entries())
    send({phase:'trufor-v3-score',completed:1,total:1,attempt:1,rowsDone:0,restoredUnits:0,...patch},index);
  assert.equal(events.length,4);
  assert.ok(events.every(e=>!('v3Slot' in e||'restoredUnits' in e||'rowsDone' in e)));
});

test('wait edges match the owner, group, resource and attempt independently',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  const wait=(group,stage,attempt=1,requestId=3)=>send({phase:'resource-wait',
    resource:'private/key',stage,attempt,requestId,group},1);
  wait('a','waiting');wait('b','waiting');wait('a','waiting');wait('a','waiting',1,4);
  wait('a','resumed',2);wait('a','resumed');wait('b','resumed');wait('a','resumed',1,4);
  assert.deepEqual(events.map(e=>[e.slot,e.waitStage]),[
    [1,'waiting'],[2,'waiting'],[3,'waiting'],[1,'resumed'],[2,'resumed'],[3,'resumed']]);
  assert.doesNotMatch(JSON.stringify(events),/private/);
});

test('a replaced group attempt retires only that group’s prior wait',()=>{
  const events=[],send=workReporter(e=>events.push(e));
  const state=(first,status='running')=>send({phase:'automatic-state',
    state:{states:{first:status},attempts:{first,second:1}}});
  state(1);
  for(const group of ['first','second'])send({phase:'resource-wait',group,stage:'waiting'});
  state(2);
  send({phase:'resource-wait',group:'first',stage:'waiting'});
  state(1,'failed');
  send({phase:'resource-wait',group:'second',stage:'resumed'});
  send({phase:'resource-wait',group:'first',stage:'resumed'});
  assert.deepEqual(events.map(e=>[e.groupSlot,e.waitStage]),
    [[1,'waiting'],[2,'waiting'],[1,'cleared'],[1,'waiting'],[2,'resumed'],[1,'resumed']]);
});

test('duplicate first readings do not hide an increase, idle panels reset the comparison',()=>{
  const events=[];
  globalThis.labProgress=(_,e)=>events.push(e);
  try{
    const panel=trackPanel('attempt');
    for(const n of [0,0,0,.2])panel.sample('result',{busy:true,progress:n});
    panel.sample('result',{busy:false,progress:1});
    panel.sample('result',{busy:true,progress:.4});
    assert.deepEqual(events.map(e=>[e.slot,e.panel]),[[1,0],[1,.2],[2,.4]]);
  }finally{delete globalThis.labProgress;}
});

test('an owned dependency wait is distinct from an HTTP incident, a retry or the end of another request',()=>{
  let notify;
  const events=[],context='01234567-aaaa-bbbb-cccc-abcdefabcdef';
  const stop=followDependencies(e=>events.push(e),{subscribe(fn){notify=fn;return ()=>{notify=null;};}});
  const event=(kind,id,key='private')=>notify({kind:'dependency.'+kind,key,context,
    dependencyWaitOwner:{schema:'sherloq.dependency-wait-owner/1',requestId:id,familyId:null,context}});
  event('failed',1);event('wait',1);event('retry',1);event('resumed',2);event('resumed',1,'other');event('resumed',1);
  event('wait',2);event('cancelled',2);
  stop();
  assert.deepEqual(events,[{phase:'dependency-wait',pending:1},{phase:'dependency-resumed',pending:0},
    {phase:'dependency-wait',pending:1},{phase:'dependency-cleared',pending:0}]);
  assert.equal(notify,null);
});
