import "../../runtime-context.js?v=0.33.3";
import {checkAbort,requireValue} from './errors.js';
import {openOwnedGpuDevice,retireOwnedGpuDevice,gpuOwnerFailure} from './gpu-context-owner.js';
import {gpuTransaction,retireGpuTransaction,attachGpuCleanup} from './gpu-ack-retirement.js';
import {allocateTypedArray} from './allocation.js';
import {makeFrontRoom,fitStrip,frontStrip,PIPELINE_FEE,FRONTS} from './dense-front-plan.js';
import {fillDirectory,uploadFrontBank} from './dense-front-bank.js';
import {stageFronts,acceptFronts,invertFronts,frontUniforms} from './dense-front-state.js';
import {uploadSiftAtlas} from './dense-sift-atlas.js';
import {frontIO,frontPipeline} from './dense-front-io.js';

async function sweep(ctx,state,source,target,mask,axes){
  const {provider,record,io,plan,geometry,strip,options,lease,metrics}=ctx;
  const {api,signal}=io,{device}=provider,{iterations=8,onProgress}=options;
  const {width,height}=plan,waves=width+2*height-2;
  const compileAt=performance.now();
  await lease(0,1,'front-pipeline');
  const compiled=await frontPipeline(provider,io,plan,geometry);
  metrics.compileMs=performance.now()-compileAt;
  const startUpload=performance.now();
  await lease(1,1,'front-atlas');
  const directory=io.host(Uint32Array,plan.directoryBytes/4,'dense-index-ranks');
  fillDirectory(directory,plan,mask,axes);
  const bytes=io.host(Uint8Array,strip.scratch,'dense-atlas-upload');
  const window=new Uint32Array(bytes.buffer,bytes.byteOffset,strip.inputBytes/4);
  const params=io.host(Uint32Array,strip.uniforms/4,'dense-uniforms');
  io.begin();
  const usage=GPUBufferUsage;
  const uniform=io.buffer(strip.uniforms,usage.UNIFORM|usage.COPY_DST,'front-uniform');
  const indices=io.buffer(directory.byteLength,usage.STORAGE|usage.COPY_DST,'front-directory');
  const prior=io.buffer(strip.inputBytes,usage.STORAGE|usage.COPY_DST,'front-prior');
  const next=io.buffer(strip.outputBytes,usage.STORAGE|usage.COPY_SRC|usage.COPY_DST,'front-next');
  const read=io.buffer(strip.outputBytes,usage.COPY_DST|usage.MAP_READ,'front-readback');
  const maps=Array.from({length:plan.textures},(_,i)=>io.texture(plan,i));
  const entries=[{binding:0,resource:{buffer:uniform,size:plan.histPages?176:112}},
    {binding:1,resource:{buffer:indices}},{binding:2,resource:{buffer:prior}},
    {binding:3,resource:{buffer:next}}];
  for(const [i,t] of maps.entries())entries.push({binding:i+4,
    resource:api(()=>t.createView({dimension:'2d-array'}))});
  const group=api(()=>device.createBindGroup({layout:compiled.layout,entries}));
  await io.end();
  io.begin();record.drained=false;
  api(()=>device.queue.writeBuffer(indices,0,directory));
  const turns=plan.turnBytes?io.host(Uint8Array,plan.turnBytes,'sift-rotations'):null;
  for(let i=0;i<plan.banks;i++){
    const bank=maps.slice(i*plan.perBank,(i+1)*plan.perBank);
    const valid=plan.histPages?await uploadSiftAtlas(io,i?target:source,plan,bank,bytes,turns):
      await uploadFrontBank(io,i?target:source,mask,plan,bank,bytes);
    if(!valid)
      io.fail('GPU_LIMIT','Descriptor outside the normalized PatchMatch domain');
    onProgress?.({phase:'patchmatch-gpu-plan',stage:'atlas-upload',completed:i+1,
      total:plan.banks,bankUploads:metrics.bankUploads,textureBytes:plan.textureBytes});
  }
  await io.end();
  metrics.uploadMs=performance.now()-startUpload;
  let comparisons=0n;
  for(let it=0;it<iterations;it++){
    await lease(1,1,'front-propagation');
    let logical=0;
    const at=performance.now();
    for(let start=0;start<waves;start+=strip.fronts){
      checkAbort(signal);
      const length=Math.min(waves-start,strip.fronts);
      const steps=frontUniforms(params,plan,strip,options,geometry,it,start,length);
      const input=stageFronts(window,plan,state,start,length,it);
      const fieldEnd=strip.stride*height*length*4,counters=strip.groups*steps*12;
      const out=fieldEnd+counters;
      io.begin();record.drained=false;
      api(()=>{
        device.queue.writeBuffer(uniform,0,params,0,steps*64);
        device.queue.writeBuffer(prior,0,window,0,input/4);
        const encoder=device.createCommandEncoder();
        encoder.clearBuffer(next,fieldEnd,counters);
        const pass=encoder.beginComputePass();
        pass.setPipeline(compiled.pipeline);
        for(let block=0;block<steps;block++){
          pass.setBindGroup(0,group,[block*256]);
          pass.dispatchWorkgroups(strip.groups);
        }
        pass.end();
        encoder.copyBufferToBuffer(next,0,read,0,out);
        device.queue.submit([encoder.finish()]);
      });
      metrics.waveSubmissions++;
      metrics.dispatches+=steps;
      metrics.stateUploadBytes+=input;
      metrics.stateReadBytes+=out;
      const progress={iteration:it,wave:1+Math.floor(start/strip.fronts),
        waves:Math.ceil(waves/strip.fronts),total:iterations*waves,
        dispatches:metrics.dispatches,waveSubmissions:metrics.waveSubmissions};
      onProgress?.({...progress,phase:'patchmatch-gpu-submitted',stage:'ordered-fronts',completed:it*waves+start});
      // Mapping is the fence for this strip. A failing validation scope must
      // never turn an old readback into a valid field.
      await io.end();
      logical+=await io.map(read,out,words=>acceptFronts(words,plan,strip,state,start,length,it,metrics,io.fail));
      record.drained=true;
      onProgress?.({...progress,phase:'patchmatch-gpu-mapped',stage:'ordered-fronts',completed:it*waves+start+length});
    }
    metrics.propagationReadbackMs+=performance.now()-at;
    await lease(1,0,'front-ordered-inverse');
    const before=performance.now();
    const inverse=invertFronts(state,mask,signal);
    comparisons+=BigInt(logical)+BigInt(inverse);
    metrics.reverseMs+=performance.now()-before;
    onProgress?.({phase:'patchmatch-iteration',completed:it+1,total:iterations,
      backend:metrics.backend,dispatches:metrics.dispatches,waveSubmissions:metrics.waveSubmissions,
      activePixels:plan.count,bankUploads:metrics.bankUploads,
      gpuTextureBytes:metrics.gpuTextureBytes,gpuBufferBytes:metrics.gpuBufferBytes});
  }
  return comparisons;
}

export async function runFronts(provider,plan,options,{mask,axes,source,target,stores,geometry,ownArray,announce}){
  const {budget,signal,iterations=8,seed=729,denseFrontLimit}=options;
  requireValue(!provider.busy&&!provider.closed&&Number.isInteger(iterations)&&iterations>0&&
    iterations<=0x7fffffff&&Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff&&
    typeof (options.compare??false)==='boolean','Invalid dense strip request');
  checkAbort(signal);
  const metrics={backend:'webgpu-causal16-fronts',descriptors:'native-cpu-float32',
    initialization:'webgpu',propagation:'webgpu',randomSearch:'webgpu',
    reverse:plan.symmetric?'ordered-symmetric-cpu':'webgpu-score-ordered-cpu',
    geometry:geometry.mode,iterations,activePixels:plan.count,dispatches:0,waveSubmissions:0,
    gpuTextureBytes:0,gpuBufferBytes:0,sourceStoreReadBytes:0,sourceStoreReadCalls:0,
    bankUploadBytes:0,bankUploads:0,stateUploadBytes:0,stateReadBytes:0,
    physicalOffers:0,propagationReadbackMs:0,reverseMs:0,compileMs:0};
  if(plan.histPages)Object.assign(metrics,{histograms:true,descriptors:'stored-sift-float32-histogram'});
  provider.busy=true;
  const record=gpuTransaction(provider);
  let primary;
  const lease=async(cpu,gpu,label)=>{
    await record.lease?.release();record.lease=null;
    record.lease=await provider.scheduler.acquire({cpu,gpu,signal,resourceOwner:'patchmatch',label});
  };
  try{
    if(!provider.device)await openOwnedGpuDevice(provider,signal);
    record.device=provider.device;
    const io=frontIO(provider,record,signal,metrics);
    const limits=provider.device.limits;
    if(!fitStrip(plan,Infinity,limits,denseFrontLimit))
      io.fail('GPU_LIMIT','PatchMatch strip or descriptor atlas exceeds device limits');
    const before=budget.total();
    const needFee=provider.pipelines.has(plan.key)?0:PIPELINE_FEE;
    const strip=await makeFrontRoom(plan,stores,options,limits,denseFrontLimit,needFee);
    const minimum=frontStrip(plan,FRONTS).extra+needFee;
    const room=budget.limit-budget.total();
    announce('front-plan',{transport:plan.histPages?'sift-histograms':'atlas-fronts',requiredBytes:minimum,textureBytes:plan.textureBytes,
      plannedBytes:strip?strip.extra+needFee:minimum,activePixels:plan.count,
      releasedBytes:Math.max(0,before-budget.total()),availableBytes:room,
      maxStorageBufferBindingSize:limits.maxStorageBufferBindingSize,maxBufferSize:limits.maxBufferSize,
      maxTextureDimension2D:limits.maxTextureDimension2D,fronts:strip?.fronts??0});
    if(!strip)io.fail('MEMORY_LIMIT','Insufficient budget for the smallest dense strip');
    metrics.releasedBytes=Math.max(0,before-budget.total());
    io.reserve(strip.extra);
    metrics.fronts=strip.fronts;
    metrics.plannedBytes=strip.extra+needFee;
    // Mask and both n-word planes belong to the enclosing stored-field owner.
    // The asymmetric reverse plane is temporary and lives only until the fence.
    let targets,scores;
    try{
      targets=ownArray(allocateTypedArray(Int32Array,plan.n,{label:'front-targets'}),'front-targets');
      scores=ownArray(allocateTypedArray(Uint32Array,plan.n,{label:'front-scores'}),'front-scores');
    }catch(error){throw gpuOwnerFailure(provider,error);}
    const reciprocal=plan.symmetric?null:io.host(Uint32Array,plan.n,'front-reciprocal');
    const comparisons=await sweep({provider,record,io,plan,geometry,strip,options,lease,metrics},
      {targets,scores,reciprocal},source,target,mask,axes);
    checkAbort(signal);
    return {targets,distancesSquared:new Float32Array(scores.buffer,scores.byteOffset,plan.n),
      comparisons,metrics,release(){}};
  }catch(error){primary=error;throw error;}
  finally{
    try{
      // A lost queue or a lost validation scope may never reply. Retire
      // through the acknowledged device-loss protocol on failure only.
      if(primary&&record.device&&(provider.lost||!record.drained||record.scopes))
        await retireOwnedGpuDevice(provider);
      else await retireGpuTransaction(provider,record);
    }
    catch(error){
      provider.retirementNeeded=true;
      try{await retireOwnedGpuDevice(provider);}catch(cleanup){attachGpuCleanup(error,cleanup);}
      if(primary)attachGpuCleanup(primary,error);else throw error;
    }finally{provider.busy=false;}
  }
}
