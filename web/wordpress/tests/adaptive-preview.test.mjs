import test from 'node:test';import assert from 'node:assert/strict';
import {createAdaptivePreview,reportAdaptivePreviewPresented,reportAdaptivePreviewComputed,PREVIEW_QUALITY_POLICY} from '../sherloq-browser/assets/adaptive-preview.js';
const bounds={key:'test/pixel-family',sourceIdentity:'source-a',width:8192,height:4096,maxSide:2048,maxPixels:2048**2};
function control(options={}){let time=1000;const calibrations=new Map(),controller=createAdaptivePreview({calibrations,persist:false,wallNow:()=>time++,now:()=>time,...options});return{controller,calibrations};}
const paint=(controller,plan,milliseconds,extra={})=>controller.observe(plan,{milliseconds,displayMilliseconds:0,...extra});
test('the first grid uses maximum admitted quality rather than a512 bootstrap',()=>{const{controller}=control(),p=controller.plan(bounds);assert.equal(p.side,2048);assert.equal(p.step,4);assert.equal(p.targetMs,100);assert.equal(p.fallbackTargetMs,200);});
test('frames through300ms and isolated slower frames preserve resolution and recommend slower cadence',()=>{const{controller}=control();for(const ms of [220,300,400,190,51]){const p=controller.plan(bounds),feedback=paint(controller,p,ms);assert.equal(controller.plan(bounds).side,2048);assert.equal(feedback.qualityPolicy.resolutionReduced,false);assert.equal(feedback.suggestedCadenceMilliseconds,Math.min(200,Math.max(50,ms)));}});
test('exactly two distinct completed frames strictly above500ms authorize a reduction',()=>{const{controller}=control(),first=controller.plan(bounds),a=paint(controller,first,800);assert.equal(a.qualityPolicy.overloadCount,1);assert.equal(controller.plan(bounds).side,first.side);const second=controller.plan(bounds),b=paint(controller,second,800);assert.equal(b.qualityPolicy.resolutionReduced,true);assert.ok(controller.plan(bounds).side<first.side);assert.ok(controller.plan(bounds).side>=16);});
test('a completed frame at500ms resets hard overload evidence while gentle reduction remains legal',()=>{const{controller}=control();for(const ms of [800,500,800])assert.notEqual(paint(controller,controller.plan(bounds),ms).qualityPolicy.reductionKind,'hard');const before=controller.plan(bounds).side,f=paint(controller,controller.plan(bounds),501);assert.equal(f.qualityPolicy.reductionKind,'hard');assert.ok(controller.plan(bounds).side<=Math.ceil(before/2));});
test('unpainted, skipped and superseded computation never authorizes a resolution reduction',()=>{const{controller,calibrations}=control();for(let i=0;i<10;i++){const p=controller.plan(bounds);controller.observe(p,{milliseconds:900});assert.equal(reportAdaptivePreviewComputed({token:p.token,milliseconds:900}),null);}assert.equal(controller.plan(bounds).side,2048);assert.equal(calibrations.get(bounds.key).qualityPolicy.overloads,0);});
test('cancelled/stale/aborted or explicitly unpresented feedback is ignored entirely',()=>{const{controller,calibrations}=control();for(const flag of ['cancelled','stale','aborted','presented']){const p=controller.plan(bounds);assert.equal(paint(controller,p,900,{[flag]:flag!=='presented'}),null);}assert.equal(calibrations.size,0);});
test('duplicate ACK and compute-then-paint do not count the same frame twice',()=>{const{controller,calibrations}=control(),p=controller.plan(bounds);controller.observe(p,{milliseconds:900});paint(controller,p,920);assert.equal(calibrations.get(bounds.key).samples,1);assert.equal(calibrations.get(bounds.key).qualityPolicy.overloads,1);assert.equal(paint(controller,p,940),null);assert.equal(controller.plan(bounds).side,2048);});
test('cold initialization is excluded from recurring cost and the two-frame proof',()=>{const{controller,calibrations}=control();for(let i=0;i<3;i++){const p=controller.plan(bounds),f=paint(controller,p,2020,{setupMilliseconds:2000,cold:true});assert.equal(f.measuredMs,2020);assert.equal(f.calibrationMs,20);assert.equal(f.qualityPolicy.overloadCount,0);}assert.equal(controller.plan(bounds).side,2048);assert.equal(calibrations.get(bounds.key).lastMs,20);});
test('unisolated startup, cached computation and cached paints through 500 ms cannot advance overload evidence',()=>{
 const {controller,calibrations}=control();
 const cold=paint(controller,controller.plan(bounds),900,{cold:true,initializationUnknown:true});
 assert.equal(cold.calibrationDeferred,true);
 assert.equal(calibrations.size,0);
 for(const sample of [
  {milliseconds:900,cached:true},
  {milliseconds:900,cached:true,completed:true},
  {milliseconds:500,cached:true,displayMilliseconds:490},
 ]){
  for(let i=0;i<3;i++){
   const feedback=controller.observe(controller.plan(bounds),sample);
   assert.equal(feedback.qualityPolicy.completedEvidence,false);
   assert.equal(feedback.qualityPolicy.overloadCount,0);
   assert.equal(feedback.qualityPolicy.gentleOverloadCount,0);
   assert.equal(controller.plan(bounds).side,2048);
  }
 }
 assert.equal(calibrations.get(bounds.key).qualityPolicy.overloads,0);
});

test('two distinct slow cached paints reduce the grid without replacing the measured solve cost',()=>{
 const {controller}=control();
 const baseline=paint(controller,controller.plan(bounds),100,{displayMilliseconds:10}).calibration;
 const slow=plan=>paint(controller,plan,900,{cached:true,displayMilliseconds:890});
 const first=controller.plan(bounds),one=slow(first);
 assert.equal(one.qualityPolicy.completedEvidence,true);
 assert.equal(one.qualityPolicy.overloadCount,1);
 assert.equal(slow(first),null);
 assert.equal(paint(controller,controller.plan(bounds),900,{cached:true,stale:true}),null);
 assert.equal(controller.plan(bounds).side,2048);
 const two=slow(controller.plan(bounds));
 assert.equal(two.qualityPolicy.reductionKind,'hard');
 for(const feedback of [one,two]){
  assert.equal(feedback.calibration.cost,baseline.cost);
  assert.equal(feedback.calibration.overhead,baseline.overhead);
 }
 const reduced=controller.plan(bounds);
 assert.ok(reduced.side<=1024);
 paint(controller,reduced,10);
 assert.equal(controller.plan(bounds).side,reduced.side);
 paint(controller,controller.plan(bounds),10);
 assert.equal(controller.plan(bounds).side,2048);
});

test('source replacement and changed geometry invalidate overload evidence but retain family cost',()=>{const{controller}=control();paint(controller,controller.plan(bounds),800);paint(controller,controller.plan({...bounds,sourceIdentity:'source-b'}),800);assert.equal(controller.plan({...bounds,sourceIdentity:'source-b'}).side,2048);paint(controller,controller.plan({...bounds,sourceIdentity:'source-b',height:8192}),800);assert.equal(controller.plan({...bounds,sourceIdentity:'source-b',height:8192}).side,2048);});
test('different operation/cost families cannot pool their two overloads',()=>{const{controller}=control();paint(controller,controller.plan(bounds),800);paint(controller,controller.plan({...bounds,key:'test/other-family'}),800);assert.equal(controller.plan(bounds).side,2048);assert.equal(controller.plan({...bounds,key:'test/other-family'}).side,2048);});
test('a changed admitted grid resets overload proof and hard memory bounds remain immediate',()=>{const{controller}=control();paint(controller,controller.plan(bounds),800);const small=controller.plan({...bounds,maxPixels:1000});assert.ok(small.pixels<=1000);paint(controller,small,800);assert.equal(controller.plan({...bounds,maxPixels:1000}).side,small.side);});
test('explicit natural completion supports the same two-frame rule without a paint sample',()=>{const{controller}=control();for(let i=0;i<2;i++)controller.observe(controller.plan(bounds),{milliseconds:900,completed:true});assert.ok(controller.plan(bounds).side<2048);});
test('recovery requires two fast completed frames and restores a finer legal grid',()=>{const{controller}=control({initialSide:256});let p=controller.plan(bounds);paint(controller,p,1);assert.equal(controller.plan(bounds).side,p.side);p=controller.plan(bounds);paint(controller,p,1);assert.ok(controller.plan(bounds).side>p.side);});
test('late older paint and serialized feedback cannot undo newer source state',()=>{const{controller,calibrations}=control(),old=controller.plan(bounds),next=controller.plan({...bounds,sourceIdentity:'b'}),newFeedback=paint(controller,next,45);assert.equal(paint(controller,old,900),null);controller.importFeedback({schema:'adaptive-preview-feedback/1',key:bounds.key,calibration:{...newFeedback.calibration,lastId:old.id,lastStartedAt:old.startedAt}});assert.equal(calibrations.get(bounds.key).lastId,next.id);});
test('serialized feedback carries the source/grid proof across owner boundaries',()=>{const first=control(),p=first.controller.plan(bounds),feedback=paint(first.controller,p,800),second=control({wallNow:()=>1e12}),next=second.controller.plan({...bounds,feedback:structuredClone(feedback)});assert.equal(next.side,2048);const f=paint(second.controller,next,800);assert.equal(f.qualityPolicy.resolutionReduced,true);});
test('one compute observation is replaced by its full paint cost',()=>{const{controller,calibrations}=control(),p=controller.plan(bounds);controller.observe(p,{milliseconds:10});paint(controller,p,25,{displayMilliseconds:15});assert.equal(calibrations.get(bounds.key).samples,1);assert.equal(calibrations.get(bounds.key).lastMs,25);assert.equal(calibrations.get(bounds.key).overhead,15);assert.equal(controller.observe(p,{milliseconds:10}),null);});
test('power-of-two, thin huge geometry and single-pixel admissions terminate within all bounds',()=>{for(const sampling of ['integer','power-of-two'])for(const patch of [{width:1,height:1e9,maxPixels:1},{width:9000,height:6000,maxPixels:25},{maxPixels:50000}]){const{controller}=control(),p=controller.plan({...bounds,sampling,...patch});assert.ok(p.pixels<=(patch.maxPixels??bounds.maxPixels));assert.ok(p.side<=2048);if(sampling==='power-of-two')assert.equal(Math.log2(p.step)%1,0);}});
test('invalid bounds and measurements cannot poison calibration',()=>{const{controller,calibrations}=control();for(const patch of [{width:0},{height:.5},{maxPixels:0},{maxSide:0},{key:''}])assert.throws(()=>controller.plan({...bounds,...patch}),TypeError);assert.equal(paint(controller,controller.plan(bounds),NaN),null);assert.equal(calibrations.size,0);});
test('bounded storage excludes opaque source identity, proof counters and image buffers',async()=>{const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),values=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}});try{const one=await import('../sherloq-browser/assets/adaptive-preview.js?quality-persistence-one'),owner=one.createAdaptivePreview();for(let i=0;i<2;i++)paint(owner,owner.plan({...bounds,sourceIdentity:'private-sensitive-source-token'}),800);const stored=[...values.values()].join('');assert.ok(stored.length<100000);assert.equal(stored.includes('private-sensitive-source-token'),false);assert.equal(stored.includes('qualityPolicy'),false);const two=await import('../sherloq-browser/assets/adaptive-preview.js?quality-persistence-two'),plan=two.createAdaptivePreview({wallNow:()=>1e12}).plan(bounds);assert.equal(plan.calibrated,true);assert.equal(plan.side,2048);assert.equal(plan.qualityPolicy.overloads,0);}finally{if(previous)Object.defineProperty(globalThis,'localStorage',previous);else delete globalThis.localStorage;}});
test('calibration family storage remains bounded independently of gesture/source counts',()=>{const{controller,calibrations}=control();for(let i=0;i<200;i++)paint(controller,controller.plan({...bounds,key:'family-'+i}),10);assert.equal(calibrations.size,128);assert.equal(calibrations.has('family-0'),false);});
test('presentation reports the full asynchronous cost and the cadence interval remains50–200ms',()=>{const{controller}=control(),p=controller.plan({...bounds,key:'test/full-presented-cost'}),f=reportAdaptivePreviewPresented({token:p.token,milliseconds:20,pixels:p.pixels},{presentedAt:p.token.startedAt+42});assert.equal(f.measuredMs,42);assert.equal(f.calibration.overhead,22);assert.equal(f.suggestedCadenceMilliseconds,50);assert.equal(PREVIEW_QUALITY_POLICY.maximumCadenceMilliseconds,200);assert.doesNotThrow(()=>structuredClone(f));});

test('a natural completed computation can still receive its full paint ACK exactly once',()=>{const{controller,calibrations}=control(),p=controller.plan(bounds);controller.observe(p,{milliseconds:600,completed:true});const painted=controller.observe(p,{milliseconds:640,displayMilliseconds:40});assert.equal(painted.calibrationMs,640);assert.equal(calibrations.get(bounds.key).samples,1);assert.equal(calibrations.get(bounds.key).qualityPolicy.overloads,1);assert.equal(calibrations.get(bounds.key).painted,true);assert.equal(controller.observe(p,{milliseconds:650,displayMilliseconds:50}),null);assert.equal(controller.plan(bounds).side,2048);});
