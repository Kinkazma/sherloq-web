// Real serial/commit state with an in-memory page and a scripted transport.
// No server, navigation, product code or browser automation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {Channel,wire,watchLoopExit} from './channel.mjs';

const first='1'.repeat(32),second='2'.repeat(32),link='a'.repeat(64);
const work=attempt=>({attempt,collect:true,timeout:null,modes:['cpu'],
  row:{id:'probe',runnable:true,kind:'analysis',fixtureSource:'synthetic'}});
const turn=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){
  let resolve;
  const promise=new Promise(done=>{resolve=done;});
  return {promise,resolve};
}
let sequence=0;
async function setup(t,{inject='none',fail=()=>false,drop=()=>false,operation,assign=true,assignSecond=false,initialize}={}){
  const {pageLoop}=await import('./page.mjs?double='+ ++sequence);
  const events=[],errors=[],calls=[],replacements=[],calculations=[],steps=[];
  const channel=new Channel({inject,cut:()=>assert.fail('Unexpected cut'),emit:event=>{
    events.push(event);
    if(event.type==='ready'&&assign)channel.assign(work(first));
  }});
  const page=new EventEmitter(),frame={url:()=>replacements.at(-1)};
  page.mainFrame=()=>frame;
  watchLoopExit(page,channel,(attempt,message,step)=>{
    if(step)steps.push(step);
    errors.push({attempt,message});
  });
  const saved={};
  function install(key,value){
    saved[key]=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  t.after(()=>{
    for(const [k,v] of Object.entries(saved)){
      if(v)Object.defineProperty(globalThis,k,v);else delete globalThis[k];
    }
    assert.equal(globalThis.labProgress,undefined);
  });
  const win={},clock={};
  win.top=win;
  install('window',win);install('document',{body:{}});
  install('isSecureContext',true);install('crossOriginIsolated',true);
  install('location',{hostname:'127.0.0.1',replace(url){
    replacements.push(url);page.emit('framenavigated',frame);
  }});
  install('setTimeout',(fn,ms)=>{if(ms!==4200)queueMicrotask(fn);});
  install('setInterval',fn=>{clock.beat=fn;return clock;});
  install('clearInterval',token=>{if(token===clock)clock.off=true;});
  install('fetch',async(path,{body})=>{
    const request=JSON.parse(body),kind=path.slice('/port/'.length);
    calls.push({kind,request,body});
    if(drop(kind,request,calls))throw Error('Request lost before delivery');
    if(calls.length>40)return {status:403,ok:false};
    let response;
    if(kind==='hello')response=channel.open(request);
    else if(kind==='next')response=channel.delivery(request);
    else if(kind==='confirm'){
      response=channel.delivered(request);
      if(assignSecond&&!channel.job)channel.assign(work(second));
    }else if(kind==='event'){
      const reply=channel.event(request);
      if(channel.pending)channel.commit({token:channel.pending.token,link});
      response=await reply;
    }else throw Error('Bad route');
    if(fail(kind,request,calls))throw Error('private transport error');
    return {ok:true,json:async()=>response};
  });
  const run=()=>pageLoop({initialize:initialize??(async()=>({hardware:{}})),testCase:async job=>{
    calculations.push(job.attempt);
    return operation?operation(job):{id:'probe'};
  }});
  return {events,errors,calls,calculations,replacements,clock,channel,run,steps,frame,page,importEngine:pageLoop};
}

for(const phase of ['hello','next','task','result','confirm']){
  test('exhaustion after four replies at '+phase+' retires only that page',async t=>{
    const broken=(kind,request)=>kind===phase||kind==='event'&&
      (phase==='task'&&request.body.type==='progress'||phase==='result'&&request.body.type==='result');
    const d=await setup(t,{fail:broken,assignSecond:phase==='confirm'});
    await d.run();
    const lost=d.calls.filter(c=>broken(c.kind,c.request));
    assert.equal(lost.length,4);
    assert.equal(new Set(lost.map(c=>c.body)).size,1);
    assert.equal(d.replacements.length,1);
    const expected=phase==='hello'?'startup':phase;
    const active=['hello','next'].includes(phase)?'idle':first;
    assert.equal(d.replacements[0],'about:blank#sherloq-stop/'+d.channel.pageId+'/'+active+'/'+
      expected+(phase==='hello'?'/hello':''));
    assert.deepEqual(d.steps,phase==='hello'?['hello']:[]);
    assert.deepEqual(d.errors,[{attempt:phase==='confirm'?second:first,message:'Page loop stopped '+expected}]);
    assert.equal(d.calculations.length,['result','confirm'].includes(phase)?1:0);
    assert.equal(d.events.filter(e=>e.type==='page-confirmed').length,phase==='confirm'?1:0);
    if(phase==='result')assert.equal(d.channel.endLink,link);
    if(active!=='idle')assert.equal(d.clock.off,true);
  });
}

test('real idle replies do not stop the page or invent an attempt',async t=>{
  const d=await setup(t,{assign:false,fail:(kind,_,calls)=>kind==='next'&&calls.length>3});
  await d.run();
  assert.equal(d.calls.filter(x=>x.kind==='next').length,6);
  assert.deepEqual(d.errors,[{attempt:undefined,message:'Page loop stopped next'}]);
  assert.equal(d.calculations.length,0);
});

test('startup can report a failed initialization before any HTTP greeting',async t=>{
  const d=await setup(t,{initialize:()=>{throw Error('private initialization');}});
  await d.run();
  assert.equal(d.calls.length,0);
  assert.deepEqual(d.errors,[{attempt:undefined,message:'Page loop stopped startup'}]);
  assert.deepEqual(d.steps,['initialize']);
  assert.doesNotMatch(d.replacements[0],/private/);
});

test('a failed import has a fixed step and no exception text, receipt or job',async t=>{
  const d=await setup(t);
  await d.importEngine({get initialize(){throw Error('private value');}});
  assert.deepEqual(d.steps,['import']);
  assert.deepEqual(d.errors,[{attempt:undefined,message:'Page loop stopped startup'}]);
  assert.equal(d.calls.length+d.calculations.length,0);
  assert.doesNotMatch(d.replacements[0],/private/);
  const marker=d.replacements[0].replace(/\/import$/,'');
  const navigate=s=>{
    d.replacements.push(s);
    d.page.emit('framenavigated',d.frame);
  };
  navigate(marker+'/arbitrary');
  navigate(marker.replace('/startup','/next')+'/import');
  assert.equal(d.errors.length,1);
  navigate(marker); // Historical startup marker.
  assert.equal(d.errors.length,2);
  assert.deepEqual(d.steps,['import']);
});

test('injected silence returns without a terminal navigation',async t=>{
  const d=await setup(t,{inject:'silent'});
  await d.run();
  assert.equal(d.replacements.length+d.calculations.length,0);
  assert.equal(d.events.filter(e=>e.type==='page-drill').length,1);
});

for(const recover of [true,false]){
  test('a missed heartbeat alone never aborts a live calculation, recovery='+recover,async t=>{
    let lost=true;
    const gate=deferred(),started=deferred();
    const d=await setup(t,{operation:()=>{started.resolve();return gate.promise;},
      fail:(kind,r)=>kind==='event'&&r.body.detail?.phase==='heartbeat'&&lost});
    const running=d.run();await started.promise;
    d.clock.beat();await turn();
    const pulses=()=>d.calls.filter(c=>c.request.body?.detail?.phase==='heartbeat');
    assert.equal(pulses().length,4);
    assert.equal(d.replacements.length,0);
    assert.equal(d.errors.length,0);
    await globalThis.labProgress(first,{phase:'compute',completed:1});
    assert.equal(d.replacements.length,0);
    assert.equal(pulses().length,8);
    if(recover){
      lost=false;
      d.clock.beat();await turn();
      assert.equal(pulses().length,10);
      assert.equal(pulses()[9].request.body.detail.heartbeatMisses,2);
      assert.equal(d.events.filter(e=>e.detail?.phase==='compute'&&e.detail.completed===1).length,1);
      await globalThis.labProgress(first,{phase:'complete',receipt:'completed:cpu',checkpoint:{output:{}}});
      assert.equal(d.events.filter(e=>e.wire?.kind==='checkpoint').length,1);
      d.channel.inject='silent'; // stop at the next delivery without opening a second job
      const original=d.channel.delivered.bind(d.channel);
      d.channel.delivered=message=>{const response=original(message);d.channel.assign(work(second));return response;};
    }
    gate.resolve({id:'probe'});await running;
    assert.equal(new Set(pulses().slice(0,9).map(e=>e.body)).size,1);
    assert.deepEqual(d.calculations,[first]);
    assert.equal(d.clock.off,true);
    assert.equal(d.channel.completed,recover?1:0);
    assert.deepEqual(d.errors,recover?[]:[{attempt:first,message:'Page loop stopped result after missed heartbeat'}]);
  });
}

test('a direct result after contact resumes retains transport counters without inventing a checkpoint',async t=>{
  let lost=true;
  const gate=deferred(),started=deferred();
  const d=await setup(t,{operation:()=>{started.resolve();return gate.promise;},
    fail:(kind,r)=>kind==='event'&&r.body.detail?.phase==='heartbeat'&&lost});
  const running=d.run();await started.promise;
  d.clock.beat();await turn();
  for(let i=0;i<4;i++)await globalThis.labProgress(first,{phase:'compute',completed:i});
  lost=false;
  d.channel.inject='silent';
  const delivered=d.channel.delivered.bind(d.channel);
  d.channel.delivered=m=>{const response=delivered(m);d.channel.assign(work(second));return response;};
  gate.resolve({id:'probe'});
  await running;
  assert.deepEqual(d.events.find(e=>e.type==='result').result.pageTransport,{heartbeatMisses:5,deferredOmitted:1});
  assert.equal(d.events.filter(e=>e.wire?.kind==='checkpoint').length,0);
  assert.equal(d.channel.completed,1);
  assert.deepEqual(d.calculations,[first]);
});

function endAfterConfirmation(d){
  d.channel.inject='silent';
  const deliver=d.channel.delivered.bind(d.channel);
  d.channel.delivered=m=>{const response=deliver(m);d.channel.assign(work(second));return response;};
}

for(const side of ['drop','fail']){
  test('losing ordinary progress during a calculation preserves the result, '+side,async t=>{
    const gate=deferred(),started=deferred();
    let lost=0;
    const d=await setup(t,{operation:async job=>{
      await globalThis.labProgress(job.attempt,{phase:'initial-result',completed:1});
      started.resolve();
      return gate.promise;
    },[side]:(kind,r)=>kind==='event'&&r.body.detail?.phase==='initial-result'&&++lost<=4});
    const running=d.run();await started.promise;
    assert.equal(d.replacements.length,0);
    assert.equal(lost,4);
    endAfterConfirmation(d);
    gate.resolve({id:'probe'});
    await running;
    const sent=d.calls.filter(c=>c.request.body?.detail?.phase==='initial-result');
    assert.equal(sent.length,5);
    assert.equal(new Set(sent.map(e=>e.body)).size,1);
    assert.equal(d.events.filter(e=>e.detail?.phase==='initial-result').length,1);
    assert.deepEqual(d.events.find(e=>e.type==='result').result.pageTransport,{progressMisses:1});
    assert.equal(d.channel.completed,1);
    assert.deepEqual(d.calculations,[first]);
    assert.deepEqual(d.errors,[]);
  });
}

test('waiting and release events survive a full queue before the next checkpoint',async t=>{
  const gate=deferred(),started=deferred();
  const d=await setup(t,{operation:()=>{started.resolve();return gate.promise;}});
  const running=d.run();await started.promise;
  const edges=[
    {phase:'dependency-wait',pending:1},{phase:'dependency-resumed',pending:0},
    {phase:'resource-wait',waitStage:'waiting',slot:3},{phase:'resource-wait',waitStage:'resumed',slot:3},
    {phase:'dependency-wait',pending:1},{phase:'dependency-cleared',pending:0},
    {phase:'resource-wait',waitStage:'waiting',slot:4},{phase:'resource-wait',waitStage:'cleared',slot:4}
  ];
  const send=detail=>globalThis.labProgress(first,detail);
  for(let i=0;i<3;i++)void send({phase:'compute',completed:i});
  for(const detail of edges)void send(detail);
  d.clock.beat();
  await send({phase:'complete',receipt:'completed:cpu',checkpoint:{output:{}}});
  const signals=d.events.filter(e=>e.detail);
  assert.deepEqual(signals.slice(4,-1).map(e=>e.detail),edges);
  assert.equal(signals.at(-1).wire.kind,'checkpoint');
  assert.equal(signals.filter(e=>e.detail.phase==='heartbeat').length,0);
  endAfterConfirmation(d);gate.resolve({id:'probe'});await running;
  assert.equal(d.channel.completed,1);
  assert.deepEqual(d.errors,[]);
});

test('a lone dependency wait survives a lost heartbeat and all three deferred samples',async t=>{
  let lost=true;
  const gate=deferred(),started=deferred();
  const d=await setup(t,{operation:()=>{started.resolve();return gate.promise;},
    fail:(kind,r)=>kind==='event'&&r.body.detail?.phase==='heartbeat'&&lost});
  const running=d.run();await started.promise;
  d.clock.beat();await turn();
  for(let i=0;i<3;i++)await globalThis.labProgress(first,{phase:'compute',completed:i});
  await globalThis.labProgress(first,{phase:'dependency-wait',pending:1});
  lost=false;
  d.clock.beat();await turn();
  const signals=d.events.filter(e=>e.detail);
  assert.deepEqual(signals.map(e=>e.detail.phase),
    ['page-start','heartbeat','compute','compute','compute','dependency-wait','heartbeat']);
  assert.equal(signals.at(-2).detail.pending,1);
  assert.equal(signals.at(-1).detail.pending,undefined);
  assert(!signals.some(e=>e.wire?.kind==='checkpoint'));
  endAfterConfirmation(d);gate.resolve({id:'probe'});await running;
  assert.equal(d.channel.completed,1);
  assert.deepEqual(d.errors,[]);
});

test('a second loss while sending the deferred queue preserves the serial and order of each phase',async t=>{
  const gate=deferred(),started=deferred();
  let fault='heartbeat';
  const d=await setup(t,{operation:async()=>{started.resolve();return gate.promise;},
    fail:(kind,r)=>kind==='event'&&r.body.detail?.phase===fault});
  const running=d.run();await started.promise;
  d.clock.beat();await turn();
  for(const phase of ['initial-result','compute'])await globalThis.labProgress(first,{phase});
  fault='initial-result';d.clock.beat();await turn();
  assert.equal(d.replacements.length,0);
  fault=null;
  await globalThis.labProgress(first,{phase:'complete',receipt:'completed:cpu',checkpoint:{output:{}}});
  assert.deepEqual(d.events.filter(e=>e.detail).map(e=>e.detail.phase),
    ['page-start','heartbeat','initial-result','compute','complete']);
  const ack=d.events.find(e=>e.wire?.kind==='checkpoint');
  assert.equal(ack.detail.progressMisses,1);
  assert.equal(ack.detail.heartbeatMisses,3);
  assert.equal(ack.wire.serial,5);
  endAfterConfirmation(d);gate.resolve({id:'probe'});await running;
  assert.equal(d.channel.completed,1);
  assert.deepEqual(d.errors,[]);
});

for(const terminal of ['result','checkpoint','partial']){
  test('persistent progress loss never confirms a subsequent '+terminal,async t=>{
    const gate=deferred(),started=deferred();
    const d=await setup(t,{operation:async job=>{
      await globalThis.labProgress(job.attempt,{phase:'initial-result'});
      started.resolve();await gate.promise;
      if(terminal==='checkpoint')await globalThis.labProgress(job.attempt,{phase:'complete',receipt:'completed:cpu',
        checkpoint:{output:{}}});
      if(terminal==='partial')await globalThis.labProgress(job.attempt,{phase:'mode-finished',partial:{output:{}}});
      return {id:'probe'};
    },fail:(kind,r)=>kind==='event'&&r.body.detail?.phase==='initial-result'});
    const running=d.run();await started.promise;
    d.clock.beat();await turn();
    assert.equal(d.replacements.length,0);
    gate.resolve();await running;
    assert.deepEqual(d.calculations,[first]);
    assert.deepEqual(d.errors,[{attempt:first,message:'Page loop stopped '+(terminal==='result'?'result':'task')+
      ' after missed progress'}]);
    assert.equal(d.channel.completed,0);
    assert.equal(d.events.some(e=>e.wire?.kind==='checkpoint'||e.detail?.partial||e.type==='result'),false);
  });
}

test('ignore another page, another attempt, the child frame and an unbound exit',()=>{
  const page=new EventEmitter(),errors=[];
  let url;
  const root={url:()=>url};
  page.mainFrame=()=>root;
  const c=new Channel({emit(){}});
  c.open({schema:wire,page:second,ready:{}});
  c.assign(work(first));
  c.event({session:c.session,serial:1,body:{attempt:first,type:'progress',detail:{phase:'page-start'}}});
  watchLoopExit(page,c,(attempt,message)=>errors.push({attempt,message}));
  const signal='about:blank#sherloq-stop/'+second+'/'+first+'/task';
  for(url of [signal.replace(first,second),signal.replace(second,first),signal+'/extra',
    signal.replace('task','next'),signal.replace(first+'/task','idle/next'),'about:blank','http://127.0.0.1/lab/'])
    page.emit('framenavigated',root);
  url=signal;page.emit('framenavigated',{url:()=>url});
  assert.deepEqual(errors,[]);
  page.emit('framenavigated',root);
  assert.deepEqual(errors,[{attempt:first,message:'Page loop stopped task'}]);
});
