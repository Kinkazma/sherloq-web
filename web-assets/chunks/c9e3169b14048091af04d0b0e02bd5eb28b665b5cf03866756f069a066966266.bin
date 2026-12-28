import "../../runtime-context.js?v=0.33.3";
import {resolveNativeGpuBackend} from './gpu-native-boundary.js';
// A waiting pool stays registered with the budget's normal reclaimer.
// The detached point owners and row stores are never deducted here.
function siftWarmCredit(pool,provider){
 if(!pool?.records?.length)return 0;
 let paid=0;
 for(const rec of pool.records){
  if(!rec.worker||rec.provider!==provider||rec.busy||rec.retiring||rec.retirementPending||
     rec.workerFailed||rec.inputInFlight||rec.resources||!rec.release?.bytes||
     rec.heap!==pool.heap||rec.release.bytes!==rec.heap)return 0;
  paid+=rec.release.bytes+(rec.contextFee?.bytes??0)+(rec.inputWindow?.byteLength??0);
 }
 return paid;
}

function underPressure(budget){
 return budget.recovering||['wasm','gpu','array-buffer'].some(kind=>budget.isBackingUnderPressure?.(kind));
}

function siftMayRank(pool,provider,budget,rawBytes,selectionHeap,limit,zoneCount,cost,assembled=false){
 if(!siftWarmCredit(pool,provider)||!Number.isSafeInteger(rawBytes)||rawBytes<0)return false;
 if(underPressure(budget))return false;
 // select is a CPU job even on a WebGPU worker. The worker disposes the
 // cached pyramid before ranking. Keep the existing heap and input lease.
 const first=pool.records[0];
 if(first.heap<selectionHeap||first.release.bytes<selectionHeap)return false;
 const room=cost(first.heap,provider)-first.heap-(pool.inputBytes??0);
 const ranking=rawBytes*3+limit*(600+zoneCount)+64*1024**2;
 if(room<ranking)return false;
 // Keep the reservation of the CPU selector even if the worker has more
 // capacity. The old peak and the current live ceiling must both allow it.
 const missing=Math.max(0,(pool.inputBytes??0)-(first.inputWindow?.byteLength??0));
 return budget.total()+(assembled?0:rawBytes)+ranking+missing<=Math.min(budget.limit,budget.peak);
}

function siftNewStage(pool,n){
 pool.metrics={workers:0,reusedWorkers:0,peakHeapBytes:0,executions:0,pyramidBuilds:0,
  pyramidCacheHits:0,retries:0,failures:[]};
 const pending=new WeakSet(pool.records.slice(0,n).map(rec=>rec.worker));
 pool.onWarmReply=rec=>{
  if(pending.delete(rec.worker)){
   const m=pool.metrics;
   m.workers=Math.max(m.workers,++m.reusedWorkers);
  }
 };
}

function siftResume(pool,provider,n,budget,nextCost){
 const paid=siftWarmCredit(pool,provider);
 if(!paid||underPressure(budget)||pool.records.length!==n||budget.total()-paid+n*nextCost>budget.limit)return false;
 siftNewStage(pool,n);
 return true;
}

// The scheduler still reserves each input, heap and workspace. Do not start
// extra workers whose persistent state would compete with these reservations.
function siftSlots(profile,budget,jobs,heap,cost,provider,metrics,stage,paid=0,context=4*1024**2){
 const requested=Math.min(profile.maxWorkers,jobs);
 const form=profile.workingSet?.form;
 if(requested<2||(form!=='phone'&&form!=='tablet'))return requested;
 const target=budget.limit;
 const admittedBytes=budget.total()-paid;
 // ClassicSiftPool.execute reserves the input window inside the workspace
 // and charges the WebGPU context separately, once per worker.
 const perWorker=cost(heap,provider)+(provider==='webgpu'?context:0);
 const workers=Math.min(requested,Math.max(1,Math.floor((target-admittedBytes)/perWorker)));
 (metrics.workerPlans??={})[stage]={requested,workers,target,admittedBytes,perWorker};
 return workers;
}

import {deserializeWorkerError} from './errors.js';
import {createReusableBuffer} from './reusable-buffer.js';
import {getSiftPreparationGate} from './sift-preparation-gate.js';
import {ClassicSiftPool as SiftPool} from './classic-sift-pool.js';
import {classicSiftRetirement,classicSiftRetireAll,attachClassicSiftCleanup,drainClassicSiftRetirements,keepClassicSiftRetirement,forgetClassicSiftRetirement,withClassicSiftCleanup,classicSiftOwnedRelease} from './classic-sift-retirement.js';
import {getExecutionScheduler} from './execution-scheduler.js';
import {SIFT_PAGED_WASM} from './sift-paged-assets.js';
import {fetchM3Asset} from './m3-asset.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {ClassicSiftPointPages as SiftPointPages,createClassicSiftCheckpoint as createSiftCheckpoint,runClassicSiftCheckpointStage as runSiftCheckpointStage,acceptClassicSiftContinuationBatch as acceptSiftContinuationBatch} from './classic-sift-checkpoint.js';
import {groupSiftContinuations,packSiftContinuationStates,createSiftContinuationRound} from './sift-continuations.js';
import {researchRows} from './m3-research-rows.js';
import {validateRgbRows} from './rgb-row-source.js';
import {gray,roundEven} from './pixel-utils.js';
import {siftRegionPlan} from './sift-regions.js';
import {remapReflectedSiftPoints} from './sift-g2nn.js';
import {EngineError,requireValue,checkAbort,controlCheckpoint,deserializeEngineError,resourceAllocationKind} from './errors.js';
import {runWithResourceRecovery,reclaimForResourceRecovery} from './resource-recovery.js';
import {installWorkerMessageProtocol} from './worker-message-protocol.js';
const MiB=1024**2,f=Math.fround,byteView=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength),roundHeap=n=>Math.min(2048*MiB,Math.ceil(n/(64*MiB))*64*MiB);
export class ClassicPagedSiftFeatureEngine{
 constructor(budget,profile){this.budget=budget;this.profile=profile;this.workers=new Set();this.pools=new Set();this.controller=null;this.checkpoints=new Map();this.sourceIds=new WeakMap();this.sourceSequence=0;}
 stop(){this.controller?.abort();for(const pool of this.pools)for(const rec of pool.records)pool.cancel(rec);}
 async retireCheckpoint(id,entry){if(entry.retiring)return entry.retiring;entry.controller.abort();entry.stop?.();const task=(async()=>{await entry.active;for(const state of entry.jobs.values())await state.dispose();await classicSiftRetireAll(entry.results.map(result=>()=>result?.release()));entry.results=[];if(this.checkpoints.get(id)===entry)this.checkpoints.delete(id);})();entry.retiring=task;void task.finally(()=>{if(entry.retiring===task)entry.retiring=null;}).catch(()=>{});return task;}
 async clearCheckpoint(key){await Promise.all([...this.checkpoints].filter(([,entry])=>key===undefined||entry.key===key).map(([id,entry])=>this.retireCheckpoint(id,entry)));}
 async dispose(){this.stop();await this.pending;await classicSiftRetireAll([...this.pools].map(pool=>()=>pool.close()));await this.clearCheckpoint();await drainClassicSiftRetirements(this.budget);}
 async extract(image,options={}){
  const {family='SIFT',regions=[],excluded=[],independent=true,reflected=false}=options,releases=[],admit=n=>{const free=this.budget.reserve(n);releases.push(free);return free;},perRegion=family==='SIFT-G2NN'&&independent;
  try{const plan=siftRegionPlan(image.width,image.height,perRegion?regions:[],excluded,{reflected,reserveMemory:admit});if(!perRegion){siftRegionPlan(image.width,image.height,regions,[],{reflected,reserveMemory:admit});plan.jobs[0].regions=regions.map(p=>p.map(([x,y])=>[reflected?image.width-1-x:x,y]));}return await this.extractPlan(image,plan,Math.max(1,regions.length),options);}finally{await classicSiftRetireAll(releases.map(f=>()=>f()));}
 }
 async extractPlan(image,plan,zoneCount,{family='SIFT',limit=6000,independent=true,reflected=false,backend='auto',signal,onProgress,storageContext,storage='auto',checkpointKey}={}){
  requireValue(!this.controller&&['SIFT','SIFT-G2NN'].includes(family),'Invalid or busy paged SIFT family');const controller=new AbortController(),combined=signal?AbortSignal.any([signal,controller.signal]):controller.signal;this.controller=controller;const abort=()=>this.stop();combined.addEventListener('abort',abort,{once:true});const budget=this.budget;let entry,identity;
  if(checkpointKey!==undefined){let sourceId=this.sourceIds.get(image);if(!sourceId){sourceId=++this.sourceSequence;this.sourceIds.set(image,sourceId);}const recipe=JSON.stringify([sourceId,zoneCount,family,limit,independent,backend,storage]);identity=JSON.stringify([checkpointKey,recipe,reflected,plan]);for(const [id,old] of this.checkpoints)if(id!==identity&&old.key===checkpointKey&&(old.reflected===reflected||old.recipe!==recipe))await this.retireCheckpoint(id,old);entry=this.checkpoints.get(identity);if(!entry){entry={key:checkpointKey,recipe,reflected,results:[],jobs:new Map(),controller:new AbortController()};this.checkpoints.set(identity,entry);}}
  let finish;const pending=new Promise(resolve=>{finish=resolve;});this.pending=pending;const abortEntry=()=>controller.abort();if(entry){entry.active=pending;entry.stop=abortEntry;entry.controller.signal.addEventListener('abort',abortEntry,{once:true});}const results=entry?.results??[];let completed=false,releaseFinal,finalOwner;
  let primaryFailed=false,primary;
  try{
   await drainClassicSiftRetirements(budget);checkAbort(combined);
   const freeAsset=budget.reserve(SIFT_PAGED_WASM.bytes*3+64*MiB);let wasm;
   try{wasm=await fetchM3Asset(new URL('../vendor/sift-paged/sift-paged.wasm',import.meta.url),SIFT_PAGED_WASM,combined);
    for(let i=0;i<plan.jobs.length;i++){if(results[i])continue;let state=entry?.jobs.get(i);if(state?.retiring){await state.dispose();entry.jobs.delete(i);state=null;}if(entry&&!state){state=createSiftCheckpoint();entry.jobs.set(i,state);}const result=await this.extractJob(image,plan.jobs[i],zoneCount,{family,limit,independent,backend,signal:combined,storageSignal:entry?.controller.signal??combined,wasm,storageContext,storage,state,onProgress:e=>onProgress?.(e.phase?.startsWith('resource-')?e:{...e,fraction:(i+e.fraction)/plan.jobs.length})});const r=plan.jobs[i].rectangle;for(let j=0;j<result.points.length;j+=7){result.points[j]+=r.x;result.points[j+1]+=r.y;}if(reflected)result.points=remapReflectedSiftPoints(result.points,image.width);results[i]=result;}
   }finally{await freeAsset();}
   const count=results.reduce((s,r)=>s+r.points.length/7,0);releaseFinal=budget.reserve(count*(56+512+zoneCount)+4096);const points=new Float64Array(count*7),descriptors=new Float32Array(count*128),members=new Uint8Array(count*zoneCount);let at=0,totalFeatures=0;
   for(const r of results){points.set(r.points,at*7);descriptors.set(r.descriptors,at*128);members.set(r.members,at*zoneCount);at+=r.points.length/7;totalFeatures+=r.totalFeatures;}checkAbort(combined);const finalBytes=points.byteLength+descriptors.byteLength+members.byteLength,finalBacking=budget.registerBacking?.('array-buffer',finalBytes,{owner:family==='Forgeryscope-SIFT'?'forgeryscope':'sift',label:'sift-result'}),finalReservation=releaseFinal;let finalReleased=false,backingTransferred=false;const releaseBacking=classicSiftRetirement([async()=>{await finalBacking?.();},()=>budget.notifyBackingRelease?.('array-buffer',finalBytes)]),transferBacking=()=>{requireValue(!backingTransferred&&!finalReleased,'SIFT output backing already released or transferred.');backingTransferred=true;return releaseBacking;};releaseFinal=classicSiftOwnedRelease(budget,classicSiftRetirement([async()=>{if(!backingTransferred)await releaseBacking();},()=>finalReservation()],()=>{finalReleased=true;}));finalOwner={close:releaseFinal};completed=true;return {points,descriptors,members,transferBacking,reservedBytes:count*(56+512+zoneCount)+4096,descriptorSize:128,zoneCount,totalFeatures,release:releaseFinal,metadata:{provider:results.some(r=>r.metadata.stages.some(s=>s.gaussianProvider==='webgpu'))?'webgpu':'cpu',family,opencv:'4.11.0',inputLayout:'global-octave-bases',featurePolicy:family==='SIFT-G2NN'&&independent?'independent_roi_v2':'global',reflectedPixels:reflected,preflightExecutions:0,jobs:results.map(r=>r.metadata),workers:Math.max(0,...results.map(r=>r.metadata.workers)),peakWorkerHeapBytes:Math.max(0,...results.map(r=>r.metadata.peakHeapBytes)),executions:results.reduce((s,r)=>s+r.metadata.executions,0),continuationSeeds:results.reduce((s,r)=>s+r.metadata.continuationSeeds,0),continuationWindows:results.reduce((s,r)=>s+r.metadata.continuationWindows,0),pyramidBuilds:results.reduce((s,r)=>s+r.metadata.pyramidBuilds,0),pyramidCacheHits:results.reduce((s,r)=>s+r.metadata.pyramidCacheHits,0),retries:results.reduce((s,r)=>s+r.metadata.retries,0),qualification:family==='Forgeryscope-SIFT'?'qualified against dense native-profile port; cross-platform residuals documented':'qualified native arithmetic with global paged dependencies'}};
  }catch(error){primaryFailed=true;primary=error;throw error;}
  finally{try{combined.removeEventListener('abort',abort);if(completed||!entry){await classicSiftRetireAll(results.map(r=>()=>r?.release()));if(entry){this.checkpoints.delete(identity);entry.results=[];for(const state of entry.jobs.values())await state.dispose();entry.controller.abort();}}if(!completed)await releaseFinal?.();}catch(cleanup){if(completed&&finalOwner){keepClassicSiftRetirement(budget,finalOwner);try{await finalOwner.close();forgetClassicSiftRetirement(budget,finalOwner);}catch(retirement){attachClassicSiftCleanup(cleanup,retirement);}}if(primaryFailed)attachClassicSiftCleanup(primary,cleanup);else throw cleanup;}finally{this.stop();this.controller=null;if(entry){entry.controller.signal.removeEventListener('abort',abortEntry);entry.stop=null;}if(this.pending===pending)this.pending=null;finish();}}
 }
 async extractJob(image,job,zoneCount,options){
  const {family,limit,independent,backend,signal,wasm,onProgress,storageContext,storage,storageSignal=signal}=options,budget=this.budget,source=researchRows(image),rectangle=job.rectangle,width=rectangle.width,height=rectangle.height,scale=family==='SIFT-G2NN'?job.scale:1,layers=['SIFT-LightGlue','Forgeryscope-SIFT'].includes(family)?4:3,contrast=family==='SIFT-G2NN'?.001:['SIFT-LightGlue','Forgeryscope-SIFT'].includes(family)?.0066667:.04,sw=width*scale,sh=height*scale,core=1024,halo=128,maximumPixels=Math.min(sw*2,core+2*halo)*Math.min(sh*2,core+2*halo),provider=(await resolveNativeGpuBackend(backend,signal))==='cpu'?'cpu':'webgpu';
  const state=options.state??createSiftCheckpoint(),frees=state.frees,bases=state.bases??=[],account=n=>{const release=budget.reserve(n),free=classicSiftRetirement([()=>release()]);frees.push(free);return free;},makeStore=async(key,n)=>{let store=state.stores.get(key);if(store)return store;store=await createSegmentedBytes(n,{budget,owner:family==='Forgeryscope-SIFT'?'forgeryscope':'sift',label:'sift-'+key,storage:storage==='auto'&&n>Math.min(budget.limit/12,(budget.limit-budget.total())/4)?'temporary':storage,temporarySession:storageContext?.temporarySession??image.temporarySession,getTemporarySession:storageContext?.getTemporarySession??image.getTemporarySession,signal:storageSignal});state.stores.set(key,store);return store;},heap=roundHeap(128*MiB+maximumPixels*(2*layers+8)*4),cost=(heap,provider)=>heap+64*MiB+maximumPixels*(provider==='webgpu'?256:128),metrics=state.metrics??={sourceRows:height,sourceReads:0,globalCandidates:0,continuationSeeds:0,continuationWindows:0,octaveBases:[],preflightExecutions:0,grayScale:scale,coreSize:core,supportHalo:halo};
  let pool,postPool,grayStore,returned=false,freeResult,pages,releaseResult,failed=false,primary;const completedMetrics=state.completedMetrics??=[];const run=(p,label,jobs,make,accept)=>runSiftCheckpointStage(state,p,label,jobs,make,accept);
  const newPool=()=>new SiftPool(this,{budget,retryCreditOnCpu:family==='SIFT',resourceOwner:family==='Forgeryscope-SIFT'?'forgeryscope':'sift',wasm,backend,provider,heap,cost,layers,contrast,signal,onProgress,inputBytes:maximumPixels*8});
  account.backing=(array,label)=>{const release=budget.registerBacking?.('array-buffer',array.byteLength,{owner:'sift',label}),bytes=array.byteLength;let refs=0;const retire=classicSiftRetirement([()=>release?.(),()=>budget.notifyBackingRelease?.('array-buffer',bytes)]);const retain=()=>{refs++;const free=classicSiftRetirement([async()=>{if(refs===1)await retire();refs--;}]);free.retain=retain;return free;};const free=retain();state.backings.push(free);return free;};
  const recordPool=p=>{if(p)completedMetrics.push({...p.metrics});};
  async function readRect(store,w,x,y,cw,ch,Type,{allocateInput}){const output=allocateInput(Type,cw*ch);for(let r=0;r<ch;r++){if(r%64===0)checkAbort(signal);await store.readInto(byteView(output.subarray(r*cw,(r+1)*cw)),((y+r)*w+x)*Type.BYTES_PER_ELEMENT,{signal});}return output;}
  async function writeRect(store,w,rect,data){const [x,y,cw,ch]=rect;for(let r=0;r<ch;r++)await store.write(byteView(data.subarray(r*cw,(r+1)*cw)),((y+r)*w+x)*data.BYTES_PER_ELEMENT,{signal});}
  const grid=(w,h,step)=>{const jobs=[];for(let y=0;y<h;y+=step)for(let x=0;x<w;x+=step)jobs.push({x,y,cw:Math.min(step,w-x),ch:Math.min(step,h-y)});return jobs;};
  try{
   if(!state.overhead){account(32*MiB+image.width*64*8);state.overhead=true;}pool=newPool();await pool.open(siftSlots(this.profile,budget,grid(sw*2,sh*2,core).length,heap,cost,provider,metrics,'prepare'));grayStore=await makeStore('gray',width*height);let low=state.low??255,high=state.high??0;
   for(let y=state.grayRows??0;y<height;y+=64){await controlCheckpoint(signal);const rows=Math.min(64,height-y),lease=await source.readRows(rectangle.y+y,rows,{signal});metrics.sourceReads++;await withClassicSiftCleanup(async()=>{const rgb=validateRgbRows(lease,image.width,rows),output=new Uint8Array(width*rows);for(let yy=0;yy<rows;yy++)for(let x=0;x<width;x++){const sx=job.reflected?image.width-1-rectangle.x-x:rectangle.x+x,at=(yy*image.width+sx)*3,value=['SIFT-LightGlue','Forgeryscope-SIFT'].includes(family)?f(f(f(f(f(rgb[at]/255)*f(.299))+f(f(rgb[at+1]/255)*f(.587)))+f(f(rgb[at+2]/255)*f(.114)))*255):gray(rgb[at],rgb[at+1],rgb[at+2]);output[yy*width+x]=value;low=Math.min(low,output[yy*width+x]);high=Math.max(high,output[yy*width+x]);}await grayStore.write(output,y*width,{signal});state.grayRows=y+rows;state.low=low;state.high=high;},()=>lease.release(),{budget});onProgress?.({phase:'sift-gray',fraction:.04*(y+rows)/height});}
   if(scale===4){const target=await makeStore('scaled-gray',sw*sh);await run(pool,'scale',[0],async(_,{allocateInput})=>({kind:'scale',input:await readRect(grayStore,width,0,0,width,height,Uint8Array,{allocateInput}),width,height,low,high}),async r=>target.write(r.gray,0));grayStore=target;}
   let w=sw*2,h=sh*2,base=await makeStore('base:0',w*h*4),prepared=state.prepared??0;const initialJobs=grid(sw,sh,core/2);
   await run(pool,'prepare',initialJobs,async(t,{allocateInput})=>{const x0=Math.max(0,t.x-16),y0=Math.max(0,t.y-16),x1=Math.min(sw,t.x+t.cw+16),y1=Math.min(sh,t.y+t.ch+16);return {kind:'prepare',input:await readRect(grayStore,sw,x0,y0,x1-x0,y1-y0,Uint8Array,{allocateInput}),width:x1-x0,height:y1-y0,core:[(t.x-x0)*2,(t.y-y0)*2,t.cw*2,t.ch*2],normalize:family==='SIFT-G2NN'&&scale===1,low,high};},async(r,t)=>{await writeRect(base,w,[t.x*2,t.y*2,t.cw*2,t.ch*2],r.base);state.prepared=++prepared;onProgress?.({phase:'sift-initial',fraction:.04+.12*prepared/initialJobs.length});});grayStore=null;
   pages=state.pages??=new SiftPointPages(Float32Array,7,account);const octaves=roundEven(Math.log(Math.min(w,h))/Math.log(2)-2)+1;
   for(let octave=0;octave<octaves;octave++){
    base.markCold?.();const record={store:base,w,h};bases[octave]=record;metrics.octaveBases[octave]={width:w,height:h,bytes:w*h*4,storage:base.storage};const nw=Math.floor(w/2),nh=Math.floor(h/2),next=octave+1<octaves?await makeStore('base:'+(octave+1),nw*nh*4):null,tasks=grid(w,h,core);let octaveState=state.values.get('octave:'+octave);if(!octaveState){octaveState={escapes:[],detected:0,rounds:[]};state.values.set('octave:'+octave,octaveState);}const escapes=octaveState.escapes;let detected=octaveState.detected;
    await run(pool,'detect:'+octave,tasks,async(t,{allocateInput})=>{const x0=Math.max(0,t.x-halo),y0=Math.max(0,t.y-halo),x1=Math.min(w,t.x+t.cw+halo),y1=Math.min(h,t.y+t.ch+halo);return {kind:'detect',cacheKey:[state.id,octave,x0,y0,x1,y1].join(':'),input:await readRect(base,w,x0,y0,x1-x0,y1-y0,Float32Array,{allocateInput}),width:x1-x0,height:y1-y0,x0,y0,globalWidth:w,globalHeight:h,core:[t.x,t.y,t.cw,t.ch],octave};},async(r,t)=>{if(next)await writeRect(next,nw,r.nextRect,r.next);let releaseEscape;try{if(r.escapes.length)releaseEscape=r.retainOwnership('escapes');pages.append(r.points,r.pointCredit);}catch(error){await releaseEscape?.();return pages.rollback(error);}if(r.escapes.length){frees.push(releaseEscape);escapes.push(r.escapes);}octaveState.detected=++detected;onProgress?.({phase:'sift-octave',fraction:.16+.54*(octave+detected/tasks.length)/octaves,octave,completed:detected,total:tasks.length});});
    let pending=[];for(const data of escapes)for(let i=0;i<data.length;i+=6)pending.push({state:[data[i],data[i+1],data[i+2],0]});if(!octaveState.seedsCounted){metrics.continuationSeeds+=pending.length;octaveState.seedsCounted=true;}let round=0;
    while(pending.length){
     const publication=octaveState.rounds[round]??=createSiftContinuationRound(pending.length),groups=groupSiftContinuations(pending,w,h,{canonical:true}).map((group,index)=>({...group,index}));
     await run(pool,'refine-batch:'+octave+':'+round,groups,async(group,{allocateInput})=>{const {x0,y0,x1,y1}=group;metrics.continuationWindows++;return {kind:'refine-batch',cacheKey:[state.id,octave,x0,y0,x1,y1].join(':'),input:await readRect(base,w,x0,y0,x1-x0,y1-y0,Float32Array,{allocateInput}),width:x1-x0,height:y1-y0,x0,y0,globalWidth:w,globalHeight:h,states:packSiftContinuationStates(group),octave};},async(result,group)=>acceptSiftContinuationBatch(publication,group.index,group,result,pages,frees));
     pending=publication.again;round++;
    }
    base=next;w=nw;h=nh;
   }
   metrics.globalCandidates=pages.length;metrics.pointPageTransfers=pages.transfers;metrics.pointPageBytes=pages.transferredBytes;recordPool(pool);
   const rawBytes=state.raw?.byteLength??(pages.length*28);
   const selectionHeap=roundHeap(rawBytes*5+width*height*2+128*MiB);
   if(!siftMayRank(pool,provider,budget,rawBytes,selectionHeap,limit,zoneCount,cost)){await pool.close();pool=null;}
   const raw=state.raw??=await pages.finish();
   const rankedHere=pool&&siftMayRank(pool,provider,budget,raw.byteLength,selectionHeap,limit,zoneCount,cost,true);
   if(rankedHere){
    postPool=pool;pool=null;siftNewStage(postPool,1);
    const admission=postPool.inputBytes+raw.byteLength*3+limit*(600+zoneCount)+64*MiB;
    postPool.cost=h=>h+admission;
   }else{
    if(pool){await pool.close();pool=null;}postPool=new SiftPool(this,{budget,resourceOwner:family==='Forgeryscope-SIFT'?'forgeryscope':'sift',wasm,backend:'cpu',provider:'cpu',heap:selectionHeap,cost:heap=>heap+raw.byteLength*3+limit*(600+zoneCount)+64*MiB,layers,contrast,signal,onProgress,inputBytes:raw.byteLength});await postPool.open(1);}
   let selected;
   await run(postPool,'select',[0],async()=>({kind:'select',points:raw,width,height,regions:job.regions,excluded:job.excluded,limit,family,scale,zoneCount,independentZone:family==='SIFT-G2NN'&&independent?job.zone:null}),async r=>{frees.push(r.retainOwnership('points','descriptorPoints','members'));state.selected=selected=r;});selected=state.selected;if(rankedHere){
    postPool.metrics.gaussianProvider='cpu';recordPool(postPool);
    postPool.cost=cost;pool=postPool;postPool=null;
   }else{recordPool(postPool);await postPool.close();postPool=null;}onProgress?.({phase:'sift-global-ranking',fraction:.73});
   const count=selected.points.length/7;freeResult=state.freeResult??=budget.reserve(count*512+4096);const descriptors=state.descriptors??=new Float32Array(count*128),byWindow=new Map();
   if(!state.descriptorBacking)state.descriptorBacking=account.backing(descriptors,'sift-descriptors');
   for(let i=0;i<count;i++){const p=selected.descriptorPoints.subarray(i*7,i*7+7),low=p[5]&255,octave=(low<128?low:low-256)+1,scale=2**(1-octave),x=Math.floor(p[0]*scale/core)*core,y=Math.floor(p[1]*scale/core)*core,key=octave+':'+x+':'+y;let t=byWindow.get(key);if(!t){t={octave,x,y,ids:[]};byWindow.set(key,t);}t.ids.push(i);}
   const descriptionJobs=[...byWindow.values()];if(descriptionJobs.length){const nextCost=cost(heap,provider)+(provider==='webgpu'?4*MiB:0);
    if(pool&&!siftResume(pool,provider,siftSlots(this.profile,budget,descriptionJobs.length,heap,cost,provider,metrics,'describe',siftWarmCredit(pool,provider)),budget,nextCost)){await pool.close();pool=null;}
    if(!pool){pool=newPool();await pool.open(siftSlots(this.profile,budget,descriptionJobs.length,heap,cost,provider,metrics,'describe'));}let described=0;
    await run(pool,'describe',descriptionJobs,async(t,{allocateInput})=>{const {store,w,h}=bases[t.octave],x0=Math.max(0,t.x-halo),y0=Math.max(0,t.y-halo),x1=Math.min(w,t.x+core+halo),y1=Math.min(h,t.y+core+halo),points=new Float32Array(t.ids.length*7);t.ids.forEach((id,i)=>points.set(selected.descriptorPoints.subarray(id*7,id*7+7),i*7));return {kind:'describe',cacheKey:[state.id,t.octave,x0,y0,x1,y1].join(':'),input:await readRect(store,w,x0,y0,x1-x0,y1-y0,Float32Array,{allocateInput}),width:x1-x0,height:y1-y0,x0,y0,points};},async(r,t)=>{t.ids.forEach((id,i)=>descriptors.set(r.descriptors.subarray(i*128,(i+1)*128),id*128));described++;onProgress?.({phase:'sift-descriptors',fraction:.73+.26*described/descriptionJobs.length});});recordPool(pool);await pool.close();pool=null;
   }
   if(family==='SIFT-LightGlue'){const epsilon=f(1e-6),lanes=new Float32Array(4);for(let i=state.normalizedCount??0;i<count;i++){if(i%128===0)await controlCheckpoint(signal);let sum=0;for(let j=0;j<128;j++)sum=f(sum+descriptors[i*128+j]);sum=Math.max(sum,epsilon);lanes.fill(0);for(let j=0;j<128;j++){const d=f(Math.sqrt(Math.max(f(descriptors[i*128+j]/sum),epsilon)));descriptors[i*128+j]=d;lanes[j%4]=f(lanes[j%4]+f(d*d));}const norm=Math.max(f(Math.sqrt(f(f(f(lanes[0]+lanes[1])+lanes[2])+lanes[3]))),epsilon);for(let j=0;j<128;j++)descriptors[i*128+j]=f(descriptors[i*128+j]/norm);state.normalizedCount=i+1;}}
   checkAbort(signal);const releaseSelected=selected.retainOwnership('points','members'),releaseDescriptors=state.descriptorBacking.retain(),releasePolicy=freeResult;releaseResult=classicSiftRetirement([()=>releaseSelected(),()=>releaseDescriptors(),()=>releasePolicy()]);returned=true;state.freeResult=null;return {points:selected.points,descriptors,members:selected.members,totalFeatures:selected.totalFeatures,release:releaseResult,metadata:{...metrics,workers:Math.max(0,...completedMetrics.map(r=>r.workers)),peakHeapBytes:Math.max(0,...completedMetrics.map(r=>r.peakHeapBytes)),executions:completedMetrics.reduce((s,r)=>s+r.executions,0),pyramidBuilds:completedMetrics.reduce((s,r)=>s+r.pyramidBuilds,0),pyramidCacheHits:completedMetrics.reduce((s,r)=>s+r.pyramidCacheHits,0),retries:completedMetrics.reduce((s,r)=>s+r.retries,0),stages:completedMetrics}};
  }catch(error){failed=true;primary=error;throw error;}finally{try{await classicSiftRetireAll([()=>pool?.close(),()=>postPool?.close(),async()=>{if(returned||!options.state)await state.dispose();else for(const store of state.stores.values())store.markCold?.();}]);}catch(cleanup){if(returned&&releaseResult){const owner={close:releaseResult};keepClassicSiftRetirement(budget,owner);try{await releaseResult();forgetClassicSiftRetirement(budget,owner);}catch(retirement){attachClassicSiftCleanup(cleanup,retirement);}}if(failed)attachClassicSiftCleanup(primary,cleanup);else throw cleanup;}}
 }
}
