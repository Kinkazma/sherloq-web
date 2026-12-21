import "../../runtime-context.js?v=0.33.3";
import {requireValue} from './errors.js';

// Une seule copie privée par couche et Budget. Les workers reçoivent une
// copie structurée dans le crédit du modèle courant, jamais ce tampon.
const owners=new WeakMap();

function ownerFor(budget,pins,layers){
 const observedLayers=Object.keys(pins).length;
 const previous=owners.get(budget);
 if(previous){
  requireValue(previous.counters.layers===layers&&previous.counters.observedLayers===observedLayers,
    'Different graph cache profiles require distinct budgets.');
  return previous;
 }
 const eligible=new Set(Array.from({length:layers},(_,i)=>'micro/layer-'+i));
 const owner=crypto.randomUUID(),entries=new Map(),pending=new Set(),workers=new WeakMap();
 const counters={schema:'forgeryscope-graph-cache/1',owner,layers,observedLayers,
  sequence:0,requested:0,ready:0,unfinished:0,hits:0,hitBytes:0,verifiedLoads:0,verifiedBytes:0,
  sessionInitializations:0,activeReuses:0,sessionReuses:0,verifiedLoadMs:0,hitCheckMs:0,sessionInitializationMs:0,
  stores:0,evictions:0,storeFailures:0,captureFailures:0,residentBytes:0,pendingBytes:0,peakBytes:0,
  wasmWorkers:0,webgpuWorkers:0,wasmCreates:0,webgpuCreates:0,wasmRecreates:0,webgpuRecreates:0,
  wasmRecreateMs:0,webgpuRecreateMs:0,wasmFirstFourRecreates:0,webgpuFirstFourRecreates:0,
  returned:0,actualGpuWork:0,gpuUnobserved:0,workerTimings:0,inferenceMs:0,modelReleaseMs:0,
  inputPreparationMs:0,outputCopyMs:0,hostCopies:0,hostCopyBytes:0,sessionEvictions:0,
  sessionPeakBytes:0,sessionPeakCount:0,sessionLimitBytes:0,peakHeapBytes:0,
  wasmRetirements:0,webgpuRetirements:0,wasmReadmissions:0,webgpuReadmissions:0,
  gpuJobFallbacks:0,gpuModelFallbacks:0,gpuPoolFallbacks:0,
  peakTrackedBytes:0,budgetBytes:budget.limit,peakGpuBytes:0,trackedGpuCalls:0,
  initialCalls:0,initialCreates:0,initialReuses:0,assignmentCalls:0,assignmentCreates:0,
  assignmentReuses:0,otherActive:0,otherGpuWork:0,otherLoadMs:0,otherInferenceMs:0,
  limitBytes:[...eligible].reduce((sum,name)=>sum+pins[name].bytes,0)};
 let epoch=0;
 const permitted=bytes=>!budget.recovering&&!budget.isBackingUnderPressure('array-buffer')&&
   budget.total()+bytes<=budget.limit;
 const key=name=>'forgeryscope/verified/'+owner+'/'+name;
 function releaseFor(bytes){
  // Ne pas jeter une copie si le retrait de toutes les copies ne suffirait
  // même pas à conserver la session. Le Budget peut récupérer plus largement.
  if(budget.total()+bytes>budget.limit+counters.residentBytes)return;
  reclaim(bytes);
 }
 function reclaim(bytes){
  for(const name of entries.keys()){
   if(budget.total()+bytes<=budget.limit)break;
   budget.remove(key(name));
  }
 }
 const unregister=layers?budget.registerReclaimer(reclaim,{allocationKind:'array-buffer',owner:'forgeryscope',
    label:'micro-graphs',priority:Number.MAX_SAFE_INTEGER}):()=>{};
 function store(name,graph){
  const bytes=graph.byteLength,k=key(name);
  let release,retired=false;
  // Ne pas exposer les octets via Budget.get, même aux autres utilisateurs du cache.
  const ticket={byteLength:bytes,onEvict(){
   if(retired||!release)return;
   retired=true;
   if(entries.delete(name)){counters.residentBytes-=bytes;counters.evictions++;}
   const freed=release();
   if(freed)budget.notifyBackingRelease('array-buffer',freed);
  }};
  try{
   release=budget.registerBacking('array-buffer',bytes,{owner:'forgeryscope',label:name,reclaimable:true,identity:graph.buffer});
   if(!budget.put(k,ticket)){ticket.onEvict();return;}
   entries.set(name,graph);counters.residentBytes+=bytes;counters.stores++;
  }catch{
   counters.storeFailures++;
   // Le Budget peut avoir appelé onEvict lui-même lors du refus. On ne
   // retire que notre propre entrée et son crédit. L'inférence reste prête.
   if(budget.cache.get(k)===ticket)budget.remove(k);
   ticket.onEvict();
  }
 }
 function clear(){
  epoch++;
  for(const name of entries.keys())budget.remove(key(name));
 }
 function request(name,asset,active,hostSpare=0,worker,provider,sessionBytes=0){
  const pin=Object.hasOwn(pins,name)&&pins[name];
  if(!pin||pin.sha256!==asset.sha256||pin.bytes!==asset.bytes||asset.graphTransform!==undefined||
     typeof asset.url!=='string')return;
  const {sha256,bytes}=pin,issued=epoch;
  counters.requested++;
  const allowed=eligible.has(name);
  let hit=allowed&&!active&&entries.has(name),offered=false;
  counters.sessionLimitBytes=Math.max(counters.sessionLimitBytes,sessionBytes);
  if(provider==='webgpu'||provider==='wasm')counters[provider+'LastCacheBytes']=sessionBytes;
  counters.peakTrackedBytes=Math.max(counters.peakTrackedBytes,budget.total());
  const claim=allowed&&!active&&!hit&&!pending.has(name)&&hostSpare>=bytes&&permitted(bytes);
  let closed=false,measured=false;
  // Le suivi suit l'objet Worker, y compris si un même slot en change.
  // Il ne retient ni session, ni worker, ni donnée d'entrée.
  const known=worker&&typeof worker==='object'&&['wasm','webgpu'].includes(provider);
  if(claim){
   // Le second tampon hôte du modèle est déjà financé par le slot actif.
   // Le cache ne réserve rien tant que le worker n'a pas rendu cette copie.
   pending.add(name);
   counters.pendingBytes+=bytes;
   counters.peakBytes=Math.max(counters.peakBytes,counters.pendingBytes+counters.residentBytes);
  }
  function finish(ok=false){
   if(closed)return;
   closed=true;
   if(!ok)counters.unfinished++;
   if(claim){pending.delete(name);counters.pendingBytes-=bytes;}
  }
  function offer(){
   requireValue(hit&&!offered&&!closed,'Unexpected micro graph transfer.');
   offered=true;
   const graph=entries.get(name);
   if(!graph){hit=false;return;}
   counters.hostCopies++;counters.hostCopyBytes+=bytes;
   return graph;
  }
  return {
   get envelope(){
    return {sha256,save:!!claim,...(hit?(sessionBytes?{defer:true}:{graph:offer()}):{})};
   },
   supply(digest){
    requireValue(sessionBytes>0&&digest===sha256,'Unexpected micro graph request.');
    return offer();
   },
   ready(receipt){
    requireValue(!closed&&receipt?.sha256===sha256&&['active','session','verified','cache'].includes(receipt.source),
      'Missing micro graph receipt.');
    const {source,graph,loadMs,creationMs}=receipt;
    if(source==='cache'||source==='verified'){
     requireValue((source==='cache')===hit&&(!hit||offered)&&Number.isFinite(loadMs)&&loadMs>=0&&Number.isFinite(creationMs)&&creationMs>=0,
       'Invalid micro graph loading receipt.');
     if(graph!==undefined)requireValue(claim&&source==='verified'&&graph instanceof Uint8Array&&
       graph.buffer instanceof ArrayBuffer&&graph.byteLength===bytes&&graph.buffer.byteLength===bytes,
       'Invalid captured micro graph.');
     if(receipt.captureFailed)counters.captureFailures++;
     if(hit){counters.hits++;counters.hitBytes+=bytes;counters.hitCheckMs+=loadMs;}
     else{counters.verifiedLoads++;counters.verifiedBytes+=bytes;counters.verifiedLoadMs+=loadMs;}
     counters.sessionInitializations++;counters.sessionInitializationMs+=creationMs;
     if(known){
      let seen=workers.get(worker);
      if(!seen){
       seen=new Set();workers.set(worker,seen);counters[provider+'Workers']++;
      }
      counters[provider+'Creates']++;
      const signature=provider+'/'+sha256;
      if(seen.has(signature)){
       counters[provider+'Recreates']++;counters[provider+'RecreateMs']+=creationMs;
       if(/^micro\/layer-[0-3]$/.test(name))counters[provider+'FirstFourRecreates']++;
      }
      seen.add(signature);
     }
    }else if(source==='active')counters.activeReuses++;
    else counters.sessionReuses++;
    counters.ready++;finish(true);
    // Admission synchrone uniquement sur le crédit toujours libre. Si un
    // autre calcul a été admis entre-temps, la copie reste sans propriétaire.
    if(graph&&claim&&source==='verified'&&issued===epoch&&permitted(bytes))store(name,graph);
    if(graph)delete receipt.graph;
   },
   returned(result){
    if(measured)return;
    measured=true;counters.returned++;
    const record=result.runtimeLifecycle?.sessionCache;
    if(record){
     counters.sessionPeakBytes=Math.max(counters.sessionPeakBytes,record.bytes);
     counters.sessionPeakCount=Math.max(counters.sessionPeakCount,record.sessions);
     const seen=workers.get(worker);
     if(seen){
      counters.sessionEvictions+=Math.max(0,record.evictions-(seen.evictions??0));
      seen.evictions=record.evictions;
     }
    }
    if(Number.isSafeInteger(result.heapBytes))counters.peakHeapBytes=Math.max(counters.peakHeapBytes,result.heapBytes);
    if(result.gpuMemory){
     counters.trackedGpuCalls++;
     counters.peakGpuBytes=Math.max(counters.peakGpuBytes,result.gpuMemory.peakBufferBytes);
    }
    if(result.gpuExecution?.actualGpuWork===true)counters.actualGpuWork++;
    if(provider==='webgpu'&&result.gpuExecution?.observed!==true)counters.gpuUnobserved++;
    const fields=['inferenceMs','modelReleaseMs','inputPreparationMs','outputCopyMs'];
    if(fields.every(k=>Number.isFinite(result.timings?.[k])&&result.timings[k]>=0)){
     for(const k of fields)counters[k]+=result.timings[k];
     counters.workerTimings++;
    }
   },
   close:finish
  };
 }
 // Garder les projections et affectations séparées des neuf couches.
 function recordModel(name,result){
  const stage=name==='micro/initial'?'initial':/^micro\/assignment-[0-8]$/.test(name)?'assignment':null;
  const runtime=result.runtimeLifecycle;
  if(!stage||typeof runtime?.sessionCreated!=='boolean')return;
  counters[stage+'Calls']++;
  if(runtime.sessionCreated)counters[stage+'Creates']++;
  else if(runtime.sessionCache?.currentHit)counters[stage+'Reuses']++;
  else counters.otherActive++;
  if(result.gpuExecution?.actualGpuWork===true)counters.otherGpuWork++;
  if(Number.isFinite(result.timings?.modelLoadMs))counters.otherLoadMs+=result.timings.modelLoadMs;
  if(Number.isFinite(result.timings?.inferenceMs))counters.otherInferenceMs+=result.timings.inferenceMs;
 }
 let reporter;
 function releaseBuffers(token){
  if(token===reporter)recordBuffers();
 }
 function recordBuffers(memory,failed=false,details,token){
  if(!failed)reporter=memory?token:undefined;
  const prefix=failed?'failedGpu':'lastGpu';
  if(failed){
   // The allocator's refusal and the later catch snapshot can differ.
   // Do not mix pending releases with the size of the attempted buffer.
   for(const k of ['requestedBytes','liveBytes','pendingBytes','maximumBytes']){
    const key='refusedGpu'+k[0].toUpperCase()+k.slice(1);
    delete counters[key];
    if(details?.admissionScope==='worker'&&details.allocationKind==='gpu'&&
       Number.isSafeInteger(details[k])&&details[k]>=0)counters[key]=details[k];
   }
  }
  for(const [suffix,field] of [['LiveBytes','liveBufferBytes'],['PendingBytes','pendingBufferBytes'],
      ['LimitBytes','maximumBytes'],['Created','createdBuffers'],['Destroyed','destroyedBuffers']]){
   const value=memory?.[field];
   if(Number.isSafeInteger(value)&&value>=0)counters[prefix+suffix]=value;
   else delete counters[prefix+suffix];
  }
 }
 function recordFault(kind,provider,name,stage,reason){
  const key=kind==='retire'?provider+'Retirements':
      ({model:'gpuModelFallbacks',pool:'gpuPoolFallbacks',job:'gpuJobFallbacks'})[kind];
  if(!Object.hasOwn(counters,key))return;
  counters[key]++;
  const model=typeof name==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,55}$/.test(name)?name.replaceAll('/','.'):'unknown';
  counters.lastGraphIssue={kind,provider,model,stage,
    reason:typeof reason==='string'&&/^[A-Z_]{1,48}$/.test(reason)?reason:'UNKNOWN'};
 }
 const shared={refs:0,counters,clear,request,unregister,recordModel,recordFault,recordBuffers,releaseBuffers,releaseFor};
 owners.set(budget,shared);return shared;
}

export function attachMicroGraphs(budget,pins,layers=Object.keys(pins).length){
 const shared=ownerFor(budget,pins,layers),{counters,request,clear}=shared;
 shared.refs++;
 let disposed=false,lastReport=-1;
 const snapshot=()=>({...counters,sequence:++counters.sequence,peakAccountedBytes:budget.snapshot().peakAccountedBytes});
 return {
  request,clear,snapshot,recordModel:shared.recordModel,recordFault:shared.recordFault,
  recordBuffers:shared.recordBuffers,releaseBuffers:shared.releaseBuffers,releaseFor:shared.releaseFor,
  readmitted(provider){counters[provider+'Readmissions']++;},
  observe(callback){
   if(!callback)return;
   return event=>{
    // Ajouter une mesure au message existant sans toucher à la progression
    // ni à la phase retenue par le gestionnaire des reprises.
    if(event.phase==='complete'||(event.phase==='inference'&&counters.ready>0&&
        (lastReport<0||counters.ready-lastReport>=128))){
     lastReport=counters.ready;
     return callback({...event,graphCache:snapshot()});
    }
    return callback(event);
   };
  },
  dispose(){
   if(disposed)return;
   disposed=true;
   if(--shared.refs===0){clear();shared.unregister();owners.delete(budget);}
  }
 };
}
