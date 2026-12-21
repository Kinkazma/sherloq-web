// Only one observer per device. A .lost.then() per invocation would retain
// the closures of all preceding calls until the end of a long inference.
const devices=new WeakMap();
function lossKind(message){
  if(typeof message!=='string')return;
  for(const [code,pattern] of [
    ['memory',/out of memory|outofmemory|insufficient memory/i],
    ['timeout',/timeout|timed out|watchdog/i],
    ['reset',/reset|restart/i],
    ['interactivity',/impacting\s*interactivity/i],
    ['command',/command\s*buffer/i],
    ['connection',/connection (?:closed|lost|invalid)/i]
  ])if(pattern.test(message))return code;
}
export function deviceState(device){
  if(devices.has(device))return devices.get(device);
  let lost;
  const evidence={};
  // Keep the type only. Drivers can include paths, shader text or labels
  // in the message. An uncaptured error alone never triggers a restart.
  device.addEventListener?.('uncapturederror',event=>{
    const type=event.error?.constructor?.name;
    evidence.gpuUncaptured??=['GPUInternalError','GPUOutOfMemoryError','GPUValidationError'].includes(type)?type:'other';
  });
  const waiting=new Set();
  const fail=info=>{
    lost={deviceLost:true,deviceReason:info?.reason==='destroyed'?'destroyed':'unknown',provider:'webgpu'};
    const kind=lossKind(info?.message);
    if(kind)lost.gpuErrorKind=kind;
    for(const reject of waiting)reject();
  };
  device.lost.then(fail,fail);
  function check(stage){
    if(lost)throw Object.assign(Error('WebGPU device loss observed at '+stage),
      {code:'GPU_DEVICE_LOST',details:{...lost,...evidence,stage}});
  }
  function wait(stage,action){
    check(stage);
    return new Promise((resolve,reject)=>{
      function failed(){
        waiting.delete(failed);
        try{check(stage);}catch(e){reject(e);}
      }
      waiting.add(failed);
      function finish(callback,result){
        if(waiting.delete(failed))callback(result);
      }
      try{Promise.resolve(action()).then(r=>finish(resolve,r),e=>finish(reject,e));}
      catch(e){finish(reject,e);}
    });
  }
  const state={wait,check,evidence,get lost(){return !!lost;}};
  devices.set(device,state);
  return state;
}

// ORT lazyRelease gives up its storage only after encoding. Attention uses
// one exact query shape. For other strips keep only the preceding batch of
// released intermediates. Reclaim it independently of pending commands.
// A buffer is eligible only after a completed submission and explicit release
// by ORT. Its original credit remains charged until its actual destruction.
export function attentionScratch(destroy,totals,rolling=false){
  const idle=new Map(),retired=[];
  let active=false,shape,extent,fresh,clean;
  function trim(){
    for(const arr of idle.values())for(const b of arr)destroy(b);
    idle.clear();
  }
  function clear(){
    active=false;
    shape=undefined;
    extent=undefined;
    fresh=undefined;
    clean=undefined;
    trim();
    for(const b of retired)destroy(b);
    retired.length=0;
  }
  function begin(key,length){
    if(!key||key!==shape||length!==extent){
      clear();
      if(key)fresh=new WeakSet();
    }
    shape=key;
    extent=length;
    active=!!key;
    clean=undefined;
  }
  function eligible(desc){
    return active&&!desc.mappedAtCreation&&(desc.usage&GPUBufferUsage.STORAGE)&&
      (desc.usage&GPUBufferUsage.COPY_DST);
  }
  function take(desc){
    if(!eligible(desc))return;
    const b=idle.get(desc.usage+':'+desc.size)?.pop();
    if(b){
      fresh.add(b);
      totals.bufferReuses++;
      totals.reusedBytes+=b.size;
      if(shape==='strip'){
        totals.intermediateReuses=(totals.intermediateReuses??0)+1;
        totals.intermediateReusedBytes=(totals.intermediateReusedBytes??0)+b.size;
      }
    }
    return b;
  }
  function track(b,desc){
    if(eligible(desc))fresh.add(b);
  }
  function retire(b){
    if(!active||!fresh.delete(b))return false;
    retired.push(b);
    return true;
  }
  // The output copy follows the provider's confirmed work. Clear only the
  // storage it already retired, before any subsequent provider write.
  function untouched(k,v){
    // Neither destination of the folded copy was bound for execution.
    // No contents survive from a different role or a previous invocation.
    if(active)clean=new Set([k,v]);
  }
  function prepare(cmd){
    for(const b of retired){
      if(clean?.has(b))totals.skippedClearBytes=(totals.skippedClearBytes??0)+b.size;
      else cmd.clearBuffer(b);
    }
  }
  function confirmed(){
    if(!active||!retired.length)return;
    // Drop unused sizes, including the old tail when the geometry changes.
    // A second read from the same batch retires nothing and keeps the pool.
    if(shape==='strip'||rolling)trim();
    for(const b of retired){
      const key=b.usage+':'+b.size;
      if(!idle.has(key))idle.set(key,[]);
      idle.get(key).push(b);
    }
    retired.length=0;
  }
  // Only idle, confirmed intermediates can be released by trim().
  // Never count retired buffers awaiting their clear and queue confirmation.
  function readyBytes(length){
    if(length!==undefined&&length!==extent)return 0;
    if(!rolling&&shape!=='strip')return 0;
    let bytes=0;
    for(const entries of idle.values())for(const item of entries)bytes+=item.size;
    return bytes;
  }
  function pause(){
    // Nothing unconfirmed may cross the boundary. Drop the eligibility of
    // tensors that are still live. The original owner will dispose of them.
    if(!active)return;
    if(retired.length)return clear();
    active=false;
    fresh=new WeakSet();
    clean=undefined;
  }
  return {begin,take,track,retire,untouched,prepare,confirmed,clear,trim,readyBytes,pause};
}

// A streamed mobile block repeatedly alternates attention with the MLP.
// Preserve one confirmed allocation set per phase, never the numerical
// result. Everything is still charged and reclaimable by the workspace.
export function alternatingScratch(destroy,totals,budget){
  const attention=attentionScratch(destroy,totals,true);
  const layer=attentionScratch(destroy,totals);
  let active=layer;
  const pressure=()=>budget.recovering||budget.total()>budget.limit||budget.isBackingUnderPressure('gpu');
  function clear(){attention.clear();layer.clear();}
  function trim(){attention.trim();layer.trim();}
  function pause(){
    if(pressure())return clear();
    active.pause();
  }
  function begin(key,length){
    const target=key?.startsWith('attn.')?attention:layer;
    // Pressure must not destroy the live phase's set between every query.
    // The budget reclaimer can still trim either idle set at any allocation.
    if(!key)clear();
    else if(target!==active)pause();
    active=target;
    // The final query batch may be shorter. Its K/V descriptors have the
    // same size and usage. Drop all unused sizes on the next confirmation.
    active.begin(active===attention?key.split(':',1)[0]:key,length);
  }
  function track(buffer,descriptor){
    active.track(buffer,descriptor);
    totals.providerBufferCreates=(totals.providerBufferCreates??0)+1;
    totals.providerBufferBytes=(totals.providerBufferBytes??0)+descriptor.size;
  }
  return {begin,track,pause,trim,clear,trimAttention:attention.trim,
    layerReady:length=>pressure()?0:layer.readyBytes(length),
    readyBytes:()=>attention.readyBytes()+layer.readyBytes(),
    take:d=>active.take(d),retire:b=>active.retire(b),untouched:(k,v)=>active.untouched(k,v),
    prepare:cmd=>active.prepare(cmd),confirmed:()=>active.confirmed()};
}
