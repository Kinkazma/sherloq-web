import {d2prlInputSide} from './input-side.js';
import {d2prlRoleAsset} from './role-spatial.js';
import {roleModelWorkspaceBytes} from './role-model.js';
import {validateRoleRuntime,validateRoleHeap} from './role-runtime.js';
import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';
import {getExecutionScheduler} from '../../src/execution-scheduler.js';
// Private fixed448 ONNX role heads, with a cancellable single-threaded worker.
// The isolated pinned factory caps instantiated memory at512MiB. Numerical
// WASM code stays identical. Reserve the cap, report actual capacity, never RSS.
import {requireValue, checkAbort, EngineError, deserializeEngineError} from '../../src/errors.js';
export function createBoundedRoles({inputSide=448,budget, model, modelUrl, ortUrl, wasmPath, runtime, runtimeFactoryUrl}) {
  requireValue(budget && Number.isInteger(model?.modelBytes) && model.modelBytes > 0 && model.modelBytes <= 32 * 1024 ** 2 && /^[0-9a-f]{64}$/.test(model.modelSha256), 'Pinned role model required');
  const SIDE=d2prlInputSide(inputSide);runtime=validateRoleRuntime(runtime,model);({model,modelUrl}=d2prlRoleAsset(model,modelUrl,SIDE));requireValue(typeof runtimeFactoryUrl === 'string', 'Pinned bounded ORT factory URL');
  if(SIDE===448 && runtime.runtimeId==='ort130-wasm-256mib-d2prl' &&
      budget.registerReclaimer && budget.registerBacking && budget.subscribe)
    return reusableRoles({SIDE,budget,model:structuredClone(model),modelUrl,ortUrl,wasmPath,runtime,runtimeFactoryUrl});
  let busy = false, disposed = false;
  return {
    async run({rgb, coordinates, union}, {signal,onInference,onProgress} = {}) {
      if (busy) throw new EngineError('BUSY', 'Role worker busy');
      const inputs = {rgb, x_cor: coordinates?.zm?.x, y_cor: coordinates?.zm?.y, x_cor2: coordinates?.cnn?.x, y_cor2: coordinates?.cnn?.y, union};
      requireValue(!disposed && Object.entries(inputs).every(([name, a]) => a instanceof Float32Array && a.length === (name === 'rgb' ? 3 : 1) * SIDE ** 2), 'Role448 inputs'); checkAbort(signal); busy = true;
      let worker, admitted, outputRelease, complete = false, abort,protocol;const modelBackings=new Map();
      try {
        const inputBytes = Object.values(inputs).reduce((n, a) => n + a.byteLength, 0), outputBytes = 2 * SIDE ** 2 * 4;
        const lease=await getExecutionScheduler(budget).acquire({cpu:1,bytes:runtime.memoryMaximumBytes + roleModelWorkspaceBytes(model.modelBytes) + 2 * inputBytes + 3 * outputBytes,signal,resourceOwner:'d2prl',label:'d2prl-roles-bounded'});admitted=lease.release;outputRelease=lease.retainMemory(outputBytes);
        worker = new Worker(new URL('./roles-bounded-worker.js', import.meta.url), {type: 'module'});
        const output = await new Promise((resolve, reject) => {
          abort = () => reject(new EngineError('CANCELLED', 'Role inference cancelled'));
          signal?.addEventListener('abort', abort, {once: true});
          worker.onerror = event => reject(new EngineError('WORKER_FAILED', event.message));
          protocol=installWorkerMessageProtocol(worker,data => {
            try {
              if(data.phase==='parameter-backing'){
                const b=data.backing;requireValue(b&&Number.isInteger(b.id)&&b.id>0&&['wasm','array-buffer'].includes(b.kind)&&Number.isSafeInteger(b.bytes)&&b.bytes>0,'Role parameter backing');
                if(b.action==='allocate'){requireValue(!modelBackings.has(b.id),'Duplicate role backing');if(b.kind==='wasm')validateRoleHeap(runtime,b.bytes);modelBackings.set(b.id,{kind:b.kind,bytes:b.bytes,release:budget.registerBacking?.(b.kind,b.bytes,{owner:'d2prl',label:'roles-'+b.label})});}
                else if(b.action==='resize'){const old=modelBackings.get(b.id);requireValue(old&&old.kind===b.kind&&b.bytes>=old.bytes&&b.bytes<=runtime.memoryMaximumBytes,'Role runtime heap growth');if(old.release?.resize)old.release.resize(b.bytes);else{old.release?.();old.release=budget.registerBacking?.(b.kind,b.bytes,{owner:'d2prl',label:'roles-ort-heap'});}old.bytes=b.bytes;}
                else{requireValue(b.action==='release'&&modelBackings.has(b.id),'Unknown role backing');const old=modelBackings.get(b.id);requireValue(old.kind===b.kind&&old.bytes===b.bytes,'Role backing identity');old.release?.();modelBackings.delete(b.id);budget.notifyBackingRelease?.(b.kind,b.bytes);}return;
              }
              if(data.phase==='resource-recovery'){onProgress?.(data);return;}
              if (data.phase === 'inference') { onInference?.(); return; }
              if(typeof data.ok!=='boolean')throw workerMessageFailure('d2prl-roles','message','invalid-response');
              if (!data.ok) throw typeof data.error==='object'?deserializeEngineError(data.error):new EngineError('MODEL_FAILED', data.error);
              if(data.parameterLoading)requireValue(modelBackings.get(Number.MAX_SAFE_INTEGER)?.bytes===data.heapBytes,'Role runtime ledger differs from output heap');
              requireValue(data.target instanceof Float32Array && data.source instanceof Float32Array && data.target.length === SIDE ** 2 && data.source.length === SIDE ** 2 && data.heapBytes > 0 && data.heapBytes <= runtime.memoryMaximumBytes, 'Role result'); resolve(data);
            } catch (e) { reject(e); }
          },{label:'d2prl-roles',onFailure:reject});
          const copies = Object.fromEntries(Object.entries(inputs).map(([name, a]) => [name, a.slice()]));
          protocol.post({inputSide:SIDE,inputs: copies, modelUrl, ortUrl, runtimeFactoryUrl, roleRuntime:runtime, modelInputs:model.inputs, modelOutputs:model.outputs, wasmPath: {mjs: runtimeFactoryUrl, wasm: new URL('ort-wasm-simd-threaded.wasm', wasmPath).href}, modelBytes: model.modelBytes, modelSha256: model.modelSha256}, Object.values(copies).map(a => a.buffer));
          if (signal?.aborted) abort();
        });
        checkAbort(signal); complete = true; return {target: output.target, source: output.source, ort: output.ort, heapBytes:output.heapBytes,parameterLoading:output.parameterLoading?{...output.parameterLoading,observedHeapBytes:modelBackings.get(Number.MAX_SAFE_INTEGER)?.bytes}:undefined,release: outputRelease};
      } finally { signal?.removeEventListener('abort', abort); protocol?.dispose();worker?.terminate();for(const backing of modelBackings.values())backing.release?.();modelBackings.clear();admitted?.(); if (!complete) outputRelease?.(); busy = false; }
    },
    dispose() { requireValue(!busy, 'Role worker busy'); disposed = true; }
  };
}

function reusableRoles({SIDE,budget,model,modelUrl,ortUrl,wasmPath,runtime,runtimeFactoryUrl}){
  const cap=runtime.memoryMaximumBytes, workspace=roleModelWorkspaceBytes(model.modelBytes);
  const outputBytes=2*SIDE**2*4, work=2*8*SIDE**2*4+3*outputBytes;
  const heapId=Number.MAX_SAFE_INTEGER;
  let busy=false, disposed=false, idle;
  // Keep one full cold admission free while parked. Neither headroom nor
  // the scheduler's CPU slot is reserved by an idle worker.
  const margin=extra=>!budget.recovering && !budget.isBackingUnderPressure?.('wasm') &&
    budget.limit-budget.total()>=cap+workspace+extra;

  function retire(slot){
    if(!slot || slot.closed)return;
    slot.closed=true;
    if(idle===slot)idle=null;
    slot.unsubscribe?.();
    slot.unregister?.();
    slot.protocol?.dispose();
    slot.request=null;
    slot.worker.onerror=null;
    // Same hard stop as the single-use worker, including under synchronous pressure.
    slot.worker.terminate();
    for(const entry of slot.backings.values()){
      entry.release();
      budget.notifyBackingRelease?.(entry.kind,entry.bytes);
    }
    slot.backings.clear();
    for(const release of slot.credits)release();
    slot.credits.length=0;
  }
  function park(slot){
    if(!margin(work+cap-slot.paid)){retire(slot);return;}
    idle=slot;
    slot.backings.get(heapId).release.setReclaimable?.(true);
    slot.unregister=budget.registerReclaimer(()=>{if(idle===slot)retire(slot);},
      {owner:'d2prl',label:'idle-role-session',allocationKind:'wasm',priority:200});
    slot.unsubscribe=budget.subscribe(()=>{
      if(idle===slot && !margin(busy?0:work+cap-slot.paid))retire(slot);
    });
  }
  function backing(slot,b){
    requireValue(b && Number.isSafeInteger(b.id) && b.id>0 && ['wasm','array-buffer'].includes(b.kind) &&
      Number.isSafeInteger(b.bytes) && b.bytes>0,'Role backing');
    const old=slot.backings.get(b.id);
    if(b.kind==='wasm')validateRoleHeap(runtime,b.bytes);
    if(b.action==='allocate'){
      requireValue(!old,'Duplicate role backing');
      slot.backings.set(b.id,{kind:b.kind,bytes:b.bytes,
        release:budget.registerBacking(b.kind,b.bytes,{owner:'d2prl',label:'roles-'+b.label})});
    }else if(b.action==='resize'){
      requireValue(b.id===heapId && old?.kind==='wasm' && b.kind==='wasm' && b.bytes>=old.bytes,'Role heap growth');
      old.release.resize(b.bytes);old.bytes=b.bytes;
    }else{
      requireValue(b.action==='release' && old?.kind===b.kind && old.bytes===b.bytes,'Unknown role backing');
      old.release();slot.backings.delete(b.id);budget.notifyBackingRelease?.(b.kind,b.bytes);
    }
  }
  function spawn(){
    const worker=new Worker(new URL('./roles-bounded-worker.js',import.meta.url),{type:'module'});
    const slot={worker,uses:0,backings:new Map(),paid:0,credits:[]};
    const failed=error=>{slot.request?.reject(error);retire(slot);};
    worker.onerror=e=>failed(new EngineError('WORKER_FAILED',e.message));
    try{
      slot.protocol=installWorkerMessageProtocol(worker,data=>{
        const request=slot.request;
        if(!request)throw workerMessageFailure('d2prl-roles','message','unexpected-response');
        if(data.phase==='parameter-backing')return backing(slot,data.backing);
        if(data.phase==='resource-recovery')return request.onProgress?.(data);
        if(data.phase==='inference')return request.onInference?.();
        if(typeof data.ok!=='boolean')throw workerMessageFailure('d2prl-roles','message','invalid-response');
        if(!data.ok)throw typeof data.error==='object'?deserializeEngineError(data.error):new EngineError('MODEL_FAILED',data.error);
        const heap=slot.backings.get(heapId);
        requireValue(slot.backings.size===1 && heap?.kind==='wasm' && heap.bytes===data.heapBytes &&
          data.parameterLoading?.sessionUses===slot.uses+1 && data.target instanceof Float32Array &&
          data.source instanceof Float32Array && data.target.length===SIDE**2 && data.source.length===SIDE**2,'Role result');
        slot.request=null;
        request.resolve(data);
      },{label:'d2prl-roles',onFailure:failed});
      return slot;
    }catch(error){retire(slot);throw error;}
  }
  return {
    async run({rgb,coordinates,union},{signal,onInference,onProgress}={}){
      if(busy)throw new EngineError('BUSY','Role worker busy');
      const inputs={rgb,x_cor:coordinates?.zm?.x,y_cor:coordinates?.zm?.y,
        x_cor2:coordinates?.cnn?.x,y_cor2:coordinates?.cnn?.y,union};
      requireValue(!disposed && Object.entries(inputs).every(([name,a])=>a instanceof Float32Array &&
        a.length===(name==='rgb'?3:1)*SIDE**2),'Role448 inputs');
      busy=true;
      let slot,lease,outputRelease,abort,complete=false;
      try{
        // A queued request cannot pin an idle heap. If reclaimed while waiting,
        // re-admit the complete cold workspace before starting a replacement.
        for(;;){
          checkAbort(signal);
          if(idle && !margin(work+cap-idle.paid))retire(idle);
          const prior=idle;
          // A parked heap is quiescent. Admit all possible growth before
          // entering ORT again, even if the previous run used much less.
          const reserve=prior?cap-prior.paid:cap+workspace;
          lease=await getExecutionScheduler(budget).acquire({cpu:1,bytes:work+reserve,
            signal,resourceOwner:'d2prl',label:'d2prl-roles-bounded'});
          checkAbort(signal);
          if(!prior){slot=spawn();break;}
          if(prior===idle && margin(0)){
            slot=idle;idle=null;slot.unsubscribe();slot.unregister();
            slot.backings.get(heapId).release.setReclaimable?.(false);
            break;
          }
          retire(prior);lease.release();lease=null;
        }
        outputRelease=lease.retainMemory(outputBytes);
        const data=await new Promise((resolve,reject)=>{
          slot.request={resolve,reject,onInference,onProgress};
          abort=()=>reject(new EngineError('CANCELLED','Role inference cancelled'));
          signal?.addEventListener('abort',abort,{once:true});
          if(signal?.aborted)return abort();
          const copies=Object.fromEntries(Object.entries(inputs).map(([name,a])=>[name,a.slice()]));
          slot.protocol.post({roleSession:slot.uses+1,inputSide:SIDE,inputs:copies,modelUrl,ortUrl,runtimeFactoryUrl,
            roleRuntime:runtime,modelInputs:model.inputs,modelOutputs:model.outputs,
            wasmPath:{mjs:runtimeFactoryUrl,wasm:new URL('ort-wasm-simd-threaded.wasm',wasmPath).href},
            modelBytes:model.modelBytes,modelSha256:model.modelSha256},Object.values(copies).map(a=>a.buffer));
        });
        checkAbort(signal);
        requireValue(!slot.closed,'Retired role session');
        requireValue(data.heapBytes>=slot.paid,'Role heap shrank');
        if(data.heapBytes>slot.paid){
          slot.credits.push(lease.retainMemory(data.heapBytes-slot.paid));
          slot.paid=data.heapBytes;
        }
        slot.uses++;
        lease.release();lease=null;
        park(slot);
        complete=true;
        return {target:data.target,source:data.source,ort:data.ort,heapBytes:data.heapBytes,
          parameterLoading:{...data.parameterLoading,observedHeapBytes:data.heapBytes,
            idleCreditBytes:idle===slot?slot.paid:0},release:outputRelease};
      }finally{
        signal?.removeEventListener('abort',abort);
        if(!complete){retire(slot??idle);outputRelease?.();}
        lease?.release();busy=false;
      }
    },
    dispose(){requireValue(!busy,'Role worker busy');disposed=true;retire(idle);}
  };
}
