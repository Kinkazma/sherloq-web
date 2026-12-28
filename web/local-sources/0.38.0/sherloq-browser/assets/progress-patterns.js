// Coordinates live inside the calculation part of a run. Native counters
// (including 1/1 counters) belong to their own phase and never finish a run.
import {counter} from './progress-counters.js?v=0.38.0';
const clamp=x=>Math.min(1,Math.max(0,x));
const depths=[3,4,6,3];
const levels=[[.10,.42,.66,.91,.96],[.25,.53,.72,.87,.90]];
const ready=new Set(['done','skipped','failed','error','feature-uninstalled','unavailable','envelope-disabled','no-active-zones']);
export function isRecovery(event){
 const phase=event?.phase??event?.stage;
 return event?.attempt>1||phase==='resource-recovery'||phase==='cpu-retry'||
  /^(?:trufor-v3|mini2p)-(?:recover|resumed)-/.test(phase);
}
export function fractionOf(event){
 if(Number.isFinite(event?.fraction))return clamp(event.fraction);
 return Number.isFinite(event?.completed)&&event?.total>0&&Number.isFinite(event.total)?clamp(event.completed/event.total):null;
}
const slot=(key,a,b,f,unit)=>({key,a,b,f,unit});
// The single ONNX session does not emit internal node counters. Keep its
// timings separate from the streamed encoder's 32 independently reported
// blocks. A reused session starts at noise extraction, without a load.
function singleStep(key,f,state,mini){
 if(key==='single-open'||key==='single-noise'&&!state.single){
  const area=state.area||1;
  const open=key==='single-open'?4700+1050*area:0;
  const noise=160+1220*area,run=mini?300+850*area:440+1070*area;
  const importMs=open?760:120,sum=importMs+open+noise+run;
  state.single={start:.986*importMs/sum,noise:.986*(importMs+open)/sum,
   run:.986*(importMs+open+noise)/sum,openMs:open,runMs:run,noiseMs:noise};
 }
 const plan=state.single;
 if(!plan)return;
 const phase=(a,b,duration)=>({key,a,b,f:null,duration});
 const first=plan.noise+.14*(plan.run-plan.noise);
 if(key==='single-open')return phase(plan.start,plan.noise,plan.openMs);
 if(key==='single-noise')return phase(plan.noise,first,.14*plan.noiseMs);
 if(key==='single-run')return phase(plan.run,.986,plan.runMs);
 if(key==='single-output')return phase(.986,1,65);
 if(key.startsWith('noiseprint-plus')){
  state.noiseWindows=true;
  return {key:'single-windows',a:first,b:plan.run,f,duration:.86*plan.noiseMs,fixed:true};
 }
 if(key==='model-load'||key==='inference')return null;
}
function graphStep(phase,f,mini,state){
 const range=levels[+mini],key=phase.replace(/^(?:trufor-v3|mini2p)-/,'');
 // V3 opens the score session before Noiseprint. Mobile Mini runs
 // Noiseprint first, then opens the graph. A 1/1 here is just one session.
 if(key==='onnx')return mini?slot('sessions',.19,.25,f):slot('sessions',.01,.03,f);
 if(key==='graph'&&mini){
  if(state.noiseWindows)return slot('weights',.19,.245,f);
  state.earlyGraph=true;
  return slot('weights',0,.16,f);
 }
 const load=state.earlyGraph?.16:mini?.015:.03;
 const noise=load+.01,end=state.earlyGraph?.25:mini?.19:.10;
 if(key==='model-load')return slot('loading',load,noise,null);
 if(phase==='inference')return {...slot('noiseprint-run',noise,end,null),loading:true};
 if(/^noiseprint-plus/.test(key)){
  state.noiseWindows=true;
  if(f===1&&mini&&!state.earlyGraph)return slot('opening-session',end,.25,null);
  return slot('noiseprint',noise,end,f);
 }
 if(key==='inference')return slot('graph',range[0],.985,f===1?.96:f);
 if(key.startsWith('decoder'))return slot('decoder',range[4],.976,f);
 if(key.startsWith('statistics-'))return key.endsWith('-0')?slot('score',.976,.989,f):slot('final',.989,1,f);
 const m=/^(keys|attention|projection|rectify|fusion)-([1-4])(?:\.([01])(?:\.(\d+))?)?$/.exec(key);
 if(!m)return;
 const i=+m[2]-1,left=range[i],width=range[i+1]-left;
 const point=x=>left+width*x;
 const span=(a,b,unit)=>slot(key,point(a),point(b),f,unit);
 if(m[1]==='rectify')return span(.925,.958);
 if(m[1]==='fusion')return span(.958,1);
 if(m[3]===undefined)return;
 const start=+m[3]*.4625;
 if(m[4]===undefined)return span(start,start+.018);
 const depth=depths[i],block=+m[4];
 if(block>=depth)return;
 const step=.4445/depth,base=start+.018+step*block;
 const unit=m[1]+'-'+i;
 if(m[1]==='keys')return span(base,base+step*.09,unit);
 if(m[1]==='projection')return span(base+step*.84,base+step,unit);
 return span(base+step*.09,base+step*(mini?.84:1),unit);
}

const automaticGroups=['patchmatch','sift','forgeryscope','d2prl','ela'];
function automatic(operation,event,f,state){
 const count=operation==='analysis.complete'?5:4;
 if(event.phase==='automatic-corroboration')return slot('corroboration',.975,1,f);
 const shares=state.groups??={};
 let changed=false;
 if(event.phase==='automatic-state'){
  // The runner may serialize work under pressure. Use the critical path
  // only if all the tasks really started concurrently in this execution.
  if(!state.parallel){
   let running=0;
   for(let i=0;i<count;i++)if(event.state?.states?.[automaticGroups[i]]==='running')running++;
   state.parallel=running===count;
  }
  for(let i=0;i<count;i++){
   const id=automaticGroups[i];
   if(ready.has(event.state?.states?.[id])&&shares[id]!==1){shares[id]=1;changed=true;}
  }
 }else{
  const id=event.group,prior=shares[id]??0;
  let value;
  if(id==='d2prl'){
   const part=locateWork('ai.clones.d2prl',event,state.d2??={});
   if(part&&part.unit!=='unknown')value=part.a+(part.b-part.a)*(part.f??0);
  }else if(id==='patchmatch'){
   const part=densePosition(event.phase,event,f,state.dense??={});
   if(part)value=part.a+(part.b-part.a)*(part.f??0);
  }else if(id==='forgeryscope'){
   if(event.phase==='panels')value=.7*(f??0);
   else if(event.phase==='forgeryscope-regroup')value=.84+.14*(f??0);
  }else if(id==='sift'){
   if(!/^(?:ocr|finalizing)/.test(event.phase))value=f;
  }else if(id==='ela')value=.4*(f??0);
  if(value>prior){shares[id]=Math.min(.995,value);changed=true;}
 }
 if(!changed)return;
 const w=state.weights??{patchmatch:4,sift:.6,forgeryscope:1,d2prl:4,ela:.35};
 let total=0,done=0,longest=0,remaining=0;
 for(let i=0;i<count;i++){
  const id=automaticGroups[i];
  const value=shares[id]??0;
  total+=w[id];done+=w[id]*value;
  longest=Math.max(longest,w[id]);remaining=Math.max(remaining,w[id]*(1-value));
 }
 // Interleaved groups do not have a single measurable per-counter speed.
 const work=done/total;
 const progress=state.parallel?.8*(1-remaining/longest)+.2*work:work;
 return {...slot('groups',0,.975,clamp(progress)),limit:.006};
}

// Ordered maps for tools with multiple native counters. Coordinates need not
// be equally spaced. They can be refined by the current page's completed runs.
const schedules={
 'm2.forgeryscope':{panels:[0,.12],'classifying-panels':[0,.12],embedding:[.12,.56],geometry:[.56,.93],'forgeryscope-regroup':[.93,.995]},
 'inspection.sherloq7c':{'sherloq-mini':[.13,.97],'sherloq-source16':[0,.075],'sherloq-proxy16':[.075,.13],'sherloq-prepare':[.13,.24],
   'sherloq-target':[.24,.72],'sherloq-target-gpu':[.24,.72],'sherloq7c-projection':[.72,.9],
   'sherloq-stretch':[.9,.94],'sherloq-rgb16':[.94,1]},
 'ai.clones.d2prl':{'d2prl-regions':[.9,.995]},'detail.gradient':{kernel:[0,1]},
 'colors.pca':{'mean':[0,.13],covariance:[.13,.77],projection:[.77,.87],normalize:[.87,1]},
 'noise.blocking':{'file-gray-header':[0,.02],'file-gray':[.02,.35],'gray-plane':[.35,.44],
  'db8-gpu-diagonal':[.44,.55],'noise-blocks':[.55,.82],render:[.82,1]},
 'detail.frequency':{'frequency-gray':[0,.08],'dft-rows':[.08,.31],'dft-columns':[.31,.37],
  'dft-hermitian':[.37,.39],'dft-flush':[.39,.40],'frequency-polar-analysis':[.4,.46],'frequency-polar':[.46,.48],
  'frequency-mask':[.48,.65],'frequency-mask-gpu':[.48,.65],'frequency-reconstruction':[.78,.91],'frequency-render':[.91,1]},
 'ela.classic':{'jpeg-encode':[0,.54],'jpeg-render':[.54,1],'synthesis-quality':[0,.92]},
 'detail.wavelets':{'blue-channel':[0,.11],render:[.9,1]}
};

function densePosition(key,event,f,state){
 if(event.denseFields>0)state.count=event.denseFields;
 if(key==='strict-dense-descriptors'&&event.denseField==null)return;
 if(key==='strict-dense-field'){
  state.passed=(state.passed??0)+1;
  if(!state.count)return;
  return slot('field-end',0,.89,clamp(state.passed/state.count));
 }
 const hasFields=event.denseFields>0&&Number.isFinite(event.denseField);
 const index=hasFields?Math.max(0,Math.min(event.denseField,event.denseFields-1)):0;
 const count=hasFields?event.denseFields:1;
 const step=(a,b)=>slot('field-'+index+'-'+key,(index+a)*.91/count,(index+b)*.91/count,f);
 if(/descriptor|zernike|^dense-texture/.test(key))return step(0,.29);
 if(key==='patchmatch-gpu-plan')return step(.29,.32);
 if(/^patchmatch-(?:iteration|gpu-mapped|gpu-submitted)$/.test(key)||key==='global-patchmatch')return step(.32,.91);
 if(key==='global-coherence')return slot(key,.89,.92,f);
 if(/^dense-geometry|^dense-view/.test(key))return slot(key,.91,.995,f);
}
function kernel(operation,event,state){
 const key=event.phase??event.stage??'work',f=fractionOf(event);
 if(operation==='analysis.clones'||operation==='analysis.complete')return automatic(operation,event,f,state);
 if(operation==='ai.clones.d2prl'&&key==='strict-fragment-convolution')return;
 if(operation==='m2.trufor-v3'||operation==='m2.trufor-mini2p'){
  if(/^(?:trufor-v3|mini2p)-(?:recover|resumed)-/.test(key)||key==='model-release')return;
  if(state.noiseWindows&&(key==='model-load'||key==='inference'))return;
  const mini=operation.endsWith('mini2p');
  if(key==='decode'||key==='original-sha256'){
   if(key==='decode')state.decoded=true;
   const intro=state.openingShare||(mini?.015:.03),hash=Math.min(.04,intro/3);
   return key==='decode'?{...slot('graph-import',hash,intro,null),loading:true}:slot('original',0,hash,f);
  }
  if(state.single||/^(?:mini2p|trufor-v3)-single-/.test(key)){
   const part=singleStep(key.replace(/^(?:mini2p|trufor-v3)-/,''),f,state,mini);
   if(part!==undefined)return part;
  }
  const part=graphStep(key,f,mini,state);
  if(part){
   // The measured level boundaries already include startup on streamed
   // runs. Only a separate, unreported single-graph import needs an offset.
   if(!state.decoded||/^(?:trufor-v3|mini2p)-(?:onnx|graph|projection|keys|attention|rectify|fusion|decoder|statistics)/.test(key))
    state.openingShare=0;
   const start=state.openingShare??0;
   part.a=start+(1-start)*part.a;
   part.b=start+(1-start)*part.b;
   part.fixed=true;
   return part;
  }
 }
 const positioned=counter(operation,key,event,f,state);
 if(positioned)return positioned;
 if(operation==='tampering.resampling'&&key==='em-iteration')return;
 if(operation==='m2.catnet'&&/^(?:catnet-local-rows|catnet-high-resolution-fusion|model-load|model-release|inference)$/.test(key))return;
 if(operation==='m2.rita'&&/^(?:rita-global-attention|model-release|model-load|inference)$/.test(key))return;
 if((operation==='m2.dinolizer'||operation==='m2.dinolizer-mini')&&key==='inference'){
  // One readback releases an entire group. The raw per-window counter
  // is kept for the status text. Animate only up to the next group.
  const {groupSize,completed,total}=event;
  const setup=state.dinoSetup??.025;
  if(Number.isSafeInteger(groupSize)&&groupSize>0&&Number.isSafeInteger(total)&&total>0&&
   Number.isSafeInteger(completed)&&completed>=0&&completed<=total){
   const done=completed===total?total:Math.floor(completed/groupSize)*groupSize;
   // For a full input, setup already covers the first dispatch. Fragments
   // use their own explicit bounds and may include the whole first group.
   const paid=setup>0?Math.min(groupSize,total):0;
   const fraction=total===paid?Number(completed===total):clamp((done-paid)/(total-paid));
   return {...slot(key,setup,.99,fraction,'dispatch-'+groupSize),
    increment:groupSize/Math.max(1,total-paid),fixed:true};
  }
  return {...slot(key,setup,.99,f),fixed:true};
 }
 if(operation==='detail.frequency'){
  if(key.startsWith('frequency-mask'))state.inverse=true;
  if(state.inverse&&key.startsWith('dft-')){
   if(key==='dft-rows')return slot('inverse-rows',.65,.73,f);
   if(key==='dft-columns')return slot('inverse-columns',.73,.78,f);
   return;
  }
 }
 if(operation==='detail.wavelets'){
  // Successive wavelet planes shrink in both dimensions.
  const part=/^(decompose|reconstruct)-(\d+)(?:-(.+))?$/.exec(key);
  if(part){
   const depth=Number(part[2]),n=2**(-depth*1.6);
   if(part[1]==='decompose'){
    const band={vertical:0,low:1,high:2}[part[3]]??0;
    const start=.11+.5*(1-n),step=.5*n*(1-2**-1.6)/3;
    return slot(key,start+step*band,start+step*(band+1),f);
   }
   return slot('reconstruct-'+depth,.61+.29*n*2**-1.6,.61+.29*n,f);
  }
 }
 if(key==='ai-prepare'){
  // The preprocessor emits a counter before each 16-row stripe. The
  // classifier has no inner counter between the last stripe and completion.
  if(operation==='ai.generation.community-forensics'&&f!==null&&
   (f===1||event.completed>0&&event.total-event.completed<=16))return slot('classification',.09,.98,null);
  return slot('ai-prepare',0,.08,f);
 }
 if(key==='ai-inference')return slot('ai-inference',.08,.98,f);
 if(operation==='tampering.copyMove.sparse'&&Number.isFinite(event.fraction))
  return slot('sparse',0,.99,f);
 if(operation==='tampering.copyMove.dense'){
  const part=densePosition(key,event,f,state);
  if(part)return part;
  if(key==='strict-dense-descriptors'||key==='strict-dense-field')return;
 }
 if(key==='synthesis-quality'||key==='ela-synthesis-append')state.synthesis=true;
 if(state.synthesis){
  if(key==='synthesis-quality'||key==='ela-synthesis-append')return slot('synthesis',0,.9,f);
  if(key==='ela-synthesis-median')return slot('median',.9,.99,f);
  if(key.startsWith('jpeg-'))return;
 }
 const range=Object.hasOwn(schedules,operation)&&schedules[operation][key];
 if(Array.isArray(range))return slot(key,...range,f);
 if(/^(?:recover|resumed|diagnostic-|.*-retry|.*-recover)/.test(key)||key==='automatic-state')return;
 if(key==='complete')return slot('finalize',.98,1,f);
 if(/^(?:original-sha256|decode|model-load|model-release|prepare|capabilities|load|.*-onnx|model-download|weights|source-window|file-gray-header)$/.test(key))return slot('setup',0,.06,f);
 if(key==='kernel'||key==='tile'||key==='tiles'||key==='learned-windows'||key==='inference'||key==='cfa-tiles')return slot(key,.01,.98,f);
 if(/^(?:paint|render|output|finalize|.*-output-rows|.*-render)$/.test(key))return slot('render',.86,1,f);
 if(Number.isFinite(event.denseField)&&event.denseFields>0)
  return slot('dense-fields',.05,.95,clamp((event.denseField+(f??0))/event.denseFields));
 if(event.iteration>=0&&event.iterations>0)
  return slot('iterations',.08,.91,clamp((event.iteration+(f??0))/event.iterations));
 // An unknown per-phase 1/1 never means "graph complete". A prior end-to-end
 // observation may assign that phase a narrower interval on the next run.
 return slot(key,0,.62,f,'unknown');
}
export function locateWork(operation,event,state){
 if(!event)return;
 if(typeof (event.phase??event.stage)!=='string'){
  const f=fractionOf(event);
  return f===null?undefined:slot('work',0,.95,f);
 }
 const fragmented=Number.isInteger(event.fragmentIndex)&&Number.isSafeInteger(event.fragments)&&
  event.fragments>1&&event.fragmentIndex>=0&&event.fragmentIndex<event.fragments;
 let scope=state;
 // Divide the work after the shared model is ready. A new region does not
 // incur a second cold load.
 if(fragmented&&(operation==='m2.dinolizer'||operation==='m2.dinolizer-mini'))
  scope={dinoSetup:0};
 if(fragmented&&operation==='ai.generation.spai'){
  // The encoder and aggregator can both be warm on the next region.
  if(state.spaiFragment?.index!==event.fragmentIndex)
   state.spaiFragment={index:event.fragmentIndex,loadRatio:state.loadRatio};
  scope=state.spaiFragment;
 }
 if(fragmented&&operation==='m2.catnet'){
  if(state.catFragment?.index!==event.fragmentIndex)state.catFragment={index:event.fragmentIndex};
  scope=state.catFragment;
 }
 const split=scope.postStart;
 const phase=event.phase??event.stage;
 const effect=split>0&&/^(?:sherloq(?:7c)?-|rgb16-proxy-resampling|native-(?:implicit-|gpu-initialize|pixel-projection))/.test(phase);
 const part=kernel(effect?'inspection.sherloq7c':operation,event,scope);
 if(part&&split>0){
  const offset=effect?split:0,span=effect?1-split:split;
  part.a=offset+span*part.a;
  part.b=offset+span*part.b;
  if(effect)part.key='7c/'+part.key;
 }
 if(part&&fragmented&&!part.mapped&&part.key!=='groups'){
  const start=scope===state?0:state.catSetup??state.dinoSetup??0;
  part.a=start+(1-start)*(event.fragmentIndex+part.a)/event.fragments;
  part.b=start+(1-start)*(event.fragmentIndex+part.b)/event.fragments;
  part.key=event.fragmentIndex+'|'+part.key;
 }
 return part;
}
