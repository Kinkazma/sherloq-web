import test from 'node:test';
import assert from 'node:assert/strict';
import {createParameterPreviewSession} from '../sherloq-browser/assets/parameter-preview-session.js';
import {createAdaptivePreview,reportAdaptivePreviewComputed,reportAdaptivePreviewPresented} from '../sherloq-browser/assets/adaptive-preview.js';
const drain=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
const payload=(plan,milliseconds)=>({metrics:{adaptivePreview:{token:plan.token,milliseconds,pixels:plan.pixels,setupMilliseconds:0,cold:false}}});

test('superseded drafts cannot calibrate or paint, then two current slow frames restore the cost budget',async()=>{
 const adaptive=createAdaptivePreview({targetMs:50,fallbackMs:50,initialSide:256,persist:false});
 const bounds={key:'computed-contract/continuous',width:328,height:280};
 const plans=[],gates=[],shown=[],observed=[],painted=[];
 const elapsed=plan=>10+plan.pixels*.024;
 const session=createParameterPreviewSession({
  preview:event=>{
   const plan=adaptive.plan(bounds);
   plans.push(plan);
   return new Promise(resolve=>gates.push({resolve,event,plan}));
  },
  computed:answer=>observed.push(reportAdaptivePreviewComputed(answer.metrics)),
  show:(answer,event,owner)=>{
   shown.push(event.value);
   const {milliseconds}=answer.metrics.adaptivePreview;
   painted.push(reportAdaptivePreviewPresented(answer.metrics,{milliseconds,displayMilliseconds:10}));
   return {presented:owner.isCurrent()};
  },
  commit:()=>{}
 });
 const complete=gate=>gate.resolve(payload(gate.plan,elapsed(gate.plan)));
 try{
  session.handle({phase:'begin'});
  session.handle({phase:'preview',value:0});
  assert.ok(elapsed(plans[0])>500);
  for(let value=1;value<=10;value++){
   const previous=gates.at(-1);
   session.handle({phase:'preview',value});
   complete(previous);
   await drain();
  }
  assert.equal(plans.length,11);
  assert.deepEqual(shown,[]);
  assert.deepEqual(observed,[]);
  for(const plan of plans){
   assert.equal(plan.pixels,plans[0].pixels);
   assert.equal(plan.token.priorSamples,0);
  }
  complete(gates.at(-1));
  await session.settled();
  assert.deepEqual(shown,[10]);
  assert.equal(painted[0].qualityPolicy.overloadCount,1);
  session.handle({phase:'preview',value:11});
  assert.equal(plans.at(-1).pixels,plans[0].pixels);
  complete(gates.at(-1));
  await session.settled();
  assert.deepEqual(shown,[10,11]);
  assert.deepEqual(observed,[null,null]);
  assert.equal(painted[1].qualityPolicy.reductionKind,'hard');
  const next=adaptive.plan(bounds);
  assert.equal(next.token.priorSamples,2);
  assert.ok(next.pixels<plans[0].pixels);
  assert.ok(elapsed(next)<=50);
  session.handle({phase:'begin'});
  session.handle({phase:'preview',value:12});
  assert.equal(plans.at(-1).pixels,next.pixels,'The next gesture reuses the measured grid');
  complete(gates.at(-1));
  await session.settled();
  assert.deepEqual(shown,[10,11,12]);
 }finally{session.dispose();}
});

test('a fast unpainted draft cannot justify increasing resolution',()=>{
 const adaptive=createAdaptivePreview({initialSide:32}),a=adaptive.plan({key:'computed-contract/fast',width:1024,height:768});
 assert.equal(reportAdaptivePreviewComputed(payload(a,2).metrics),null);const b=adaptive.plan({key:'computed-contract/fast',width:1024,height:768});assert.equal(b.pixels,a.pixels);assert.equal(b.token.priorSamples,0);
});

test('cold initialization and cached costs cannot enlarge an unpainted draft',()=>{
 const adaptive=createAdaptivePreview({initialSide:32}),cold=adaptive.plan({key:'computed-contract/cold',width:1024,height:768});
 assert.equal(reportAdaptivePreviewComputed({token:cold.token,milliseconds:200,setupMilliseconds:195,cold:true}),null);
 assert.equal(adaptive.plan({key:'computed-contract/cold',width:1024,height:768}).pixels,cold.pixels);
 const cached=adaptive.plan({key:'computed-contract/cached',width:1024,height:768});
 adaptive.observe(cached,{milliseconds:2});const next=adaptive.plan({key:'computed-contract/cached',width:1024,height:768});
 assert.equal(reportAdaptivePreviewComputed({token:next.token,milliseconds:200,cached:true}),null);
 assert.equal(adaptive.plan({key:'computed-contract/cached',width:1024,height:768}).pixels,next.pixels);
});

test('paint replaces an explicit compute sample once and late responses cannot erase it',()=>{
 const adaptive=createAdaptivePreview({persist:false});
 const bounds={key:'computed-contract/paint',width:1024,height:768};
 const older=adaptive.plan(bounds),a=adaptive.plan(bounds),answer=payload(a,180);
 assert.equal(reportAdaptivePreviewComputed(answer.metrics),null);
 assert.equal(adaptive.plan(bounds).token.priorSamples,0);
 const cost=adaptive.observe(a,{milliseconds:180});
 assert.equal(cost.calibration.samples,1);
 assert.equal(cost.calibration.painted,false);
 assert.equal(cost.qualityPolicy.completedEvidence,false);
 const painted=reportAdaptivePreviewPresented(answer.metrics,{milliseconds:200,displayMilliseconds:20});
 assert.equal(painted.calibration.samples,1);
 assert.equal(painted.calibration.painted,true);
 assert.equal(painted.calibration.lastMs,200);
 assert.equal(painted.calibration.overhead,20);
 assert.equal(reportAdaptivePreviewComputed(answer.metrics),null);
 assert.equal(reportAdaptivePreviewPresented(answer.metrics,{milliseconds:900}),null);
 assert.equal(adaptive.observe(a,{milliseconds:180,completed:true}),null);
 assert.equal(adaptive.observe(older,{milliseconds:900,completed:true}),null);
 assert.equal(reportAdaptivePreviewPresented(payload(older,900).metrics,{milliseconds:900}),null);
 const next=adaptive.plan(bounds);
 assert.equal(next.token.priorSamples,1);
 assert.equal(next.token.priorCalibration.painted,true);
 assert.equal(next.token.priorCalibration.lastMs,200);
 assert.equal(next.token.priorCalibration.overhead,20);
 assert.equal(next.qualityPolicy.overloads,0);
});

test('a completed draft cannot calibrate after reset, disposal, release or a new hold',async()=>{
 for(const reason of ['source-change','tool-change','dispose','commit','new-hold']){
  let resolve;const observed=[],shown=[],commits=[],session=createParameterPreviewSession({preview:()=>new Promise(r=>resolve=r),computed:r=>observed.push(r),show:r=>shown.push(r),commit:()=>commits.push(1)});
  session.handle({phase:'begin'});session.handle({phase:'preview',value:1});
  if(reason==='dispose')session.dispose();else if(reason==='commit')session.handle({phase:'commit',value:1});else if(reason==='new-hold')session.handle({phase:'begin'});else session.reset(reason);
  resolve({old:true});await drain();await new Promise(r=>setTimeout(r,1));await session.settled();assert.deepEqual(observed,[],reason);assert.deepEqual(shown,[],reason);assert.equal(commits.length,reason==='commit'?1:0,reason);session.dispose();
 }
});

test('measurement does not publish a frame when its callback invalidates the source',async()=>{
 let resolve;const shown=[],session=createParameterPreviewSession({preview:()=>new Promise(r=>resolve=r),computed:()=>session.reset('source-change'),show:r=>shown.push(r),commit:()=>{}});
 session.handle({phase:'begin'});session.handle({phase:'preview'});resolve({currentBeforeMeasurement:true});await session.settled();assert.deepEqual(shown,[]);session.dispose();
});

test('invalid or absent adaptive metrics leave planning unchanged',()=>{
 for(const value of [null,{}, {adaptivePreview:{}},{adaptivePreview:{token:{schema:'adaptive-preview-token/1',targetMs:50},milliseconds:NaN}},{adaptivePreview:{token:{schema:'adaptive-preview-token/1',targetMs:50},milliseconds:200}},{adaptivePreview:{token:{schema:'wrong'},milliseconds:200}}])assert.equal(reportAdaptivePreviewComputed(value),null);
});
