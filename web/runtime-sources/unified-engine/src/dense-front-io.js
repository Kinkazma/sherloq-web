import "../../runtime-context.js?v=0.33.3";
import {EngineError,checkAbort} from './errors.js';
import {gpuOwnerReserve,gpuOwnerSync,gpuOwnerAsync,gpuOwnerFailure} from './gpu-context-owner.js';
import {allocateTypedArray} from './allocation.js';
import {PIPELINE_FEE} from './dense-front-plan.js';
import {frontShader} from './dense-front-wgsl.js';

// One listener per live device. Racing every strip against device.lost would
// retain callbacks (and their results) until the last reuse of the device.
const observations=new WeakMap();
function observe(device){
  if(observations.has(device))return observations.get(device);
  const state={failure:null,waiting:new Set()};
  device.lost?.then(info=>{
    state.failure=new EngineError('GPU_FAILED','PatchMatch device lost: '+
      (info?.message||info?.reason||'unknown'));
    for(const reject of state.waiting)reject(state.failure);
    state.waiting.clear();
  });
  observations.set(device,state);
  return state;
}

// The surrounding GPU transaction owns all buffers, mappings and scopes
// until cancellation, queue completion or an acknowledged device loss.
export function frontIO(provider,record,signal,metrics){
  const device=provider.device,budget=provider.budget;
  const api=fn=>gpuOwnerSync(provider,fn,signal);
  const loss=observe(device);
  const wait=fn=>gpuOwnerAsync(provider,async()=>{
    if(loss.failure)throw loss.failure;
    let stop;
    try{
      return await new Promise((resolve,reject)=>{
        stop=reject;loss.waiting.add(stop);
        Promise.resolve(fn()).then(resolve,reject);
      });
    }finally{loss.waiting.delete(stop);}
  },signal);
  const fail=(code,message)=>{throw gpuOwnerFailure(provider,new EngineError(code,message));};
  const hosts=new Set();
  let release;
  record.workspace=async()=>{
    for(const entry of hosts){
      const size=await entry.release?.();
      hosts.delete(entry);
      if(size!==0)budget.notifyBackingRelease?.('array-buffer',size??entry.bytes);
    }
    await release?.();release=null;
  };
  function host(Type,length,label){
    let array;
    try{array=allocateTypedArray(Type,length,{label});}
    catch(e){throw gpuOwnerFailure(provider,e);}
    hosts.add({bytes:array.byteLength,release:budget.registerBacking?.('array-buffer',
      array.byteLength,{owner:'patchmatch',identity:array.buffer,label})});
    return array;
  }
  function own(value,bytes,label){
    const entry={bytes,destroyed:false};
    record.buffers.set(value,entry);
    const free=budget.registerBacking?.('gpu',bytes,{owner:'patchmatch',label});
    entry.release=async()=>{await free?.();return bytes;};
    return value;
  }
  function buffer(size,usage,label){
    metrics.gpuBufferBytes+=size;
    return own(api(()=>device.createBuffer({size,usage,label})),size,label);
  }
  function texture(plan,index){
    const z=Math.min(plan.layers,plan.pages-(index%plan.perBank)*plan.layers);
    const size=[plan.texels*plan.rowSlots,plan.rows,z];
    const label='dense-atlas-'+index;
    metrics.gpuTextureBytes+=z*plan.pageBytes;
    return own(api(()=>device.createTexture({size,label,format:'rgba32uint',
      usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING})),z*plan.pageBytes,label);
  }
  function begin(){
    for(const filter of ['validation','out-of-memory']){
      api(()=>device.pushErrorScope(filter));record.scopes++;
    }
  }
  async function end(){
    let first;
    while(record.scopes){
      const error=await wait(()=>device.popErrorScope());record.scopes--;
      first??=error;
    }
    if(first)fail(first.constructor?.name==='GPUOutOfMemoryError'?'MEMORY_ALLOCATION':'GPU_FAILED',
      first.message||'PatchMatch GPU scope failed');
    checkAbort(signal);
  }
  async function drain(){
    await wait(()=>device.queue.onSubmittedWorkDone());
    record.drained=true;checkAbort(signal);
  }
  async function uploadLayer(texture,z,bytes,width,height){
    record.drained=false;
    api(()=>device.queue.writeTexture({texture,origin:{x:0,y:0,z}},bytes,
      {bytesPerRow:width*16},{width,height}));
    await drain();
  }
  async function map(read,bytes,accept){
    const mapping=record.mapping={buffer:read,mapped:false};
    await wait(()=>read.mapAsync(GPUMapMode.READ,0,bytes));
    mapping.mapped=true;
    const memory=api(()=>read.getMappedRange(0,bytes));
    mapping.release=budget.registerBacking?.('gpu-mapped',bytes,
      {owner:'patchmatch',label:'dense-front-read',identity:memory});
    const result=accept(new Uint32Array(memory));
    api(()=>read.unmap());mapping.mapped=false;await mapping.release?.();record.mapping=null;
    return result;
  }
  return {api,wait,fail,host,buffer,texture,begin,end,uploadLayer,map,drain,metrics,signal,
    reserve(bytes){release=gpuOwnerReserve(provider,bytes);}};
}

export async function frontPipeline(provider,io,plan,geometry){
  const cached=provider.pipelines.get(plan.key);
  if(cached)return cached;
  const {api,wait}=io,device=provider.device;
  const fee=gpuOwnerReserve(provider,PIPELINE_FEE);
  provider.orphanPipelineFees.add(fee);
  io.begin();
  const code=frontShader(plan,geometry.mode);
  const module=api(()=>device.createShaderModule({code,label:'dense-front-propagation'}));
  const info=await wait(()=>module.getCompilationInfo());
  if(info.messages.some(x=>x.type==='error')){
    await io.end();
    io.fail('GPU_FAILED',info.messages.filter(x=>x.type==='error').map(x=>x.message).join('\n'));
  }
  const visibility=GPUShaderStage.COMPUTE;
  const entries=['uniform','read-only-storage','read-only-storage','storage'].map((type,binding)=>
    ({binding,visibility,buffer:{type,hasDynamicOffset:binding===0}}));
  for(let i=0;i<plan.textures;i++)entries.push({binding:i+4,visibility,
    texture:{viewDimension:'2d-array',sampleType:'uint'}});
  const layout=api(()=>device.createBindGroupLayout({entries}));
  const pipeline=await wait(()=>device.createComputePipelineAsync({
    layout:device.createPipelineLayout({bindGroupLayouts:[layout]}),
    compute:{module,entryPoint:'propagate'}}));
  await io.end();
  const result={pipeline,layout};
  provider.pipelines.set(plan.key,result);provider.pipelineFees.set(plan.key,fee);
  provider.orphanPipelineFees.delete(fee);
  return result;
}
