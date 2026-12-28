// Protocol only: execute the actual app functions without pixels or an engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {equalizationMethods,equalizationState} from '../sherloq-browser/assets/equalization-menu.js';
import {effectDefaults,hasLoupeEffects,validateLoupeEffects} from '../sherloq-browser/assets/loupe-effects-settings.js';
import {EngineError} from '../sherloq-browser/assets/unified-engine/src/errors.js';
import {createProgressDisplay} from '../sherloq-browser/assets/analysis-progress.js';
import {timingOperation} from '../sherloq-browser/assets/progress-costs.js';
import {createFirstSourceFrameGate} from '../sherloq-browser/assets/first-source-frame-gate.js';
const appPath=new URL('../sherloq-browser/assets/app.js',import.meta.url),source=await readFile(appPath,'utf8');
const clone=value=>JSON.parse(JSON.stringify(value));
function functionText(name,nextName){const start=source.indexOf('function '+name+'(');assert(start>=0,name);const end=source.indexOf('\nfunction '+nextName+'(',start);assert(end>start,nextName);return source.slice(start,end);}
const fragments=[['loupeEffectsContext','setLoupeEffectsContext'],['setLoupeEffectsContext','effectiveLoupe'],['effectiveLoupe','nativeMagnifierSdrExtras'],['nativeMagnifierSdrExtras','nativeMagnifierCoreEnabled'],['nativeMagnifierCoreEnabled','nativeMagnifierTaskKey'],['nativeMagnifierTaskKey','nativeMagnifierVisualBinding'],['nativeMagnifierPublished','attachNativeMagnifierEffect'],['nativeMagnifierEffectsSurface','refreshLocalMagnifier'],['refreshLocalMagnifier','setLoupe']].map(([name,next])=>functionText(name,next));
const pointerStart=source.indexOf('pointerLoupe=createPointerLoupe('),pendingStart=source.indexOf('getEffectsPending:',pointerStart)+'getEffectsPending:'.length,pendingEnd=source.indexOf(',canInteract:',pendingStart);assert(pointerStart>=0&&pendingStart>pointerStart&&pendingEnd>pendingStart);
const pendingText=source.slice(pendingStart,pendingEnd);
const apiStart=source.indexOf('loupeEnhancement(){'),apiEnd=source.indexOf(',setCompareOriginal',apiStart);assert(apiStart>=0&&apiEnd>apiStart);const apiText=source.slice(apiStart,apiEnd);
function freeze(value){if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
function settings(method='histogram',alternate=false){const values=equalizationMethods.map(m=>alternate?(m.default===m.min?m.max:m.min):m.default);return equalizationState({method,values,sherloq7c:{micro:37,precision:'1e-2',backend:'auto',maxSide:1024,computationMode:'fast'}});}
function fixture({method='histogram',published=true,enabled=true,admitted=true,globalEnhanceEnabled=false,loupeEnabled=true}={}){
 const state={params:{mode:method==='none'?'contrast':'equalize',percent:37,channel:true,equalization:settings(method)},sourceCurrent:true,admitted},calls={updates:[],queued:[],persist:0,draw:0,syncDepth:0,context:0,pointer:[],original:[],invalidations:[],status:[]};
 const globalLoupe=freeze({enabled:loupeEnabled,zoom:400,effects:validateLoupeEffects({adjust:{...effectDefaults.adjust,enabled:true,brightness:11},enhance:{...effectDefaults.enhance,enabled:globalEnhanceEnabled},sweep:{...effectDefaults.sweep,enabled:true,position:149}})}),globalBefore=clone(globalLoupe);
 const individualUI={setOriginal(value){calls.original.push(value);},invalidateResult(value){calls.invalidations.push(clone(value));},active:'inspection.magnifier',extras:{magnifierEffects:{adjust:{...effectDefaults.adjust},sweep:{...effectDefaults.sweep},enhanceEnabled:enabled}},params:()=>clone(state.params),parameterState:()=>clone(state.params),backend:()=>'cpu',updateParams(update){calls.updates.push(clone(update));state.params={...state.params,...clone(update)};}};
 const frame={display:{id:'captured-core-surface'}},owner={id:'captured-source-region'},effect={frame,effectsKey:'',metrics:{coreFinal:true}};
 const elements=new Map(),context=vm.createContext({Array,Object,Map,Set,JSON,Number,Error,structuredClone,clearTimeout,autoRunTimer:null,busy:false,source:{id:'captured-source'},$:id=>{if(!elements.has(id))elements.set(id,{});return elements.get(id);},status(){},autoText:fr=>fr,equalizationState,hasLoupeEffects,validateLoupeEffects,comparingOriginal:false,drawing:false,individualUI,loupeSettings:globalLoupe,activeAnalysis:'inspection.magnifier',nativeSourceSurface:{id:'captured-native-source',revision:3},imageId:'real-source-identity',hash:'captured-source-sha',regions:[],regionController:{scope:{fingerprint:'identity-domain'}},native16Supported:()=>state.admitted,currentOperationWorkingDepth:()=>16,sourceRegionTaskIsCurrent:value=>state.sourceCurrent&&value===owner,nativeMagnifierPublication:null,nativeMagnifierEffect:published?effect:null,result:frame,resultMeta:{id:'captured-core-result'},nativeMagnifierVisualCurrent:()=>false,localMagnifier:()=>individualUI.active==='inspection.magnifier'&&globalLoupe.enabled,syncWorkingDepthControl(){calls.syncDepth++;},persistSettings(){calls.persist++;},queueAnalysis(options){calls.queued.push(clone(options));},pointerLoupe:{set(value){calls.pointer.push(clone(value));}},draw(){calls.draw++;},host:{onLoupeContextChange(){calls.context++;}}});
 new vm.Script(fragments.join('\n')+'\nglobalThis.__api={'+apiText+'};\nglobalThis.__pending='+pendingText+';\nglobalThis.__functions={loupeEffectsContext,setLoupeEffectsContext,effectiveLoupe,nativeMagnifierTaskKey,nativeMagnifierRetained,nativeMagnifierPublished,nativeMagnifierEffectsSurface,refreshLocalMagnifier};',{filename:appPath.pathname+'#actual-loupe-context'}).runInContext(context);
 const f=context.__functions,publication=published?{output:{id:'captured-core-result',surface:frame.display,data:{empty:false}},key:f.nativeMagnifierTaskKey(),owner}:null;context.nativeMagnifierPublication=publication;context.status=value=>calls.status.push(value);
 return{context,f,api:context.__api,pending:()=>context.__pending(),individualUI,state,calls,effect,publication,get:()=>f.loupeEffectsContext(),set:value=>f.setLoupeEffectsContext(value),assertGlobal(){assert.deepEqual(globalLoupe,globalBefore);},globalBefore};
}

// Execute the real automatic scheduler and complete whole-image prepareImage
// branch. Only I/O, rendering and timers are protocol doubles; no pixels run.
function wholeImageFixture({restricted=false,bounds=null,firstSourcePending=false,width=1376,height=774}={}){
 const h=fixture({loupeEnabled:false,published:false,admitted:false}),c=h.context,timers=new Map(),frames=new Map(),prepared=[],rendered=[],errors=[],statuses=[],refusals=[];let timerId=0,frameId=0;
 const section=(start,end)=>{const at=source.indexOf(start),last=source.indexOf(end,at);assert(at>=0&&last>at);return source.slice(at,last);};
 h.individualUI.operation=()=>c.activeAnalysis;h.individualUI.view=()=>null;h.individualUI.canRun=()=>true;h.individualUI.serialize=()=>({[c.activeAnalysis]:clone(h.state.params)});h.individualUI.params=()=>({...clone(h.state.params),bounds});h.individualUI.renderPrepared=value=>rendered.push(clone(value));
 for(const id of ['app','progress','tool-form'])Object.assign(c.$(id),{classList:{contains:()=>false},removeAttribute(){},reportValidity:()=>true});
 Object.assign(c,{setTimeout(callback,delay){timers.set(++timerId,{callback,delay});return timerId;},clearTimeout(id){timers.delete(id);},localChannelHistogram:null,parameterCommitting:false,parameterSession:{pending:false,reset(){}},workingDepthTransition:false,fileInput:{name:'captured-real-source.jpg'},individualMode:()=>true,finalDepthResultEnabled:()=>false,firstSourceFrame:{requestAnalysis:()=>false,cancelAnalysis(){}},energyViewBusy:false,elaPreviewBusy:false,elaParameterDraft:false,pendingMagnifier:false,comparisonRunNotice:()=>'',individualComparisonRectangles:()=>[],regionController:{scope:null,scientificActive:()=>true,active:()=>true},sourceRegionsSnapshot:()=>null,sourceRegionsLocalOverride:false,sourceRegionTaskIdentity:()=>h.publication?.owner??'whole-source-owner',sourceRegionTaskIsCurrent:owner=>h.state.sourceCurrent&&owner==='whole-source-owner',sourceDomainRestricted:async()=>restricted,nativeControlOperation:()=>false,stagedCoreOperation:()=>false,revision:1,individualCancelled:false,lastIndividualProgress:null,individualComputing:null,controls(){},retireResult(){c.result?.close?.();c.result=null;},drainRetiredPanelClients:async()=>{},compositeCleanup:Promise.resolve(),comparisonSurface:()=>c.source,scheduleDraw(){},wholeSourceFallbackTasks:new WeakMap(),sherloqDynamic:()=>false,status:value=>statuses.push(value),t:value=>value,errorText:error=>error.message,lang:'fr',errorJournal:{record(error){errors.push(error);return{error:{message:error.message},context:{}};}},errorEvidence:error=>({message:error.message}),translateTaskActions(){},discardIndividualPresentation(){}});
 Object.assign(c.source,{width,height});c.pointerLoupe.prepareImage=async(input,effects)=>{prepared.push({input,effects:clone(effects)});return{width,height,metrics:{protocolPrepared:true},close(){}};};
 c.jpegDctFormatNotice=()=>null;c.zeroViewCurrent=()=>false;c.EngineError=EngineError;c.publishCalculationError=(error,details)=>refusals.push({error,details});
 c.presentedFrameOwners=new WeakMap();c.presentedSurface=null;c.preparedMagnifierPaintTicket=null;c.acknowledgedToolFrames=new WeakSet();c.requestAnimationFrame=callback=>{frames.set(++frameId,callback);return frameId;};c.cancelAnimationFrame=id=>frames.delete(id);
 // The real progress helpers and timeline run without a browser animation loop.
 // Keep their ticks separate from the compositor callbacks exercised below.
 const readings=[];
 Object.assign(c,{destroyed:false,individualClient:null,timingOperation,
  progressDisplay:createProgressDisplay({bar:c.$('progress'),publish:value=>readings.push(value),request:()=>null,now:()=>0})});
 const progress=section('function startProgress(', '\nlet experimentalToolsEnabled=');
 const prepareSpace=section('async function prepareResultSpace(', '\npanelResidency=');
 new vm.Script(progress+'\n'+prepareSpace+'\n'+section('function queueAnalysis(', '\nlet layouts=')+'\n'+functionText('reportPreparedMagnifierPainted','beginSourceFrame')+'\n'+section('async function run(', '\nlet localDownloadShelf;')+'\n'+section('async function runIndividual(', '\n function translateTaskActions(')+'\nglobalThis.__whole={queueAnalysis,runIndividual,reportPreparedMagnifierPainted};',{filename:appPath.pathname+'#actual-whole-image-auto'}).runInContext(c);
 let gate,sourcePresentations=0;if(firstSourcePending){gate=createFirstSourceFrameGate({isCurrent:owner=>h.state.sourceCurrent&&owner.source===c.source,onReady:owner=>{if(owner.analysisRequested)c.__whole.queueAnalysis();},onPresented:()=>sourcePresentations++});gate.begin({source:c.source});c.firstSourceFrame=gate;}
 return{...h,readings,timers,frames,prepared,rendered,errors,statuses,refusals,gate,get sourcePresentations(){return sourcePresentations;},paintPrepared(){c.presentedSurface=c.result;c.progressDisplay.presented(c.result);c.presentedFrameOwners.set(c.result,()=>h.state.sourceCurrent);c.__whole.reportPreparedMagnifierPainted(c.result);},paintFrame(){const pending=[...frames.values()];frames.clear();for(const callback of pending)callback();},paintPost(){for(const [id,timer]of timers)if(timer.delay===0){timers.delete(id);timer.callback();}},run:()=>c.__whole.runIndividual(),async flush(){const pending=[...timers.values()];timers.clear();for(const timer of pending){assert.equal(timer.delay,250);await timer.callback();}for(let i=0;i<4;i++)await new Promise(resolve=>setImmediate(resolve));assert.equal(c.busy,false);assert.equal(errors.length,0,errors[0]?.stack);},setRestricted(value){restricted=value;},setBounds(value){bounds=value;}};
}

test('actual app context roundtrips every equalization method and all remembered values',()=>{
 for(const method of ['none',...equalizationMethods.map(m=>m.id)]){const h=fixture(),next=clone(h.get()),requested=settings(method,true);next.enhance={...next.enhance,mode:method==='none'?'contrast':'equalize',equalization:requested};h.set(next);const actual=clone(h.get().enhance);assert.equal(actual.equalization.method,method);assert.deepEqual(actual.equalization,clone(requested));assert.equal(actual.percent,37);assert.equal(actual.channel,true);assert.equal(h.calls.updates.length,1,method);assert.deepEqual(h.calls.updates[0].equalization,clone(requested));h.assertGlobal();}
});

test('method-only and value-only updates survive while legacy mode stays equalize',()=>{
 const h=fixture({method:'clahe'}),next=clone(h.get());next.enhance.equalization.method='ahe';h.set(next);assert.equal(h.state.params.mode,'equalize');assert.equal(h.state.params.equalization.method,'ahe');assert.equal(h.calls.updates.length,1);const afterMethod=clone(h.state.params.equalization),index=equalizationMethods.findIndex(m=>m.id==='ahe'),again=clone(h.get());again.enhance.equalization.values[index]=equalizationMethods[index].min;h.set(again);assert.equal(h.calls.updates.length,2);assert.equal(h.state.params.mode,'equalize');assert.equal(h.state.params.equalization.values[index],equalizationMethods[index].min);for(let i=0;i<afterMethod.values.length;i++)if(i!==index)assert.equal(h.state.params.equalization.values[i],afterMethod.values[i]);h.assertGlobal();
});

test('explicit none retains automatic-contrast controls and independent disabled global preset',()=>{
 const h=fixture({method:'none'}),before=clone(h.get());assert.equal(before.enhance.mode,'contrast');assert.equal(before.enhance.equalization.method,'none');assert.equal(before.enhance.percent,37);assert.equal(before.enhance.channel,true);h.set(before);assert.equal(h.calls.updates.length,0);assert.equal(h.calls.queued.length,0);assert.equal(h.globalBefore.effects.enhance.enabled,false);h.assertGlobal();
});

test('off/on preserves captured Core publication, true task key and preloaded result identity without calculation',()=>{
 for(const globalEnhanceEnabled of [false,true]){const h=fixture({method:'clahe',globalEnhanceEnabled}),key=h.f.nativeMagnifierTaskKey(),publication=h.context.nativeMagnifierPublication,effect=h.context.nativeMagnifierEffect;assert.equal(h.f.nativeMagnifierPublished(),true);const off=clone(h.get());off.enhance.enabled=false;h.set(off);assert.equal(h.get().enhance.enabled,false);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),null);assert.equal(h.pending(),false);assert.equal(h.f.nativeMagnifierTaskKey(),key);assert.equal(h.context.nativeMagnifierPublication,publication);assert.equal(h.context.nativeMagnifierEffect,effect);const on=clone(h.get());on.enhance.enabled=true;h.set(on);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),effect);assert.equal(h.pending(),false);assert.equal(h.f.nativeMagnifierTaskKey(),key);assert.equal(h.context.nativeMagnifierPublication,publication);assert.equal(h.calls.updates.length,0);assert.equal(h.calls.queued.length,0);assert.equal(h.calls.persist,2);assert.equal(h.calls.pointer.length,2);h.assertGlobal();}
});

test('re-enabling without a current publication queues only the admitted needed Core calculation',()=>{
 const h=fixture({published:false,enabled:false});assert.equal(h.pending(),false);const on=clone(h.get());on.enhance.enabled=true;h.set(on);assert.equal(h.calls.queued.length,1);assert.deepEqual(h.calls.queued[0],{restoreDepthResult:true});assert.equal(h.calls.updates.length,0);assert.equal(h.pending(),true);h.set(clone(h.get()));assert.equal(h.calls.queued.length,1,'Identical settings must not add another calculation');h.assertGlobal();
 const notAdmitted=fixture({published:false,enabled:false,admitted:false}),next=clone(notAdmitted.get());next.enhance.enabled=true;notAdmitted.set(next);assert.equal(notAdmitted.calls.queued.length,0);assert.equal(notAdmitted.pending(),false);notAdmitted.assertGlobal();
});

test('disabled state suppresses pending Core presentation even when no publication exists',()=>{
 const h=fixture({published:false}),off=clone(h.get());off.enhance.enabled=false;h.set(off);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),null);assert.equal(h.pending(),false);assert.equal(h.calls.queued.length,0);assert.equal(h.calls.updates.length,0);assert.equal(h.individualUI.extras.magnifierEffects.enhanceEnabled,false);h.assertGlobal();
});

test('public enhancement API delegates to the same context and respects inactive tools',()=>{
 const h=fixture({method:'ahe'});assert.deepEqual(clone(h.api.loupeEnhancement()),clone(h.get().enhance));const enhancement=clone(h.api.loupeEnhancement());enhancement.enabled=false;h.api.setLoupeEnhancement(enhancement);assert.equal(h.api.loupeEnhancement().enabled,false);assert.equal(h.get().enhance.enabled,false);assert.equal(h.calls.queued.length,0);const before=clone(h.state.params),updates=h.calls.updates.length;h.individualUI.active='inspection.adjust';assert.equal(h.api.loupeEnhancement(),null);h.api.setLoupeEnhancement({...enhancement,percent:99});assert.deepEqual(h.state.params,before);assert.equal(h.calls.updates.length,updates);h.assertGlobal();
});

test('method/value changes alter the actual Core task key while display activation does not',()=>{
 const h=fixture({method:'clahe'}),initial=h.f.nativeMagnifierTaskKey(),publication=h.publication;const next=clone(h.get());next.enhance.equalization.method='ahe';h.set(next);const afterMethod=h.f.nativeMagnifierTaskKey();assert.notEqual(afterMethod,initial);assert.equal(h.f.nativeMagnifierPublished(),false);assert.equal(h.context.nativeMagnifierPublication,publication,'The old owner is retained until the normal replacement/retirement protocol');const index=equalizationMethods.findIndex(m=>m.id==='ahe'),value=clone(h.get());value.enhance.equalization.values[index]=equalizationMethods[index].min;h.set(value);assert.notEqual(h.f.nativeMagnifierTaskKey(),afterMethod);h.assertGlobal();
});

test('whole-image enhancement deactivation restores Original presentation without rerunning the cached effect',()=>{const h=fixture({loupeEnabled:false}),next=clone(h.get());next.enhance.enabled=false;h.set(next);assert.equal(h.calls.original.at(-1),true);next.enhance.enabled=true;h.set(next);assert.equal(h.calls.original.at(-1),false);assert.equal(h.calls.updates.length,0);assert.equal(h.calls.queued.length,0);h.assertGlobal();});

test('adjustment activation and values reach the local renderer immediately before queued work',()=>{
 const h=fixture(),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=31;h.set(next);
 assert.equal(h.calls.pointer.at(-1).effects.adjust.brightness,31);assert.equal(h.calls.pointer.at(-1).effects.adjust.enabled,true);assert.equal(h.calls.draw,1);assert.equal(h.calls.queued.length,1);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),undefined,'the regional processor composes active adjustments with enhancement');
 const changed=clone(h.get());changed.adjust.brightness=47;changed.adjust.shadows=12;h.set(changed);assert.equal(h.calls.pointer.at(-1).effects.adjust.brightness,47);assert.equal(h.calls.pointer.at(-1).effects.adjust.shadows,12);assert.equal(h.calls.draw,2);assert.equal(h.calls.queued.length,2);assert.equal(h.calls.updates.length,0);h.assertGlobal();
});

test('prepared Core refuses requested extra effects even before stored settings catch up',()=>{
 const h=fixture(),plain=h.get();assert.equal(h.f.nativeMagnifierEffectsSurface(plain),h.effect);const key=h.effect.effectsKey;
 for(const group of ['adjust','sweep']){const requested=clone(plain);requested[group].enabled=true;assert.equal(h.f.nativeMagnifierEffectsSurface(requested),undefined);assert.equal(h.effect.effectsKey,key,'uncomposed Core pixels retain their true effect identity');}h.assertGlobal();
});

test('enhancement to sweep to off restores the same retained Core without a new calculation',()=>{
 const h=fixture(),publication=h.publication,frame=h.context.result,metadata=h.context.resultMeta,key=h.f.nativeMagnifierTaskKey(),next=clone(h.get());next.sweep.enabled=true;next.sweep.position=149;h.set(next);h.f.refreshLocalMagnifier();
 assert.equal(h.f.nativeMagnifierPublished(),false);assert.equal(h.f.nativeMagnifierRetained(),true);assert.equal(h.context.resultMeta,metadata);assert.equal(h.context.result,frame);assert.equal(h.context.nativeMagnifierPublication,publication);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),undefined);
 assert.equal(h.calls.invalidations.length,0,'the retained Core keeps its tool-workspace record and Data / image controls');
 assert.equal(h.context.$('provenance').textContent,'');assert.equal(h.context.$('export-report').disabled,true);
 const queued=h.calls.queued.length,off=clone(h.get());off.sweep.enabled=false;h.set(off);assert.equal(h.calls.pointer.at(-1).effects.sweep.enabled,false);assert.equal(h.calls.queued.length,queued,'a valid completed Core is already available');assert.equal(h.f.nativeMagnifierPublished(),true);assert.equal(h.f.nativeMagnifierTaskKey(),key);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),h.effect);assert.equal(h.context.result,frame);assert.equal(h.context.resultMeta,metadata);assert.equal(h.context.nativeMagnifierPublication,publication);assert.equal(h.context.$('provenance').textContent,JSON.stringify(metadata,null,2));assert.equal(h.context.$('export-report').disabled,false);assert.equal(h.context.$('export-png').disabled,false);assert.ok(h.calls.status.at(-1).includes('résultat natif prêt'));h.assertGlobal();
});

test('sweep removal keeps remaining adjustments on the regional composition route',()=>{
 const h=fixture(),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=23;next.sweep.enabled=true;h.set(next);h.f.refreshLocalMagnifier();const off=clone(h.get());off.sweep.enabled=false;h.set(off);
 const shown=h.calls.pointer.at(-1).effects;assert.equal(shown.sweep.enabled,false);assert.equal(shown.adjust.enabled,true);assert.equal(shown.adjust.brightness,23);assert.equal(shown.enhance.enabled,true);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),undefined);h.assertGlobal();
});

test('retained publication cannot be restored after its source owner or frame is retired',()=>{
 for(const retire of [h=>{h.state.sourceCurrent=false;},h=>{h.context.result={display:{id:'other-frame'}};}]){const h=fixture(),next=clone(h.get());next.sweep.enabled=true;h.set(next);retire(h);h.f.refreshLocalMagnifier();assert.equal(h.f.nativeMagnifierRetained(),false);assert.equal(h.context.resultMeta,null);assert.equal(h.calls.invalidations.length,1,'a retired record is still invalidated');const off=clone(h.get());off.sweep.enabled=false;h.set(off);assert.equal(h.f.nativeMagnifierPublished(),false);assert.equal(h.f.nativeMagnifierEffectsSurface(h.get()),null);assert.equal(h.calls.queued.length,2);h.assertGlobal();}
});

test('actual full-image automatic scheduler reaches prepareImage with changed global adjustments',async()=>{
 const h=wholeImageFixture(),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);assert.equal(h.timers.size,1,'scope capability alone must not force manual calculation');assert.equal(h.prepared.length,0);await h.flush();
 assert.equal(h.prepared.length,1);assert.equal(h.prepared[0].input,h.context.source);assert.equal(h.prepared[0].effects.adjust.brightness,160);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,160);assert.equal(h.context.resultMeta.ui.presentation,'shared prepared loupe image');assert.equal(h.rendered.length,1);
 const changed=clone(h.get());changed.adjust.brightness=50;changed.adjust.shadows=12;h.set(changed);await h.flush();assert.equal(h.prepared.length,2);assert.equal(h.prepared[1].effects.adjust.brightness,50);assert.equal(h.prepared[1].effects.adjust.shadows,12);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,50);assert.equal(h.context.resultMeta.provenance.effects.enhance.enabled,true);assert.equal(h.rendered.length,2);h.assertGlobal();
});

test('actual full-image automatic route removes sweep and keeps the other requested effects',async()=>{
 const h=wholeImageFixture(),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=31;next.sweep.enabled=true;next.sweep.position=149;h.set(next);await h.flush();assert.equal(h.prepared.at(-1).effects.sweep.enabled,true);
 const off=clone(h.get());off.sweep.enabled=false;h.set(off);await h.flush();assert.equal(h.prepared.length,2);assert.equal(h.context.resultMeta.provenance.effects.sweep.enabled,false);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,31);assert.equal(h.context.resultMeta.provenance.effects.enhance.enabled,true);h.assertGlobal();
});

test('full-image enhancement off and on recomposes remaining adjustment effects',async()=>{
 const h=wholeImageFixture(),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=120;h.set(next);await h.flush();assert.equal(h.prepared.length,1);assert.equal(h.context.resultMeta.provenance.effects.enhance.enabled,true);
 const off=clone(h.get());off.enhance.enabled=false;h.set(off);await h.flush();assert.equal(h.prepared.length,2);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,120);assert.equal(h.context.resultMeta.provenance.effects.enhance.enabled,false);
 const on=clone(h.get());on.enhance.enabled=true;h.set(on);await h.flush();assert.equal(h.prepared.length,3);assert.equal(h.context.resultMeta.provenance.effects.enhance.enabled,true);h.assertGlobal();
 const plain=wholeImageFixture(),frame=plain.context.result,disabled=clone(plain.get());disabled.enhance.enabled=false;plain.set(disabled);assert.equal(plain.timers.size,0);assert.equal(plain.context.result,frame);disabled.enhance.enabled=true;plain.set(disabled);assert.equal(plain.timers.size,0);assert.equal(plain.context.result,frame);plain.assertGlobal();
});

test('automatic whole-image exception keeps bounds and restricted source scopes manual',async()=>{
 for(const options of [{bounds:[1,1,10,10]},{restricted:true}]){const h=wholeImageFixture(options),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);await h.flush();assert.equal(h.prepared.length,0);assert.equal(h.rendered.length,0);assert.ok(h.statuses.at(-1).includes('cliquez sur Calculer'));h.assertGlobal();}
});

test('explicit scoped execution refuses extra effects before replacing the current result',async()=>{
 for(const options of [{bounds:[1,1,10,10]},{restricted:true}]){const h=wholeImageFixture(options),frame=h.context.result,metadata=h.context.resultMeta,next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);await h.run();assert.equal(h.refusals.length,1);assert.equal(h.refusals[0].error.code,'SOURCE_SCOPE_UNSUPPORTED');assert.equal(h.refusals[0].details.preserveResult,true);assert.equal(h.refusals[0].details.parameters.effects.adjust.brightness,160);assert.equal(h.context.result,frame);assert.equal(h.context.resultMeta,metadata);assert.equal(h.prepared.length,0);assert.equal(h.rendered.length,0);assert.equal(h.errors.length,0);h.assertGlobal();}
});

test('full-frame bounds use the same automatic composition as absent bounds',async()=>{
 for(const [width,height]of [[1376,774],[700,500]]){const h=wholeImageFixture({width,height,bounds:[0,0,width,height]}),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=50;h.set(next);await h.flush();assert.equal(h.prepared.length,1);assert.equal(h.refusals.length,0);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,50);assert.deepEqual(clone(h.context.resultMeta.provenance.params.bounds),[0,0,width,height]);h.assertGlobal();}
 const h=wholeImageFixture({bounds:[0,0,1376,774],restricted:true}),next=clone(h.get());next.adjust.enabled=true;h.set(next);await h.flush();assert.equal(h.prepared.length,0,'full-frame bounds cannot override a restricted source membership');await h.run();assert.equal(h.refusals[0].error.code,'SOURCE_SCOPE_UNSUPPORTED');h.assertGlobal();
});

test('whole-image progress waits for the current prepared surface and ignores an earlier one',async()=>{
 const draw=functionText('draw','rememberSourceRegionPresentationSpace');
 const paint=draw.indexOf('nextSurface.draw(');
 assert.ok(paint>=0&&draw.indexOf('progressDisplay.presented(nextSurface)')>paint);
 const h=wholeImageFixture(),next=clone(h.get()),c=h.context;
 next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);await h.flush();
 const first=c.result;
 assert.ok(first&&c.progressDisplay.current);
 assert.ok(c.$('progress').value>0&&c.$('progress').value<1);
 next.adjust.brightness=50;h.set(next);await h.flush();
 assert.notEqual(c.result,first);
 c.progressDisplay.presented(first);
 assert.ok(c.progressDisplay.current);
 assert.ok(h.readings.every(value=>value>=0&&value<1),'an earlier surface cannot finish the current run');
 h.paintPrepared();
 assert.equal(c.$('progress').value,1);
 assert.equal(c.progressDisplay.current,undefined);
 h.assertGlobal();
});

test('cancellation while preparing a whole-image magnifier never reports completion',async()=>{
 const h=wholeImageFixture(),next=clone(h.get()),c=h.context;
 let closed=0;
 c.pointerLoupe.prepareImage=async()=>{c.individualCancelled=true;return{close(){closed++;}};};
 next.adjust.enabled=true;h.set(next);await h.flush();
 assert.equal(closed,1);
 assert.equal(h.rendered.length,0);
 assert.equal(c.resultMeta.status,'cancelled');
 assert.equal(h.readings[0],0);
 assert.ok(h.readings.every(value=>value>=0&&value<1));
 assert.equal(c.progressDisplay.current,undefined);
 h.assertGlobal();
});

test('a real pending Source gate releases deferred edits only after the prepared result is painted',async()=>{
 const h=wholeImageFixture({firstSourcePending:true}),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);assert.equal(h.timers.size,0);assert.equal(h.gate.pending(h.context.source),true);await h.run();assert.equal(h.prepared.length,1);assert.equal(h.gate.pending(h.context.source),true,'computation alone does not grant work');
 const changed=clone(h.get());changed.adjust.brightness=50;h.set(changed);assert.equal(h.timers.size,0,'the next intent waits while neither source nor result was painted');h.paintPrepared();assert.equal(h.gate.pending(h.context.source),true,'draw alone does not release work before the compositor barrier');h.paintFrame();assert.equal(h.gate.pending(h.context.source),true,'rAF alone still waits for the posted task');h.paintPost();assert.equal(h.gate.pending(h.context.source),false);assert.equal(h.timers.size,1);assert.equal(h.sourcePresentations,0,'painting the prepared result does not claim an Original presentation');await h.flush();assert.equal(h.prepared.length,2);assert.equal(h.context.resultMeta.provenance.effects.adjust.brightness,50);
 const sweep=clone(h.get());sweep.sweep.enabled=true;h.set(sweep);await h.flush();assert.equal(h.prepared.length,3);assert.equal(h.context.resultMeta.provenance.effects.sweep.enabled,true);h.assertGlobal();
});

test('prepared-result paint grant requires the current visible final and its current source owner',async()=>{
 for(const invalidate of [h=>{h.context.presentedSurface=null;},h=>{h.context.result.previewOnly=true;},h=>{h.context.presentedFrameOwners.set(h.context.result,()=>false);},h=>{h.state.sourceCurrent=false;}]){const h=wholeImageFixture({firstSourcePending:true}),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);await h.run();h.context.presentedSurface=h.context.result;h.context.presentedFrameOwners.set(h.context.result,()=>h.state.sourceCurrent);invalidate(h);h.context.__whole.reportPreparedMagnifierPainted(h.context.result);if(h.state.sourceCurrent)assert.equal(h.gate.pending(h.context.source),true);assert.equal(h.timers.size,0);assert.equal(h.sourcePresentations,0);h.assertGlobal();}
 const drawText=functionText('draw','rememberSourceRegionPresentationSpace');assert.ok(drawText.indexOf('nextSurface.draw(')<drawText.indexOf('reportPreparedMagnifierPainted(nextSurface)'));assert.ok(drawText.indexOf('presentedFrameOwners.set(')<drawText.indexOf('reportPreparedMagnifierPainted(nextSurface)'));
});

test('retiring a source or result during the paint barrier cannot release its pending work',async()=>{
 for(const afterFrame of [false,true])for(const invalidate of [h=>{h.state.sourceCurrent=false;},h=>{h.context.result={};},h=>{h.context.source={id:'replacement-source'};}]){const h=wholeImageFixture({firstSourcePending:true}),next=clone(h.get());next.adjust.enabled=true;next.adjust.brightness=160;h.set(next);await h.run();const input=h.context.source;h.paintPrepared();h.paintPrepared();assert.equal(h.frames.size,1,'repeated paints retain only one pending grant');if(afterFrame)h.paintFrame();invalidate(h);h.paintFrame();h.paintPost();h.context.source=input;h.state.sourceCurrent=true;assert.equal(h.gate.pending(input),true);assert.equal(h.timers.size,0);assert.equal(h.context.preparedMagnifierPaintTicket,null);assert.equal(h.sourcePresentations,0);h.assertGlobal();}
});

test('typed tool ACK follows the real paint barrier without requiring optional provenance hashes',()=>{
 for(const operation of ['inspection.magnifier','detail.echo']){const h=fixture(),c=h.context,frames=[],tasks=[],acks=[],ready=[];let originalPaints=0;
  c.activeAnalysis=operation;c.presentedSurface=c.result;c.presentedFrameOwners=new WeakMap([[c.result,()=>h.state.sourceCurrent]]);c.acknowledgedToolFrames=new WeakSet();c.preparedMagnifierPaintTicket=null;c.requestAnimationFrame=callback=>(frames.push(callback),frames.length);c.cancelAnimationFrame=()=>{};c.setTimeout=callback=>(tasks.push(callback),tasks.length);c.clearTimeout=()=>{};c.host.onToolPresented=value=>acks.push(clone(value));c.firstSourceFrame=createFirstSourceFrameGate({isCurrent:owner=>h.state.sourceCurrent&&owner.source===c.source,onReady:value=>ready.push(value),onPresented:()=>originalPaints++});c.firstSourceFrame.begin({source:c.source});c.firstSourceFrame.requestAnalysis(c.source);
  new vm.Script(functionText('reportPreparedMagnifierPainted','beginSourceFrame')).runInContext(c);c.reportPreparedMagnifierPainted(c.result);assert.equal(acks.length,0);frames.shift()();assert.equal(acks.length,0);tasks.shift()();assert.deepEqual(acks,[{imageId:c.imageId,sourceSha256:c.hash,operation,resultId:'captured-core-result'}]);assert.equal(originalPaints,0);assert.equal(ready.length,operation==='inspection.magnifier'?1:0,'only Main Loupe releases the pending Source gate here');c.reportPreparedMagnifierPainted(c.result);assert.equal(frames.length,0,'the same painted final is acknowledged once');h.assertGlobal();
 }
});

test('clearing an absent opening presentation preserves Main while a real opening still releases its owner',()=>{
 const h=fixture(),c=h.context,frame=c.result;let releases=0,closed=0;c.openingDisplay=null;c.presentedSurface=frame;c.destroyed=false;c.openingInteraction={retained:true};c.pointerLoupe.releaseSource=()=>releases++;
 new vm.Script(functionText('clearOpeningPresentation','showOpeningPresentation')).runInContext(c);c.clearOpeningPresentation({draft:false});assert.equal(releases,0);assert.equal(c.presentedSurface,frame);assert.equal(c.result,frame);assert.equal(c.openingInteraction.retained,true);
 const opening={close(){closed++;}};c.openingDisplay=opening;c.presentedSurface=opening;c.clearOpeningPresentation({draft:false});assert.equal(releases,1);assert.equal(closed,1);assert.equal(c.openingDisplay,null);assert.equal(c.presentedSurface,null);assert.equal(c.result,frame);h.assertGlobal();
});
