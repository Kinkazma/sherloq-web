// Private module of a single M2 worker. Keep the ORT queue order, including
// writes and destruction, on both sides of each native Asyncify suspension.
let current;
const buffers=new WeakMap();
let requested=0,peakBytes=0,largest=0;
let owner,heap,heapBytes=0,refused,growthError;
// This module lives as long as ORT's dedicated worker. Clearing just one
// model cannot release its Wasm heap. Charge only actual growth.
export function attach(budget,readHeap){
  if(current||(owner&&owner!==budget)||!budget)throw Error('Unexpected V3 memory owner');
  owner=budget;
  heap=readHeap;
  refused=growthError=null;
  syncHeap();
}
export function syncHeap(){
  const size=heap();
  if(size>heapBytes){
    owner.retain(size-heapBytes);
    heapBytes=size;
  }
}
export function refusal(){return refused??growthError;}
function recordRefusal(error,kind){
  if(error?.code!=='MEMORY_LIMIT'||!Object.isExtensible(error))return;
  error.details={...error.details,stage:current?'trufor-inference':'trufor-graph-open',
    allocationKind:kind,wasmHeapBytes:heapBytes,gpuTracked:requested,
    activeReservationBytes:owner.active,retainedBytes:owner.retained};
}
// Emscripten may ask for a surplus, then a smaller number of pages. Reserve
// before the native call and give the surplus back on each rejected attempt.
function extend(pages,action){
  const bytes=pages*65536;
  if(!Number.isSafeInteger(bytes)||bytes<0)throw RangeError('Invalid Wasm growth');
  try{
    owner.retain(bytes);
    let result;
    try{result=action();}catch(e){owner.retained-=bytes;throw e;}
    heapBytes+=bytes;
    growthError=null;
    return result;
  }catch(e){recordRefusal(e,'wasm');growthError=e;throw e;}
}
export function initialV3(config){
  return extend(config.initial,()=>new WebAssembly.Memory(config));
}
export function growV3(memory,pages){
  return extend(pages,()=>memory.grow(pages));
}
export function allocateV3(device,desc){
  let release;
  try{
    syncHeap();
    const cached=current?.scratch?.take(desc);
    if(cached)return cached;
    release=owner.reserve(desc.size);
    const buffer=device.createBuffer(desc);
    buffers.set(buffer,{size:desc.size,release});
    requested+=desc.size;
    peakBytes=Math.max(peakBytes,requested);
    largest=Math.max(largest,desc.size);
    current?.scratch?.track(buffer,desc);
    current?.allocated();
    return buffer;
  }catch(error){
    release?.();
    recordRefusal(error,'gpu');
    refused??=error;
    throw error;
  }
}
function destroy(b){
  b.destroy();
  const entry=buffers.get(b);
  requested-=entry?.size??0;
  entry?.release();
  buffers.delete(b);
}

export function submitV3(q,list){if(current)current.submit(q,list);else q.submit(list);}
export function writeV3(q,b,at,src,size){if(current)current.write(q,b,at,src,size);else q.writeBuffer(b,at,src,0,size);}
export function retireV3(b){if(current)current.retire(b);else destroy(b);}
export function mapV3(b,mode,at,size){return current?current.map(b,mode,at,size):b.mapAsync(mode,at,size);}
// Emscripten must always rewind. Surface an earlier failure to the next
// map or at the boundary of run(), never reject the unwind callback.
export function drainV3(){return current?.drain();}

export async function pacedRun(session,feeds,device,stats,stream){
  if(current||!device?.queue)throw Error('Invalid TruFor GPU queue');
  const queue=device.queue;
  refused=growthError=null;
  const marker=stream?null:allocateV3(device,{size:4,usage:GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST});
  const word=new Uint32Array(1);
  let tail=Promise.resolve(),failure,queued=0,bytes=0;
  Object.assign(stats,{submitted:0,confirmed:0,waits:0,queuedPeakBytes:0,backlog:0,
    gpuStartBytes:requested,gpuPeakBytes:requested});
  function schedule(action,cleanup=false,release){
    tail=tail.then(async()=>{
      try{if(!failure||cleanup)await action();}catch(e){failure??=e||Error('TruFor GPU queue failure');}
      finally{release?.();}
    });
  }
  async function fence(){
    if(stream){
      await stream.state.wait('trufor-queue',()=>queue.onSubmittedWorkDone());
      stats.confirmed++;
      stream.state.check('trufor-queue');
      return;
    }
    word[0]=stats.submitted;
    queue.writeBuffer(marker,0,word);
    await marker.mapAsync(GPUMapMode.READ);
    try{
      if(new Uint32Array(marker.getMappedRange())[0]!==word[0])throw Error('TruFor GPU fence mismatch');
    }finally{marker.unmap();}
    stats.confirmed++;
  }
  current={scratch:stream?.scratch,
    allocated(){stats.gpuPeakBytes=Math.max(stats.gpuPeakBytes,requested);},
    drain(){if(queued>stats.confirmed)stats.waits++;return tail;},
    submit(q,list){
      if(q!==queue)throw Error('Unexpected TruFor GPU queue');
      stats.backlog=Math.max(stats.backlog,++queued-stats.confirmed);
      schedule(async()=>{
        stream?.state.check('trufor-submit');
        q.submit(list);
        stats.submitted++;
        await fence();
      });
    },
    write(q,b,at,src,size){
      if(q!==queue||!(src instanceof Uint8Array)||src.length!==size)throw Error('Unexpected TruFor GPU write');
      // These views refer to the mutable ORT heap. No tensor or graph is cached.
      const release=owner.reserve(size);
      let copy;
      try{copy=src.slice();}catch(e){release();throw e;}
      bytes+=size;
      stats.queuedPeakBytes=Math.max(stats.queuedPeakBytes,bytes);
      schedule(()=>{bytes-=size;q.writeBuffer(b,at,copy);},false,release);
    },
    retire(b){schedule(()=>{if(!stream?.scratch?.retire(b))destroy(b);},true);},
    async map(b,mode,at,size){
      await tail;
      if(failure)throw failure;
      const map=()=>b.mapAsync(mode,at,size);
      return stream?stream.state.wait('trufor-map',map):map();
    }
  };
  let result;
  try{
    result=await session.run(feeds);
    await tail;
    syncHeap();
    if(failure)throw failure;
    if(!queued||stats.confirmed!==queued)throw Error('Unconfirmed TruFor GPU submission');
    return result;
  }catch(error){
    await tail;
    if(result)for(const value of Object.values(result))value.dispose();
    if(refusal())throw refusal();
    if(stream&&failure?.code==='GPU_DEVICE_LOST')throw failure;
    const counts=stats.confirmed+'/'+stats.submitted+' of '+queued;
    throw new Error('TruFor GPU '+counts+' confirmed, '+stats.waits+' waits'+
      (failure?' ('+String(failure.message||failure).slice(0,128)+')':''),{cause:error});
  }finally{
    try{await tail;}finally{current=null;if(marker)destroy(marker);stats.gpuEndBytes=requested;}
  }
}

export function gpuBytes(){return requested;}
// Idle buffers from the strip workspace are not part of ORT's current
// command stream. The synchronous budget reclaimer needs the credit now.
export function retireDirectV3(buffer){destroy(buffer);}

export function stepBytes(){
  const stat={gpuPeak:peakBytes,largest};
  peakBytes=requested;
  largest=0;
  return stat;
}
