import {d2prlInputSide} from './input-side.js';
import {getExecutionScheduler} from '../../src/execution-scheduler.js';
import {installWorkerMessageProtocol,workerMessageFailure} from '../../src/worker-message-protocol.js';
import {createD2prlRecovery} from './recovery.js';
// The standard loader stays untouched. Only the known 448 ABI has a second,
// physically bounded Wasm heap. Both planners and the worker use these costs.
const MiB=2**20,normal=512*MiB,small=32*MiB,grid448=448**2;
const bounded=new WeakMap();
// The checked binary, an in-flight response and SHA-256 input may overlap.
const loader=3*761025;
function register448(processor,side,url){
  if(side!==448)return processor;
  try{
    const source=new URL(url);
    if(source.pathname.endsWith('/unified-engine/vendor/d2prl/postprocess.js')&&!source.search&&!source.hash)
      bounded.set(processor,new URL('postprocess-32.js',source).href);
  }catch{} // Custom hosts keep the original contract.
  return processor;
}

// A session belongs to one projection, not to the tool or the browser.
// Only a constrained 448 worker is eligible. Keep the reservation until the
// worker is terminated. Never retain the raw grids or the transferred masks.
const projections=new WeakMap();

// Keep the Wasm extent separate from the scheduler lease. The latter also
// covers unused growth and loader bytes, neither of which is a live heap.
function postprocessHeap(budget,limit){
  const backing=budget.registerBacking?.('wasm',limit,
    {state:'reserved',owner:'d2prl',label:'postprocess'});
  let observed=0;
  return {
    observe(bytes){
      if(bytes===undefined||bytes===observed)return;
      requireValue(Number.isSafeInteger(bytes)&&bytes>=observed&&bytes<=limit,'Postprocess heap');
      backing?.materialize(bytes);
      observed=bytes;
    },
    idle(value){backing?.setReclaimable(value);},
    close(){
      const retired=backing?.();
      if(retired)budget.notifyBackingRelease?.('wasm',retired);
    }
  };
}

function retirePostprocess(worker,release,heap){
  try{worker?.terminate();}
  finally{try{heap?.close();}finally{release?.();}}
}

export function beginD2Projection(processor,budget,parts){
  if(parts<2||!bounded.has(processor)||projections.has(processor))return;
  let idle;
  const drop=()=>{
    if(!idle)return;
    const {worker,release,unregister,heap}=idle;
    idle=null;
    try{unregister?.();worker.onerror=null;}
    finally{retirePostprocess(worker,release,heap);}
  };
  const entry={
    get held(){return idle?small+loader:0;},
    take(){
      if(!idle)return;
      const slot=idle;
      idle=null;
      slot.unregister?.();
      slot.worker.onerror=null;
      slot.heap.idle(false);
      return slot;
    },
    put(worker,release,heap){
      const slot=idle={worker,release,heap};
      const evict=()=>{if(idle===slot)drop();};
      worker.onerror=evict;
      slot.unregister=budget.registerReclaimer?.(evict,{
        owner:'d2prl',label:'postprocess-448-idle',allocationKind:'wasm'});
      heap.idle(true);
    },
    end(){
      if(projections.get(processor)!==entry)return;
      projections.delete(processor);
      drop();
    }
  };
  projections.set(processor,entry);
  return entry.end;
}

function room(budget){
  return Number.isSafeInteger(budget?.limit)&&typeof budget.total==='function'
    ?budget.limit-budget.total():Infinity;
}
function postprocessAdmission(processor,budget,transfer,moduleUrl){
  const reduced=bounded.get(processor);
  if(reduced&&room(budget)<normal+transfer)
    return {heap:small,bytes:small+loader+transfer,url:reduced};
  return {heap:normal,bytes:normal+transfer,url:moduleUrl};
}

// Plan the largest simultaneous use. A deferred spatial heap is charged
// separately when it opens and is still present on the following fragment.
export function projectionAdmission(processor,budget,grid,spatial,peers){
  const full=normal+56*grid;
  if(grid!==grid448||!bounded.has(processor)||room(budget)>=full+peers)return full;
  const opening=spatial?.pendingSpatialBytes??0;
  return Math.max(small+loader+56*grid-(projections.get(processor)?.held??0),opening+20*grid+16384);
}

export function strictProjectionAdmission(processor,budget,grid,spatial,peers,jobs,mayUseIDB){
  const full=normal+56*grid;
  if(grid!==grid448||!bounded.has(processor)||room(budget)>=full+peers)return full;
  // Hold back both the owned native grid and its checkpoint loan. The
  // composition buffers of the largest inner fragment overlap both.
  let workspace=0,fragments=0;
  for(const {plan} of jobs)for(const {width,height} of plan.fragments){
    const block=Math.max(width,Math.min(1048576,width*height));
    workspace=Math.max(workspace,9*block+4*width);
    fragments++;
  }
  const staging=24*grid+workspace+65536+8192+2*16384+(mayUseIDB?2*MiB:0);
  const opening=spatial?.pendingSpatialBytes??0,post=small+loader+56*grid;
  const nested=fragments>1?opening+post:Math.max(post,opening+20*grid+16384);
  // A full-size admission might still be cheaper for very large frames.
  return Math.min(full,staging+nested);
}

import {requireValue, checkAbort, EngineError,deserializeEngineError} from '../../src/errors.js';
const minimumIntervals=new WeakMap();
export const getPostprocessMinimumInterval=result=>minimumIntervals.get(result);
export function createPostprocess({budget, moduleUrl,inputSide=448}) {
  const SIDE=d2prlInputSide(inputSide);let busy = false, disposed = false;
  const processor={
    async run({raw, width = SIDE, height = SIDE, minimum = 500}, {signal, onCompute,onRecovery} = {}) {
      if (busy) throw new EngineError('BUSY', 'Postprocess busy');
      requireValue(!disposed && [width, height, minimum].every(Number.isInteger) && width >= 1 && height >= 1 && width <= SIDE && height <= SIDE && minimum >= 0 && minimum <= 5000 && raw instanceof Float32Array && raw.length === 3 * width * height, 'Postprocess inputs'); checkAbort(signal); busy = true;
      const operation=createD2prlRecovery({budget,signal,onRecovery});
      try{return await operation('postprocess:run',async()=>{
      const series=projections.get(processor),prior=series?.take();
      let worker=prior?.worker,heapRelease=prior?.release,heap=prior?.heap;
      let admitted,outputRelease,abort,protocol,complete=false;
      try {
        const outputBytes = width * height * 16;
        const transfer=raw.byteLength*2+2*outputBytes;
        const plan=prior?{heap:small,url:bounded.get(processor),bytes:transfer}:
          postprocessAdmission(processor,budget,transfer,moduleUrl);
        const lease=await getExecutionScheduler(budget).acquire({cpu:1,bytes:plan.bytes,signal,resourceOwner:'d2prl',label:'d2prl-postprocess'});admitted=lease.release;outputRelease=lease.retainMemory(outputBytes);
        if(series&&plan.heap===small&&!prior)heapRelease=lease.retainMemory(small+loader);
        heap??=postprocessHeap(budget,plan.heap);
        worker ??= new Worker(new URL('./postprocess-worker.js', import.meta.url), {type: 'module'});
        const result = await new Promise((resolve, reject) => {
          abort = () => reject(new EngineError('CANCELLED', 'Postprocess cancelled')); signal?.addEventListener('abort', abort, {once: true});
          worker.onerror = e => reject(new EngineError('WORKER_FAILED', e.message));
          protocol=installWorkerMessageProtocol(worker,data => {
            try { heap.observe(data.heapBytes); if (data.phase === 'compute') { onCompute?.(); return; } if(typeof data.ok!=='boolean')throw workerMessageFailure('d2prl-postprocess','message','invalid-response'); if (!data.ok) throw typeof data.error==='object'?deserializeEngineError(data.error):new EngineError('COMPUTE_FAILED', data.error); requireValue(Number.isSafeInteger(data.heapBytes) && data.heapBytes > 0 && data.heapBytes <= plan.heap && data.masks?.length === raw.length && data.filtered?.length === width * height, 'Postprocess result');if(data.minimumInterval!==undefined)requireValue(Array.isArray(data.minimumInterval)&&data.minimumInterval.length===2&&data.minimumInterval.every(Number.isSafeInteger)&&data.minimumInterval[0]>=0&&data.minimumInterval[0]<=minimum&&minimum<=data.minimumInterval[1]&&data.minimumInterval[1]<=1792*1792,'Native postprocess interval');resolve({...data,heapLimitBytes:plan.heap,workerReused:!!prior}); }
            catch (e) { reject(e); }
          },{label:'d2prl-postprocess',onFailure:reject});
          const copy = raw.slice(); protocol.post({raw: copy, width, height, minimum, moduleUrl:plan.url,recycle:!!heapRelease}, [copy.buffer]); if (signal?.aborted) abort();
        });
        checkAbort(signal);const answer={...result,release:outputRelease};if(result.minimumInterval)minimumIntervals.set(answer,Object.freeze([result.minimumInterval[0],Math.min(5000,result.minimumInterval[1])]));complete = true;return answer;
      } finally { signal?.removeEventListener('abort', abort); protocol?.dispose();
        try{
          if(complete&&heapRelease&&series===projections.get(processor))series.put(worker,heapRelease,heap);
          else retirePostprocess(worker,heapRelease,heap);
        }finally{admitted?.();if(!complete)outputRelease?.();} }
      });}finally{busy=false;}
    },
    dispose() { requireValue(!busy, 'Postprocess busy'); projections.get(processor)?.end();disposed = true; }
  };
  return register448(processor,SIDE,moduleUrl);
}
