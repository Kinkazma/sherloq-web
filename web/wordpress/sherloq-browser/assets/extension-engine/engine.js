import {nativeGpuAdmission,resolveNativeGpuBackend} from '../unified-engine/src/gpu-native-boundary.js';
import {configuredShas} from '../unified-engine/src/useful-owner-facts.js';
import "../runtime-context.js?v=0.25.0";
import {Budget} from '../unified-engine/src/cache.js';
import {resolveComputeProfile} from '../unified-engine/src/profiles.js';
import {getExecutionScheduler} from '../unified-engine/src/execution-scheduler.js';
import {NeuralGraphPool} from '../unified-engine/src/neural-graph-pool.js';
import {SharedMemo,byteLength,retainBackings} from './shared-memo.js';
import {allocateOwnedTypedArray} from '../unified-engine/src/allocation.js';
import {runWithResourceRecovery} from '../unified-engine/src/resource-recovery.js';
import {createBlobSourceAnalysis} from './blob-source-analysis.js';
import {estimateComprintStatisticsPlan} from './comprint-streaming-statistics.js';
import {comprintContextGeometry,estimateComprintContextStatisticsPlan} from './comprint-context-population.js';
import {boundedDigest} from './bounded-digest.js';
import {createDocTamperCategoryCache} from './doctamper-native-category-cache.js';
import {runDocTamperNativeContexts} from './doctamper-native-contexts.js';
const MiB=1024**2;
const digest=async data=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new Uint8Array(data.buffer,data.byteOffset,data.byteLength)))].map(x=>x.toString(16).padStart(2,'0')).join('');
const aborted=signal=>{if(signal?.aborted)throw signal.reason??new DOMException('Aborted','AbortError');};
function validateOutputs(outputs){
 if(!outputs||!Object.keys(outputs).length)throw Error('Empty neural output');
 for(const [name,tensor]of Object.entries(outputs)){
  if(!ArrayBuffer.isView(tensor?.data)||!Array.isArray(tensor.dims)||tensor.dims.some(d=>!Number.isSafeInteger(d)||d<0)||tensor.dims.reduce((a,b)=>a*b,1)!==tensor.data.length)throw Error('Invalid neural output geometry: '+name);
  if(tensor.data instanceof Float32Array||tensor.data instanceof Float64Array)for(const value of tensor.data)if(!Number.isFinite(value))throw Error('Nonfinite neural output: '+name);
 }
}
/** Planning admission, without a second RAM reservation or a CPU/GPU lane.
 * Real kernels still acquire the application's shared execution scheduler.
 * Estimates prevent simultaneous pipeline growth; Budget remains authoritative. */
export class PipelineAdmission {
 constructor(budget,{fraction=.9,prepare=()=>{}}={}){
  this.budget=budget;this.fraction=fraction;this.prepare=prepare;this.queue=[];this.active=new Set();this.closed=false;this.queuedPump=false;this.pumping=false;
  this.metrics={admitted:0,completed:0,peakStages:0,peakPlannedBytes:0,waitMs:0};
  this.unsubscribe=budget.subscribe?.(()=>this.schedule());
 }
 planned(){return [...this.active].reduce((sum,item)=>sum+item.bytes,0);}
 acquire({bytes=0,label='',priority=10,signal,onAdmit,onRelease,method,stage,compact}={}){
  if(this.closed)return Promise.reject(new Error('Pipeline admission disposed'));
  try{aborted(signal);if(!Number.isSafeInteger(bytes)||bytes<0)throw Error('Invalid pipeline bound');if(bytes>this.budget.limit){const error=new Error('Pipeline exceeds the shared memory budget');error.code='MEMORY_LIMIT';error.details={requestedBytes:bytes,budgetBytes:this.budget.limit};throw error;}}catch(error){return Promise.reject(error);}
  return new Promise((resolve,reject)=>{
   const request={bytes,label,priority,signal,onAdmit,onRelease,method,stage,compact,resolve,reject,started:performance.now()};
   request.abort=()=>{const i=this.queue.indexOf(request);if(i<0)return;this.queue.splice(i,1);signal?.removeEventListener('abort',request.abort);reject(signal.reason??new DOMException('Aborted','AbortError'));this.schedule();};
   this.queue.push(request);signal?.addEventListener('abort',request.abort,{once:true});if(signal?.aborted)request.abort();else this.schedule();
  });
 }
 schedule(){if(this.closed||this.queuedPump)return;this.queuedPump=true;queueMicrotask(()=>{this.queuedPump=false;this.pump();});}
 pump(){
  if(this.closed||this.pumping)return;this.pumping=true;
  try{
   this.queue.sort((a,b)=>a.priority-b.priority||a.started-b.started);
   for(let index=0;index<this.queue.length;){
    const request=this.queue[index],planned=this.planned(),target=Math.floor(this.budget.limit*this.fraction);
    // A fresh host observation may lower the budget while this job waits.
    // Reject impossible admission instead of leaving a permanently blocked job.
    if(request.bytes>this.budget.limit){const error=Object.assign(new Error('Pipeline exceeds the updated shared memory budget'),{code:'MEMORY_LIMIT',details:{requestedBytes:request.bytes,budgetBytes:this.budget.limit}});this.queue.splice(index,1);request.signal?.removeEventListener('abort',request.abort);request.reject(error);continue;}
    // A single large useful pipeline may use the whole budget. Concurrency
    // keeps headroom for decoded inputs, returned maps and allocator overhead.
    if(this.active.size&&planned+request.bytes>target){index++;continue;}
    try{this.prepare(request);}catch(error){
     if(error.code==='MEMORY_LIMIT'&&this.active.size){index++;continue;}
     this.queue.splice(index,1);request.signal?.removeEventListener('abort',request.abort);request.reject(error);continue;
    }
    this.queue.splice(index,1);request.signal?.removeEventListener('abort',request.abort);this.active.add(request);let released=false;
    try{request.onAdmit?.();}catch(error){this.active.delete(request);request.reject(error);continue;}
    this.metrics.admitted++;this.metrics.peakStages=Math.max(this.metrics.peakStages,this.active.size);this.metrics.peakPlannedBytes=Math.max(this.metrics.peakPlannedBytes,this.planned());const waitMs=performance.now()-request.started;this.metrics.waitMs+=waitMs;
    request.resolve({waitMs,bytes:request.bytes,release:()=>{if(released)return;released=true;this.active.delete(request);request.onRelease?.();this.metrics.completed++;this.schedule();}});
   }
  }finally{this.pumping=false;}
 }
 snapshot(){return {...this.metrics,targetBytes:Math.floor(this.budget.limit*this.fraction),plannedBytes:this.planned(),active:[...this.active].map(({label,bytes})=>({label,bytes})),queued:this.queue.map(({label,bytes})=>({label,bytes})),meaning:'Pipeline growth estimates; actual RAM reservations and CPU/GPU admission remain in the shared budget/scheduler.'};}
 dispose(){if(this.closed)return;this.closed=true;this.unsubscribe?.();for(const r of this.queue){r.signal?.removeEventListener('abort',r.abort);r.reject(new DOMException('Pipeline admission disposed','AbortError'));}this.queue=[];}
}
// Included in extension-engine/engine.js. The aggregator keeps its own costs.
const spaiKey='models/spai/encoder.onnx',spaiWindow=16,spaiFeatureBytes=1096*4,wideThreshold=6*1024**3;
function tabletEncoder(asset,profile,createPool){
 return !createPool&&['tablet','phone'].includes(profile.workingSet?.form)&&
  asset?.method==='spai'&&!asset.graphTransform&&asset.bytes===453096948&&
  asset.sha256==='fcff9d05d2d1d2adff6288303206160e3b94bb28d6391c00bab9f34085558cdc';
}

function compactEncoder(asset,profile,budget,createPool){
 return tabletEncoder(asset,profile,createPool)&&budget.limit<wideThreshold;
}

// Keep both descriptions immutable during work. The runtime and heap limits
// of an already-created ORT worker cannot follow a later budget change.
function tabletAssets(assets,profile,createPool){
 const encoder=assets[spaiKey];
 if(!tabletEncoder(encoder,profile,createPool))return null;
 const gpuWorkspaceBytes=320*1024**2;
 return {...assets,[spaiKey]:{...encoder,compactSpai:true,phoneStages:profile.workingSet?.form==='phone'&&profile.workingSet.narrow===true,workspaceByBatch:{1:gpuWorkspaceBytes},
  gpuWorkspaceBytes,effectiveBatchSize:1,webgpuOrtURL:'runtime/spai-stream.mjs'}};
}

function spaiGrid(image){
 return Math.max(5,Math.floor(Math.max(224,image.width)/224)*Math.floor(Math.max(224,image.height)/224));
}

function spaiWorkers(compact,method,backend,maxWorkers){
 return compact&&method==='spai'?Math.min(2,maxWorkers):maxWorkers;
}

// Host-side preprocessing only. The encoder still receives one patch per call.
// Prefer two workers. Never reduce the graph, workspace or heap estimates.
function spaiPreparation(available,maxWorkers,estimate){
 for(let lanes=Math.min(2,maxWorkers);lanes>=1;lanes--){
  for(let size=spaiWindow;size>=1;size/=2){
   const bytes=estimate(lanes,size);
   if(bytes<=available)return {lanes,size,bytes};
  }
 }
 return null;
}

// Keep a strict GPU request strict. Do not retry an already submitted job.
// Admission is a projection. The normal shared budget still checks each lease.
function spaiRoute(compact,method,backend,limit,gpuAvailable,estimate){
 if(!compact||method!=='spai'||backend!=='auto')return null;
 const gpuBytes=estimate('webgpu');
 if(gpuAvailable&&gpuBytes<=limit)return null;
 return {requested:'auto',effective:'cpu',reason:gpuAvailable?'spai-gpu-fixed':'spai-gpu-unavailable',
  requestedBytes:gpuBytes,budgetBytes:limit,plannedBytes:estimate('cpu')};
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

function modelResident(asset,gpu){
 const staged=phoneGraphBudget(asset);
 if(staged&&gpu){
   return staged.heap+staged.host+asset.bytes+asset.gpuWorkspaceBytes+4*MiB;
 }
 if(asset.compactSpai===true&&asset.bytes===453096948&&asset.sha256==='fcff9d05d2d1d2adff6288303206160e3b94bb28d6391c00bab9f34085558cdc'){
  return (gpu?1024*MiB+asset.bytes+asset.gpuWorkspaceBytes:1280*MiB+asset.bytes)+(gpu&&asset.phoneStages?48:16)*MiB+4*MiB;
 }
 const workspace=(gpu?asset.gpuWorkspaceBytes:undefined)??asset.workspaceBytes??0;
 const heap=Math.ceil((64*MiB+asset.bytes*2+(gpu?(asset.gpuWasmWorkspaceBytes??workspace):workspace))/(16*MiB))*16*MiB;
 return heap+asset.bytes*2+(gpu?asset.bytes+workspace:0)+4*MiB;
}
export function estimatePipelineBytes(method,stage,image,{assets,backend='auto',statistics={},maxWorkers=6,maxGpuJobs=2,windowSize=spaiWindow}={}){
 const n=method==='comprint'&&image.comprintNativeContexts?comprintContextGeometry(image.comprintNativeContexts).pixels:image.width*image.height,models=Object.values(assets).filter(a=>a.method===method);
 if(!models.length)return 0; // Synthetic dependency-injected contract modules.
 if(stage==='statistics'){
  if(image.comprintNativeContexts)return estimateComprintContextStatisticsPlan(image.comprintNativeContexts,{mainHeapBytes:statistics.mainHeapBytes,chunkedEM:statistics.chunkedEM??true,maxWorkers:1}).minimumBytes;
  if(!image.data||n>4_000_000){
   // Admission funds one useful exact EM worker, not every potential lane.
   // The statistics implementation adds lanes only with real shared headroom.
   return estimateComprintStatisticsPlan(image.width,image.height,{mainHeapBytes:statistics.mainHeapBytes,chunkedEM:statistics.chunkedEM??true,maxWorkers:1}).minimumBytes;
  }
  const workers=Math.min(6,Math.max(1,Math.trunc(statistics.maxWorkers??4))),main=statistics.mainHeapBytes??768*MiB,fit=statistics.fitHeapBytes??256*MiB;
  return Math.ceil(main+408*MiB+workers*(fit+200*MiB)+n*160+192*MiB);
 }
 const gpu=backend==='webgpu'||backend==='auto'&&nativeGpuAdmission().adapter===true;
 const model=Math.max(...models.map(a=>modelResident(a,gpu)+(a.outputBytes??16*MiB)*2));
 // SPAI retires the encoder's eviction protection at the aggregator boundary;
 // graphs retain separate fallback state while their runtimes remain reusable.
 const copies=method==='comprint'&&gpu?Math.max(1,Math.min(2,maxWorkers,maxGpuJobs)):1,bounded=!image.data||n>4_000_000;
 let host=64*MiB+n*(method==='doctamper'?(bounded?6:96):method==='comprint'?(bounded?8:32):bounded?0:16);
 if(method==='spai'){const patches=spaiGrid(image),stream=assets[spaiKey]?.compactSpai===true&&patches>spaiWindow;
 // Retained encoder outputs, feature matrix and aggregator input copy span the full grid.
 if(stream)host+=3*patches*spaiFeatureBytes;
 host+=Math.min(stream?windowSize:64,patches)*3*3*224*224*4*2+Math.min(10,maxWorkers)*16*MiB;}
 return Math.ceil(model*copies+host);
}
/** Additive browser engine. Inject the application's SAME budget and scheduler.
 * Decoded inputs are read-only for the duration of analyze. Returned numerical
 * arrays belong to the caller, independently of the internal immutable cache;
 * keep their reservation until release(). No image is uploaded by this engine.
 * createPool/createCodec/loadModule are dependency injection hooks for contract tests. */
export async function createExtensionEngine({budget,scheduler,profile=resolveComputeProfile('maximum'),manifest,baseURL=new URL('./',import.meta.url).href,runtimes,statistics={},maxGpuJobs=2,createPool,createCodec,loadModule,blobSourceOptions}={}){
 const injectedResources={budget:Boolean(budget),scheduler:Boolean(scheduler)};
 budget??=new Budget(profile.memoryBudgetBytes);scheduler??=getExecutionScheduler(budget,{maxWorkers:profile.maxWorkers,maxGpuJobs});
 manifest??=await(await fetch(new URL('models/manifest.json',baseURL))).json();
 if(manifest.execution?.startsWith('browser-only')!==true)throw Error('Browser-only extension manifest required');
 const core=new URL('../unified-engine/',import.meta.url),absolute=p=>new URL(p,baseURL).href;
 runtimes??={wasm:{factoryUrl:absolute('runtime/cpu-factory.mjs'),ortUrl:new URL('vendor/m3-ort/ort.wasm.min.mjs',core).href,wasmUrl:new URL('vendor/d2prl/ort-wasm-simd-threaded.wasm',core).href},webgpu:{factoryUrl:absolute('runtime/gpu-factory.mjs'),ortUrl:new URL('vendor/segmentation/ort.all.min.mjs',core).href,wasmUrl:new URL('vendor/segmentation/ort-wasm-simd-threaded.jsep.wasm',core).href}};
 const assets=Object.fromEntries(Object.entries(manifest.assets).map(([k,a])=>[k,{...a,url:absolute(a.url)}])),pools=new Map(),memo=new SharedMemo(budget),modules=new Map();
 if(!createPool&&profile.workingSet?.form==='phone'&&profile.workingSet.narrow===true){
  for(const key of ['models/bfree/encoder.onnx','models/doctamper/doctamper.onnx']){
    const candidate={...assets[key],phoneStages:true};
    if(phoneGraphBudget(candidate)?.path===key){
      assets[key]={...candidate,webgpuOrtURL:'runtime/spai-stream.mjs',
        gpuWorkspaceBytes:Math.min(candidate.gpuWorkspaceBytes,1024*MiB)};
    }
  }
 }
 const doctamperCategories=createDocTamperCategoryCache({budget});
 const spaiEncoder=assets['models/spai/encoder.onnx'];const standard=assets,small=tabletAssets(assets,profile,createPool);
 if(spaiEncoder)spaiEncoder.compactSpai=false;
 const smallId=Symbol('spai-compact'),modelKey=id=>id===smallId?spaiKey:id;
 if(spaiEncoder?.workspaceByBatch){spaiEncoder.effectiveBatchSize=(small||budget.limit>=wideThreshold)&&spaiEncoder.workspaceByBatch[4]?4:1;spaiEncoder.gpuWorkspaceBytes=spaiEncoder.workspaceByBatch[spaiEncoder.effectiveBatchSize];}
 let disposed=false,disposal,codec,codecPromise,codecRetirement,codecUsers=0,comprintStatistics,statisticsActive=0;
 const codecIdleWaiters=new Set();
 const activeModels=new Map();
 const unclaimStatistics=budget.registerReclaimer?.(bytes=>{if(!statisticsActive&&comprintStatistics?.residentBytes&&budget.total()+bytes>budget.limit)comprintStatistics.clear();},{allocationKind:'wasm',owner:'extensions/comprint-statistics',label:'idle-Comprint-statistics'});
 // JPEG disposal awaits its queued native calls. Keep its policy reservation
 // until that acknowledgement; an idle reclaimer cannot count a promise as free.
 const unclaimCodec=budget.registerAsyncReclaimer?.(async({bytes,reason}={})=>{
  if(codecRetirement)await codecRetirement;
  if(!codecUsers&&codec&&(reason==='allocation'||budget.total()+(bytes??0)>budget.limit))await retireCodec();
  return 0; // Policy credit only; no assertion about immediate physical heap GC.
 },{allocationKind:'wasm',owner:'extensions/doctamper-codec',label:'idle-DTD-codec'});
 function stageResident(request){if(request.stage==='statistics')return comprintStatistics?.residentBytes??0;return [...pools].filter(([key])=>assets[modelKey(key)].method===request.method&&(modelKey(key)!==spaiKey||key===(request.compact?smallId:spaiKey))).reduce((n,[,pool])=>n+(pool.slots??[]).reduce((sum,s)=>sum+s.bytes,0),0);}
 const admission=new PipelineAdmission(budget,{prepare:request=>{for(let i=0;i<3;i++){const before=stageResident(request);budget.room(Math.max(0,request.bytes-before));if(before===stageResident(request))return;}budget.room(request.bytes);}});
 async function admit(method,stage,image,{backend,route,compact,signal,onProgress,statisticsBytes}={}){
  const models=new Set();
  const unprotect=()=>{for(const key of models){const count=activeModels.get(key)-1;if(count)activeModels.set(key,count);else activeModels.delete(key);}models.clear();};
  const priority=method==='comprint'?0:2;
  const request=async selected=>{
   const bytes=statisticsBytes??estimatePipelineBytes(method,stage,image,{assets:compact?small:standard,backend:selected,statistics,windowSize:route?.windowSize,maxWorkers:route?.lanes??spaiWorkers(compact,method,selected,profile.maxWorkers),maxGpuJobs:scheduler.capacity?.gpu??maxGpuJobs});
   const acquire=()=>admission.acquire({bytes,label:method+'/'+stage,priority,signal,method,stage,compact,onAdmit:()=>{if(stage==='statistics')statisticsActive++;},onRelease:()=>{unprotect();if(stage==='statistics')statisticsActive--;}});
   try{onProgress?.({method,phase:'pipeline-queued',...(route??{}),plannedBytes:bytes,stage,backend:selected});}catch{}
   try{return {...await acquire(),backend:selected};}
   catch(error){
    // A real synchronous room refusal may be resolved by an idle owner whose
    // close requires an acknowledgement. Retry this admission once, after its
    // existing reservation has actually retired. An impossible plan never trims.
    if(error.code==='MEMORY_LIMIT'&&bytes>budget.limit){error.details={...error.details,admissionScope:'fixed'};throw error;}
    if(error.code!=='MEMORY_LIMIT'||!budget.reclaim)throw error;
    await budget.reclaim(Math.max(0,bytes-stageResident({method,stage,compact})),{signal,owner:'extensions/'+method});
    return {...await acquire(),backend:selected};
   }
  };
  let lease;
  try{lease=await request(backend);}
  catch(error){
   if(error.code!=='MEMORY_LIMIT'||stage!=='neural'||backend==='cpu')throw error;
   if(compact&&method==='spai'&&spaiGrid(image)>spaiWindow&&(backend==='auto'||backend==='webgpu')){
    aborted(signal);
    const available=Math.max(0,Math.min(budget.limit,budget.limit-budget.total()+stageResident({method,stage,compact})));
    const estimate=(maxWorkers,windowSize)=>estimatePipelineBytes(method,stage,image,
      {assets:small,backend,statistics,maxWorkers,windowSize});
    const normal=spaiWorkers(compact,method,backend,profile.maxWorkers);
    const requestedBytes=estimate(normal,spaiWindow);
    const next=spaiPreparation(available,normal,estimate);
    const details={requested:backend,requestedBytes,budgetBytes:budget.limit,availableBytes:available};
    if(next&&next.bytes<requestedBytes){
     route={...details,reason:'spai-preparation',windowSize:next.size,
      lanes:next.lanes,plannedBytes:next.bytes,effective:backend};
     try{lease=await request(backend);}
     catch(retry){if(retry.code!=='MEMORY_LIMIT'||backend!=='auto')throw retry;}
    }
    if(!lease&&backend==='auto'){
     route={...details,effective:'cpu',reason:'spai-gpu-headroom',
      plannedBytes:estimatePipelineBytes(method,stage,image,{assets:small,backend:'cpu',statistics,maxWorkers:normal})};
    }
   }
   if(!lease){
    if(backend!=='auto')throw error;
    lease=await request('cpu');
   }
   if(route)lease={...lease,spaiAdmission:route};
  }
  return {...lease,compact,useModel:key=>{if(models.has(key))return;if(method==='spai')unprotect();models.add(key);activeModels.set(key,(activeModels.get(key)??0)+1);}};
 }
 const metrics={imageDigests:0,analyses:0,neuralCalls:0,neuralCacheHits:0,backendExecutions:[]};
 function live(){if(disposed)throw Error('Extension disposed');}
 function poolFor(id,assets=id===smallId?small:standard){live();const key=modelKey(id);if(!pools.has(id)){const assetRuntimes=assets[key].webgpuOrtURL?{...runtimes,webgpu:{...runtimes.webgpu,ortUrl:absolute(assets[key].webgpuOrtURL)}}:runtimes;const options={assets,runtimes:assetRuntimes,resourceOwner:'extensions/'+assets[key].method,workerFactory:()=>new Worker(new URL('neural-worker.js',baseURL),{type:'module'})};const pool=createPool?createPool(budget,profile,options):new NeuralGraphPool(budget,profile,options);if(pool.reclaim){const reclaim=pool.reclaim.bind(pool);pool.reclaim=(bytes,kind)=>{if(!activeModels.has(id))return reclaim(bytes,kind);};}pools.set(id,pool);}return pools.get(id);}
 async function moduleFor(method){if(!modules.has(method)){const pending=Promise.resolve().then(()=>loadModule?loadModule(method):import(new URL(method==='comprint'?'comprint-statistics.js':method+'.js',baseURL)));modules.set(method,pending);pending.catch(()=>{if(modules.get(method)===pending)modules.delete(method);});}return modules.get(method);}
 async function codecFor(){
  live();if(codecRetirement)await codecRetirement;live();
  if(!codecPromise){
   const pending=(async()=>{
    const factory=createCodec??(await import(new URL('doctamper-codec.js',baseURL))).createDoctamperCodec;live();const release=budget.reserve(128*MiB);
    try{const created=await factory();if(disposed){await created.dispose();throw Error('Extension disposed');}codec={value:created,release};return created;}
    catch(error){release();throw error;}
   })();
   codecPromise=pending;pending.catch(()=>{if(codecPromise===pending)codecPromise=undefined;});
  }
  return codecPromise;
 }
 function retireCodec(){
  if(codecRetirement)return codecRetirement;
  if(codecUsers||!codec)return Promise.resolve();
  const retired=codec;codec=undefined;codecPromise=undefined;
  const pending=Promise.resolve().then(async()=>{try{await retired.value.dispose();}finally{retired.value=undefined;retired.release();}});
  codecRetirement=pending;pending.finally(()=>{if(codecRetirement===pending)codecRetirement=undefined;}).catch(()=>{});return pending;
 }
 function releaseCodecUser(){
  if(--codecUsers===0){for(const resolve of codecIdleWaiters)resolve();codecIdleWaiters.clear();budget.notifyReclaimable?.();}
 }
 async function borrowCodec(){
  // A bounded preparation retains workingDCT for later tiles. Protect the
  // complete DTD producer, including preparation release and pending prefetch.
  codecUsers++;
  try{const value=await codecFor();let released=false;return {value,release:()=>{if(released)return;released=true;releaseCodecUser();}};}
  catch(error){releaseCodecUser();throw error;}
 }
 async function disposeCodec(){
  if(codecUsers)await new Promise(resolve=>codecIdleWaiters.add(resolve));
  await retireCodec();
 }
 function assetPath(asset){const path=typeof asset==='string'?asset:asset?.url??asset?.path;const found=Object.keys(assets).find(key=>key===path||assets[key].url===path||assets[key].sha256===asset?.sha256);if(!found)throw Error('Unregistered extension model '+path);return found;}
 async function inference(asset,feeds,{backend,signal,onProgress,scope,execution,pipeline,cache=true}={}){
  live();aborted(signal);const key=assetPath(asset),id=pipeline?.compact&&key===spaiKey?smallId:key;
  const a=(id===smallId?small:assets)[key];pipeline?.useModel(id);metrics.neuralCalls++;
  const pool=poolFor(id),gpu=backend==='webgpu'||backend==='auto'&&!pool.cpuOnly&&!pool.cpuGraphs?.has(key);
  const count=key==='models/spai/encoder.onnx'?(feeds.x?.dims[0]??1):1,workspaceBytes=gpu?(a.workspaceByBatch?.[count]??a.gpuWorkspaceBytes??a.workspaceBytes):a.workspaceBytes,outputBytes=key==='models/spai/encoder.onnx'?Math.max(a.outputBytes??16*MiB,count*1096*4):(a.outputBytes??16*MiB);
  if(!cache){
   const result=await pool.run(key,feeds,{backend,signal,onProgress,workspaceBytes,outputBytes,gpuWasmWorkspaceBytes:a.gpuWasmWorkspaceBytes,cpuWorkspaceBytes:a.workspaceBytes});
   try{validateOutputs(result.result);execution.push({model:key,modelSha256:a.sha256,...result.metrics});metrics.backendExecutions.push({model:key,provider:result.metrics.provider,milliseconds:result.metrics.milliseconds});if(metrics.backendExecutions.length>256)metrics.backendExecutions.shift();Object.defineProperty(result.result,'release',{value:result.release,enumerable:false});return result.result;}catch(error){result.release();throw error;}
  }
  const identities=await Promise.all(Object.entries(feeds).sort(([a],[b])=>a.localeCompare(b)).map(async([name,t])=>[name,t.dims,t.type??'float32',await digest(t.data)]));aborted(signal);
  const cacheKey='v1/'+a.sha256+'/'+backend+'/'+JSON.stringify(identities);if(budget.get('extensions/network/'+cacheKey))metrics.neuralCacheHits++;
  return scope.get(cacheKey,async sharedSignal=>{
   live();aborted(sharedSignal);const result=await pool.run(key,feeds,{backend,signal:sharedSignal,onProgress,workspaceBytes,outputBytes,gpuWasmWorkspaceBytes:a.gpuWasmWorkspaceBytes,cpuWorkspaceBytes:a.workspaceBytes});
   // The pool lease remains owned through memo admission, including failures.
   try{validateOutputs(result.result);execution.push({model:key,modelSha256:a.sha256,...result.metrics});metrics.backendExecutions.push({model:key,provider:result.metrics.provider,milliseconds:result.metrics.milliseconds});if(metrics.backendExecutions.length>256)metrics.backendExecutions.shift();return memo.own(result.result,result.release);}catch(error){result.release();throw error;}
  });
 }
 async function analyzeOne(image,method,{backend='auto',signal,onProgress,identity,retainSourceBuffers}={}){
  aborted(signal);const start=performance.now(),prefix='extensions/'+identity,usage={reused:false},scope=memo.scope(prefix,{signal,usage}),execution=[];let handedOff=false;
  try{
   const jpegIdentity=method==='doctamper'&&image.encodedBytes?await digest(image.encodedBytes):'';
   const prepKey='prepare/'+method+'/v2/'+(method==='doctamper'?JSON.stringify([image.sourceFormat,image.exifOrientation,jpegIdentity]):'');
   let route;
   const compact=method==='spai'&&compactEncoder(standard[spaiKey],profile,budget,createPool);
   const assets=compact?small:standard,spaiEncoder=assets[spaiKey];
   let lanes=spaiWorkers(compact,method,backend,profile.maxWorkers),windowSize=spaiWindow;
   const stream=compact&&spaiGrid(image)>spaiWindow;
   const resultKey='result/'+prepKey+'/'+backend+'/'+JSON.stringify(Object.values(assets).filter(a=>a.method===method).map(a=>a.sha256));
   // Lookup the finished result before loading a module or preparing FFT/DCT.
   const result=await scope.get(resultKey,async workSignal=>{
    const releaseSource=image.retainAnalysisSource?.();let releaseBuffers;
    try{
    releaseBuffers=retainSourceBuffers?.();
    const work=memo.scope(prefix,{signal:workSignal,usage}),neural=memo.scope('extensions/network',{signal:workSignal,usage}),localMemo=new Map();let pipeline,preparedRelease,workingRelease,resultRelease,codecUseRelease;
    try{
     const dtdNoInference=method==='doctamper'&&Array.isArray(image.doctamperNativeContexts)&&!image.doctamperNativeContexts.some(c=>c.evaluable);
     if(!dtdNoInference){
      const requested=backend;
      backend=await resolveNativeGpuBackend(requested,workSignal);
      aborted(workSignal);live();
      const primary=method==='spai'?(compact?smallId:spaiKey):Object.keys(assets).find(key=>assets[key].method===method);
      const pool=pools.get(primary);
      if(backend!=='cpu')pool?.beginGpuAnalysis?.();
      if(backend==='auto'&&(pool?.cpuOnly||pool?.cpuGraphs?.has(modelKey(primary))))backend='cpu';
      if(requested==='auto'&&backend==='cpu')onProgress?.({method,phase:'gpu-admission',requested,effective:'cpu',
       reason:nativeGpuAdmission().reason??'graph-unavailable'});
      if(compact&&method==='spai'&&requested==='auto'&&(!stream||backend==='cpu')){
       route=spaiRoute(compact,method,requested,budget.limit,backend!=='cpu',
        selected=>estimatePipelineBytes(method,'neural',image,{assets,backend:selected,statistics,maxWorkers:lanes}));
      }
      pipeline=await admit(method,'neural',image,{backend:route?.effective??backend,route,compact,signal:workSignal,onProgress});
      if(pipeline.spaiAdmission){
       route=pipeline.spaiAdmission;
       lanes=route.lanes??lanes;windowSize=route.windowSize??windowSize;
      }
      backend=pipeline.backend??backend;
     }
     const gpu=backend==='webgpu'||backend==='auto';
     const concurrency=method==='comprint'&&gpu?Math.max(1,Math.min(2,profile.maxWorkers,
       scheduler.capacity?.cpu??profile.maxWorkers,scheduler.capacity?.gpu??maxGpuJobs)):1;
     const mod=await moduleFor(method);aborted(workSignal);let prepared;const bounded=!image.data||image.width*image.height>4_000_000;
     if(method==='comprint'&&!bounded)prepared=await work.get(prepKey,()=>mod.prepareComprintInput(image.data,image.width,image.height));
     else if(method==='comprint')prepared={width:image.width,height:image.height};
     else if(method==='doctamper'&&image.doctamperNativeContexts){
      prepared={image};if(image.doctamperNativeContexts.some(c=>c.evaluable)){const borrowed=await borrowCodec();codecUseRelease=borrowed.release;prepared.codec=borrowed.value;}
     }else if(method==='doctamper'&&bounded&&mod.prepareBounded){
      const borrowed=await borrowCodec(),currentCodec=borrowed.value;codecUseRelease=borrowed.release;prepared=await mod.prepareBounded(image,{signal:workSignal,onProgress,budget,scheduler,workingDCT:currentCodec.workingDCT,nativeCategorySource:currentCodec.nativeCategorySource,getTemporarySession:image.getTemporarySession});preparedRelease=()=>prepared.release?.();
     }else if(method==='doctamper'){
      const borrowed=await borrowCodec(),currentCodec=borrowed.value;codecUseRelease=borrowed.release;
      prepared=await work.get(prepKey,sharedSignal=>mod.prepare(image,{memo:localMemo,signal:sharedSignal,onProgress,workingDCT:currentCodec.workingDCT,nativeDCT:currentCodec.nativeDCT}));
     }else prepared=await work.get(stream?'stream'+windowSize+'/'+prepKey:prepKey,async sharedSignal=>{
      const nested=memo.scope(prefix,{signal:sharedSignal,usage});
      try{const value=await mod.prepare(image,{...(stream?{streaming:true,batchSize:windowSize}:{}),memo:localMemo,signal:sharedSignal,onProgress,digest:identity,scheduler,budget,maxWorkers:lanes,encoderBatchSize:method==='spai'&&gpu?(spaiEncoder?.effectiveBatchSize??1):1});return memo.own(value,nested.release);}
      catch(error){nested.release();throw error;}
     });
     const calls={loadSession:async(id,path)=>({path,id}),infer:(asset,feeds,options={})=>inference(asset?.path??asset,feeds,{backend,signal:workSignal,onProgress,scope:neural,execution,pipeline,...options})};
     let result;
     if(stream){
      if(!prepared.streaming||prepared.batchSize!==windowSize||prepared.patch_count!==spaiGrid(image))throw Error('Unexpected SPAI window plan');
      workingRelease=budget.reserve(prepared.patch_count*spaiFeatureBytes);
     }
     if(method==='bfree'||method==='spai')result=await mod.runPrepared(prepared,calls,{memo:localMemo,signal:workSignal,onProgress,source:image,scheduler,budget,maxWorkers:lanes,encoderBatchSize:method==='spai'&&gpu?(spaiEncoder?.effectiveBatchSize??1):1});
     else if(method==='doctamper'&&image.doctamperNativeContexts)result=await runDocTamperNativeContexts(image,{runtime:{infer:calls.infer},asset:'models/doctamper/doctamper.onnx',categoryCache:doctamperCategories,nativeCategorySource:prepared.codec?.nativeCategorySource,workingDCT:prepared.codec?.workingDCT,budget,scheduler,signal:workSignal,onProgress});
     else if(method==='doctamper')result=await (bounded&&mod.analyzeBounded?mod.analyzeBounded:mod.analyze)(prepared,{runtime:{infer:calls.infer},asset:'models/doctamper/doctamper.onnx',signal:workSignal,onProgress,budget,render:false});
     else if(method==='comprint'&&image.comprintNativeContexts){
      result=await mod.runComprintNativeContexts(image,{infer:calls.infer,budget,signal:workSignal,onProgress,concurrency,digest:data=>boundedDigest(data,{budget,scheduler,signal:workSignal,onProgress}),memoStatistics:(key,compute)=>work.get('statistics/'+assets['models/comprint/comprint.onnx'].sha256+'/'+key,compute),analyzeContexts:async(contexts,settings)=>{
       pipeline.release();pipeline=undefined;pipeline=await admit(method,'statistics',image,{backend,signal:settings.signal,onProgress});
       if(!comprintStatistics)comprintStatistics=mod.createComprintStatistics({maxWorkers:profile.maxWorkers,...statistics,budget,scheduler});
       return comprintStatistics.analyzeContexts(contexts,settings);
      },beforeRaster:()=>{pipeline?.release();pipeline=undefined;}});
     }     else if(method==='comprint'){
      const plan=bounded&&statistics.chunkedEM!==false&&assets['models/comprint/comprint.onnx']
        ?estimateComprintStatisticsPlan(image.width,image.height,{mainHeapBytes:statistics.mainHeapBytes,maxWorkers:1})
        :null;
      if(plan)comprintSchedule(plan,budget.limit);
      if(bounded)workingRelease=budget.reserve(image.width*image.height*8);
      const fingerprint=await (bounded?mod.runComprintFingerprintSource(image,{infer:calls.infer,asset:'models/comprint/comprint.onnx',signal:workSignal,onProgress,budget,scheduler,maxWorkers:profile.maxWorkers,concurrency}):mod.runComprintFingerprint(prepared,{infer:calls.infer,asset:'models/comprint/comprint.onnx',signal:workSignal,onProgress,budget,scheduler,maxWorkers:profile.maxWorkers,concurrency}));
      if(bounded)preparedRelease=()=>fingerprint.release?.();
      pipeline.release();pipeline=undefined;
      const open=statisticsBytes=>admit(method,'statistics',image,{backend,signal:workSignal,onProgress,statisticsBytes});
      // Keep the accepted fingerprint and the source leases while recovering
      // the admission. A pressure retry here must not reissue neural tiles.
      pipeline=plan?await runWithResourceRecovery(()=>chooseStatistics(plan,budget.limit,open),
        {budget,signal:workSignal,operation:'extensions/comprint/statistics',
         onRecovery:event=>onProgress?.({method,...event})}):await open();
      if(!comprintStatistics)comprintStatistics=mod.createComprintStatistics({maxWorkers:profile.maxWorkers,...statistics,budget,scheduler});
      const fingerprintSha256=await boundedDigest(fingerprint.data,{budget,scheduler,signal:workSignal,onProgress});
      const numerical=await work.get('statistics/comprint/legacy-parallel-v2/'+assets['models/comprint/comprint.onnx'].sha256+'/'+fingerprintSha256,sharedSignal=>comprintStatistics.analyze(bounded?fingerprint.luminance:prepared.luminance,fingerprint.data,image.width,image.height,{signal:sharedSignal,onProgress,segmented:bounded,serialEm:pipeline.serialEm===true,getTemporarySession:image.getTemporarySession,storage:'temporary'}));
      // Finished statistics no longer protect their idle WASM heaps. Permit
      // reclamation before reserving the original-size presentation field.
      pipeline.release();pipeline=undefined;if(bounded){fingerprint.data=null;fingerprint.luminance=null;await preparedRelease?.();preparedRelease=undefined;workingRelease?.();workingRelease=undefined;}
      const mapOwner=allocateOwnedTypedArray(Float64Array,image.width*image.height,{budget,owner:'comprint-result',label:'full-anomaly-map'});let map;
      try{map=mod.rasterComprintMap(numerical.outputs.map.data,numerical.outputs.valid.data,numerical.outputs.range0.data,numerical.outputs.range1.data,image.width,image.height,mapOwner.data);}catch(error){mapOwner.release();throw error;}
      result={method,status:'ok',width:image.width,height:image.height,...(bounded?{tiling:fingerprint.tiling}:{fingerprint}),statistics:numerical,anomaly:{data:map,dims:[image.height,image.width]},semantics:'Compression fingerprint consistency; anomaly is not a forgery probability.'};
      Object.defineProperty(result,'comprintPlaneHash',{value:fingerprintSha256});Object.defineProperty(result,'release',{value:mapOwner.release});
     }else throw Error('Method unsupported');
     resultRelease=result.release;aborted(workSignal);
     // Keep all borrowed neural/intermediate arrays admitted until SharedMemo
     // has admitted the final result, which can alias those same backing stores.
     await preparedRelease?.();preparedRelease=undefined;
     // Kernels have finished: publication must be allowed to retire idle
     // sessions/statistics heaps before admitting large scientific maps.
     pipeline?.release();pipeline=undefined;workingRelease?.();workingRelease=undefined;
     return memo.own(result,()=>{resultRelease?.();workingRelease?.();work.release();neural.release();pipeline?.release();});
    }catch(error){resultRelease?.();await preparedRelease?.();workingRelease?.();work.release();neural.release();pipeline?.release();throw error;}
    finally{codecUseRelease?.();}
    }finally{try{await releaseSource?.();}finally{releaseBuffers?.();}}
   });
   aborted(signal);handedOff=true;
   return {value:{...result,metrics:{totalMs:performance.now()-start,execution,...comprintReceipt(result),...(route?{spaiAdmission:route}:{}),cache:{neural:execution.length===0,stages:usage.reused},memory:budget.snapshot()}},release:scope.release,evict:()=>budget.remove(prefix+'/'+resultKey)};
  }finally{if(!handedOff)scope.release();}
 }
 let blobAnalysis;
 const api={
  capabilities(){const gpuAdmission=nativeGpuAdmission();return {version:manifest.version,execution:'browser-only',methods:Object.keys(manifest.methods),gpu:gpuAdmission.adapter===true,gpuAdmission,cpu:'WebAssembly SIMD and available shared threads',sharedBudget:injectedResources.budget,resourceIntegration:injectedResources,advancedOptionalMethods:[],scheduler:scheduler.snapshot()};},
  async analyze(image,{methods=manifest.default_methods,backend='auto',signal,onProgress,resultMode='owned',onMethodResult}={}){
   live();aborted(signal);const n=image.width*image.height,windowSource=!image.data&&typeof image.readWindow==='function'&&typeof image.sourceSha256==='string';if(!Number.isSafeInteger(n)||n<1||(!windowSource&&(!(image.data instanceof Uint8Array)||image.data.length!==3*n)))throw Error('Decoded RGB8 or identified window source required');if(!methods.length||methods.some(m=>!Object.hasOwn(manifest.methods,m)))throw Error('Only approved lightweight methods are admitted');if(!['owned','borrowed','consumed'].includes(resultMode))throw Error('Unknown result ownership mode');if(resultMode==='consumed'&&typeof onMethodResult!=='function')throw Error('Consumed results require an awaited result consumer');
   const sourceBuffers={data:image.data,encodedBytes:image.encodedBytes},sourceLease=budget.reserve(byteLength(sourceBuffers)),started=performance.now(),holders=[];let outputLease,sourceBacking,handedOff=false;
   // Caller and actual shared producers borrow one admitted owner. Cancelling
   // a subscriber cannot retire buffers still used by a sibling's producer.
   let sourceReferences=1;
   const dropSourceReference=()=>{if(--sourceReferences===0)try{sourceBacking?.();}finally{sourceLease();}};
   const retainSourceBuffers=()=>{if(sourceReferences<1)throw Error('Analysis source owner retired');sourceReferences++;let released=false;return()=>{if(released)return;released=true;dropSourceReference();};};
   try{
    sourceBacking=retainBackings(budget,sourceBuffers,{label:'analysis-source'});if(!windowSource)metrics.imageDigests++;const pixelHash=windowSource?undefined:await digest(image.data);aborted(signal);const identity=[image.width,image.height,windowSource?'source/'+image.sourceSha256+'/'+JSON.stringify(image.decodeProvenance??{}):pixelHash].join('/');metrics.analyses++;
    // Every job settles before finally releases shared inputs, even on abort.
    const jobs=methods.map(async method=>{
     let holder;
     const failed=error=>({method,status:'error',error:{code:error.code??error.name,message:error.message,details:error.details}});
     try{
      holder=await runWithResourceRecovery(()=>analyzeOne(image,method,{backend:typeof backend==='object'?(backend[method]??'auto'):backend,signal,onProgress,identity,retainSourceBuffers}),{budget,signal,operation:'extensions/'+method,onRecovery:event=>onProgress?.({method,...event})});
      if(resultMode==='consumed'){await onMethodResult(holder.value);return {method,status:holder.value.status};}
      holders.push(holder);return holder.value;
     }catch(error){
      let failure=failed(error);
      if(resultMode==='consumed'&&!holder)try{await onMethodResult(failure);}catch(consumerError){failure=failed(consumerError);}
      return failure;
     }finally{if(resultMode==='consumed'&&holder){holder.evict();holder.release();}}
    });
    const results=await Promise.all(jobs);aborted(signal);live();
    let ownedResults;if(resultMode==='consumed'){ownedResults=results;outputLease=()=>{};handedOff=true;}else if(resultMode==='borrowed'){
     ownedResults=results;let released=false;outputLease=()=>{if(released)return;released=true;for(const holder of holders)holder.release();};handedOff=true;
    }else{
     outputLease=budget.reserve(byteLength(results));
     try{ownedResults=structuredClone(results);const backing=retainBackings(budget,ownedResults,{label:'public-analysis-result'}),reservation=outputLease;let released=false;outputLease=()=>{if(released)return;released=true;backing();reservation();};}catch(error){outputLease();outputLease=undefined;throw error;}
    }
    return {release:outputLease,status:results.every(r=>r.status==='ok')?'ok':'partial',ownership:resultMode,source:{width:image.width,height:image.height,...(pixelHash?{rgbSha256:pixelHash}:{originalSha256:image.sourceSha256,decode:structuredClone(image.decodeProvenance)})},results:ownedResults,metrics:{totalMs:performance.now()-started,memo:{...memo.metrics},pool:[...pools].map(([model,p])=>({model:modelKey(model),...(model===smallId?{compactSpai:true}:{}),...p.snapshot()})),execution:scheduler.snapshot(),pipelines:admission.snapshot(),memory:budget.snapshot()}};
   }finally{if(!handedOff)for(const holder of holders)holder.release();dropSourceReference();}
  },
  /** Caller retains the original core source until this promise settles. The
   * adapter publishes borrowed numerical results and owns release afterwards. */
  analyzeSource(source,options={}){
   const d=source.surface?.descriptor??source.descriptor??source;
   const read=source.readWindow?.bind(source)??source.surface?.readWindow?.bind(source.surface);
   return api.analyze({width:d.width,height:d.height,readWindow:read,retainAnalysisSource:source.retainAnalysisSource?.bind(source),sourceSha256:source.sourceSha256??source.sha256,sourceFormat:source.sourceFormat??source.provenance?.format,source:source.source??source.sourceFile,sourceBlob:source.sourceBlob??source.blob,encodedBytes:source.encodedBytes,exifOrientation:source.exifOrientation??source.provenance?.orientation??1,decodeProvenance:source.decodeProvenance??source.provenance,comprintNativeContexts:source.comprintNativeContexts,doctamperNativeContexts:source.doctamperNativeContexts,doctamperOriginal:source.doctamperOriginal,getTemporarySession:source.getTemporarySession??source.ensureTemporarySession},options);
  },
  /** onDecodedImage borrows a bounded presentation RGB only during its
   * awaited callback. originalWidth/Height and samplingStep identify exact
   * source texels; analysis always reads the full-resolution original. */
  async analyzeBlob(blob,options={}){
   live();aborted(options.signal);
   blobAnalysis??=createBlobSourceAnalysis({...blobSourceOptions,budget,analyzeSource:(source,settings)=>api.analyzeSource(source,settings)});
   return blobAnalysis.analyze(blob,options);
  },
  usefulSnapshot(){const {adapter}=nativeGpuAdmission();return {models:Object.fromEntries(Object.keys(manifest.methods).map(method=>[method,{modelShas:configuredShas(Object.fromEntries(Object.entries(assets).filter(([,a])=>a.method===method))),gpuAvailable:adapter!==true?adapter:[...pools].filter(([key])=>assets[modelKey(key)].method===method).some(([,p])=>p.cpuOnly!==true)?true:[...pools].some(([key])=>assets[modelKey(key)].method===method)?false:undefined}])),phase:'unknown'};},
  snapshot(){return {metrics:structuredClone(metrics),memo:{...memo.metrics},doctamperCategories:doctamperCategories.snapshot(),execution:scheduler.snapshot(),pipelines:admission.snapshot(),memory:budget.snapshot()};},
  async clearCache(){memo.clear();await doctamperCategories.clear();},
  dispose(){
   if(disposal)return disposal;disposed=true;const cleanups=[];
   const clean=fn=>{try{cleanups.push(Promise.resolve(fn()));}catch(error){cleanups.push(Promise.reject(error));}};
   clean(()=>blobAnalysis?.dispose());clean(()=>admission.dispose());clean(()=>unclaimStatistics?.());clean(()=>unclaimCodec?.());clean(()=>memo.dispose());clean(()=>doctamperCategories.dispose());for(const pool of pools.values())clean(()=>pool.dispose());clean(()=>comprintStatistics?.dispose());clean(()=>disposeCodec());
   // The module import may still be pending. Dispose its preprocessing pool as
   // soon as it becomes available, including FFT workers and shared buffers.
   for(const method of ['spai']){const pending=modules.get(method);if(pending)cleanups.push(pending.then(mod=>mod.disposePreprocessing?.(scheduler),()=>{}));}
   if(codecPromise)cleanups.push(codecPromise.catch(()=>{}));
   disposal=Promise.allSettled(cleanups).then(results=>{const failures=results.filter(r=>r.status==='rejected').map(r=>r.reason);if(failures.length)throw new AggregateError(failures,'Extension disposal failed');});return disposal;
  }
 };
 return api;
}

// The two native-size Float32 planes belong to the caller until statistics
// settle. Their reservation cannot be reclaimed at this boundary.
function comprintSchedule(plan,limit){
 const {callerLuminanceFingerprintBytes:held,mainResidentBytes,fitResidentBytes,
   outputGridBytes,minimumBytes,variants}=plan;
 const {featuresCovarianceBytes,projectionBytes,emBytes}=variants[0].phases;
 // Under pressure, retire the Python feature worker *after* global projection.
 // The EM worker already owns the same fit kernel and can finish the grid.
 const serialBytes=Math.max(featuresCovarianceBytes,projectionBytes,
   emBytes-mainResidentBytes,fitResidentBytes+outputGridBytes);
 if(!Number.isSafeInteger(serialBytes)||serialBytes<=0||serialBytes>minimumBytes)
   throw Error('Invalid Comprint statistics plan');
 if(serialBytes+held>limit){
   throw Object.assign(Error('Comprint statistics and native planes exceed the current budget.'),{
     code:'MEMORY_LIMIT',details:{phase:'comprint-statistics',admissionScope:'fixed',
       requestedBytes:serialBytes+held,minimumBytes:serialBytes,budgetBytes:limit,
       availableBytes:Math.max(0,limit-held),planeBytes:held}});
 }
 return {serialBytes,minimumBytes,serial:minimumBytes+held>limit};
}

async function chooseStatistics(plan,limit,open){
 const {serialBytes,minimumBytes,serial}=comprintSchedule(plan,limit);
 if(!serial){
   try{return {...await open(minimumBytes),serialEm:false};}
   catch(error){
     if(error.code!=='MEMORY_LIMIT'||serialBytes===minimumBytes)throw error;
   }
 }
 return {...await open(serialBytes),serialEm:true};
}

// The statistics owner has already hashed the original row-major FP32 bytes.
// No reference to luminance, an image, a typed array or a surface escapes here.
const comprintDtype=new Uint8Array(new Uint16Array([1]).buffer)[0]===1?'f32le':'f32be';
function comprintReceipt(result){
 if(result.method!=='comprint')return {};
 const {width,height,nativeContexts:contexts}=result;
 const header={schema:'sherloq.comprint-fingerprint/1',dtype:comprintDtype,
   width,height,scope:contexts?'contexts':'plane'};
 if(contexts?.length>16)
  return {comprintFingerprint:{...header,omitted:'part-limit',count:contexts.length}};
 if(!contexts&&!result.comprintPlaneHash||contexts&&result.comprintPartHashes?.length!==contexts.length)
  return {};
 const parts=contexts
  ?contexts.map(({x,y,width,height},index)=>({index,x,y,width,height,sha256:result.comprintPartHashes[index]}))
  :[{index:0,x:0,y:0,width,height,sha256:result.comprintPlaneHash}];
 return {comprintFingerprint:{...header,parts}};
}
