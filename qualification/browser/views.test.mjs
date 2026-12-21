import {test} from 'node:test';
import {autoValues,synthesisValues} from './views.mjs';
import assert from 'node:assert/strict';
import {acceptsViews,autoEvidence,finishViews,matchOptions,selectRetainedViews,synthesisEvidence,testViews,viewsPassed,
  watchDraws,wholeDomain} from './views.mjs';

const hash='1'.repeat(64),fingerprint='f'.repeat(64);
const common={schema:'sherloq.views/1',driver:'synthetic-dom',trusted:false,closed:true,
  sourceSha256:hash,width:1000,height:1000,sourceStable:true};
const ela={...common,drawn:true,detailShown:true,reportChanged:true};
const requested=['map','map_alternative','neuron333'];
const retained={...common,scenario:'trufor',requested,observed:[...requested],missing:[],draws:[1,1,1],
  reportStable:true,distinctSurfaces:true,runClicks:0};
function job(scenario){
  const config=scenario==='trufor'?'m2.trufor-v3':'ela.classic';
  const params=scenario==='trufor'?{scenario,views:requested}:{scenario};
  return {row:{kind:'views',config,operation:config,params,fixture:'jpeg-edit',sizeMP:1},
    modes:['auto'],timeout:60000};
}
function rejectChanges(evidence,changes){
  assert.equal(viewsPassed(evidence),true);
  for(const [key,value] of Object.entries(changes)){
    assert.equal(viewsPassed({...evidence,passed:true,[key]:value}),false,evidence.scenario+' '+key);
  }
}

test('views accepts only synthetic JPEG controls and auto',async()=>{
  for(const scenario of ['ela-auto','ela-synthesis','trufor']){
    const valid=job(scenario);
    assert.equal(acceptsViews(valid),true);
    for(const changes of [{sample:{}},{modes:['cpu']},{modes:['auto','mixed']},{timeout:0}]){
      await assert.rejects(testViews({...valid,...changes}),RangeError);
    }
    for(const changes of [{kind:'analysis'},{operation:'unknown'},{sample:'A'},
      {seed:0},{series:[1,2]},{portableControl:true},{fixture:'photo'},{sizeMP:'1'},{sizeMP:5},
      {params:{scenario,extra:true}},{runnable:false},{expectedReferences:[{}]}]){
      assert.equal(acceptsViews({...valid,row:{...valid.row,...changes}}),false);
    }
  }
  for(const values of [[],['map','map'],['__proto__'],['unknown'],['map',null]]){
    const j=job('trufor');
    j.row.params.views=values;
    await assert.rejects(testViews(j),RangeError);
  }
});

test('missing GPU evidence skips before any input or product access',async()=>{
  for(const [hardware,reason] of [[undefined,'no-verified-dispatch'],[{software:true},'software-adapter'],
    [{adapter:true,software:null,arithmetic:true},'unverified-adapter'],
    [{adapter:true,software:false,fallback:true,arithmetic:true},'unverified-adapter']]){
    const result=await testViews({...job('trufor'),hardware});
    const [mode]=result.results;
    assert.equal(mode.functional,'not-run');
    assert.equal(mode.reason,reason);
    assert.equal(mode.views.passed,false);
    assert.equal(mode.acceleration,'unchecked');
    assert.equal(result.inputs,undefined);
  }
});

test('panel inventory distinguishes absent, disabled, hidden, duplicated and unknown labels',async()=>{
  const {offeredViews,viewReport}=await import('./views.mjs');
  assert.equal(offeredViews(null).present,false);
  const rows=[{textContent:'Canal 333 — réponse diagnostique',disabled:true},
    {textContent:'Channel 333 — diagnostic response',parentElement:{hidden:true}},
    {textContent:'Noiseprint++'},{textContent:'Confiance'},{textContent:'private label 123'}];
  assert.deepEqual(offeredViews({options:rows}),{present:true,total:5,
    counts:{neuron333:2,noiseprint_pp:1,confidence:1,other:1},hidden:{neuron333:1},disabled:{neuron333:1}});
  const receipt=viewReport({metrics:{backend:'webgpu',actualBackend:'cpu',qualificationGpu:{actualGpuWork:true,
    private:'private',dispatches:6,submissions:-1,submitted:'xx'}}});
  assert.deepEqual(receipt.qualificationGpu,{actualGpuWork:true,dispatches:6});
  assert.equal(receipt.route.actual,'cpu');
  assert.equal(viewReport({metrics:{backend:'webgpu'}}).route.actual,'unknown');
});

test('collection distinguishes an absent adapter, missing view, partial selection and failed draw',async t=>{
  const request={...job('trufor'),collect:true};
  const skip=(await testViews(request)).results[0];
  assert.equal(skip.functional,'not-run');
  assert.equal(skip.phase,'admission');
  assert.equal('passed' in skip.views,false);
  const overrides={labProgress:async()=>{},getComputedStyle:()=>({visibility:'visible'}),
    requestAnimationFrame:fn=>queueMicrotask(fn),MutationObserver:class {observe(){}disconnect(){}}};
  for(const [key,value] of Object.entries(overrides)){
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    t.after(()=>{if(saved)Object.defineProperty(globalThis,key,saved);else delete globalThis[key];});
    Object.defineProperty(globalThis,key,{configurable:true,value});
  }
  const row=request.row;
  const hardware={adapter:true,software:false,fallback:false,arithmetic:true};
  async function simulate(offered,fault){
    const visible={isConnected:true,getClientRects:()=>[{width:20,height:30}],closest:()=>null};
    const surface={},ctx={drawImage(){}},canvas={...visible,getContext:()=>ctx};
    const report={id:'initial',operation:row.operation,status:'ok'};
    const control={...visible,options:offered,dispatchEvent(){
      this.selectedOptions=[options[this.value]];
      if(fault==='terminal'){
        report.status='error';
        return;
      }
      ctx.drawImage(fault==='reuse'?surface:{});
      if(fault==='reload')report.id='replacement';
    }};
    const root={canvas,layer:{value:'result'},'tool-layer':control,'task-run':new EventTarget(),
      provenance:{get textContent(){return JSON.stringify(report);}}};
    const record={controller:{input:()=>({hash,source:{width:1000,height:1000}}),
      snapshot:()=>({hasReport:true,hasResult:true}),
      settings:()=>({individual:{uiOptions:{truforView:fault==='mismatch'?'map':requested[control.value]}}})},
      panel:{shadowRoot:{getElementById:id=>root[id]}}};
    const documents=new Map([[row.config,record]]);
    const result=await testViews({...request,hardware},{
      makeInputs:()=>({files:fault==='empty'?[]:[{}],hashes:[hash],truth:{synthetic:true}}),
      openWorkspace:()=>({state:{active:row.config,documents},openImage:async()=>{},
        closeAll:async()=>{if(fault!=='close')documents.clear();}})
    });
    const [mode]=result.results;
    assert.equal('passed' in mode.views,false);
    return mode;
  }
  const unavailable=await simulate([]);
  assert.equal(unavailable.functional,'not-run');
  assert.equal(unavailable.reason,'view-unavailable');
  assert.deepEqual(unavailable.views.missing,requested);
  const partial=await simulate(options.slice(0,2));
  assert.equal(partial.functional,'reported');
  assert.equal(partial.views.partial,true);
  assert.deepEqual(partial.views.observed,requested.slice(0,2));
  assert.deepEqual(partial.views.missing,['neuron333']);
  assert.equal(partial.views.options.total,2);
  assert.equal(partial.views.options.counts.neuron333,undefined);
  assert.equal(partial.views.execution.route.actual,'unknown');
  const reused=await simulate(options,'reuse');
  assert.equal(reused.views.distinctSurfaces,false);
  assert.equal(reused.functional,'reported');
  assert.equal(viewsPassed(reused.views),false);
  const unexpected=await simulate(options,'mismatch');
  assert.equal(unexpected.functional,'reported');
  assert.deepEqual(unexpected.views.observed,['map','map','map']);
  assert.equal(unexpected.views.selections[2].setting,'map');
  for(const [fault,code,count] of [['reload','REPORT_REPLACED',1],['terminal','REPORT_ERROR',0]]){
    const failed=await simulate(options,fault);
    assert.equal(failed.functional,'failed');
    assert.deepEqual(failed.error,{phase:'view-map',code});
    assert.equal(failed.views.selections[0].draws,count);
  }
  const close=await simulate([],'close');
  assert.deepEqual(close.error,{phase:'cleanup',code:'VIEWS_NOT_CLOSED'});
  assert.equal(close.functional,'failed');
  assert.deepEqual(close.views.missing,requested);
  const empty=await simulate([],'empty');
  assert.equal(empty.error.code,'NO_TEST_INPUT');
});

test('an explicit full domain must cover exactly the source named in the receipt',()=>{
  const domain={schema:'sherloq.source-region-domain/1',width:1000,height:1000,origin:[0,0],
    countIncluded:1e6,snapshot:{sourceSha256:hash,width:1000,height:1000},fingerprint};
  assert.equal(wholeDomain(domain,hash,1000,1000),true);
  assert.equal(wholeDomain(undefined,hash,1000,1000),true);
  for(const diff of [{origin:[0,1]},{width:500},{countIncluded:999999},{snapshot:{}},{fingerprint:null}]){
    assert.equal(wholeDomain({...domain,...diff},hash,1000,1000),false);
  }
  assert.equal(wholeDomain(domain,fingerprint,1000,1000),false);
});

function estimate(){
  const parameters={quality:95,scale:6,contrast:0,linear:false,grayscale:false};
  const source={sourceSha256:hash,width:1000,height:1000};
  const estimate={...source,quality:95,schema:'sherloq.ela-auto-estimate/1',probability:false,
    forgeryVerdict:null,evidence:{quality:95,kind:'current-file-tables',status:'exact-IJG-table'}};
  const event={...source,estimate,parameters,calibration:{status:'visibility-calibrated'}};
  const report={ui:{elaAutomatic:{...event,sourceRegionFingerprint:fingerprint}},parameters,
    provenance:{params:parameters},sourceRegionDomain:{fingerprint}};
  return {event,report,parameters};
}
function automatic({report,event,parameters}){
  const v={...ela,scenario:'ela-auto',estimates:1};
  autoEvidence(v,report,event,parameters);
  return v;
}

test('Auto requires JPEG table evidence, a new draw and actual application of the proposal',()=>{
  rejectChanges(automatic(estimate()),{drawn:false,reportChanged:false,estimates:2,calibration:null,
    detailShown:false,tableMatched:false,parametersMatched:false,quality:101,closed:false});
  for(const breakOne of [
    o=>o.event.estimate.probability=true,
    o=>o.event.estimate.evidence.status='nonstandard-table',
    o=>o.report.provenance.params={...o.parameters,scale:99},
    o=>o.report.ui.elaAutomatic.sourceRegionFingerprint=hash,
    o=>o.event.sourceSha256=fingerprint,
    o=>o.parameters={...o.parameters,quality:94}
  ]){
    const o=estimate();breakOne(o);
    assert.equal(viewsPassed(automatic(o)),false);
  }
});

function synthesis(cacheHit=false){
  const axis={schema:'sherloq.ela-synthesis-axis/1',count:99,codec:'jpeg',variable:true,
    states:Array.from({length:99},(_,i)=>({index:i,value:i+1,
      params:{quality:i+1,equalization:{method:'histogram'}}}))};
  const recipe={schema:'sherloq.ela-synthesis-recipe/1',aggregation:'per-channel-median',
    equalization:{method:'histogram',value:100,channels:false,position:'each-frame-before-median'}};
  return {synthesis:{axis,recipe,cacheHit},parameters:{quality:null},
    metrics:{synthesisFrames:99,cache:{synthesis:cacheHit},nativeAnalysisRequests:cacheHit?0:99}};
}
function receipt(report){
  const v={...ela,scenario:'ela-synthesis',locked:true};
  synthesisEvidence(v,report);
  return v;
}
test('recorded auto and synthesis keep the actual evidence without recipe verdicts',()=>{
  const {report,event,parameters}=estimate();
  report.provenance.params={...parameters,quality:101};
  event.estimate.evidence.status='nonstandard-table';
  const auto=autoValues(report,event,{...parameters,scale:92});
  assert.equal(auto.settings.scale,92);
  assert.equal(auto.provenance.quality,101);
  assert.equal(auto.tableQuality,95);
  assert.equal(auto.tableStatus,'nonstandard-table');
  const input=synthesis();
  input.synthesis.axis.states[10].params.quality=12;
  input.synthesis.axis.states.push(...Array(40).fill(null));
  input.synthesis.recipe.aggregation='/path with spaces/secret';
  const result=synthesisValues(input);
  assert.equal(result.aggregation,null);
  assert.equal(result.states,139);
  assert.equal(result.omitted,11);
  assert.equal(result.levels.length,128);
  assert.deepEqual(result.levels[10],[10,11,12,'histogram']);
  assert.equal(result.frames,99);
  assert.doesNotMatch(JSON.stringify({auto,result}),/Matched|passed|secret/);
});

test('synthesis checks every JPEG level, composition and separate cache claims',()=>{
  rejectChanges(receipt(synthesis()),{codec:'png',cacheHit:true,levels:98,locked:false,drawn:false,
    recipeMatched:false,nativeRequests:0,axisMatched:false,reportChanged:false});
  assert.equal(viewsPassed(receipt(synthesis(true))),true);
  for(const breakOne of [
    o=>o.synthesis.axis.states.splice(9,1),
    o=>o.synthesis.axis.states[10].params.quality=12,
    o=>o.synthesis.axis.states[4].params.equalization.method='another',
    o=>o.synthesis.recipe.equalization.position='after',
    o=>o.synthesis.recipe.aggregation='mean',
    o=>o.metrics.cache.synthesis=true,
    o=>o.metrics.synthesisFrames=10,
    o=>o.parameters.quality=95
  ]){
    const o=synthesis();breakOne(o);
    assert.equal(viewsPassed(receipt(o)),false);
  }
});

test('draws are counted on the observed instance, with no pixel read and exact restoration',()=>{
  const inherited={drawImage(){return 42;}};
  for(const ctx of [Object.create(inherited),{...inherited}]){
    const saved=Object.getOwnPropertyDescriptor(ctx,'drawImage');
    const opaque=new Proxy({},{get(){throw Error('must stay opaque');}});
    let active=false;
    const probe=watchDraws(ctx,()=>active);
    try {
      assert.equal(ctx.drawImage(opaque),42);
      active=true;
      ctx.drawImage.call(inherited,opaque);
      assert.equal(probe.count,0);
      ctx.drawImage(opaque);ctx.drawImage(opaque);
      const id=probe.last;
      assert.equal(probe.count,2);
      probe.reset();
      assert.equal(probe.count,0);
      ctx.drawImage(opaque);
      assert.equal(probe.last,id);
      ctx.drawImage({});
      assert.notEqual(probe.last,id);
    } finally {probe.restore();}
    assert.deepEqual(Object.getOwnPropertyDescriptor(ctx,'drawImage'),saved);
  }
});

const options=['Anomaly map','Carte de chaleur — palette alternative','Channel 333 — diagnostic response']
  .map((textContent,i)=>({textContent,value:String(i)}));

test('match the offered controls by label rather than assumed layer positions',()=>{
  assert.deepEqual(matchOptions([...options].reverse(),requested),options);
  assert.deepEqual(matchOptions([options[0],...options],requested),[null,options[1],options[2]]);
  for(const flag of ['hidden','disabled']){
    assert.deepEqual(matchOptions([{...options[0],[flag]:true}],['map']),[null]);
  }
  rejectChanges(retained,{missing:['map'],partial:true,runClicks:1,observed:['map'],reportStable:false,
    distinctSurfaces:false,draws:[1,0,1],closed:false,sourceStable:false,requested:[...requested].reverse()});
});

function settle(v,overrides={}){
  const mode={views:v,functional:'failed',...overrides};
  finishViews(mode,'selection');
  return mode;
}

test('no option available leaves the request unmeasured',async()=>{
  const v={...common,scenario:'trufor',requested};
  await selectRetainedViews({v,get:()=>null});
  const mode=settle(v);
  assert.equal(mode.functional,'not-run');
  assert.equal(mode.reason,'view-unavailable');
  assert.deepEqual(v.observed,[]);
  assert.deepEqual(v.missing,requested);
  assert.deepEqual(v.draws,[]);
  assert.equal(v.passed,false);
  assert.equal(v.partial,undefined);
});

test('partial observations must cover exactly the available choices on one clean result',()=>{
  const evidence={...retained,observed:requested.slice(0,2),draws:[1,3],missing:['neuron333']};
  for(const changes of [{draws:[1,0]},{draws:[]},{observed:['map']},{observed:['map','map']},
    {observed:['map_alternative','map']},{requested:[]},{missing:['invalid']},{missing:['neuron333','map']},
    {distinctSurfaces:false},{runClicks:1},{reportStable:false},{closed:false},{sourceStable:false}]){
    const mode=settle({...evidence,...changes});
    assert.equal(mode.functional,'failed');
    assert.equal(mode.views.partial,undefined);
    assert.equal(mode.views.passed,false);
    assert.equal(mode.error.code,'VIEWS_EVIDENCE');
  }
  for(const issue of [{error:{code:'TIMEOUT'}},{cleanupError:{code:'VIEWS_CLOSE'}}]){
    const mode=settle({...evidence},issue);
    assert.equal(mode.functional,'failed');
    assert.equal(mode.views.partial,undefined);
    assert.equal(mode.reason,undefined);
    assert.equal(mode.views.passed,false);
    if(issue.error)assert.equal(mode.error.code,'TIMEOUT');
  }
});

test('select each offered view once on the same simulated report, with or without the third choice',async()=>{
  const style=globalThis.getComputedStyle,observer=globalThis.MutationObserver;
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  let observed=false;
  globalThis.MutationObserver=class {
    observe(){observed=true;}
    disconnect(){observed=false;}
  };
  async function simulate(change,offered=options){
    const v={...common,scenario:'trufor',requested},phases=[],events=[];
    const run=new EventTarget(),draw={reset(){this.count=0;this.last=null;}};
    const mock={options:offered,isConnected:true,getClientRects:()=>[{width:20,height:30}],closest:()=>null,
      dispatchEvent(event){
        assert.equal(event.type,'change');
        events.push(requested[this.value]);
        this.selectedOptions=[options[this.value]];
        draw.count=Number(this.value)+1;
        draw.last=change==='reuse'?1:change==='blank'?null:Number(this.value)+1;
        if(change==='rerun')run.dispatchEvent(new Event('click'));
      }};
    const elements={'tool-layer':mock,'task-run':run,provenance:{}};
    const ctl={settings:()=>({individual:{uiOptions:{truforView:requested[mock.value]}}})};
    await selectRetainedViews({v,get:id=>elements[id],draw,ctl,phase:name=>phases.push(name),
      wait:ready=>assert.ok(ready()),initial:{id:'a'},report:()=>({id:change==='replace'?'b':'a'})});
    assert.deepEqual(events,v.observed);
    assert.deepEqual(phases,v.observed.map(name=>'view-'+name));
    assert.equal(observed,false);
    return settle(v);
  }
  try {
    const complete=await simulate();
    assert.equal(complete.functional,'passed');
    assert.equal(complete.views.passed,true);
    assert.equal(complete.views.partial,undefined);
    for(const indices of [[0,1],[0,2],[1,2],[1]]){
      const offered=indices.map(i=>options[i]).reverse();
      const mode=await simulate(null,offered),v=mode.views;
      assert.equal(mode.functional,'not-run');
      assert.equal(mode.reason,'view-unavailable');
      assert.equal(v.partial,true);
      assert.equal(v.passed,false);
      assert.equal(viewsPassed(v),false);
      assert.deepEqual(v.observed,indices.map(i=>requested[i]));
      assert.deepEqual(v.missing,requested.filter((_,i)=>!indices.includes(i)));
      assert.deepEqual(v.draws,indices.map(i=>i+1));
      assert.equal(v.reportStable,true);
      assert.equal(v.distinctSurfaces,true);
      assert.equal(v.runClicks,0);
    }
    for(const offered of [options,options.slice(0,2)]){
      assert.equal((await simulate('reuse',offered)).functional,'failed');
      await assert.rejects(simulate('blank',offered),/MISSING_SURFACE/);
      await assert.rejects(simulate('replace',offered),/REPORT_REPLACED/);
      await assert.rejects(simulate('rerun',offered),/REPORT_REPLACED/);
    }
    assert.equal(observed,false);
  } finally {
    if(style===undefined)delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle=style;
    if(observer===undefined)delete globalThis.MutationObserver;
    else globalThis.MutationObserver=observer;
  }
});
