import "../../runtime-context.js?v=0.33.3";
import {nativeGpuAdmission,resolveNativeGpuBackend,invalidateNativeGpuAdmission,noteNativeGpuExecution} from './gpu-native-boundary.js';
// Shared by the generated neural pool and the small admission tests.
function mobileMicro(pool){
 const form=pool.profile?.workingSet?.form;
 return !!pool.microSessionPlan&&(form==='tablet'||form==='phone');
}

function microAllowance(pool,provider){
 const full=pool.modelCacheBytes;
 if(pool.alternationBytes&&pool.previousProvider!==provider)return 0;
 if(!mobileMicro(pool))return full;
 if(pool.budget.recovering)return 0;
 // Ne pas faire payer au secours CPU la marge d'un périphérique GPU.
 const ordinary=Math.min(full,pool.microSessionPlan.ordinary??full);
 return pool.microLimits?.get(provider)??(provider==='wasm'?Math.floor(2*ordinary/3):full);
}

function cacheFits(pool,extra){
 if(!mobileMicro(pool)&&!pool.alternationBytes)return true;
 const {budget}=pool;
 if(budget.total()+extra<=budget.limit)return true;
 pool.microGraphs?.releaseFor?.(extra);
 return budget.total()+extra<=budget.limit;
}

// Sur le plus petit palier qui contient les 19 modèles, le tas choisi à
// partir d'une première paire minuscule ne laisse qu'une fraction de page
// au travail suivant. Prévoir une page de croissance sans déplacer d'autre
// propriétaire. Il doit rester la place d'un second travail de même coût.
function growthPage(pool,provider,cache,heap,maximum,projected){
 const page=16*1024**2,plan=pool.microSessionPlan;
 if(provider!=='webgpu'||!mobileMicro(pool)||cache!==pool.modelCacheBytes||
    cache!==Math.ceil(plan.domainBytes/page)*page||heap!==cache+5*page||
    !(heap+page<=maximum)||pool.microLimits?.has(provider))return 0;
 const {budget}=pool;
 if(budget.recovering||!(2*(projected+page)<=budget.limit-budget.total())||
    ['gpu','wasm','array-buffer'].some(k=>budget.isBackingUnderPressure?.(k)))return 0;
 return page;
}

// Une exécution plus grande peut avoir laissé des tampons réutilisables.
// Les inscrire dans la résidence avant de financer la tâche entrante.
function retainedMicroGpu(slot){
 const snap=slot.observedGpu;
 if(!slot.microGpuTracked||!slot.modelCacheBytes||!snap)return 0;
 const live=snap.live+snap.pending;
 return Number.isSafeInteger(live)?Math.max(0,live-slot.modelCacheBytes):0;
}

// Réessayer un seul palier après un refus comptable transitoire. Aucune
// relance du calcul courant, ni réarmement après un échec du pilote.
function restoreMicro(pool,provider,name,selection,projected){
 const trial=pool.microTrials?.get(provider);
 if(!trial||!selection||!mobileMicro(pool))return false;
 const {budget}=pool;
 const idle=pool.slots.find(s=>s.provider===provider&&s.name.startsWith('micro/'));
 if(budget.recovering||pool.slots.some(s=>s.busy)||idle?.name===name||
    ['gpu','wasm','array-buffer'].some(k=>budget.isBackingUnderPressure?.(k))||
    !Number.isSafeInteger(projected)||
    budget.total()-(idle?.bytes??0)+Math.max(trial.bytes,projected)>budget.limit){
  trial.previous=null;
  return false;
 }
 // Deux graphes différents doivent pouvoir se succéder. Un petit cache
 // qui les retient déjà suffit, inutile de reconstruire son worker.
 const last=trial.previous;
 trial.previous=name;
 if(!last||last===name||selection.keep&&microAllowance(pool,provider))return false;
 pool.microTrials.set(provider,null);
 pool.microLimits.set(provider,trial.prior);
 return true;
}

async function retireMicro(pool,provider,name,stage,reason,bytes){
 const local=mobileMicro(pool);
 pool.microGraphs?.recordFault?.('retire',provider,name,stage,reason);
 // Les refus du pilote ont un seul palier de repli. En cas de manque de
 // crédit avant le démarrage, réduire le cache par pages peut suffire.
 const shrink=stage!=='worker'||(provider==='webgpu'&&reason==='GPU_OUT_OF_MEMORY');
 const prior=microAllowance(pool,provider);
 const projected=stage==='admission'&&reason==='MEMORY_LIMIT'&&Number.isSafeInteger(bytes)&&bytes>0;
 if(local){
  const normal=pool.microSessionPlan.ordinary;
  let next=shrink&&prior>normal?normal:0;
  const retiring=pool.slots.find(s=>!s.busy&&s.provider===provider&&s.modelCacheBytes);
  const shortfall=projected?pool.budget.total()-(retiring?.bytes??0)+bytes-pool.budget.limit:0;
  if(shortfall>0&&prior<=normal&&!pool.microLimits?.has(provider)){
   const page=16*1024**2;
   const fit=Math.floor((prior-shortfall)/page)*page;
   if(fit>=2*page)next=fit;
  }
  (pool.microLimits??=new Map()).set(provider,next);
 }else{
  pool.modelCacheBytes=0;
  if(pool.alternationBytes)pool.followAlternation=false;
 }
 const pending=[];
 for(const slot of [...pool.slots]){
  if(slot.busy||pool.microSessionPlan&&!slot.modelCacheBytes)continue;
  if((local||pool.alternationBytes)&&slot.provider!==provider)continue;
  if(slot.provider==='webgpu'&&['tablet','phone'].includes(pool.profile?.workingSet?.form))
   pending.push(pool.dropGracefully(slot));
  else pool.drop(slot);
 }
 if(pending.length)await Promise.all(pending);
 if(local&&pool.microTrials?.get(provider)!==null){
  const temporary=projected&&pool.budget.total()+bytes>pool.budget.limit;
  (pool.microTrials??=new Map()).set(provider,temporary?{bytes,prior}:null);
 }
}

function noteGpuRefusal(pool,name,error){
 // A failed graph is not evidence that the whole pool lost its device.
 const local=!['GPU_UNAVAILABLE','GPU_DEVICE_LOST'].includes(error.code)&&
   !error.details?.deviceLost&&!error.details?.deviceDestroyed;
 if(local)(pool.cpuGraphs??=new Set()).add(name);
 else pool.cpuOnly=true;
 pool.lastGpuRefusal={scope:local?'graph':'pool',model:name,code:error.code};
 pool.microGraphs?.recordFault?.(local?'model':'pool','webgpu',name,'execution',error.code);
}

function forgetGpuRefusals(pool){
 pool.cpuOnly=false;
 pool.cpuGraphs?.clear();
 pool.microLimits?.clear();
 pool.microTrials?.clear();
 if(pool.alternationBytes){
  pool.modelCacheBytes=pool.alternationBytes=0;
  pool.followAlternation=true;
 }
 pool.recentModels?.splice(0);
}

// Conserver une succession observée de petites sessions, jamais des sorties
// appartenant à une autre photo. Les entrées immuables restent indexées par le
// protocole de chaque worker. Le budget continue à facturer chaque résidence.
function observeAlternation(pool,name,provider,runtime){
 if(!pool.followAlternation||pool.modelCacheBytes||pool.microGraphs||pool.microSessionPlan||
    pool.budget.recovering||!runtime.ortUrl||runtime.executor||pool.slots.some(s=>s.busy))return;
 const budget=pool.budget;
 if(!['phone','tablet'].includes(pool.profile?.workingSet?.form))return;
 if(pool.previousProvider!==provider){
  pool.previousProvider=provider;pool.recentModels=[];
 }
 const recent=pool.recentModels;
 if(recent.at(-1)===name)return;
 const at=recent.indexOf(name);
 if(at<0){if(recent.length===12)recent.shift();recent.push(name);return;}
 const cycle=recent.splice(at);
 recent.length=0;recent.push(name);
 if(cycle.length<2||budget.isBackingUnderPressure?.('wasm')||
   provider==='webgpu'&&budget.isBackingUnderPressure?.('gpu'))return;
 const names=Object.keys(pool.assets);
 if(names.length!==cycle.length)return;
 let charge=0;
 for(const key of names){
  const a=pool.assets[key];
  if(!cycle.includes(key)||!Number.isSafeInteger(a.bytes)||a.bytes<=0||
     !/^[a-f0-9]{64}$/.test(a.sha256)||a.graphTransform!==undefined||
     a.alikedNativeRuntimePolicy!==undefined||a.preferredOutputLocation!==undefined||
     a.preferredLayout!==undefined||a.graphOptimizationLevel!==undefined)return;
  charge+=a.bytes*3;
 }
 if(charge>Math.min(64*1024**2,Math.floor(budget.limit/20))||
    budget.total()+4*charge>budget.limit)return;
 pool.modelCacheBytes=charge;
 pool.alternationBytes=charge;
}

// Only the policy credit changes. Leave the materialized backings and the
// worker's actual WASM and GPU allocation ceilings under their existing owners.
function settleGraphWorkspace(pool,slot,modelBytes,hostGraphBytes,result){
 const form=pool.profile?.workingSet?.form;
 if((form!=='tablet'&&form!=='phone')||slot.provider!=='webgpu'||
    !slot.busy||slot.retiring||!Number.isSafeInteger(modelBytes)||modelBytes<=0||
    !slot.gpuBacking||slot.reusableBytes||slot.modelCacheBytes||pool.modelCacheBytes||
    pool.microGraphs||pool.microSessionPlan||pool.alternationBytes)return;
 const m=result.gpuMemory;
 // A settled worker reports both gpuBytes and its ledger. Mere observation
 // carries no gpuBytes. Incomplete tracking leaves the full plan in place.
 if(!m||m.unmeasuredTextureStorage!==false||m.textureAllocations!==0||m.pendingBufferBytes!==0||
    !Number.isSafeInteger(m.bufferBytes)||m.bufferBytes<=0||m.bufferBytes!==m.liveBufferBytes||
    m.bufferBytes!==result.gpuBytes||!Number.isSafeInteger(m.maximumBytes)||m.maximumBytes<m.bufferBytes||
    !Number.isSafeInteger(m.peakBufferBytes)||m.peakBufferBytes<m.bufferBytes||
    !Number.isSafeInteger(m.createdBuffers)||!Number.isSafeInteger(m.destroyedBuffers)||
    m.destroyedBuffers<0||m.createdBuffers<=m.destroyedBuffers)return;
 // Preserve all host allowances and at least the graph's GPU size. Buffers
 // which lived beyond a job can exceed its workspace, even after readback.
 const fixed=slot.cap+hostGraphBytes+4*MiB;
 const full=fixed+modelBytes+slot.workspaceCap;
 // Extra funding may belong to another live allocation. Never refund more
 // than the proven unused portion of this slot's own workspace.
 if(!Number.isSafeInteger(full)||slot.bytes!==full)return;
 const idle=fixed+Math.max(modelBytes,m.bufferBytes);
 if(idle>slot.bytes)pool.budget.retain(idle-slot.bytes);
 else pool.budget.retained-=slot.bytes-idle;
 slot.bytes=idle;
 if(full>idle)slot.idleWorkspaceBytes=full-idle;
}

// A policy deficit concerns all the idle sessions of one budget. A native
// allocation failure instead names a backing domain and its actual owner.
function registerGraphReclaimers(pool){
 const {budget,contexts,resourceOwner,profile}=pool;
 const mobile=['tablet','phone'].includes(profile.workingSet?.form);
 if(mobile){
  contexts.idlePlan??=createIdlePlan(budget);
  contexts.idlePlan.pools.add(pool);
 }
 const typed=['wasm','gpu'].map(kind=>budget.registerReclaimer((bytes,request)=>{
  if(!mobile||request?.reason==='allocation')pool.reclaim(bytes,kind);
 },{allocationKind:kind,owner:resourceOwner,label:'idle-neural-'+kind}));
 return ()=>{
  for(const release of typed)release();
  const plan=contexts.idlePlan;
  if(plan?.pools.delete(pool)&&!plan.pools.size){
   plan.unregister();
   delete contexts.idlePlan;
  }
 };
}

const idleReloadMs=slot=>Number.isFinite(slot.initializationMs)?Math.max(1,slot.initializationMs):1;
const idleOrder=(a,b)=>a.cost/a.bytes-b.cost/b.bytes||a.slot.lastUsed-b.slot.lastUsed;

function createIdlePlan(budget){
 const pools=new Set();
 function reclaim(bytes){
  if(budget.total()+bytes<=budget.limit)return;
  const candidates=[];
  for(const pool of pools){
   if(pool.disposed)continue;
   for(const slot of pool.slots){
    if(!slot.busy&&!slot.retiring&&slot.bytes>0)candidates.push({pool,slot,bytes:slot.bytes,cost:idleReloadMs(slot)});
   }
  }
  candidates.sort(idleOrder);
  for(const {pool,slot} of candidates){
   if(budget.total()+bytes<=budget.limit)break;
   if(!slot.busy&&!slot.retiring&&!pool.disposed)pool.drop(slot);
  }
 }
 return {pools,unregister:budget.registerReclaimer(reclaim,{owner:'neural-pools',label:'idle-by-reload-cost'})};
}

function recordGraphMemory(pool,slot,result){
 const m=result.gpuMemory;
 if(!m)return;
 // Compteurs des buffers attribuables au worker, sans inférer la mémoire
 // physique du navigateur ni conserver un historique de chaque inférence.
 slot.observedGpu={live:m.liveBufferBytes,pending:m.pendingBufferBytes,
    created:m.createdBuffers,destroyed:m.destroyedBuffers,peak:m.peakBufferBytes};
 pool.observedGpuPeak=Math.max(pool.observedGpuPeak||0,m.peakBufferBytes);
}

function graphMemorySnapshot(pool){
 if(pool.observedGpuPeak===undefined)return {};
 const memory={workers:0,live:0,pending:0,peakPerWorker:pool.observedGpuPeak};
 for(const slot of pool.slots){
  if(slot.observedGpu){
   memory.workers++;
   memory.live+=slot.observedGpu.live;
   memory.pending+=slot.observedGpu.pending;
  }
 }
 return {trackedGpu:memory};
}

import {alikedNativeHeapBytes} from './aliked-native-output-transport.js';
import {retireIdleNeuralWorker} from './neural-worker-retirement.js';
import {registerArrayViews} from './allocation.js';
import {EngineError,checkAbort,requireValue,deserializeEngineError,resourceAllocationKind,resourceRecoveryBytes,controlCheckpoint} from './errors.js';
import {installWorkerMessageProtocol,workerMessageFailure} from './worker-message-protocol.js';
import {getExecutionScheduler} from './execution-scheduler.js';
import {neuralGraphTransformAllowance} from './neural-scoped-model.js';
const MiB=1024**2;
const executionContexts=new WeakMap();
export function idleNeuralThreadBytes(budget){
 let bytes=0;
 for(const pool of executionContexts.get(budget)?.pools??[])for(const slot of pool.slots){
  if(slot.busy||slot.retiring||slot.reusableBytes||Object.keys(slot.reusableInputs??{}).length)return null;
  for(const lease of slot.threadLeases??[]){
   if(!Number.isSafeInteger(lease.bytes))return null;
   bytes+=lease.bytes;
  }
 }
 return bytes;
}
// A host with live results may retire an idle neural executor. Published
// outputs and independent read/export leases belong to their callers.
// Never count those bytes, unconfirmed retirements, or an active request.
function idleSlotBytes(pool,slot){
 if(pool.disposed||pool.retryableAlikedRetirement||slot.busy||slot.retiring||
    slot.operation||slot.executionController||slot.protocol||slot.retirementState||
    !Number.isSafeInteger(slot.bytes)||slot.bytes<=0)return 0;
 let bytes=slot.bytes;
 for(const lease of slot.threadLeases??[]){
  if(!Number.isSafeInteger(lease.bytes)||lease.bytes<0)return 0;
  bytes+=lease.bytes;
 }
 return Number.isSafeInteger(bytes)?bytes:0;
}
function idleCandidates(budget){
 const list=[];
 for(const pool of executionContexts.get(budget)?.pools??[])for(const slot of pool.slots){
  const bytes=idleSlotBytes(pool,slot);
  if(bytes)list.push({pool,slot,worker:slot.worker,last:slot.lastUsed,bytes,cost:idleReloadMs(slot)});
 }
 return list;
}
export async function coolIdleNeuralGraphs(budget,{cacheTargetBytes=0,signal,protectedGrant=false}={}){
 const report={cacheReleasedBytes:0,idleGraphBytes:0,idleGraphCostMs:0};
 if(protectedGrant||budget.recovering)return report;
 let candidates=idleCandidates(budget);
 if(cacheTargetBytes>0){
  for(const {pool,slot,worker,last,bytes} of candidates.sort(idleOrder)){
   checkAbort(signal);
   if(report.cacheReleasedBytes>=cacheTargetBytes||budget.recovering)break;
   if(!pool.slots.includes(slot)||slot.worker!==worker||slot.lastUsed!==last||
      idleSlotBytes(pool,slot)!==bytes)continue;
   const before=budget.total();
   try{
    await pool.dropGracefully(slot);
    if(!pool.slots.includes(slot))report.cacheReleasedBytes+=Math.max(0,Math.min(bytes,before-budget.total()));
   }catch(error){
    // Leave the entire unconfirmed reservation with its original owner.
    (report.cacheFailures??=[]).push(error?.code??'NEURAL_RETIREMENT_UNCONFIRMED');
   }
  }
  checkAbort(signal);
  candidates=idleCandidates(budget);
 }
 for(const item of candidates){report.idleGraphBytes+=item.bytes;report.idleGraphCostMs+=item.cost;}
 return report;
}
export function neuralUsefulExecutionSnapshot(budget){return{observed:true,...(executionContexts.get(budget)?.usefulCompleted??{wasm:0,webgpu:0,unknown:0})};}
const dataBytes=inputs=>Object.values(inputs).reduce((n,t)=>n+t.data.byteLength,0);
function atomicAdmission(error,retryBytes){
  if(error?.code==='MEMORY_LIMIT')error.details={...error.details,admission:{...error.details?.admission,retryBytes,scope:'neural-job-and-resident-growth'}};
  return error;
}
// Never retain a completed request (its feeds, callbacks or operation)
 // through the error listener of an idle worker. Guard both ownership and
 // handler identity so a late callback cannot retire a reassigned worker.
function observeGraphError(slot,protocol,describe){
 const worker=slot.worker;
 const handler=event=>{
  if(slot.worker===worker&&slot.protocol===protocol&&worker.onerror===handler)protocol.fail(describe(event));
 };
 worker.onerror=handler;
 return ()=>{if(worker.onerror===handler)worker.onerror=null;};
}
function observeIdleGraph(pool,slot){
 const worker=slot.worker;
 const handler=()=>{
  if(slot.worker!==worker||worker.onerror!==handler||slot.busy||slot.protocol)return;
  worker.onerror=null;pool.drop(slot);
 };
 worker.onerror=handler;
}

/** Real useful jobs only. Sessions are lazy and reclaimable. The caller owns
 * source/input allocations; returned arrays have a lease until release().
 * workspaceBytes is a graph-specific live activation bound, not a benchmark.
 */
export class NeuralGraphPool {
  constructor(budget,profile,{assets,runtimes,resourceOwner='neural',modelCacheBytes=0,retryableAlikedRetirement=false,workerFactory=url=>new Worker(url,{type:'module'})}){
    requireValue(typeof retryableAlikedRetirement==='boolean'&&(!retryableAlikedRetirement||resourceOwner==='aliked-strict-native'),'Retryable idle retirement is reserved to the ALIKED strict pool.');this.retryableAlikedRetirement=retryableAlikedRetirement;
    this.budget=budget;this.profile=profile;this.resourceOwner=resourceOwner;this.assets=structuredClone(assets);this.runtimes=structuredClone(runtimes);this.factory=workerFactory;
    requireValue(Number.isSafeInteger(modelCacheBytes)&&modelCacheBytes>=0,'Invalid neural session cache bound.');this.modelCacheBytes=modelCacheBytes;
    this.followAlternation=arguments[2]?.modelCacheBytes===undefined&&
      ['tablet','phone'].includes(profile.workingSet?.form);
    this.slots=[];this.waiters=new Set();this.disposed=false;this.cpuOnly=false;this.clock=0;this.workerStarts=0;this.peakWorkers=0;this.runtimeReuses=0;this.gpuDeviceLimits=null;this.usefulExecutions={wasm:0,webgpu:0};
    this.scheduler=getExecutionScheduler(budget,{maxWorkers:profile.maxWorkers});
    this.contexts=executionContexts.get(budget);if(!this.contexts){this.contexts={pools:new Set(),peakWorkers:0};executionContexts.set(budget,this.contexts);}this.contexts.usefulCompleted??={wasm:0,webgpu:0,unknown:0};this.contexts.pools.add(this);
    this.unreclaim=registerGraphReclaimers(this);
  }
  reclaim(bytes,kind){
    // Reuse measured initialization cost from useful work only. Releasing the
    // cheapest bytes first avoids destroying every model for a small deficit.
    const candidates=this.slots.filter(slot=>!slot.busy&&(kind!=='gpu'||slot.provider==='webgpu')).sort((a,b)=>(Math.max(1,a.initializationMs??0)/a.bytes-Math.max(1,b.initializationMs??0)/b.bytes)||(a.lastUsed-b.lastUsed));
    for(const slot of candidates){if(this.budget.total()+bytes<=this.budget.limit)break;this.drop(slot);}
  }
  allSlots(){return [...this.contexts.pools].flatMap(pool=>pool.slots.map(slot=>({pool,slot})));}
  wake(){for(const pool of this.contexts.pools){for(const fn of pool.waiters)fn();pool.waiters.clear();}}
  drop(slot,error=new EngineError('CANCELLED','Neural worker stopped.')){
    if(!this.slots.includes(slot))return;
    if(slot.retiring&&!slot.retirementConfirmed)return slot.retiring;
    slot.executionController?.abort();slot.protocol?.dispose();slot.worker.terminate();for(const release of slot.threadLeases??[])release();this.slots.splice(this.slots.indexOf(slot),1);
    if(slot.microObserver)this.microGraphs?.releaseBuffers?.(slot.microObserver);this.budget.retained-=slot.bytes;const retired=slot.backing?.();if(retired)this.budget.notifyBackingRelease?.('wasm',retired);const gpuRetired=slot.gpuBacking?.();if(gpuRetired)this.budget.notifyBackingRelease?.('gpu',gpuRetired);
    slot.reject?.(error);this.wake();
  }
  dropGracefully(slot,options){
    if(slot.retiring)return slot.retiring;
    if(!this.slots.includes(slot))return Promise.resolve();
    requireValue(!slot.busy||this.retryableAlikedRetirement&&slot.retirementState==='unconfirmed','Only idle neural workers can retire gracefully.');
    if(slot.provider!=='webgpu'){this.drop(slot);return Promise.resolve();}
    slot.busy=true;slot.retirementState='awaiting-native-cleanup';slot.protocol?.dispose();slot.protocol=null;slot.backing?.setReclaimable(false);slot.gpuBacking?.setReclaimable(false);
    return slot.retiring=(async()=>{try{const receipt=await retireIdleNeuralWorker(slot.worker,{...options,retryableAliked:this.retryableAlikedRetirement});slot.retirementReceipt=receipt;slot.retirementConfirmed=true;slot.retirementState='confirmed';this.drop(slot);return receipt;}catch(error){slot.retirementState='unconfirmed';slot.retirementError=error;if(this.retryableAlikedRetirement)slot.retiring=null;else slot.worker.terminate();this.wake();throw error;}})();
  }
  async clearGracefully(options){const retired=await Promise.allSettled([...this.slots].map(slot=>this.dropGracefully(slot,options))),failures=retired.filter(value=>value.status==='rejected').map(value=>value.reason);if(failures.length)throw failures[0];forgetGpuRefusals(this);}
  disposeGracefully(options){if(this.gracefulDisposal)return this.gracefulDisposal;this.disposed=true;const task=(async()=>{let acknowledged=false;try{await this.clearGracefully(options);acknowledged=true;}finally{if(acknowledged||!this.retryableAlikedRetirement){this.unreclaim();this.wake();this.contexts.pools.delete(this);}}})();this.gracefulDisposal=task;if(this.retryableAlikedRetirement)void task.catch(()=>{if(this.gracefulDisposal===task)this.gracefulDisposal=null;});return task;}
  // A fresh analysis may retry a failed device. Do not retry between its
  // tiles, or forget an operator-specific failure after a different probe.
  beginGpuAnalysis(){
    if(this.lastGpuRefusal?.scope==='pool'&&this.cpuOnly&&!this.slots.some(s=>s.busy)&&nativeGpuAdmission().adapter===true){
      this.cpuOnly=false;this.lastGpuRefusal=undefined;
    }
  }
  clear(){for(const s of [...this.slots])this.drop(s);forgetGpuRefusals(this);}
  preparePagedSift(){
    // L’extraction paginée peut reprendre le crédit de ces workers inactifs
    // via les récupérateurs du Budget. Éviter la destruction systématique de
    // tous les modèles entre deux orientations d’un même panneau.
    const b=this.budget;
    const keep=this.microSessionPlan&&this.modelCacheBytes&&!b.recovering&&b.total()<=b.limit&&
      !b.isBackingUnderPressure('gpu')&&!b.isBackingUnderPressure('wasm')&&!b.isBackingUnderPressure('array-buffer');
    for(const slot of [...this.slots]){
      if(slot.busy)continue;
      if(keep&&(slot.provider!=='webgpu'||slot.microGpuTracked)&&
          (slot.modelCacheBytes||slot.name==='rootsift'))continue;
      this.drop(slot);
    }
  }
  usefulExecutionSnapshot(){return {...this.usefulExecutions};}
  snapshot(){const shared=this.allSlots();return {residentWorkers:this.slots.length,busyWorkers:this.slots.filter(s=>s.busy).length,peakWorkers:this.peakWorkers,workerStarts:this.workerStarts,runtimeReuses:this.runtimeReuses,sharedResidentWorkers:shared.length,sharedBusyWorkers:shared.filter(s=>s.slot.busy).length,sharedPeakWorkers:this.contexts.peakWorkers,
    ...(this.observedGpuPeak!==undefined?graphMemorySnapshot(this):{}),
    ...(this.alternationBytes?{alternationBytes:this.alternationBytes}:{}),
    ...(this.lastGpuRefusal?{lastGpuRefusal:{...this.lastGpuRefusal},gpuExcludedGraphs:this.cpuGraphs?.size??0,deviceRefused:this.cpuOnly}:{})};}
  dispose(){this.disposed=true;this.clear();this.unreclaim();this.wake();this.contexts.pools.delete(this);}
  async wait(signal,operation,refusal){
    checkAbort(signal);const busy=this.allSlots().filter(s=>s.slot.busy&&s.slot.operation!==operation);
    // A worker with a refused terminal receipt can no longer wake a waiter.
    const refused=busy.find(s=>!s.pool.retryableAlikedRetirement&&s.slot.retirementState==='unconfirmed');
    if(refused)throw refused.slot.retirementError;
    operation?.setState('queued',{resource:'memory',dependencies:busy.map(s=>s.slot.operation??('owner:'+s.pool.resourceOwner))});
    const cycle=this.budget.resources?.dependencyCycleError(operation,'memory');if(cycle)throw cycle;
    // Shared contexts may be held by a different neural family. Wait only for
    // useful independent work, never for a closed chain of queued promises.
    if(refusal&&(!busy.length||this.budget.resourceProgressSnapshot?.(this.resourceOwner,'policy',operation)?.independentProducers===0)){operation?.setState('ready');throw refusal;}
    await new Promise((resolve,reject)=>{
      let settled=false;
      const finish=error=>{if(settled)return;settled=true;signal?.removeEventListener('abort',abort);this.waiters.delete(done);this.budget.resourceListeners?.delete(inspect);error?reject(error):resolve();};
      const done=()=>finish(),abort=()=>finish(new EngineError('CANCELLED','Neural task cancelled.'));
      const inspect=()=>{
        if(signal?.aborted)return abort();const cycle=this.budget.resources?.dependencyCycleError(operation,'memory');if(cycle)return finish(cycle);
        if(refusal&&this.budget.limit-this.budget.total()>=(resourceRecoveryBytes(refusal)??Infinity))return finish();
        if(refusal&&this.budget.resourceProgressSnapshot?.(this.resourceOwner,'policy',operation)?.independentProducers===0)finish(refusal);
      };
      this.waiters.add(done);this.budget.resourceListeners?.add(inspect);signal?.addEventListener('abort',abort,{once:true});inspect();
    });operation?.setState('ready');checkAbort(signal);
  }
  async run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend='auto',cpuRequired=false,_memoryScale=1,reusableInputs={},gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,_initializationRecovery=0,queryBatch,subdivideGpu=false}={}){
    const asset=this.assets[name];
    requireValue(asset&&Number.isSafeInteger(asset.bytes)&&asset.bytes>0&&/^[a-f0-9]{64}$/.test(asset.sha256),'Invalid neural model identity.');
    const modelBytes=asset.bytes+neuralGraphTransformAllowance(asset);
    requireValue([workspaceBytes,outputBytes].every(x=>Number.isSafeInteger(x)&&x>=0),'Neural activation/output bounds required.');
    requireValue(['auto','cpu','webgpu'].includes(backend),'Invalid neural backend.');
    for(const t of Object.values(inputs))requireValue(ArrayBuffer.isView(t.data)&&Array.isArray(t.dims)&&t.dims.every(x=>Number.isSafeInteger(x)&&x>=0)&&t.dims.reduce((a,b)=>a*b,1)===t.data.length,'Invalid neural tensor.');
    let batchScratchBytes=0;
    if(queryBatch!==undefined){
      const x=inputs[queryBatch?.input],counts=queryBatch?.counts;
      requireValue(queryBatch&&this.resourceOwner==='rita'&&queryBatch.input==='x'&&queryBatch.output==='result'&&Array.isArray(counts)&&counts.length>=2&&counts.length<=16&&counts.every(n=>Number.isSafeInteger(n)&&n>0)&&x?.data instanceof Float32Array&&x.dims.length===4&&x.dims[0]===1&&x.dims[2]===1&&counts.reduce((n,c)=>n+c,0)===x.dims[3]&&outputBytes===x.data.byteLength,'Invalid exact RITA query batch.');
      batchScratchBytes=Math.max(...counts)*x.dims[1]*4*2;
    }
    const cpu=cpuRequired||backend==='cpu'||this.cpuOnly||(backend==='auto'&&this.cpuGraphs?.has(name));
    let gpuState=cpu?null:nativeGpuAdmission();
    if(!cpu&&gpuState.adapter!==true){
      await resolveNativeGpuBackend(backend,signal);
      gpuState=nativeGpuAdmission();
    }
    const provider=cpu||gpuState.adapter!==true?'wasm':'webgpu';
    if(backend==='webgpu'&&provider!=='webgpu'&&!cpuRequired)throw new EngineError('GPU_UNAVAILABLE','WebGPU unavailable.');
    if(cpuWorkspaceBytes!==undefined){requireValue(Number.isSafeInteger(cpuWorkspaceBytes)&&cpuWorkspaceBytes>=0,'Invalid CPU workspace bound.');if(provider==='wasm')workspaceBytes=cpuWorkspaceBytes;}
    const runtime=this.runtimes[provider];requireValue(runtime?.factoryUrl&&runtime?.wasmUrl&&(runtime?.ortUrl||['cfa','noiseprint-plus'].includes(runtime?.executor)),'Bounded neural runtime required.');
    for(const [key,id]of Object.entries(reusableInputs))requireValue(inputs[key]?.data instanceof Float32Array&&typeof id==='string'&&id.length>0,'Reusable tensors require immutable float32 inputs and identity.');
    requireValue(gpuWasmWorkspaceBytes===undefined||Number.isSafeInteger(gpuWasmWorkspaceBytes)&&gpuWasmWorkspaceBytes>=0,'Invalid GPU host workspace bound.');
    const reusableBytes=Object.keys(reusableInputs).reduce((n,key)=>n+inputs[key].data.byteLength,0);
    
    if(this.followAlternation)observeAlternation(this,name,provider,runtime);
    let allowance=runtime.ortUrl?microAllowance(this,provider):0;
    let microSlot=this.microSessionPlan?.select(name,asset,provider,allowance);
    let restored=false;
    if(runtime.ortUrl&&microSlot&&this.microTrials?.get(provider)&&!queryBatch){
      // Employer les expressions de l'admission réelle aussi pour le graphe
      // entrant. Un travail plus coûteux ne doit pas sacrifier le worker actif.
      const modelCacheBytes=this.microTrials.get(provider).prior;
      const memoryMaximumBytes=Math.max(alikedNativeHeapBytes(asset,provider,this.resourceOwner),Math.ceil((64*MiB+modelCacheBytes+(microSlot&&modelCacheBytes?Math.max(modelBytes,5317069):modelBytes)*2+(provider==='webgpu'?(gpuWasmWorkspaceBytes??workspaceBytes):workspaceBytes))*_memoryScale/MiB/16)*16*MiB);
      const residentBytes=memoryMaximumBytes+modelCacheBytes+modelBytes*2+(provider==='webgpu'?modelBytes+workspaceBytes:0)+4*MiB+reusableBytes;
      const cost=memoryMaximumBytes<=Math.min(4*1024**3,asset.wasmMaximumBytes??4*1024**3)?
        residentBytes+dataBytes(inputs)+outputBytes*2:Infinity;
      restored=restoreMicro(this,provider,name,microSlot,cost);
      if(restored){
        allowance=microAllowance(this,provider);
        microSlot=this.microSessionPlan.select(name,asset,provider,allowance);
      }
    }
    const modelCacheBytes=(!this.microSessionPlan||microSlot)?allowance:0;
    // Un slot de microscopie est réutilisable par ses couches, jamais par un
    // graphe d'une autre famille. Un worker sans suivi GPU reste sans cache.
    // The native CPU executors allocate all activation scratch inside
    // the already funded Wasm heap. A larger crop in the same heap tier
    // still receives its own admission for input and output buffers.
    const nativeWasm=provider==='wasm'&&(runtime.executor==='cfa'||runtime.executor==='noiseprint-plus')&&
      _memoryScale===1&&!modelCacheBytes&&!reusableBytes&&!microSlot;
    const compatibleSlot=s=>!this.microSessionPlan||(s.modelCacheBytes??0)===modelCacheBytes;
    // Un tas existant peut encore financer la forme suivante. Réserver les
    // 19 graphes, y compris ceux jamais chargés, et tout le nouvel espace de
    // travail. Le surplus de la réserve GPU reste disponible côté GPU.
    const fitsHeap=s=>{
      if(s.cap>=memoryMaximumBytes)return true;
      if(!microSlot||!mobileMicro(this)||provider!=='webgpu'||!s.microGpuTracked||
          !(s.modelCacheBytes>this.microSessionPlan.domainBytes)||_memoryScale!==1)return false;
      const modelCacheBytes=this.microSessionPlan.domainBytes;
      return s.cap>=Math.max(alikedNativeHeapBytes(asset,provider,this.resourceOwner),Math.ceil((64*MiB+modelCacheBytes+(microSlot&&modelCacheBytes?Math.max(modelBytes,5317069):modelBytes)*2+(provider==='webgpu'?(gpuWasmWorkspaceBytes??workspaceBytes):workspaceBytes))*_memoryScale/MiB/16)*16*MiB);
    };
    const compactSpai=this.resourceOwner==='extensions/spai'&&name==='models/spai/encoder.onnx'&&
      !modelCacheBytes&&modelBytes===asset.bytes&&
      asset.compactSpai===true&&asset.bytes===453096948&&asset.sha256==='fcff9d05d2d1d2adff6288303206160e3b94bb28d6391c00bab9f34085558cdc';
    const streamGpu=compactSpai&&provider==='webgpu';
    const staged=provider==='webgpu'&&this.resourceOwner==='extensions/'+asset.method&&
      !modelCacheBytes&&modelBytes===asset.bytes?phoneGraphBudget(asset):undefined;
    if(staged&&name!==staged.path)throw Error('Unexpected staged ONNX path');
    const hostGraphBytes=staged?staged.host:streamGpu?(asset.phoneStages===true?48:16)*MiB:compactSpai?modelBytes+16*MiB:modelBytes*2;
    const inputBytes=dataBytes(inputs),memoryMaximumBytes=staged?staged.heap:streamGpu?1024*MiB:compactSpai?1280*MiB:Math.max(alikedNativeHeapBytes(asset,provider,this.resourceOwner),Math.ceil((64*MiB+modelCacheBytes+(microSlot&&modelCacheBytes?Math.max(modelBytes,5317069):modelBytes)*2+(provider==='webgpu'?(gpuWasmWorkspaceBytes??workspaceBytes):workspaceBytes))*_memoryScale/MiB/16)*16*MiB);
    if(memoryMaximumBytes>Math.min(4*1024**3,asset.wasmMaximumBytes??4*1024**3)){
      if(modelCacheBytes){await retireMicro(this,provider,name,'address-space','MEMORY_LIMIT');return this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend,cpuRequired,_memoryScale,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});}
      throw new EngineError('MEMORY_LIMIT','Graph exceeds WebAssembly address space.');
    }
    // Each ORT worker owns a fixed WASM thread team. Its width is assigned by
    // the global broker for each useful job; a changed width recreates only
    // that idle worker. Native scalar executors never request phantom threads.
    const cpuMaximum=provider==='wasm'&&runtime.ortUrl&&globalThis.crossOriginIsolated===true?this.profile.maxWorkers:1;
    const residentBytes=memoryMaximumBytes+modelCacheBytes+hostGraphBytes+(provider==='webgpu'?modelBytes+workspaceBytes:0)+4*MiB+reusableBytes;
    // RITA owns one assembled GPU output and one mapped readback buffer until
    // the batch fence completes. Keep this allowance per job so CPU replay
    // recomputes it as zero rather than carrying it through workspace retries.
    const gpuAssemblyBytes=provider==='webgpu'&&this.resourceOwner==='rita'&&queryBatch?2*outputBytes:0;
    const jobBytes=inputBytes+outputBytes*2+batchScratchBytes+gpuAssemblyBytes; // clone in worker + output readback/transfer
    let slot,releaseJob,reusedBytes=0,workerReused=false,modelReconfigured=false;const operation=this.budget.beginOperation?.({owner:this.resourceOwner,id:'neural/'+name,parent:resourceOperation});
    try{admitGraph:for(;;){
      checkAbort(signal);if(this.disposed)throw new EngineError('DISPOSED','Neural pool disposed.');
      if(modelCacheBytes&&modelCacheBytes>microAllowance(this,provider))throw new EngineError('MEMORY_LIMIT','An opportunistic neural cache was retired after memory pressure.');
      if(!(this.microSessionPlan||this.alternationBytes?this.modelCacheBytes:modelCacheBytes))for(const idle of [...this.slots].filter(s=>!s.busy&&(s.modelCacheBytes??0)>0))this.drop(idle);
      slot=this.slots.find(s=>!s.busy&&compatibleSlot(s)&&s.name===name&&s.provider===provider&&!(microSlot&&mobileMicro(this)&&retainedMicroGpu(s))&&fitsHeap(s)&&(s.modelCacheBytes??0)>=modelCacheBytes&&(s.workspaceCap>=workspaceBytes||nativeWasm&&s.cap===memoryMaximumBytes&&!s.retiring&&!s.modelCacheBytes&&!s.reusableBytes&&!s.gpuBacking)&&(s.reusableBytes??0)>=reusableBytes);
      if(slot){slot.busy=true;slot.backing?.setReclaimable(false);slot.gpuBacking?.setReclaimable(false);reusedBytes=Object.entries(reusableInputs).reduce((n,[key,id])=>n+(slot.reusableInputs?.[key]===id?inputs[key].data.byteLength:0),0);try{if(modelCacheBytes&&!cacheFits(this,jobBytes-reusedBytes))throw new EngineError('MEMORY_LIMIT','Mobile session cache headroom.');releaseJob=this.budget.reserve(jobBytes-reusedBytes);
        if(slot.idleWorkspaceBytes){
          this.budget.retain(slot.idleWorkspaceBytes);
          slot.bytes+=slot.idleWorkspaceBytes;
          delete slot.idleWorkspaceBytes;
        }
      }catch(e){
        releaseJob?.();releaseJob=null;
        atomicAdmission(e,jobBytes-reusedBytes+(slot.idleWorkspaceBytes??0));slot.busy=false;slot.backing?.setReclaimable(true);slot.gpuBacking?.setReclaimable(true);if(e.code==='MEMORY_LIMIT'&&this.allSlots().some(s=>s.slot.busy)){await this.wait(signal,operation,e);continue;}throw e;}workerReused=true;break;}
      // Graphs in a segmented network run in succession. An idle ORT runtime
      // can release its old model and load the next one without constructing
      // another Wasm memory, thread team or WebGPU device. Busy workers are
      // never reassigned; independent jobs still create all admitted workers.
      if(runtime.ortUrl&&!['cfa','noiseprint-plus'].includes(runtime.executor)){
        slot=this.slots.filter(s=>!s.busy&&compatibleSlot(s)&&s.provider===provider&&fitsHeap(s)&&(s.modelCacheBytes??0)>=modelCacheBytes).sort((a,b)=>a.cap-b.cap||b.lastUsed-a.lastUsed)[0];
        if(slot){
          slot.busy=true;slot.backing?.setReclaimable(false);slot.gpuBacking?.setReclaimable(false);
          const extraGpu=microSlot&&mobileMicro(this)?retainedMicroGpu(slot):0;
          const targetBytes=slot.cap+extraGpu+(slot.modelCacheBytes??0)+hostGraphBytes+(provider==='webgpu'?modelBytes+workspaceBytes:0)+4*MiB+reusableBytes;
          try{if(modelCacheBytes&&!cacheFits(this,jobBytes+Math.max(0,targetBytes-slot.bytes)))throw new EngineError('MEMORY_LIMIT','Mobile session cache headroom.');releaseJob=this.budget.reserve(jobBytes);if(targetBytes>slot.bytes){this.budget.retain(targetBytes-slot.bytes);slot.bytes=targetBytes;}}
          catch(error){atomicAdmission(error,jobBytes+Math.max(0,targetBytes-slot.bytes));slot.busy=false;slot.backing?.setReclaimable(true);slot.gpuBacking?.setReclaimable(true);releaseJob?.();releaseJob=null;if(error.code==='MEMORY_LIMIT'&&this.allSlots().some(s=>s.slot.busy)){await this.wait(signal,operation,error);continue;}throw error;}
          // Keep any larger old residency charged until model release and the
          // new useful job have completed inside the worker.
          if(slot.idleWorkspaceBytes)delete slot.idleWorkspaceBytes;slot.targetBytes=targetBytes;if(slot.gpuBacking){slot.targetGpuBytes=extraGpu+(slot.modelCacheBytes??0)+modelBytes+workspaceBytes+reusableBytes+jobBytes;slot.gpuBacking.resize(Math.max(slot.gpuBacking.bytes,slot.targetGpuBytes),{materializedBytes:0});}slot.name=name;slot.workspaceCap=workspaceBytes;slot.reusableBytes=reusableBytes;slot.reusableInputs={};workerReused=true;modelReconfigured=true;this.runtimeReuses++;break;
        }
      }
      
      if(microSlot&&modelCacheBytes){
        // L'analyseur est séquentiel. À capacité de tas insuffisante, remplacer
        // uniquement le slot inactif du même fournisseur. Un slot actif attend
        // son propriétaire, sans double réservation.
        const older=this.slots.find(s=>s.provider===provider&&
          (s.modelCacheBytes||mobileMicro(this)&&s.name.startsWith('micro/')));
        if(older?.busy){await this.wait(signal,operation);continue;}
        if(older){
          if(mobileMicro(this)&&older.provider==='webgpu'){await this.dropGracefully(older);continue;}
          this.drop(older);
        }
      }
      if(this.slots.filter(s=>s.busy).length>=this.profile.maxWorkers){await this.wait(signal,operation);continue;}
      if(this.allSlots().filter(s=>s.slot.busy).length>=this.scheduler.capacity.cpu){await this.wait(signal,operation);continue;}
      // A large RAM policy budget is not permission for an unbounded number
      // of browser execution contexts. Retire only idle contexts when their
      // admitted concurrency is already represented in this pool.
      while(this.slots.length>=this.profile.maxWorkers){const idle=this.slots.filter(s=>!s.busy).sort((a,b)=>a.lastUsed-b.lastUsed)[0];if(!idle)break;
        if(idle.provider==='webgpu'&&['phone','tablet'].includes(this.profile?.workingSet?.form)){
          await this.dropGracefully(idle);continue admitGraph;
        }
        this.drop(idle);}
      while(this.allSlots().length>=this.scheduler.capacity.cpu){const idle=this.allSlots().filter(s=>!s.slot.busy).sort((a,b)=>(a.slot.initializationMs??0)/a.slot.bytes-(b.slot.initializationMs??0)/b.slot.bytes)[0];if(!idle)break;
        if(idle.slot.provider==='webgpu'&&['phone','tablet'].includes(idle.pool.profile?.workingSet?.form)){
          await idle.pool.dropGracefully(idle.slot);continue admitGraph;
        }
        idle.pool.drop(idle.slot);}
      const growth=microSlot&&_memoryScale===1&&!restored?
        growthPage(this,provider,modelCacheBytes,memoryMaximumBytes,Math.min(4*1024**3,asset.wasmMaximumBytes??4*1024**3),jobBytes+residentBytes):0;
      const newBytes=residentBytes+growth;
      try{if(modelCacheBytes&&!cacheFits(this,jobBytes+newBytes))throw new EngineError('MEMORY_LIMIT','Mobile session cache headroom.');
        releaseJob=this.budget.reserve(jobBytes);
        this.budget.retain(newBytes);
        try{
          slot={name,provider,modelCacheBytes,cap:memoryMaximumBytes+growth,workspaceCap:workspaceBytes,bytes:newBytes,reusableBytes,reusableInputs:{},lastUsed:++this.clock,busy:true,worker:this.factory(new URL('./neural-graph-worker.js',import.meta.url))};this.workerStarts++;slot.backing=this.budget.registerBacking?.('wasm',slot.cap,{owner:this.resourceOwner,label:'neural/'+name,state:'reserved',reclaimable:false});if(provider==='webgpu')slot.gpuBacking=this.budget.registerBacking?.('gpu',modelCacheBytes+modelBytes+workspaceBytes+reusableBytes+jobBytes,{owner:this.resourceOwner,label:'neural/'+name,state:'reserved'});this.slots.push(slot);this.peakWorkers=Math.max(this.peakWorkers,this.slots.length);this.contexts.peakWorkers=Math.max(this.contexts.peakWorkers,this.allSlots().length);
        }catch(e){slot?.worker?.terminate();slot?.backing?.();slot?.gpuBacking?.();this.budget.retained-=newBytes;throw e;}
        break;
      }catch(error){atomicAdmission(error,jobBytes+newBytes);releaseJob?.();releaseJob=null;if(error.code==='MEMORY_LIMIT'&&this.allSlots().some(s=>s.slot.busy)){await this.wait(signal,operation,error);continue;}throw error;}
    }
    }catch(error){
      releaseJob?.();releaseJob=null;operation?.release();this.wake();
      if(modelCacheBytes&&['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error.code)){await retireMicro(this,provider,name,'admission',error.code,jobBytes+residentBytes);return this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend,cpuRequired,_memoryScale,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});}
      if(error.code==='MEMORY_LIMIT'&&provider==='webgpu'&&backend==='auto'){
        if(subdivideGpu===true)throw error;
        this.microGraphs?.recordFault?.('job',provider,name,'admission',error.code);
        const retried=await this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend:'cpu',cpuRequired,_memoryScale,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});
        retried.metrics.retry={from:'webgpu',reason:'GPU memory admission; useful job admitted on CPU'};return retried;
      }
      throw error;
    }
    slot.operation=operation;const abort=()=>this.drop(slot);signal?.addEventListener('abort',abort,{once:true});
    let complete=false,executionLease,protocol,detachError,microRequest,threadReconfigured=false,peakCpuGranted=0,peakGpuGranted=0;
    try{
      checkAbort(signal);
      operation?.setState('io');const started=performance.now();
      slot.executionController=new AbortController();const executionController=slot.executionController;let executionRequested=false,resourceRequested=false;
      const workerFailure=event=>new EngineError('WORKER_FAILED',event?.message||'Neural worker failed.',{cause:event?.error,details:{model:name,provider,workerReused,modelReconfigured,memoryMaximumBytes:slot.cap,pool:this.snapshot(),workerURL:new URL('./neural-graph-worker.js',import.meta.url).href,workerEvent:{type:event?.type,filename:event?.filename,line:event?.lineno,column:event?.colno}}});
      const observeStartup=()=>{
        protocol=installWorkerMessageProtocol(slot.worker,()=>{throw workerMessageFailure('neural/'+name,'message','response-before-job');},{label:'neural/'+name,onFailure:error=>{slot.startupError=error;executionController.abort();}});
        slot.protocol=protocol;detachError=observeGraphError(slot,protocol,workerFailure);
      };
      // A script import may fail while CPU admission is queued. Observe it
      // before that first await, otherwise the event is lost and run hangs.
      observeStartup();
      if(provider==='wasm'){
        executionLease=await this.scheduler.acquire({cpu:cpuMaximum,minCpu:1,domains:{wasm:slot.cap,'array-buffer':jobBytes-reusedBytes},bytesForCpu:count=>Math.max(0,count-1-(slot.threadLeases?.length??0))*2*MiB,signal:executionController.signal,operation,resourceOwner:this.resourceOwner,label:'neural/'+name});
        checkAbort(signal);
        if(slot.threads!==undefined&&slot.threads!==executionLease.cpu){
          protocol.dispose();detachError?.();
          slot.worker.terminate();const retired=slot.backing?.();if(retired)this.budget.notifyBackingRelease?.('wasm',retired);slot.backing=this.budget.registerBacking?.('wasm',slot.cap,{owner:this.resourceOwner,label:'neural/'+name,state:'reserved'});slot.worker=this.factory(new URL('./neural-graph-worker.js',import.meta.url));this.workerStarts++;slot.reusableInputs={};threadReconfigured=true;
          observeStartup();
          // Inputs kept resident in the retired worker must be sent again.
          if(reusedBytes){releaseJob();releaseJob=null;releaseJob=this.budget.reserve(jobBytes);reusedBytes=0;}
        }
        slot.threadLeases??=[];
        while(slot.threadLeases.length<executionLease.cpu-1)slot.threadLeases.push(executionLease.retainMemory(2*MiB));
        while(slot.threadLeases.length>executionLease.cpu-1)slot.threadLeases.pop()();
        slot.threads=executionLease.cpu;peakCpuGranted=executionLease.cpu;
      }
      if(slot.startupError)throw slot.startupError;
      protocol.dispose();
      const result=await new Promise((resolve,reject)=>{
        slot.reject=reject;
        protocol=installWorkerMessageProtocol(slot.worker,data=>{
          if(data.executionResource){
            if(provider!=='webgpu'||runtime.executor!=='cfa'||!executionRequested||resourceRequested||!['cpu','gpu'].includes(data.executionResource))throw workerMessageFailure('neural/'+name,'message','unexpected-resource-transition');
            resourceRequested=true;executionLease?.release();executionLease=null;
            this.scheduler.acquire({cpu:data.executionResource==='cpu'?1:0,gpu:data.executionResource==='gpu'?1:0,domains:data.executionResource==='gpu'?{gpu:workspaceBytes,'array-buffer':outputBytes}:{wasm:slot.cap},signal:executionController.signal,operation,resourceOwner:this.resourceOwner,label:'neural/'+name+'/'+data.executionResource}).then(lease=>{
              if(executionController.signal.aborted||!this.slots.includes(slot)){lease.release();return;}
              executionLease=lease;resourceRequested=false;peakCpuGranted=Math.max(peakCpuGranted,lease.cpu);peakGpuGranted=Math.max(peakGpuGranted,lease.gpu);
              protocol.post({command:'resource-ready'});
            }).catch(protocol.fail);return;
          }
          if(data.releaseExecution){executionLease?.release();executionLease=null;return;}
          if(data.microNeeded!==undefined){
            if(!microRequest||executionRequested)throw workerMessageFailure('neural/'+name,'message','unexpected-graph-request');
            // Seul le worker sait si la session a survécu. Ne copier le graphe
            // que si la session manque réellement, avant la première inférence.
            protocol.post({command:'micro-input',graph:microRequest.supply(data.microNeeded)});
            return;
          }
          if(data.executionReady){
            if(executionRequested)throw workerMessageFailure('neural/'+name,'message','duplicate-execution-ready');
            microRequest?.ready(data.microGraph);executionRequested=true;if(Number.isSafeInteger(data.heapBytes)&&data.heapBytes>=0&&data.heapBytes<=slot.cap)slot.backing?.materialize(data.heapBytes);
            if(Number.isFinite(data.initializationMs)&&data.initializationMs>0)slot.initializationMs=data.initializationMs;
            // Model download/session creation can overlap. CPU/GPU execution
            // starts only after the shared broker admits this useful job.
            // Custom executors expose their CPU boundaries. An opaque ORT graph
            // can contain WASM fallback nodes inside session.run; retain its
            // single host CPU admission until ORT exposes those boundaries.
            (executionLease?Promise.resolve(executionLease):this.scheduler.acquire({cpu:['cfa','noiseprint-plus'].includes(runtime.executor)?0:1,gpu:1,domains:{gpu:(slot.modelCacheBytes??0)+asset.bytes+workspaceBytes+reusableBytes,'array-buffer':outputBytes*2,wasm:slot.cap},signal:executionController.signal,operation,resourceOwner:this.resourceOwner,label:'neural/'+name})).then(lease=>{
              if(executionController.signal.aborted||!this.slots.includes(slot)){lease.release();return;}
              executionLease=lease;peakCpuGranted=Math.max(peakCpuGranted,lease.cpu);peakGpuGranted=Math.max(peakGpuGranted,lease.gpu);
              protocol.post({command:'execute'});
            }).catch(protocol.fail);
            return;
          }
          if(data.phase){try{onProgress?.({phase:data.phase,model:name});}catch(e){reject(e);}return;}
          if(data.error){
            if(typeof data.error!=='object'||typeof data.error.code!=='string'||typeof data.error.message!=='string')throw workerMessageFailure('neural/'+name,'message','invalid-error-response');
            if(microSlot&&data.gpuMemory)this.microGraphs?.recordBuffers?.(data.gpuMemory,true,data.error?.details);
            const error=deserializeEngineError(data.error);error.message=name+': '+error.message;reject(error);return;
          }
          if(!Number.isFinite(data.heapBytes)||!data.result||typeof data.result!=='object'||Array.isArray(data.result)||Object.values(data.result).some(t=>!t||!ArrayBuffer.isView(t.data)||!Array.isArray(t.dims)))throw workerMessageFailure('neural/'+name,'message','invalid-result-response');
          resolve(data);
        },{label:'neural/'+name,onFailure:error=>this.drop(slot,error)});
        slot.protocol=protocol;detachError=observeGraphError(slot,protocol,workerFailure);
        // Keep caller-owned inputs available for another graph or a CPU retry.
        try{
          if(this.microGraphs){
            // Part hôte du slot au-delà du modèle courant, hors tas, mémoire GPU,
            // sessions, entrées réutilisables et frais fixes. Le worker ne garde
            // une copie qu'après restitution du tampon de calcul de SHA-256.
            const hostSpare=(slot.targetBytes??slot.bytes)-slot.cap-(slot.modelCacheBytes??0)
              -(provider==='webgpu'?modelBytes+workspaceBytes:0)-4*MiB-reusableBytes-modelBytes;
            microRequest=this.microGraphs.request(name,asset,workerReused&&!modelReconfigured&&!threadReconfigured,hostSpare,slot.worker,provider,microSlot?modelCacheBytes:0);
          }
          protocol.post({asset,...(microRequest?{microGraph:microRequest.envelope}:{}),
            ...(this.microGraphs&&(name==='micro/initial'||name.startsWith('micro/assignment-'))?{microAux:true}:{}),inputs:Object.fromEntries(Object.entries(inputs).filter(([key])=>!reusableInputs[key]||slot.reusableInputs[key]!==reusableInputs[key])),reusableInputs,provider,runtime,queryBatch,trackGpuMemory:this.resourceOwner==='rita'||!!(microSlot&&modelCacheBytes)||!!(this.alternationBytes&&modelCacheBytes),
            ...(provider==='webgpu'&&(!this.microSessionPlan&&this.profile?.observeGpuMemory===true||
                microSlot&&mobileMicro(this)&&!modelCacheBytes)?{observeBuffers:true}:{}),
            ...(this.alternationBytes&&modelCacheBytes?{microRetain:true,mobileMicro:true}:{}),
            ...(microSlot&&modelCacheBytes?{microRetain:microSlot.keep,mobileMicro:mobileMicro(this),
                microCharge:microSlot.charge}:{}),sessionCacheBytes:slot.modelCacheBytes??0,memoryMaximumBytes:slot.cap,outputBytes,gpuMaximumBytes:provider==='webgpu'?Math.max(slot.gpuBacking?.bytes??0,(slot.modelCacheBytes??0)+modelBytes+workspaceBytes+reusableBytes+jobBytes):0,threads:slot.threads??1});}catch(e){protocol.fail(e);}
      });
      checkAbort(signal);
      requireValue(result.heapBytes>0&&result.heapBytes<=slot.cap,'Neural heap exceeded its admitted cap.');
      requireValue(dataBytes(result.result)<=outputBytes,'Neural output exceeded its admitted size.');
      if(queryBatch)requireValue(result.logicalExecutions===queryBatch.counts.length,'RITA worker changed the number of exact query executions.');
      if(this.resourceOwner==='rita'&&provider==='webgpu'&&result.gpuDeviceLimits!==undefined){
        const limits=result.gpuDeviceLimits;
        requireValue(limits&&['maxStorageBufferBindingSize','maxBufferSize'].every(name=>Number.isSafeInteger(limits[name])&&limits[name]>0),'Invalid actual neural WebGPU device limits.');
        this.gpuDeviceLimits=Object.fromEntries(['maxStorageBufferBindingSize','maxBufferSize'].map(name=>[name,Math.min(this.gpuDeviceLimits?.[name]??Infinity,limits[name])]));
      }
      slot.backing?.materialize(result.heapBytes);
      if(slot.gpuBacking){
        const observed=Number.isSafeInteger(result.gpuBytes)&&result.gpuBytes>=0?result.gpuBytes:0,target=slot.targetGpuBytes??slot.gpuBacking.bytes,funded=Math.max(target,observed);
        // A cached session can retain measured GPU workspaces beyond its weights.
        // Preserve their admission before refunding the old graph's allowance.
        if(funded>target){slot.targetBytes=(slot.targetBytes??slot.bytes)+funded-target;if(slot.targetBytes>slot.bytes){this.budget.retain(slot.targetBytes-slot.bytes);slot.bytes=slot.targetBytes;}}
        slot.gpuBacking.resize(funded,{materializedBytes:observed});delete slot.targetGpuBytes;
      }
      if(slot.targetBytes!==undefined){this.budget.retained-=slot.bytes-slot.targetBytes;slot.bytes=slot.targetBytes;delete slot.targetBytes;}
      // Input clones and readback staging die with the worker's completed job;
      // only the returned buffers remain owned by this lease.
      const outputReservation=releaseJob.split(dataBytes(result.result));releaseJob();releaseJob=outputReservation;
      if(result.gpuMemory)settleGraphWorkspace(this,slot,modelBytes,hostGraphBytes,result);
      slot.reusableInputs={...reusableInputs};slot.reject=null;slot.executionController=null;slot.lastUsed=++this.clock;slot.busy=false;slot.backing?.setReclaimable(true);slot.gpuBacking?.setReclaimable(true);const outputBacking=registerArrayViews(this.budget,Object.fromEntries(Object.entries(result.result).map(([key,value])=>[key,value.data])),{owner:this.resourceOwner,label:'neural-output/'+name});const outputLease=releaseJob;const releaseOutput=()=>{outputBacking();outputLease();};complete=true;operation?.commit();this.wake();{const actual=provider==='wasm'?'wasm':result.gpuExecution?.observed===true?(result.gpuExecution.actualGpuWork?'webgpu':'wasm'):'unknown';if(actual!=='unknown')this.usefulExecutions[actual]=Math.min(Number.MAX_SAFE_INTEGER,this.usefulExecutions[actual]+1);this.contexts.usefulCompleted[actual]=Math.min(Number.MAX_SAFE_INTEGER,this.contexts.usefulCompleted[actual]+1);}
      if(result.gpuMemory)recordGraphMemory(this,slot,result);
      if(microSlot&&provider==='webgpu'){
       slot.microGpuTracked=!!result.gpuMemory;
       if(mobileMicro(this))this.microGraphs?.recordBuffers?.(result.gpuMemory,false,null,slot.microObserver??={});
      }
      if(restored&&slot.modelCacheBytes)this.microGraphs?.readmitted?.(provider);
      if(provider==='webgpu')noteNativeGpuExecution(gpuState.generation,result.gpuExecution);
      microRequest?.returned(result);this.microGraphs?.recordModel(name,result);return {...result,release:releaseOutput,metrics:{logicalExecutions:queryBatch?.counts.length??1,milliseconds:performance.now()-started,preflightExecutions:0,memoryMaximumBytes:slot.cap,wasmHeapBytes:result.heapBytes,provider,actualGpuWork:result.gpuExecution?.actualGpuWork===true,gpuExecution:result.gpuExecution,workers:1,threads:slot.threads??1,threadReconfigured,workerReused,modelReconfigured,pool:this.snapshot(),runtime:result.runtimeLifecycle,modelCacheHit:result.runtimeLifecycle?.sessionCache?.currentHit===true,sessionCacheBytes:slot.modelCacheBytes??0,gpuMemory:result.gpuMemory,...(this.resourceOwner==='rita'&&provider==='webgpu'&&result.gpuDeviceLimits?{gpuDeviceLimits:result.gpuDeviceLimits,minimumObservedGpuDeviceLimits:{...this.gpuDeviceLimits}}:{}),cpuGranted:peakCpuGranted,gpuGranted:peakGpuGranted,reusedInputBytes:reusedBytes,copiedOutputBytes:result.copiedOutputBytes??0}};
    }catch(error){
      microRequest?.close();error=slot.startupError??error;
      if(provider==='webgpu'&&(error?.code==='GPU_UNAVAILABLE'||error?.code==='GPU_DEVICE_LOST'||
         error?.details?.deviceLost||error?.details?.deviceDestroyed)){
        invalidateNativeGpuAdmission(gpuState.generation);
        this.gpuDeviceLimits=null;
      }
      executionLease?.release();executionLease=null;operation?.setState('recovery');this.drop(slot,error);checkAbort(signal);
      if(modelCacheBytes&&['MEMORY_LIMIT','MEMORY_ALLOCATION','GPU_OUT_OF_MEMORY'].includes(error.code)){await retireMicro(this,provider,name,'worker',error.code);releaseJob?.();releaseJob=null;return this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend,cpuRequired,_memoryScale,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});}
      if(error.code==='MEMORY_ALLOCATION'&&resourceAllocationKind(error)==='wasm'&&error.details?.executionPhase==='initialization'&&_initializationRecovery===0){
        const idle=this.allSlots().filter(s=>!s.slot.busy),retiredWorkers=idle.length;
        for(const candidate of idle)candidate.pool.drop(candidate.slot);
        // Retry only after a real change in resident contexts. Inputs and
        // completed feature banks remain with the caller. No heap growth or
        // calibration run follows an address-space allocation refusal.
        if(retiredWorkers){releaseJob();releaseJob=null;await controlCheckpoint(signal);
          const retried=await this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend,cpuRequired,_memoryScale,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,_initializationRecovery:1,queryBatch,subdivideGpu});
          retried.metrics.retry={reason:'Retired idle neural contexts after runtime initialization refusal',retiredWorkers};return retried;
        }
      }
      if(error.code==='MEMORY_ALLOCATION'&&resourceAllocationKind(error)==='wasm'&&!compactSpai&&error.details?.nativeHeapExhausted===true&&_memoryScale===1){
        releaseJob();releaseJob=null;
        const retried=await this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend,cpuRequired,_memoryScale:2,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});
        retried.metrics.retry={reason:'Larger admitted heap after allocation failure during useful inference',fromBytes:memoryMaximumBytes};return retried;
      }
      if(provider==='webgpu'&&backend==='auto'&&(['NEURAL_EXECUTION','GPU_OUT_OF_MEMORY','GPU_UNAVAILABLE','GPU_DEVICE_LOST'].includes(error.code)||['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error.code)&&(error.details?.allocationKind==='gpu'||resourceAllocationKind(error)==='gpu'))){
        if(subdivideGpu===true&&
           ['MEMORY_LIMIT','MEMORY_ALLOCATION','GPU_OUT_OF_MEMORY'].includes(error.code)&&
           !error.details?.deviceLost&&!error.details?.deviceDestroyed)throw error;
        noteGpuRefusal(this,name,error);releaseJob();releaseJob=null;
        const retried=await this.run(name,inputs,{signal,onProgress,workspaceBytes,outputBytes,backend:'cpu',cpuRequired,reusableInputs,gpuWasmWorkspaceBytes,cpuWorkspaceBytes,resourceOperation,queryBatch,subdivideGpu});
        retried.metrics.retry={from:'webgpu',reason:error.message};return retried;
      }
      throw error;
     }finally{
      microRequest?.close();protocol?.dispose();detachError?.();
      if(slot.protocol===protocol){
        slot.protocol=null;
        if(complete&&!slot.busy&&!slot.worker.onerror)observeIdleGraph(this,slot);
      }
      executionLease?.release();signal?.removeEventListener('abort',abort);if(!complete)releaseJob?.();slot.operation=null;operation?.release();}
  }
}

// Same calculation used for admission and the enforced worker grant.
function fixedPhoneGraph(asset) {
  if(asset?.phoneStages!==true)return;
  if(asset.method==='bfree'&&asset.bytes===346253355&&
      asset.sha256==='aafa23f59e64ec4257a6ba3ad29955db5ff517baab0a257062d728fce0d3e3ee'){
    return {path:'models/bfree/encoder.onnx',peak:90918960,transfer:16};
  }
  if(asset.method==='doctamper'&&asset.bytes===268570166&&
      asset.sha256==='a8c8ab115523350f03f42005f0b724ed8fee828acd283b47b3cf44678dfc4f73'){
    return {path:'models/doctamper/doctamper.onnx',peak:75970493,transfer:64};
  }
}
function phoneGraphBudget(asset){
  const graph=fixedPhoneGraph(asset);
  if(!graph||!Number.isSafeInteger(asset.gpuWasmWorkspaceBytes)||asset.gpuWasmWorkspaceBytes<0)return;
  const unit=1024**2;
  const heap=Math.ceil((64*unit+2*graph.peak+asset.gpuWasmWorkspaceBytes)/(16*unit))*16*unit;
  // DTD has 51.3 MB of early weights during opening and less than 16 MB of
  // shared feature maps at inference. These two lifetimes do not overlap.
  return {heap,host:graph.transfer*unit,path:graph.path};
}

