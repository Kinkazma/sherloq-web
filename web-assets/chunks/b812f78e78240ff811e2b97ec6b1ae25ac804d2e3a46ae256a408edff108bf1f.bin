import * as flow from '../ort/file.mjs';
import {checkAbort} from '../../unified-engine/src/errors.js';
import {allocateOwnedTypedArray} from '../../unified-engine/src/allocation.js';
import {alternatingScratch,attentionScratch,deviceState} from './queue.mjs';
import {activate} from './dense.mjs';
import {directKeys} from './liaison-kv.mjs';
import {workspace} from './workspace.mjs';
import {prepareSlices,sliceCount} from './key-slices.mjs';

export function resources(model,signal,ledger,used,budget){
  const {device,ort,sessions}=model;
  const pipelines=model.pipelines??=new Map();
  const {queue,limits}=device;
  const init=flow.gpuBytes();
  const totals=ledger??{submitted:0,confirmed:0,waits:0,queuedPeakBytes:0,backlog:0,
    gpuStartBytes:init,gpuPeakBytes:init,onnxCalls:0,passes:0,bufferReuses:0,reusedBytes:0,
    failedSubmitted:0,failedConfirmed:0,mappedReads:0,providerAttempts:0};
  const state=deviceState(device),cycle=model.windowed&&model.mobileGroups;
  const scratch=cycle?alternatingScratch(flow.retireDirectV3,totals,budget)
    :attentionScratch(flow.retireDirectV3,totals);
  const pool=workspace(model.windowed?budget:undefined,totals,allocateOwnedTypedArray,scratch);
  activate(device,totals,model.windowed);
  const stream={state,scratch};
  const owned=new Set();
  const usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC|GPUBufferUsage.COPY_DST;
  const capacity=Math.min(limits.maxBufferSize,limits.maxStorageBufferBindingSize);
  totals.maxBindingBytes=Math.min(totals.maxBindingBytes??capacity,capacity);
  const peak=()=>{totals.gpuPeakBytes=Math.max(totals.gpuPeakBytes,flow.gpuBytes());};
  function alloc(size,flags=usage,mappedAtCreation=false){
    checkAbort(signal);
    state.check('trufor-buffer');
    if(!Number.isSafeInteger(size)||size<=0||size>capacity)throw RangeError('Invalid V3 block '+size);
    totals.largestDirectBytes=Math.max(totals.largestDirectBytes??0,size);
    const buffer=flow.allocateV3(device,{size,usage:flags,mappedAtCreation});
    peak();
    return buffer;
  }
  function tensor(dims,mapped=false,release=flow.retireV3){
    const count=dims.reduce((p,n)=>p*n,1);
    const buffer=alloc(Math.ceil(count/4)*16,usage,mapped);
    return wrap(dims,buffer,release);
  }
  function wrap(dims,buffer,release){
    try{
      const t=ort.Tensor.fromGpuBuffer(buffer,{dims,dataType:'float32',dispose:()=>release(buffer)});
      owned.add(t);
      return t;
    }catch(e){flow.retireV3(buffer);throw e;}
  }
  function drop(...ts){
    let error;
    for(const t of ts)if(owned.delete(t)){
      try{t.dispose();}catch(e){error??=e;}
    }
    if(error)throw error;
  }
  function stripTensor(role,dims){
    // This scope owns the query and slab. They return to the pool only
    // after their last consumer has completed. ORT's outputs stay ordered.
    return pool.take(role,dims.reduce((n,x)=>n*x,4),dims.join('/'),
      ()=>tensor(dims,false,flow.retireDirectV3));
  }
  function returnTensor(role,t){
    if(t)pool.give(role,t,t.size*4,t.dims.join('/'),drop);
  }
  // Only for kernels that write every logical element. No accumulator,
  // ORT output or partially populated slab can use this shortcut.
  function fullOutput(role,dims){
    if(!pool.active)return tensor(dims);
    const bytes=Math.ceil(dims.reduce((n,x)=>n*x,1)/4)*16,shape=dims.join('/');
    const buffer=pool.take(role,bytes,shape,()=>alloc(bytes));
    return wrap(dims,buffer,b=>pool.give(role,b,bytes,shape,flow.retireDirectV3));
  }
  async function upload(dims,fill,slot){
    // Bank reads overwrite every element. writeBuffer snapshots the source,
    // so the two modalities can share a single host slot, but never a live
    // GPU input. Use direct mapping if there is no credit for a host copy.
    if(slot!==undefined&&pool.active){
      const count=dims.reduce((n,x)=>n*x,1),bytes=Math.ceil(count/4)*16;
      if(!budget.recovering&&!budget.isBackingUnderPressure('array-buffer')&&
        budget.limit-budget.total()>=bytes+count*4){
        const data=pool.host('upload',count);
        if(data)try{
          await fill(data.data);
          checkAbort(signal);
          state.check('trufor-upload');
          const role='upload:'+slot,shape=dims.join('/');
          const b=pool.take(role,bytes,shape,()=>alloc(bytes));
          try{queue.writeBuffer(b,0,data.data);}
          catch(e){flow.retireDirectV3(b);throw e;}
          totals.stagedUploads=(totals.stagedUploads??0)+1;
          totals.stagedUploadBytes=(totals.stagedUploadBytes??0)+count*4;
          return wrap(dims,b,buffer=>pool.give(role,buffer,bytes,shape,flow.retireDirectV3));
        }finally{data.release();}
      }
    }
    const t=tensor(dims,true);
    try{
      await fill(new Float32Array(t.gpuBuffer.getMappedRange(),0,t.size));
      t.gpuBuffer.unmap();
      return t;
    }catch(e){drop(t);throw e;}
  }
  async function submit(cmd){
    checkAbort(signal);
    let issued=false;
    try{
      state.check('trufor-copy');
      scratch.prepare(cmd);
      queue.submit([cmd.finish()]);
      issued=true;
      await confirm('trufor-copy',()=>queue.onSubmittedWorkDone());
      state.check('trufor-copy');
      scratch.confirmed();
      checkAbort(signal);
    }catch(error){
      if(error instanceof Error&&Object.isExtensible(error))
        error.details={...error.details,stage:'trufor-copy',issued,call:totals.onnxCalls,
          gpuTracked:flow.gpuBytes(),peakBytes:totals.gpuPeakBytes,wasmHeapBytes:model.heapBytes(),
          submissions:totals.submitted+totals.failedSubmitted,confirmed:totals.confirmed+totals.failedConfirmed};
      throw error;
    }
  }
  // "confirmed" counts resolved waits, including mapAsync. The browser
  // may settle a queue callback before delivering device.lost. Count
  // data actually returned to a consumer separately.
  async function confirm(name,action){
    try{await state.wait(name,action);}
    catch(e){totals.failedSubmitted++;throw e;}
    totals.submitted++;
    totals.confirmed++;
  }
  async function compute(name,source,tensors,params,x,y=1,z=1){
    checkAbort(signal);
    let pipeline=pipelines.get(name);
    if(!pipeline){
      const module=device.createShaderModule({code:source,label:'V3 '+name});
      pipeline=await device.createComputePipelineAsync({layout:'auto',label:'V3 '+name,
        compute:{module,entryPoint:'main'}});
      pipelines.set(name,pipeline);
    }
    const aux=alloc(Math.ceil(params.length/4)*16,GPUBufferUsage.UNIFORM,true);
    try{
      new Uint32Array(aux.getMappedRange()).set(params);
      aux.unmap();
      const buffers=tensors.map(t=>t.gpuBuffer).concat(aux);
      const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),
        entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))});
      const cmd=device.createCommandEncoder(),pass=cmd.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0,group);
      pass.dispatchWorkgroups(x,y,z);
      pass.end();
      await submit(cmd);
      totals.passes++;
    }finally{flow.retireV3(aux);}
  }
  // The mapped bytes are borrowed until consume() returns. Write them straight
  // to the bank instead of making an intermediate full-size Float32Array.
  async function read(t,consume,offset=0,count=t.size-offset){
    if(offset<0||count<=0||offset+count>t.size)throw RangeError('Invalid V3 read');
    const bytes=count*4;
    const buffer=pool.take('read',bytes,'map',()=>alloc(bytes,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST));
    let reusable=false;
    try{
      const cmd=device.createCommandEncoder();
      cmd.copyBufferToBuffer(t.gpuBuffer,offset*4,buffer,0,count*4);
      scratch.prepare(cmd);
      queue.submit([cmd.finish()]);
      await confirm('trufor-read',()=>buffer.mapAsync(GPUMapMode.READ,0,bytes));
      try{
        checkAbort(signal);
        state.check('trufor-read');
        scratch.confirmed();
        const data=new Float32Array(buffer.getMappedRange(0,bytes));
        if(data.length!==count)throw Error('Incomplete V3 read');
        await consume(data);
        totals.mappedReads++;
        totals.lastMappedSubmission=totals.submitted+totals.failedSubmitted;
      }finally{buffer.unmap();}
      reusable=true;
    }finally{
      if(reusable)pool.give('read',buffer,buffer.size,'map',flow.retireDirectV3);
      else flow.retireV3(buffer);
    }
  }
  async function prepare(key){
    checkAbort(signal);
    state.check('trufor-graph-open');
    if(!sessions.has(key)){
      await model.acquire(key,signal);
      peak();
    }
  }
  async function run(key,...inputs){
    checkAbort(signal);
    state.check('trufor-inference');
    const stats={};
    try{
      const session=sessions.get(key)??await model.acquire(key,signal);
      peak();
      if(!session||session.inputNames.length!==inputs.length)throw Error('Invalid V3 inputs for '+key);
      const feeds=Object.fromEntries(session.inputNames.map((k,i)=>[k,inputs[i]]));
      const strip=pool.active&&inputs.length&&!budget.recovering&&!budget.isBackingUnderPressure('gpu');
      if(key.startsWith('attn.'))scratch.begin(key+':'+inputs[0].size);
      else scratch.begin(strip?'strip':null,strip?inputs[0].size:undefined);
      const release=model.windowed&&key.startsWith('attn.')?directKeys(device,inputs,totals,scratch,stream):undefined;
      let result;
      try{
        if(release){
          const parts=sliceCount(inputs[1].dims[2],model.mobileGroups||totals.slowAttention,totals.attentionLoss);
          if(parts>1&&limits.maxStorageBuffersPerShaderStage>=5&&limits.maxComputeWorkgroupsPerDimension>=7+parts){
            stream.slices=await prepareSlices({device,pipelines,pool,alloc,ledger:totals,
              retire:flow.retireDirectV3},inputs,parts);
            checkAbort(signal);
            state.check('trufor-parts');
          }
        }
        totals.providerAttempts++;
        result=await flow.pacedRun(session,feeds,device,stats,stream);
      }finally{
        release?.();
        const slices=stream.slices;
        if(slices){stream.slices=undefined;slices.release();}
      }
      const out=session.outputNames.map(name=>result[name]);
      for(const t of out)owned.add(t);
      state.check('trufor-provider-return');
      if(out.some(t=>t.location!=='gpu-buffer'||t.type!=='float32'))throw Error('Unexpected V3 output location');
      checkAbort(signal);
      totals.onnxCalls++;
      used?.add(key);
      for(const name of ['submitted','confirmed','waits'])totals[name]+=stats[name];
      if(stats.gpuPeakBytes>totals.gpuPeakBytes)totals.peakFragment=key;
      for(const name of ['queuedPeakBytes','backlog','gpuPeakBytes'])totals[name]=Math.max(totals[name],stats[name]);
      return out;
    }catch(e){
      totals.failedSubmitted+=stats.submitted??0;
      totals.failedConfirmed+=stats.confirmed??0;
      if(state.lost&&e.code!=='GPU_DEVICE_LOST'){
        try{state.check('trufor-inference');}catch(lost){lost.cause=e;e=lost;}
      }
      if(e.name!=='AbortError'&&e.code!=='CANCELLED'&&e instanceof Error&&Object.isExtensible(e)){
        try{
          e.message='V3 '+key+': '+e.message;
          e.details={stage:'trufor-inference',provider:'webgpu',call:totals.onnxCalls+1,
            submissions:totals.submitted+totals.failedSubmitted,confirmed:totals.confirmed+totals.failedConfirmed,
            gpuTracked:flow.gpuBytes(),peakBytes:Math.max(totals.gpuPeakBytes,stats.gpuPeakBytes??0),
            wasmHeapBytes:model.heapBytes(),...e.details};
        }catch{}
      }
      throw e;
    }
  }
  return {device,capacity,alloc,tensor,upload,read,submit,compute,prepare,run,drop,state,ledger:totals,
    pool,stripTensor,returnTensor,fullOutput,releaseScratch:cycle?scratch.pause:scratch.clear,
    trimAttention:scratch.trimAttention,trimIntermediates:cycle?scratch.trim:undefined,
    layerReady:scratch.layerReady,
    bytes:flow.gpuBytes,stats:()=>({...totals,gpuEndBytes:flow.gpuBytes(),wasmHeapBytes:model.heapBytes()}),
    dispose(){try{pool.end();}finally{try{scratch.clear();}finally{drop(...owned);}}}};
}
