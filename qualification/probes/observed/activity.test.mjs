// Only the observer crosses this isolated JS realm. No network, workspaces
// or browser timers. A page evaluation must have answered to earn a pulse.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createContext,runInContext} from 'node:vm';
import {observeWorkspace,watchInterface} from './activity.mjs';

const turn=()=>new Promise(resolve=>setImmediate(resolve));
const pending=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const uuid=n=>String(n).repeat(8)+'-aaaa-bbbb-cccc-123456789012';
const context=uuid(1),family=uuid(2),key='private-resource?token=forbidden';
const owner=(requestId=1,familyId=family)=>({schema:'sherloq.dependency-wait-owner/1',requestId,familyId,context});
const detail={code:'DEPENDENCY_DOWNLOAD_FAILED',message:'private-failure',stack:'private-stack',
  details:{status:404,requestedURL:key}};
const dependency=(kind,who=owner(),patch={})=>({kind:'dependency.'+kind,context,key,
  dependencyWaitOwner:who,error:detail,...patch});
const retirement={kind:'dependency.owner-retired',familyId:family,retirement:'worker-terminate-returned',
  diagnosticRetirementOnly:true,resourceAcknowledged:false};
const observe=Symbol.for('sherloq.lab.observe'),read=Symbol.for('sherloq.lab.read');
const runtime=Symbol.for('sherloq.runtime.context');
function safe(data){
  const json=JSON.stringify(data);
  assert.doesNotMatch(json,/private-|forbidden|requestedURL|stack|dependencyWaitOwner/);
  assert.ok(!json.includes(context)&&!json.includes(family));
}

function realm(){
  const listeners=new Set();
  const button={getClientRects(){return this.noBox?[]:[{}];},click(){assert.fail('retry clicked');}};
  const banner={...button,querySelectorAll:s=>{assert.equal(s,'button.primary');return [button];}};
  const world=createContext({queueMicrotask,document:{getElementById:id=>id==='dependency-retry'?banner:null},
    getComputedStyle:el=>({visibility:el.visibility??'visible'})});
  runInContext('globalThis.top=globalThis',world);
  const attach=()=>{world[runtime]={subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);}};};
  const emit=(...events)=>events.forEach(e=>{for(const receive of listeners)receive(e);});
  const evaluate=(fn,arg)=>{world.arg=arg;return structuredClone(runInContext('('+fn.toString()+')(arg)',world));};
  const inspect=last=>structuredClone(world[read](last));
  return {world,button,banner,listeners,attach,emit,evaluate,inspect};
}

test('only the main document binds, including a late runtime, once per page',()=>{
  const r=realm(),child=realm();
  child.world.top={};child.attach();child.evaluate(observeWorkspace);
  assert.equal(child.listeners.size,0);
  assert.equal(child.world[observe],undefined);
  r.evaluate(observeWorkspace);
  assert.equal(r.inspect().attached,false);
  r.attach();r.world[observe]();r.evaluate(observeWorkspace);r.world[observe]();
  assert.equal(r.listeners.size,1);
  assert.equal(r.inspect(true).attached,true);
  assert.equal(r.listeners.size,0);
  for(const name of [observe,read])assert.equal(r.world[name],undefined);
});

test('a cancellation or resumption affects only the same family, context, request and key',async()=>{
  const r=realm();r.attach();r.evaluate(observeWorkspace);
  let wake=0;r.world.sherloqWaitNotice=async()=>{wake++;};
  r.emit(dependency('wait'),dependency('cancelled'));await turn();
  assert.equal(wake,0);
  r.emit(dependency('wait',owner(2)),dependency('wait',owner(3)),dependency('wait',owner(2,null)));
  await turn();
  assert.equal(wake,1);
  r.emit(dependency('retry'),dependency('wait-inactive-owner'),dependency('resumed',owner(2,uuid(4))),
    dependency('ready',owner(2),{key:'other'}),dependency('cancelled',{...owner(2),context:uuid(4)},{context:uuid(4)}));
  assert.equal(r.inspect().pending,3);
  r.emit(dependency('ready',owner(3)),dependency('resumed',owner(2)),dependency('cancelled',owner(2)));
  const a=r.inspect();
  assert.deepEqual([a.waits,a.pending,a.retries,a.resumed,a.cancelled,a.inactive],[4,1,1,2,1,1]);
  assert.equal(a.httpStatus,404);
  assert.equal(a.code,detail.code);safe(a);
  r.emit(dependency('cancelled',owner(2,null)));
  assert.equal(r.inspect().pending,0);
  assert.ok(!('code' in r.inspect()));
});

test('only the complete worker retirement removes its own waiting family',()=>{
  const r=realm();r.attach();r.evaluate(observeWorkspace);
  r.emit(dependency('wait'),dependency('wait',owner(2)),dependency('wait',owner(3,uuid(3))),
    dependency('wait',owner(4,null)));
  for(const change of [{familyId:null},{retirement:'stopping'},{diagnosticRetirementOnly:false},{resourceAcknowledged:true}]){
    r.emit({...retirement,...change});
    assert.equal(r.inspect().pending,4);
  }
  r.emit(retirement,retirement,dependency('wait-inactive-owner'));
  const a=r.inspect();
  assert.deepEqual([a.retired,a.pending,a.inactive,a.resumed,a.cancelled],[2,2,1,0,0]);
});

test('final reading preserves the outstanding count but suppresses a queued wakeup',async()=>{
  const r=realm();r.attach();r.evaluate(observeWorkspace);
  let wake=0;r.world.sherloqWaitNotice=async()=>{wake++;};
  r.emit(dependency('wait'));
  const last=r.inspect(true);
  await turn();
  assert.equal(last.pending,1);
  assert.equal(wake,0);
  assert.equal(r.listeners.size,0);
  safe(last);
});

test('unbound notices and diagnostic counters are distinct, bounded and free of private fields',()=>{
  const r=realm();r.attach();r.evaluate(observeWorkspace);
  r.emit({kind:'uncaught',level:'error'},{kind:'unhandledrejection',level:'error'},
    dependency('failed',owner(),{level:'warning'}),dependency('wait-inactive-owner'));
  for(const invalid of [null,owner(0),owner(1.5),owner(1,'x'),{...owner(),schema:'old'},{...owner(),context:uuid(3)}])
    r.emit(dependency('wait',invalid));
  r.emit(dependency('wait',owner(),{key:'x'.repeat(4097)}));
  const a=r.inspect();
  assert.deepEqual([a.uncaught,a.rejections,a.errors,a.warnings,a.failures,a.inactive,a.unbound,a.pending],
                   [1,1,2,1,1,1,7,0]);
  for(let i=1;i<=35;i++)r.emit(dependency('wait',owner(i),{error:{code:'private-resource',details:{status:900}}}));
  const b=r.inspect();
  assert.deepEqual([b.waits,b.pending,b.omitted,b.code,b.httpStatus],[35,32,3,null,null]);
  safe(b);
});

function driver(t){
  const r=realm(),page=new EventEmitter(),frame={},timer={active:false,unref(){}};
  const op=pending(),guard={},sent=[],job={attempt:'a'.repeat(32)},waits=[];
  r.attach();
  t.mock.method(globalThis,'setInterval',fn=>{timer.tick=fn;timer.active=true;return timer;});
  t.mock.method(globalThis,'clearInterval',token=>{if(token===timer)timer.active=false;});
  let gone=false;
  page.mainFrame=()=>frame;page.isClosed=()=>gone;
  page.exposeBinding=async(name,callback)=>{
    page.notify=callback;
    r.world[name]=async()=>callback({page,frame});
  };
  page.addInitScript=async()=>{};
  page.evaluate=async(fn,arg)=>{
    if(gone){page.invalidRead=true;throw Error('Closed');}
    if(page.readNext){const next=page.readNext;page.readNext=null;return next();}
    return r.evaluate(fn,arg);
  };
  const start=()=>watchInterface(page,job,guard,msg=>sent.push(structuredClone(msg)),()=>op.promise,
    data=>{waits.push(data);return 'held';});
  const stop=kind=>{gone=true;page.emit(kind);};
  const done=()=>{
    assert.equal(timer.active,false);
    assert.equal(page.listenerCount('close')+page.listenerCount('crash'),0);
    assert.equal(page.invalidRead,undefined);
    if(!gone)assert.equal(r.listeners.size,0);
    safe({guard,sent,waits});
  };
  return {...r,start,stop,done,page,frame,timer,op,guard,sent,waits};
}

test('a live dependency is signalled but only a visible owned retry ends observation',async t=>{
  const d=driver(t),result=d.start();await turn();
  d.page.notify({page:{},frame:d.frame});d.page.notify({page:d.page,frame:{}});
  await turn();assert.equal(d.sent.length,0);
  d.emit(dependency('failed'),dependency('wait-inactive-owner'));
  await d.timer.tick();
  d.banner.hidden=true;d.emit(dependency('wait'));await turn();
  d.banner.hidden=false;d.button.disabled=true;await d.timer.tick();
  d.button.disabled=false;d.button.visibility='hidden';await d.timer.tick();
  d.button.visibility='visible';d.button.noBox=true;await d.timer.tick();
  assert.deepEqual(d.sent.filter(m=>m.detail.phase==='heartbeat').map(m=>m.detail),
    Array(5).fill({phase:'heartbeat',source:'page'}));
  assert.deepEqual(d.sent[2].detail,{phase:'dependency-wait',requested:'auto',pending:1});
  assert.equal(d.waits.length,0);
  d.button.noBox=false;await d.timer.tick();
  assert.equal(await result,'held');
  assert.equal(d.waits.length,1);
  assert.equal(d.guard.runtime.pending,1);
  assert.equal(d.guard.runtime.retryButtons,1);
  assert.deepEqual(d.sent.at(-1),{type:'progress',attempt:'a'.repeat(32),
    detail:{phase:'dependency-wait',requested:'auto',observation:{runtime:d.waits[0]}}});
  d.op.resolve('late');await d.timer.tick();await d.world.sherloqWaitNotice();await turn();
  assert.equal(d.sent.length,7);
  d.done();
});

test('only active numeric panel readings survive, with a new scope after idle',async t=>{
  const d=driver(t),result=d.start();await turn();
  let reading;
  const controller={snapshot:()=>({...reading,report:'private-report'})};
  d.world.labWorkspace={state:{active:'private-document',documents:new Map([['private-document',{controller}]])}};
  for(const [busy,progress] of [[true,.1],[true,.3],[false,.4],[true,.5]]){
    reading={busy,progress};
    await d.timer.tick();
  }
  assert.deepEqual(d.sent.filter(e=>e.detail.phase==='panel-sample').map(e=>[e.detail.slot,e.detail.panel]),
    [[1,.1],[1,.3],[2,.5]]);
  d.op.resolve('done');await result;d.done();
});

test('a timer alone, rejected reads, and posts arriving after the result give no progress',async t=>{
  const d=driver(t),result=d.start();await turn();
  d.page.readNext=()=>Promise.reject(Error('reload'));await d.timer.tick();
  const held=pending();d.page.readNext=()=>held.promise;
  const tick=d.timer.tick();await turn();assert.equal(d.sent.length,0);
  d.emit(dependency('wait'),dependency('cancelled'));d.op.resolve('done');
  assert.equal(await result,'done');
  held.resolve({attached:true,pending:1,retryButtons:1});await tick;
  assert.equal(d.guard.runtime.cancelled,1);
  assert.equal(d.waits.length+d.sent.length,0);
  d.done();
});

test('a notice during a pending sample causes a fresh read of the owner and button',async t=>{
  const d=driver(t),result=d.start();await turn();
  const held=pending(),initial=d.inspect();
  d.page.readNext=()=>held.promise;
  const tick=d.timer.tick();
  d.emit(dependency('wait'));await turn();
  assert.equal(d.sent.length,0);
  held.resolve(initial);await tick;await turn();
  assert.deepEqual(d.sent.map(e=>e.detail.phase),['heartbeat','dependency-wait']);
  assert.equal(await result,'held');
  d.done();
});

test('an exception in the operation releases the subscription too',async t=>{
  const d=driver(t),result=d.start();await turn();
  d.op.reject(Error('gesture'));await assert.rejects(result,/gesture/);
  d.done();
});

for(const kind of ['close','crash'])test('loss of page stops observation on '+kind,async t=>{
  const d=driver(t),result=d.start();await turn();
  d.stop(kind);
  const outcome=result.then(()=>null,e=>e.message);
  assert.equal(await Promise.race([outcome,turn().then(()=>false)]),'Page unavailable');
  d.done();
});
