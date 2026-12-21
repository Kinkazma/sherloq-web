import "../../runtime-context.js?v=0.33.3";
// Called after RPC acknowledgement, detachment of output owners, and
// retirement of the CPU/GPU lease. Only the unused workspace can move.
// Capture one reservation, never a worker record recycled by a later task.
function attachPointCredit(result,record,budget){
 const workspace=record.releaseWorkspace,resources=record.resources;
 if(!ArrayBuffer.isView(result.points)||!workspace?.split||!resources?.backings||
   resources.lease||record.inputInFlight||record.retirementPending)return;
 // A continuation carries a state vector in addition to the reusable
 // window. Its separate backing (-1) is kept until finishTask. Leave its
 // entire charge in place, even if part was admitted as extra memory.
 let protectedBytes=0;
 if(resources.backings.size){
  const states=resources.backings.get(-1);
  if(resources.backings.size!==1||states?.kind!=='array-buffer'||
     !Number.isSafeInteger(states.bytes)||states.bytes<0)return;
  protectedBytes=states.bytes;
 }
 Object.defineProperty(result,'pointCredit',{value:bytes=>{
  if(bytes>workspace.bytes-protectedBytes||budget.total()>budget.limit)return;
  return workspace.split(bytes);
 }});
}

import {ClassicSiftPagedResources,classicSiftResourceError} from './classic-sift-paged-resources.js';
import {classicSiftRetirement,classicSiftRetireAll,attachClassicSiftCleanup,keepClassicSiftRetirement,forgetClassicSiftRetirement} from './classic-sift-retirement.js';
import {createClassicSiftInputWindow} from './classic-sift-input-window.js';
import {getSiftPreparationGate} from './sift-preparation-gate.js';
import {getExecutionScheduler} from './execution-scheduler.js';
import {EngineError,requireValue,checkAbort,deserializeWorkerError,deserializeEngineError,resourceAllocationKind} from './errors.js';
import {runWithResourceRecovery,reclaimForResourceRecovery} from './resource-recovery.js';
import {installWorkerMessageProtocol} from './worker-message-protocol.js';
const MiB=1024**2,CONTEXT_BYTES=4*MiB;
export class ClassicSiftPool{
 constructor(owner,options){Object.assign(this,options);this.owner=owner;this.records=[];this.scheduler=getExecutionScheduler(this.budget,{maxWorkers:owner.profile.maxWorkers});this.resourceOwner??='sift';this.metrics={executions:0,retries:0,peakHeapBytes:0,workers:0,pyramidBuilds:0,pyramidCacheHits:0,failures:[]};this.preparationGate=getSiftPreparationGate(this.budget,owner.profile.maxWorkers);this.sequence=0;this.owner.pools.add(this);}
 async open(count,heap=this.heap,provider=this.provider){for(let i=0;i<count;i++){const rec={heap,provider,worker:null,busy:false};this.records.push(rec);this.owner.workers.add(rec);}requireValue(this.records.length>0,'No SIFT slots');this.unregister=this.budget.registerAsyncReclaimer?.(async()=>{let freed=0;for(const rec of this.records)if(!rec.busy&&!rec.retiring&&rec.worker){const before=this.budget.total();await this.stopRecord(rec);freed+=Math.max(0,before-this.budget.total());}return freed;},{owner:this.resourceOwner,allocationKind:'wasm',priority:30});}
 async finishTask(rec,{idle=true}={}){await rec.releasePreparation?.();rec.releasePreparation=null;await rec.resources?.close();rec.resources=null;await rec.admissionLease?.release();rec.admissionLease=null;await rec.releaseWorkspace?.();rec.releaseWorkspace=null;await rec.releaseInput?.();rec.releaseInput=null;rec.reusableInputData=null;rec.inputWindow?.park();if(idle){rec.busy=false;rec.heapBacking?.setReclaimable(true);}}
 cancel(rec){if(rec.rpcActive?.dispatched&&!rec.rpcActive.cancelSent){rec.rpcActive.cancelSent=true;try{rec.protocol.post({kind:'cancel',requestId:rec.rpcActive.id});}catch(error){rec.rpcActive.failure??={primary:error};}}}
 rpc(rec,message,transfer=[]){
  requireValue(!rec.rpcActive,'Concurrent SIFT request');const id=++this.sequence;message={...message,requestId:id};let abort,settled=false;
  const task=new Promise((resolve,reject)=>{const entry={id,failure:rec.parentFailure??null,cancelSent:false,dispatched:false,finish:null};rec.rpcActive=entry;rec.lastRequest={id,message};
   const finish=(failed,value)=>{if(settled)return;settled=true;this.signal?.removeEventListener('abort',abort);rec.rpcActive=null;if(failed)reject(value);else resolve(value);};entry.finish=finish;
   const fail=error=>{entry.failure??={primary:error};this.cancel(rec);};
   rec.protocol=installWorkerMessageProtocol(rec.worker,async data=>{
    if(data.resourceEvent){if(data.resourceEvent.action==='submitted'){this.metrics.gpuSubmissions=(this.metrics.gpuSubmissions??0)+1;try{this.onProgress?.({phase:'extracting',fraction:0,gpuSubmitted:true,extractionBackend:'webgpu'});}catch(error){fail(error);}return;}requireValue(data.resourceEvent.action==='heap'&&Number.isSafeInteger(data.resourceEvent.bytes)&&data.resourceEvent.bytes<=rec.heap,'Invalid SIFT heap report');rec.heapBytes=data.resourceEvent.bytes;rec.heapBacking?.materialize(data.resourceEvent.bytes);return;}
    if(data.resourceRequest){const request=data.resourceRequest;try{await rec.resources.message(request);rec.protocol.post({resourceReply:{id:request.id}});}catch(error){try{rec.protocol.post({resourceReply:{id:request.id,error:classicSiftResourceError(error)}});}catch(postError){fail(error);throw postError;}}return;}
    if(Object.hasOwn(data,'shutdownAck')){requireValue(rec.shutdown&&data.shutdownAck===rec.shutdown.token,'Unexpected SIFT shutdown ACK');if(Object.hasOwn(data,'error'))rec.shutdown.reject(deserializeEngineError(data.error));else rec.shutdown.resolve();rec.shutdown=null;return;}
    if(Object.hasOwn(data,'protocolError'))throw deserializeEngineError(data.protocolError);
    requireValue(data.requestId===id,'Unexpected SIFT response identity');
    if(data.returnedInput){const returned=data.returnedInput;requireValue(message.reusableInput&&returned.id===message.reusableInput.id&&rec.inputInFlight,'Unexpected SIFT input ACK');rec.inputWindow.takeBack(returned.buffer);delete data.returnedInput;rec.inputInFlight=false;}
    requireValue(!message.reusableInput||!rec.inputInFlight,'SIFT response omitted input ACK');
    if(Object.hasOwn(data,'error')){finish(true,(entry.failure??rec.parentFailure)?(entry.failure??rec.parentFailure).primary:typeof data.error==='string'?deserializeWorkerError(data.error,data.message):deserializeEngineError(data.error));return;}
    const expected={init:'ready',scale:'gray',prepare:'base',detect:'points',refine:'status','refine-batch':'statuses',describe:'descriptors',select:'points'}[message.kind];requireValue(expected&&Object.hasOwn(data,expected),'Unexpected SIFT response');
    if(message.kind!=='init')this.attachResultOwner(rec,data);
    if(entry.failure){finish(true,entry.failure.primary);return;}finish(false,data);
   },{label:'classic-sift-'+message.kind,onFailure:error=>{entry.failure??={primary:error};finish(true,entry.failure.primary);}});
   rec.worker.onerror=event=>{rec.workerFailed=true;rec.protocol.fail(new EngineError('WORKER_FAILED',event.message||'SIFT worker failed'));};
   abort=()=>{entry.failure??={primary:new EngineError('CANCELLED','SIFT request cancelled')};this.cancel(rec);};this.signal?.addEventListener('abort',abort,{once:true});
   if(this.signal?.aborted){finish(true,new EngineError('CANCELLED','SIFT request cancelled'));return;}
   if(message.reusableInput){rec.inputWindow.sent();rec.inputInFlight=true;}
   try{rec.protocol.post(message,transfer);entry.dispatched=true;if(entry.failure)this.cancel(rec);}catch(error){finish(true,error);}
  });rec.rpcPromise=task;void task.finally(()=>{if(rec.rpcPromise===task)rec.rpcPromise=null;}).catch(()=>{});return task;
 }
 attachResultOwner(rec,result){
  const fields=new Map(),ids=new Map();for(const[key,value]of Object.entries(result))if(ArrayBuffer.isView(value)){const id=result.resourceOutputs?.[key];requireValue(Number.isSafeInteger(id)&&id>0,'Missing SIFT output owner');let entry=ids.get(id);if(!entry){entry={bytes:value.buffer.byteLength,id,refs:0,release:null};ids.set(id,entry);}else requireValue(entry.bytes===value.buffer.byteLength,'Aliased SIFT extent differs');fields.set(key,entry);}
  const debt=new Set(ids.values());rec.outputOwners??=new Set();for(const entry of debt){const memory=rec.resources.retainMemory(entry.bytes),backing=rec.resources.adoptBacking(entry.id);entry.release=classicSiftRetirement([()=>backing(),()=>memory()],()=>rec.outputOwners.delete(entry));rec.outputOwners.add(entry);}
  Object.defineProperty(result,'retainOwnership',{value:(...names)=>{const entries=[...new Set((names.length?names:[...fields.keys()]).map(key=>fields.get(key)).filter(Boolean))];for(const entry of entries){requireValue(!entry.release.retired,'SIFT result owner already retired');entry.refs++;}const free=classicSiftRetirement(entries.map(entry=>async()=>{if(entry.refs===1)await entry.release();entry.refs--;}));return()=>free();}});
  result.releaseUnretained=async()=>{await classicSiftRetireAll([...debt].filter(entry=>entry.refs===0).map(entry=>()=>entry.release()));};
 }
 async shutdown(rec){
  this.cancel(rec);await rec.rpcPromise?.catch(()=>{});if(!rec.worker)return;
  if(rec.workerFailed)throw new EngineError('WORKER_MESSAGE_FAILED','SIFT worker disappeared before retirement ACK');
  if(!rec.shutdown){const token=++this.sequence;let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});rec.shutdown={token,resolve,reject,promise};
   // A settled RPC leaves its endpoint alive for the final acknowledged close.
   rec.protocol?.dispose();rec.protocol=installWorkerMessageProtocol(rec.worker,async data=>{
    if(data.resourceRequest){const r=data.resourceRequest;try{await rec.resources.message(r);rec.protocol.post({resourceReply:{id:r.id}});}catch(error){rec.protocol.post({resourceReply:{id:r.id,error:classicSiftResourceError(error)}});}return;}
    if(data.requestId===rec.lastRequest?.id){const last=rec.lastRequest.message;if(data.returnedInput){requireValue(last.reusableInput&&data.returnedInput.id===last.reusableInput.id&&rec.inputInFlight,'Unexpected late SIFT input ACK');rec.inputWindow.takeBack(data.returnedInput.buffer);rec.inputInFlight=false;delete data.returnedInput;}if(!Object.hasOwn(data,'error')&&last.kind!=='init')this.attachResultOwner(rec,data);return;}
    requireValue(Object.hasOwn(data,'shutdownAck')&&data.shutdownAck===token,'Unexpected SIFT shutdown ACK');if(Object.hasOwn(data,'error'))reject(deserializeEngineError(data.error));else resolve();
   },{label:'classic-sift-retirement',onFailure:reject});rec.protocol.post({kind:'shutdown',token});
  }
  const closing=rec.shutdown;let timeout;try{await Promise.race([closing.promise,new Promise((_,reject)=>{timeout=setTimeout(()=>reject(new EngineError('WORKER_MESSAGE_FAILED','SIFT retirement ACK is still pending')),this.retirementTimeoutMs??5000);})]);}finally{clearTimeout(timeout);if(rec.shutdown===closing)rec.shutdown=null;}
  rec.worker.terminate();rec.worker=null;rec.protocol?.dispose();rec.protocol=null;
 }
 async stopRecord(rec){
  if(rec.retiring)return rec.retiring;rec.retirementPending=true;const task=(async()=>{await this.shutdown(rec);if(rec.inputInFlight){await rec.inputWindow.retireAfterChildAck();rec.inputInFlight=false;}await classicSiftRetireAll([...(rec.outputOwners??[])].filter(entry=>entry.refs===0).map(entry=>()=>entry.release()));await this.finishTask(rec);await classicSiftRetireAll([async()=>{await rec.inputWindow?.dispose();rec.inputWindow=null;},async()=>{await rec.contextBacking?.();rec.contextBacking=null;},async()=>{await rec.contextFee?.();rec.contextFee=null;},async()=>{await rec.heapBacking?.();rec.heapBacking=null;},async()=>{await rec.release?.();rec.release=null;}]);if(!rec.release&&!rec.heapBacking){if(rec.heapBytes)this.budget.notifyBackingRelease?.('wasm',rec.heapBytes);rec.heapBytes=0;}if(!rec.contextFee&&!rec.contextBacking&&rec.contextBytes){this.budget.notifyBackingRelease?.('gpu',rec.contextBytes);rec.contextBytes=0;}await rec.pendingOperation?.release();rec.pendingOperation=null;rec.retirementPending=false;})();rec.retiring=task;void task.catch(()=>keepClassicSiftRetirement(this.budget,this)).catch(()=>{});void task.finally(()=>{if(rec.retiring===task)rec.retiring=null;}).catch(()=>{});return task;
 }
 close(){if(this.closing)return this.closing;const task=(async()=>{await classicSiftRetireAll(this.records.map(rec=>()=>this.stopRecord(rec)));await this.unregister?.();this.unregister=null;for(const rec of this.records)this.owner.workers.delete(rec);this.records=[];this.owner.pools.delete(this);forgetClassicSiftRetirement(this.budget,this);})();this.closing=task;void task.catch(()=>keepClassicSiftRetirement(this.budget,this)).catch(()=>{});void task.finally(()=>{if(this.closing===task)this.closing=null;}).catch(()=>{});return task;}
 async execute(rec,make){
  const ownsOperation=!rec.operation,operation=rec.operation??this.budget.beginOperation?.({owner:this.resourceOwner,id:'classic-sift-native-tile'});rec.operation=operation;let stage='prepare';const progress=event=>{if(event.phase==='resource-recovery'){this.metrics.retries++;this.metrics.failures.push({provider:rec.provider,code:event.error.code,message:event.error.message});}try{this.onProgress?.(event);}catch(error){rec.parentFailure??={primary:error};this.cancel(rec);throw error;}};
  try{return await runWithResourceRecovery(async()=>{for(;;){checkAbort(this.signal);if(rec.retiring)await rec.retiring;rec.busy=true;rec.heapBacking?.setReclaimable(false);await this.finishTask(rec,{idle:false});rec.parentFailure=null;operation?.setState('io');stage='prepare';
   let waitingForGpuCredit=false;
   try{
    const workspace=Math.max(0,this.cost(rec.heap,rec.provider)-rec.heap),inputAllowance=Math.min(workspace,this.inputBytes??Math.floor(workspace/4));rec.inputWindow??=createClassicSiftInputWindow({budget:this.budget,owner:this.resourceOwner});
    if(rec.inputWindow.byteLength<inputAllowance){await rec.inputWindow.retire();const admission=await this.scheduler.acquire({cpu:0,bytes:inputAllowance,domains:{'array-buffer':inputAllowance},signal:this.signal,operation,resourceOwner:this.resourceOwner,label:'classic-sift-input'});try{rec.releaseInput=admission.retainMemory(inputAllowance);await rec.inputWindow.ensure(inputAllowance,bytes=>{const free=rec.releaseInput.split(bytes);return free;});}finally{await admission.release();}}
    const allocateInput=(Type,length)=>{requireValue(!rec.reusableInputData,'Only one SIFT input window per tile');return rec.reusableInputData=rec.inputWindow.checkout(Type,length);};const message=await make({allocateInput});checkAbort(this.signal);stage='admission';if(rec.reusableInputData){requireValue(message.input===rec.reusableInputData,'Invalid SIFT borrowed input');message.reusableInput={id:rec.inputSerial=(rec.inputSerial??0)+1,capacityBytes:rec.inputWindow.byteLength};}
    const needsGpu=rec.provider==='webgpu'&&['prepare','detect','refine','refine-batch','describe'].includes(message.kind);if(needsGpu)rec.releasePreparation=await this.preparationGate.acquire({signal:this.signal,operation});
    const newHeap=rec.release?0:rec.heap,newContext=rec.provider==='webgpu'&&!rec.contextFee?CONTEXT_BYTES:0;
    waitingForGpuCredit=needsGpu&&this.retryCreditOnCpu===true;
    const lease=await this.scheduler.acquire({cpu:1,gpu:0,bytes:newHeap+newContext+workspace-inputAllowance,domains:{wasm:newHeap,...(needsGpu?{gpu:workspace}:{})},signal:this.signal,operation,resourceOwner:this.resourceOwner,label:'classic-sift-'+message.kind});
    waitingForGpuCredit=false;rec.admissionLease=lease;
    if(newHeap){rec.release=lease.retainMemory(newHeap);rec.heapBacking=this.budget.registerBacking?.('wasm',rec.heap,{state:'reserved',owner:this.resourceOwner,label:'classic-sift-worker-heap',operation,identity:rec});}
    if(newContext){rec.contextFee=lease.retainMemory(newContext);rec.contextBytes=newContext;rec.contextBacking=this.budget.registerBacking?.('gpu',newContext,{owner:this.resourceOwner,label:'classic-sift-pipelines',operation,identity:rec.contextIdentity??=(Object.freeze({}))});}
    if(workspace>inputAllowance)rec.releaseWorkspace=lease.retainMemory(workspace-inputAllowance);
    rec.resources=new ClassicSiftPagedResources({budget:this.budget,scheduler:this.scheduler,operation,owner:this.resourceOwner,signal:this.signal,onProgress:progress,heapBytes:rec.heap,workspaceBytes:workspace-inputAllowance,memoryReservations:[rec.releaseWorkspace],lease,preparationGate:needsGpu?this.preparationGate:null,onGpuAdmitted:()=>{rec.releasePreparation?.();rec.releasePreparation=null;}});rec.admissionLease=null;
    const inputBytes=Object.values(message).filter(value=>ArrayBuffer.isView(value)&&value!==rec.reusableInputData).reduce((sum,value)=>sum+value.byteLength,0);if(inputBytes)await rec.resources.message({action:'backing',backingId:-1,kind:'array-buffer',bytes:inputBytes,label:'classic-sift-tile-input'});
    if(!rec.worker){stage='init';rec.workerFailed=false;rec.worker=this.workerFactory?this.workerFactory():new Worker(new URL('./classic-sift-paged-worker.js',import.meta.url),{type:'module'});this.metrics.workers=Math.max(this.metrics.workers,this.records.filter(r=>r.worker).length);await this.rpc(rec,{kind:'init',wasm:this.wasm,maximumHeapBytes:rec.heap,provider:rec.provider,layers:this.layers,contrast:this.contrast});}
    stage='compute';this.metrics.executions++;const transfer=message.kind==='select'?[]:[...new Set(Object.values(message).filter(ArrayBuffer.isView).map(a=>a.buffer))],result=await this.rpc(rec,message,transfer);checkAbort(this.signal);await rec.resources.lease?.release();rec.resources.lease=null;this.metrics.peakHeapBytes=Math.max(this.metrics.peakHeapBytes,result.heapBytes??0);this.onWarmReply?.(rec);this.metrics.gaussianProvider=rec.provider;this.metrics.pyramidBuilds+=result.pyramidBuilds??0;this.metrics.pyramidCacheHits+=result.pyramidCacheHits??0;return result;
   }catch(error){let cleanupFailed=false;try{await this.stopRecord(rec);}catch(cleanup){cleanupFailed=true;attachClassicSiftCleanup(error,cleanup);}if(cleanupFailed)throw error;
    if(rec.provider==='webgpu'&&this.backend==='auto'&&(['GPU_UNAVAILABLE','GPU_DEVICE_LOST'].includes(error?.code)||
       waitingForGpuCredit&&!this.signal?.aborted&&error?.code==='MEMORY_LIMIT')){rec.provider='cpu';this.metrics.retries++;this.metrics.failures.push({provider:'webgpu',code:error.code,message:error.message});continue;}if(resourceAllocationKind(error)==='wasm'&&rec.heap<2048*MiB)rec.heap=Math.min(2048*MiB,rec.heap*2);throw error;
   }
  }},{budget:this.budget,signal:this.signal,owner:this.resourceOwner,resourceOperation:operation,operation:'classic-sift-native-tile',phase:()=>stage,onRecovery:progress,onReclaim:progress,onWait:progress,reclaim:event=>reclaimForResourceRecovery(this.budget,event.error,{signal:this.signal,owner:this.resourceOwner,resourceOperation:operation,onReclaim:event.recordReclamation})});}
  finally{if(ownsOperation){rec.operation=null;if(rec.retirementPending)rec.pendingOperation=operation;else await operation?.release();}}
 }
 async run(jobs,make,accept){let cursor=0,failed=false;const work=await Promise.allSettled(this.records.map(async rec=>{while(cursor<jobs.length&&!failed){const i=cursor++,operation=this.budget.beginOperation?.({owner:this.resourceOwner,id:'classic-sift-tile'});rec.operation=operation;let result,hasPrimary=false,primary;
   try{result=await this.execute(rec,hooks=>make(jobs[i],hooks));attachPointCredit(result,rec,this.budget);operation?.setState('io');await runWithResourceRecovery(()=>accept(result,jobs[i]),{budget:this.budget,signal:this.signal,owner:this.resourceOwner,resourceOperation:operation,operation:'classic-sift-publish',onRecovery:this.onProgress,onReclaim:this.onProgress,onWait:this.onProgress});operation?.commit();}
   catch(error){failed=true;hasPrimary=true;primary=error;throw error;}
   finally{let cleanupFailed=false,cleanup;try{await result?.releaseUnretained?.();if(!rec.retirementPending)await this.finishTask(rec);}catch(e){cleanupFailed=true;cleanup=e;}rec.operation=null;try{if(rec.retirementPending)rec.pendingOperation=operation;else await operation?.release();}catch(e){if(!cleanupFailed){cleanupFailed=true;cleanup=e;}}if(cleanupFailed){if(hasPrimary)attachClassicSiftCleanup(primary,cleanup);else throw cleanup;}}
  }}));const failure=work.find(r=>r.status==='rejected');if(failure)throw failure.reason;checkAbort(this.signal);}
}
