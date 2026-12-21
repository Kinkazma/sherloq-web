// Public controls only. Never read a canvas, model output field or image buffer.
import {fixtureShapes} from './fixtures.mjs';
import {makeInputs} from './inputs.mjs';
import {observeRoute} from './backend.mjs';
import {openWorkspace,terminalUiCheck,validUiTimeout,trackPanel} from './proxy.mjs';

const root='/wp-content/plugins/sherloq-browser/assets/';
const operation='m2.trufor-v3';
const labels={
  map:['Carte des anomalies','Anomaly map'],
  map_alternative:['Carte de chaleur — palette alternative','Heatmap — alternative palette'],
  neuron333:['Canal 333 — réponse diagnostique','Channel 333 — diagnostic response']
};
// Only these public UI labels may leave the page. Unrecognised options
// contribute a count, never their free text or their values.
const additional={confidence:['Confidence','Confiance'],noiseprint_pp:['Noiseprint++']};
export function offeredViews(control){
  const known={...labels,...additional},counts={},hidden={},disabled={};
  const rows=Array.from(control?.options??[]);
  for(const item of rows){
    const key=Object.keys(known).find(k=>known[k].includes(item.textContent?.trim()))??'other';
    counts[key]=(counts[key]??0)+1;
    if(item.hidden||item.parentElement?.hidden)hidden[key]=(hidden[key]??0)+1;
    if(item.disabled||item.parentElement?.disabled)disabled[key]=(disabled[key]??0)+1;
  }
  return {present:!!control,total:rows.length,counts,hidden,disabled};
}

export function viewReport(report){
  const m=report?.metrics??{},hardware=m.qualificationGpu??{};
  const qualificationGpu={};
  for(const k of ['observed','actualGpuWork','dispatches','submissions','submitted']){
    const n=hardware[k];
    if(typeof n==='boolean'||Number.isSafeInteger(n)&&n>=0)qualificationGpu[k]=n;
  }
  return {route:observeRoute(report),qualificationGpu};
}
const calibrations=['visibility-calibrated','no-calibratable-residual'];
const now=()=>performance.now();
const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
const painted=async()=>{await frame();await frame();};
const natural=n=>Number.isSafeInteger(n)&&n>0;
const digest=h=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h);
const views=list=>Array.isArray(list)&&list.length>0&&list.length<=3&&
  new Set(list).size===list.length&&[...list].every(name=>typeof name==='string'&&Object.hasOwn(labels,name));
const visible=el=>!!el?.isConnected&&!el.hidden&&getComputedStyle(el).visibility==='visible'&&
  [...el.getClientRects()].some(rect=>rect.width>0&&rect.height>0);
class Check extends Error {}
function need(test,code){if(!test)throw new Check(code);}

export function acceptsViews({row,modes,timeout,sample,collect}={}){
  if(row?.kind!=='views'||row.runnable===false||row.operation!==row.config||
      row.fixture!=='jpeg-edit'||!natural(row.sizeMP)||!Object.hasOwn(fixtureShapes,row.sizeMP)||
      sample!=null||row.sample!==undefined||row.inputHashes!==undefined||row.native!==undefined||
      row.series!==undefined||row.seed!==undefined||row.portableControl||row.expectedReferences?.length||
      !Array.isArray(modes)||modes.length!==1||modes[0]!=='auto'||
      !validUiTimeout(timeout,collect))return false;
  const {scenario}=row.params??{};
  if(scenario==='trufor')return row.config===operation&&Object.keys(row.params).length===2&&views(row.params.views);
  return ['ela-auto','ela-synthesis'].includes(scenario)&&row.config==='ela.classic'&&
    Object.keys(row.params).length===1;
}

function validContext(v){
  return v?.schema==='sherloq.views/1'&&v.driver==='synthetic-dom'&&v.trusted===false&&v.closed===true&&
    digest(v.sourceSha256)&&v.sourceStable===true&&
    Object.values(fixtureShapes).some(([w,h])=>v.width===w&&v.height===h);
}

function retainedEvidence(v){
  if(!views(v.requested)||!Array.isArray(v.missing)||!Array.isArray(v.observed)||v.runClicks!==0||
    !Array.isArray(v.draws)||v.draws.length!==v.observed.length||![...v.draws].every(natural))return false;
  const same=(expected,actual)=>expected.length===actual.length&&expected.every((name,i)=>name===actual[i]);
  return same(v.requested.filter(name=>v.missing.includes(name)),v.missing)&&
    same(v.requested.filter(name=>!v.missing.includes(name)),v.observed)&&
    (!v.observed.length||v.reportStable===true&&v.distinctSurfaces===true);
}

export function viewsPassed(v){
  if(!validContext(v))return false;
  if(v.scenario==='trufor')return v.partial!==true&&retainedEvidence(v)&&!v.missing.length;
  if(v.reportChanged!==true||v.drawn!==true||v.detailShown!==true)return false;
  if(v.scenario==='ela-auto')return v.estimates===1&&natural(v.quality)&&v.quality<=100&&
    v.tableMatched===true&&v.parametersMatched===true&&calibrations.includes(v.calibration);
  if(v.scenario==='ela-synthesis')return v.codec==='jpeg'&&v.levels===99&&v.axisMatched===true&&
    v.recipeMatched===true&&v.locked===true&&typeof v.cacheHit==='boolean'&&
    v.nativeRequests===(v.cacheHit?0:99);
  return false;
}

function skipGPU(hardware){
  if(hardware?.software===true)return 'software-adapter';
  if(hardware?.arithmetic!==true)return 'no-verified-dispatch';
  if(hardware?.software!==false||hardware.adapter!==true||hardware.fallback===true)return 'unverified-adapter';
}

// The weak keys are opaque backing identities. No source or destination pixel
// is read. Count only successful draws on the active result canvas, after the
// tested event. Restore the instance descriptor even on interruption.
export function watchDraws(ctx,active){
  const saved=Object.getOwnPropertyDescriptor(ctx,'drawImage'),native=ctx.drawImage;
  const identities=new WeakMap();
  let next=1,count=0,last=null;
  Object.defineProperty(ctx,'drawImage',{configurable:true,value:function(){
    const result=Reflect.apply(native,this,arguments);
    if(this===ctx&&active()){
      const backing=arguments[0];
      if(!identities.has(backing))identities.set(backing,next++);
      last=identities.get(backing);
      count++;
    }
    return result;
  }});
  return {
    reset(){last=null;count=0;},
    get count(){return count;},
    get last(){return last;},
    restore(){if(saved)Object.defineProperty(ctx,'drawImage',saved);else delete ctx.drawImage;}
  };
}

export function wholeDomain(domain,source,width,height){
  if(domain==null)return true;
  const {snapshot}=domain;
  return domain.schema==='sherloq.source-region-domain/1'&&domain.width===width&&domain.height===height&&
    domain.origin?.[0]===0&&domain.origin?.[1]===0&&domain.countIncluded===width*height&&
    snapshot?.sourceSha256===source&&snapshot.width===width&&snapshot.height===height&&
    digest(domain.fingerprint);
}

function readReport(element,row,source){
  const text=element?.textContent;
  need(text&&text.length<=8*1024*1024,'REPORT_SIZE');
  let r;
  try {r=JSON.parse(text);}catch {throw new Check('REPORT_FORMAT');}
  need(r?.status==='ok'&&!r.error&&!r.ui?.failedAttempt,'REPORT_STATUS');
  need(typeof r.id==='string'&&r.id&&r.operation===row.operation,'REPORT_OPERATION');
  const domains=[r.sourceRegionDomain,r.provenance?.sourceRegionDomain].filter(d=>d!=null);
  need(domains.every(d=>wholeDomain(d,source,...fixtureShapes[row.sizeMP])&&
    d.fingerprint===domains[0].fingerprint),'REPORT_DOMAIN');
  if(row.operation==='ela.classic')need(r.ui?.sourceSha256===source&&
    r.provenance?.originalSha256===source&&r.ui.regionMode==='whole','REPORT_SOURCE');
  else if(r.provenance?.originalSha256!==undefined)need(r.provenance.originalSha256===source,'REPORT_SOURCE');
  return r;
}

const fields=['quality','scale','contrast','linear','grayscale'];
function settingsMatch(a,b){
  return fields.every(k=>a?.[k]!==undefined&&a[k]===b?.[k]);
}

export function autoEvidence(v,report,event,settings){
  const auto=report.ui?.elaAutomatic,est=auto?.estimate,quality=est?.quality;
  v.quality=natural(quality)&&quality<=100?quality:null;
  v.tableMatched=v.quality!==null&&est?.schema==='sherloq.ela-auto-estimate/1'&&
    est.sourceSha256===v.sourceSha256&&est.width===v.width&&est.height===v.height&&
    est.evidence?.kind==='current-file-tables'&&est.evidence.status==='exact-IJG-table'&&
    est.evidence.quality===quality&&est.probability===false&&est.forgeryVerdict===null;
  v.calibration=calibrations.includes(auto?.calibration?.status)?auto.calibration.status:null;
  const domain=report.sourceRegionDomain??report.provenance?.sourceRegionDomain;
  v.parametersMatched=!!auto&&auto.sourceSha256===v.sourceSha256&&auto.width===v.width&&
    auto.height===v.height&&(auto.sourceRegionFingerprint??null)===(domain?.fingerprint??null)&&
    event?.sourceSha256===v.sourceSha256&&
    event.estimate?.quality===quality&&event.calibration?.status===v.calibration&&
    auto.parameters?.quality===quality&&[event.parameters,settings,report.parameters,report.provenance?.params]
      .every(p=>settingsMatch(auto.parameters,p));
}

export function synthesisEvidence(v,report){
  const s=report.synthesis,axis=s?.axis,r=s?.recipe,m=report.metrics;
  v.codec=axis?.codec==='jpeg'?'jpeg':null;
  v.levels=natural(axis?.count)?axis.count:null;
  v.cacheHit=typeof s?.cacheHit==='boolean'?s.cacheHit:null;
  v.nativeRequests=Number.isSafeInteger(m?.nativeAnalysisRequests)?m.nativeAnalysisRequests:null;
  v.axisMatched=axis?.schema==='sherloq.ela-synthesis-axis/1'&&v.levels===99&&axis.variable===true&&
    Array.isArray(axis.states)&&axis.states.length===99&&axis.states.every((entry,i)=>
      entry?.index===i&&entry.value===i+1&&entry.params?.quality===i+1&&
      entry.params.equalization?.method==='histogram')&&
    m?.synthesisFrames===99&&m.cache?.synthesis===v.cacheHit;
  v.recipeMatched=r?.schema==='sherloq.ela-synthesis-recipe/1'&&r.aggregation==='per-channel-median'&&
    r.equalization?.method==='histogram'&&r.equalization.value===100&&r.equalization.channels===false&&
    r.equalization.position==='each-frame-before-median'&&report.parameters?.quality===null;
}

// Keep the values that the various sources actually announced. No inferred table
// identity, expected quality, axis verdict or acceptance flag travels with them.
const finite=x=>Number.isFinite(x)?x:null;
const boolean=x=>typeof x==='boolean'?x:null;
const code=x=>typeof x==='string'&&/^[a-zA-Z0-9._/-]{1,60}$/.test(x)?x:null;
function settingsValues(p){
  return Object.fromEntries(fields.map(key=>[key,
    (key==='linear'||key==='grayscale'?boolean:finite)(p?.[key])]));
}
export function autoValues(report,event,settings){
  const proposal=report.ui?.elaAutomatic,est=proposal?.estimate,e=est?.evidence;
  return {quality:finite(est?.quality),tableQuality:finite(e?.quality),kind:code(e?.kind),
    tableStatus:code(e?.status),calibration:code(proposal?.calibration?.status),
    source:digest(est?.sourceSha256)?est.sourceSha256:null,dimensions:[finite(est?.width),finite(est?.height)],
    eventQuality:finite(event?.estimate?.quality),eventCalibration:code(event?.calibration?.status),
    proposal:settingsValues(proposal?.parameters),event:settingsValues(event?.parameters),
    settings:settingsValues(settings),report:settingsValues(report.parameters),
    provenance:settingsValues(report.provenance?.params)};
}
export function synthesisValues(report){
  const {synthesis:s,metrics:m}=report,axis=s?.axis,r=s?.recipe,eq=r?.equalization;
  const states=Array.isArray(axis?.states)?axis.states:null;
  // A fixed vocabulary and a bounded prefix keep a malformed axis from filling the journal.
  return {codec:code(axis?.codec),count:finite(axis?.count),variable:boolean(axis?.variable),
    frames:finite(m?.synthesisFrames),nativeRequests:finite(m?.nativeAnalysisRequests),
    cached:boolean(s?.cacheHit),metricCached:boolean(m?.cache?.synthesis),aggregation:code(r?.aggregation),
    equalization:{method:code(eq?.method),value:finite(eq?.value),channels:boolean(eq?.channels),
      position:code(eq?.position)},quality:finite(report.parameters?.quality),states:states?.length??null,
    omitted:states?Math.max(0,states.length-128):null,
    levels:states?.slice(0,128).map(row=>[finite(row?.index),finite(row?.value),
      finite(row?.params?.quality),code(row?.params?.equalization?.method)])??null};
}

async function ela({v,get,ctl,report,initial,wait,draw,phase,collect}){
  const auto=v.scenario==='ela-auto',button=get(auto?'ela-auto':'ela-synthesis');
  need(visible(button)&&!button.disabled&&!button.closest('[inert]'),'INACTIVE_CONTROL');
  need(!initial.ui?.elaAutomatic&&!initial.synthesis&&
    get('ela-synthesis')?.getAttribute('aria-pressed')==='false','PREEXISTING_MODE');
  await phase(v.scenario);
  let event,unsubscribe;
  if(auto){
    const {runtimeContext}=await import(root+'runtime-context.js');
    v.estimates=0;
    unsubscribe=runtimeContext.subscribe(e=>{
      if(e.kind==='ela.auto.estimated'&&e.operation==='ela.classic'){
        event=e;
        v.estimates++;
      }
    });
  }
  try {
    draw.reset();
    button.click();
    const state=ctl.snapshot();
    need(state.busy||!state.hasResult,'ACTION_IGNORED');
    await wait(()=>draw.count>0);
    const final=report();
    v.reportChanged=final.id!==initial.id&&final.imageId===initial.imageId;
    v.drawn=draw.count>0;
    if(auto){
      const detail=get('ela-auto-detail');
      v.detailShown=visible(detail)&&!!detail.textContent.trim();
      if(collect)v.automatic=autoValues(final,event,ctl.settings().current);
      else autoEvidence(v,final,event,ctl.settings().current);
    }else{
      const detail=get('ela-synthesis-detail');
      if(collect){
        v.synthesis=synthesisValues(final);
        v.detailShown=visible(detail)&&!!detail.textContent.trim();
        v.pressed=button.getAttribute('aria-pressed')==='true';
        v.disabled=Object.fromEntries(['quality','linear','ela-auto'].map(id=>[id,boolean(get(id)?.disabled)]));
      }else{
        synthesisEvidence(v,final);
        v.detailShown=visible(detail)&&/\bJPEG\b.*\b99\b/.test(detail.textContent);
        v.locked=button.getAttribute('aria-pressed')==='true'&&
          ['quality','linear','ela-auto'].every(id=>get(id)?.disabled===true);
      }
    }
  } finally {
    if(collect){
      v.drawCount=draw.count;
      v.drawn=draw.count>0;
    }
    unsubscribe?.();
  }
}

export function matchOptions(options,names){
  const rows=[...options];
  return names.map(name=>{
    const found=rows.filter(option=>!option.disabled&&!option.hidden&&
      !option.parentElement?.disabled&&!option.parentElement?.hidden&&labels[name].includes(option.textContent.trim()));
    return found.length===1?found[0]:null;
  });
}

export async function selectRetainedViews({v,get,ctl,report,initial,wait,draw,phase,collect}){
  const control=get('tool-layer'),run=get('task-run');
  if(collect)v.options=offeredViews(control);
  const requested=v.requested;
  const options=matchOptions(control?.options??[],requested);
  v.missing=requested.filter((_,i)=>!options[i]);
  v.observed=[];
  v.draws=[];
  v.runClicks=0;
  if(collect)v.selections=[];
  if(v.missing.length===requested.length)return;
  need(visible(control)&&!control.disabled&&!control.closest('[inert]')&&run,'INACTIVE_CONTROL');
  const surfaces=new Set(),clicked=()=>v.runClicks++;
  const provenance=get('provenance');
  let rewritten=false;
  const monitor=new MutationObserver(()=>{rewritten=true;});
  monitor.observe(provenance,{childList:true,characterData:true,subtree:true});
  run.addEventListener('click',clicked,{capture:true});
  try {
    for(const [i,name] of requested.entries()){
      if(!options[i])continue;
      await phase('view-'+name);
      draw.reset();
      const step={name};
      if(collect)v.selections.push(step);
      try{
        control.value=options[i].value;
        control.dispatchEvent(new Event('change',{bubbles:true,composed:true}));
        await wait(()=>draw.count>0);
      }finally{
        if(collect)step.draws=draw.count;
      }
      const current=report();
      if(collect)step.reportStable=!rewritten&&current.id===initial.id&&get('provenance')===provenance;
      need(!rewritten&&current.id===initial.id&&get('provenance')===provenance&&
        !v.runClicks,'REPORT_REPLACED');
      const observed=ctl.settings().individual?.uiOptions?.truforView;
      if(collect){
        step.selected=control.selectedOptions[0]===options[i];
        step.setting=Object.hasOwn(labels,observed)?observed:null;
        step.surface=natural(draw.last);
        step.disabled=!!control.disabled;
      }
      if(!collect){
        need(observed===name&&control.selectedOptions[0]===options[i]&&!control.disabled&&
          control.isConnected,'VIEW_SELECTION');
        need(natural(draw.last),'MISSING_SURFACE');
      }else need(control.isConnected&&!control.disabled,'INACTIVE_CONTROL');
      v.observed.push(collect?step.setting:observed);
      v.draws.push(draw.count);
      if(natural(draw.last))surfaces.add(draw.last);
    }
    v.reportStable=!rewritten&&report().id===initial.id;
    v.distinctSurfaces=surfaces.size===v.observed.length;
  } finally {
    run.removeEventListener('click',clicked,{capture:true});
    monitor.disconnect();
  }
}

// Decide only after closing the workspace. A missing option must not hide a
// failed selection, a changed source, a timeout or an incomplete cleanup.
export function finishViews(mode,stage){
  const v=mode.views,clean=!mode.error&&!mode.cleanupError;
  v.passed=clean&&viewsPassed(v);
  if(clean&&v.scenario==='trufor'&&v.missing?.length&&validContext(v)&&retainedEvidence(v)){
    if(v.observed.length)v.partial=true;
    mode.functional='not-run';
    mode.reason='view-unavailable';
    return;
  }
  mode.functional=v.passed?'passed':'failed';
  if(!v.passed)mode.error??={phase:stage,code:'VIEWS_EVIDENCE'};
}

export async function testViews(job,doubles){
  if(!acceptsViews(job))throw RangeError('Unsupported views request');
  const {attempt,row,timeout,hardware}=job;
  const collect=job.collect===true;
  const start=now(),deadline=timeout===null?null:start+timeout;
  const base={id:row.id,config:row.config,operation:row.operation,sizeMP:row.sizeMP,fixture:row.fixture};
  const v={schema:'sherloq.views/1',scenario:row.params.scenario,driver:'synthetic-dom',trusted:false,
    ...(!collect&&{passed:false}),closed:false};
  const mode={requested:'auto',functional:'failed',actual:'unknown',acceleration:'unchecked',
    numerical:'unchecked',outputs:[],views:v};
  const response=()=>({...base,results:[mode],elapsedMs:now()-start});
  if(v.scenario==='trufor'){
    v.requested=row.params.views.slice();
    const reason=skipGPU(hardware);
    if(reason){
      Object.assign(mode,{functional:'not-run',reason,elapsedMs:now()-start,...(collect&&{phase:'admission'})});
      return response();
    }
  }
  let workspace,tracking,stage='starting';
  const phase=async value=>{
    stage=value;
    await globalThis.labProgress(attempt,{requested:'auto',phase:value});
  };
  try {
    await phase('starting');
    const input=await (doubles?.makeInputs??makeInputs)(row);
    need(input?.files?.length===1&&input.truth?.synthetic===true,'NO_TEST_INPUT');
    base.inputs=input.hashes;
    base.truth=input.truth;
    workspace=await (doubles?.openWorkspace??openWorkspace)();
    if(collect)tracking=trackPanel(attempt);
    await phase('open');
    await workspace.openImage(input.files[0],{requestedTool:row.config});
    const record=workspace.state.documents.get(row.config),ctl=record?.controller;
    const active=()=>workspace.state.active===row.config&&workspace.state.documents.get(row.config)===record;
    need(ctl&&active(),'TOOL_NOT_OPEN');
    const {source,hash}=ctl.input(),[w,h]=fixtureShapes[row.sizeMP];
    need(hash===input.hashes[0]&&source.width===w&&source.height===h,'WRONG_INPUT');
    Object.assign(v,{sourceSha256:hash,width:w,height:h});
    const get=id=>record.panel.shadowRoot.getElementById(id);
    const report=()=>readReport(get('provenance'),row,hash);
    const canvas=get('canvas'),ctx=canvas?.getContext('2d');
    need(ctx,'NO_CANVAS');
    const check=collect?terminalUiCheck(record):null;
    const final=()=>{
      const state=ctl.snapshot();
      tracking?.sample(stage,state);
      need(active()&&!state.sourceRegionsStale&&ctl.input().hash===hash,'SOURCE_CHANGED');
      const failure=check?.(state);
      if(failure)throw new Check(failure);
      if(state.hasReport&&!state.hasResult&&!state.busy)report();
      return !state.busy&&state.hasReport&&state.hasResult&&!state.previewPending&&
        visible(canvas)&&!ctx.isContextLost?.()&&get('layer')?.value==='result';
    };
    const wait=async ready=>{
      while(deadline===null||now()<deadline){
        if(final()&&ready()){
          await painted();
          if(final()&&ready())return;
        }
        await new Promise(resolve=>setTimeout(resolve,25));
      }
      throw new Check('TIMEOUT');
    };
    await phase('initial-result');
    await wait(()=>true);
    const initial=report();
    if(collect){
      v.execution=viewReport(initial);
      mode.actual=v.execution.route.actual;
    }
    const draw=watchDraws(ctx,()=>get('layer')?.value==='result'&&ctl.snapshot().hasResult);
    try {
      const current={v,get,ctl,report,initial,wait,draw,phase,collect};
      if(v.scenario==='trufor')await selectRetainedViews(current);
      else await ela(current);
      v.sourceStable=final()&&ctl.input().hash===hash;
    } finally {draw.restore();}
  } catch(error) {
    mode.error={phase:stage,code:error instanceof Check?error.message:'VIEWS_ERROR'};
  } finally {
    tracking?.stop?.();
    try {
      await workspace?.closeAll();
      v.closed=workspace?.state.documents.size===0;
    } catch {mode.cleanupError={code:'VIEWS_CLOSE'};}
    mode.elapsedMs=now()-start;
  }
  if(timeout!==null&&mode.elapsedMs>=timeout)mode.error={phase:stage,code:'TIMEOUT'};
  if(collect){
    if(workspace&&!v.closed)mode.cleanupError??={code:'VIEWS_NOT_CLOSED'};
    if(mode.cleanupError)mode.error??={phase:'cleanup',code:mode.cleanupError.code};
    if(v.missing?.length&&v.observed?.length)v.partial=true;
    if(!mode.error&&v.missing?.length&&v.missing.length===v.requested?.length)
      Object.assign(mode,{functional:'not-run',reason:'view-unavailable',phase:'selection'});
    else mode.functional=mode.error?'failed':'reported';
  }else finishViews(mode,stage);
  return response();
}
