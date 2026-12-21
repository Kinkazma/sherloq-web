import "../../runtime-context.js?v=0.33.3";
import {installUsefulGpuDispatchEvidence} from './useful-gpu-dispatch-evidence.js';
const usefulGpuDispatches=installUsefulGpuDispatchEvidence();
import {wasmAllocationFailure,copyTypedArray,allocateWasmMemory} from './allocation.js';
import {serializeEngineError} from './errors.js';
import {M3_ORT_ASSETS} from './m3-ort-assets.js';import {fetchM3Asset} from './m3-asset.js';import {RESEARCH_PREPARE_WASM} from './research-prepare-assets.js';
let ledger,guard,ort,provider,device,factoryUrl,image,tokens,vit,hrnet,combined,producer;
self.onmessage=async({data:job})=>{const usefulGpuStart=usefulGpuDispatches?.snapshot();
 let session;
 try{
  if(job.task==='init'){
   if(job.graphCache&&job.provider==='webgpu'){
    provider='webgpu';
    const {graphRuntime}=await import('../../extension-engine/runtime/m3-mobile.mjs');
    ({ort,factoryUrl,ledger,guard}=await graphRuntime(job,768*1024**2));
   }else{
   provider=job.provider;globalThis.__m3MaximumWasmPages=job.maximumHeapBytes/65536;const gpu=provider==='webgpu',identity=M3_ORT_ASSETS[gpu?'gpu':'cpu'];ort=await import(gpu?'../vendor/m3-ort/ort.webgpu.min.mjs':'../vendor/m3-ort/ort.wasm.min.mjs');factoryUrl=new URL(gpu?'../vendor/m3-ort/factory.asyncify.mjs':'../vendor/m3-ort/factory.mjs',import.meta.url).href;
   ort.env.wasm.wasmBinary=await fetchM3Asset(new URL(identity.path,import.meta.url),identity);ort.env.wasm.wasmPaths={mjs:factoryUrl,wasm:new URL(identity.path,import.meta.url).href};ort.env.wasm.numThreads=self.crossOriginIsolated?job.threads:1;ort.env.wasm.proxy=false;
   if(gpu){const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!adapter)throw Error('WebGPU adapter unavailable');const keys=['maxStorageBufferBindingSize','maxBufferSize','maxComputeWorkgroupStorageSize','maxComputeInvocationsPerWorkgroup','maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ','maxComputeWorkgroupsPerDimension','maxStorageBuffersPerShaderStage'];device=await adapter.requestDevice({requiredLimits:Object.fromEntries(keys.map(k=>[k,adapter.limits[k]]))});}
   }
   if(job.relay){
    tokens=new ort.Tensor('float32',job.relay.tokens,job.relay.dims);
    postMessage({ready:true});return;
   }
   if(job.features){combined=new ort.Tensor('float32',job.features,[1,4096,288]);postMessage({ready:true});return;}
   if(job.prepared){image=new ort.Tensor('float32',job.prepared,[1,3,1024,1024]);postMessage({ready:true});return;}
   const {default:create}=await import('../vendor/research-prepare/prepare.js'),prepare=await create({wasmBinary:await fetchM3Asset(new URL('../vendor/research-prepare/prepare.wasm',import.meta.url),RESEARCH_PREPARE_WASM),wasmMemory:allocateWasmMemory({initial:256,maximum:job.prepareHeapBytes/65536})}),ip=prepare._malloc(job.image.data.length),op=prepare._malloc(1024*1024*12);if(!ip||!op)throw wasmAllocationFailure(prepare,'FOCAL preparation allocation failed',!ip?job.image.data.length:1024*1024*12);prepare.HEAPU8.set(job.image.data,ip);if(prepare._research_prepare(ip,job.image.width,job.image.height,op,1)!==1)throw Error('FOCAL preparation failed');image=new ort.Tensor('float32',copyTypedArray(prepare.HEAPF32.subarray(op/4,op/4+1024*1024*3),{label:'focal-worker-output'}),[1,3,1024,1024]);prepare._free(ip);prepare._free(op);postMessage({ready:true});return;
  }
  const {stage,model}=job,gpu=provider==='webgpu',resident=gpu&&(stage==='embedding'||stage.startsWith('block-')),cpu=stage==='fusion'||stage==='cluster',options={executionProviders:[cpu?'wasm':gpu?{name:'webgpu',...(ledger?{}:{device}),preferredLayout:'NCHW'}:provider],graphOptimizationLevel:'all'};if(resident)options.preferredOutputLocation={output:'gpu-buffer'};
  if(job.parked){
   if(stage!=='fusion'||hrnet||job.parked.length!==32*256*256)throw Error('Invalid HRNet input');
   hrnet=new ort.Tensor('float32',job.parked,[1,32,256,256]);
  }
  if(ledger&&stage==='hrnet'&&job.branch){
   const [{openGraphStages},{default:plan},{createSHA256}]=await Promise.all([
     import('../../extension-engine/graph-stages.mjs'),import('../../extension-engine/hrnet-stages.mjs'),
     import('../vendor/hash-wasm/hashes.js')]);
   // The caller already transferred a private verified model buffer. The
   // stream borrows it directly rather than copying all 114 MB into a Blob.
   const response={ok:true,body:new ReadableStream({start(c){c.enqueue(model);c.close()}})};
   session=await openGraphStages(ort,plan,plan,options,createSHA256,()=>{
     device=ort.env.webgpu.device;
   },guard,{response,retire:()=>ledger.settle()});
  }else{
   session=await ort.InferenceSession.create(model,options);
   if(ledger)device=ort.env.webgpu.device;
  }
  const feeds=stage==='embedding'||stage==='hrnet'?{image}:stage==='fusion'?{vit,hrnet}:stage==='cluster'?{features:combined}:{tokens};const result=await (guard&&!session.stageCount?guard(device,()=>session.run(feeds)):session.run(feeds));
  // A GPU output may be returned before its producer has finished. Bound the
  // queue between blocks on a narrow phone, without copying tensors to CPU.
  if(job.drainGpu&&gpu&&device?.queue?.onSubmittedWorkDone)
    await (guard?guard(device,()=>device.queue.onSubmittedWorkDone()):device.queue.onSubmittedWorkDone());
  if(gpu&&job.drainGpu&&stage==='embedding'){image.dispose();image=null;}
  if(stage==='embedding'||stage.startsWith('block-')){tokens?.dispose();tokens=result.output;}
  else if(stage==='neck'){vit=result.output;tokens.dispose();tokens=null;}
  else if(stage==='hrnet'){hrnet=result.output;if(!job.branch){image.dispose();image=null;}}
  else if(stage==='fusion'){combined=result.output;vit.dispose();hrnet.dispose();vit=hrnet=null;}
  // A GPU tensor remains owned by its producing session until its consumer
  // has finished. Releasing that session first invalidates ORT buffer handles.
  await producer?.release();producer=null;
  if(resident){producer=session;session=null;}
  const {heapBytes}=await import(factoryUrl);const metadata={stage,provider:cpu?'wasm':provider,gpuExecution:usefulGpuDispatches?.since(usefulGpuStart),heapBytes:heapBytes(),...(ledger?{transport:'jsep',gpuMemory:ledger.snapshot()}:{}),threads:ort.env.wasm.numThreads};
  if(job.branch){
   if(stage!=='hrnet'||!hrnet||!image||hrnet.type!=='float32'||
      hrnet.dims.join(',')!=='1,32,256,256')throw Error('Invalid HRNet checkpoint');
   const values=hrnet.data.slice(),source=image.data;
   const original=source.buffer instanceof ArrayBuffer&&source.byteLength===source.buffer.byteLength?
    source:source.slice();
   hrnet.dispose();hrnet=null;image.dispose();image=null;
   await session.release();session=null;
   await device.queue.onSubmittedWorkDone();
   device.destroy();device=null;
   metadata.transferBytes=original.byteLength+values.byteLength;
   postMessage({metadata,branch:{source:original,values}},[original.buffer,values.buffer]);
   return;
  }
  if(job.handoff){
   if(!resident||!tokens||tokens.type!=='float32'||!producer)throw Error('Missing FOCAL continuation');
   const dims=Array.from(tokens.dims),values=await tokens.getData();
   if(!(values instanceof Float32Array)||values.length!==4096*1024)
    throw Error('Unexpected FOCAL continuation shape');
   const copy=values.slice();
   tokens.dispose();tokens=null;
   await producer.release();producer=null;
   await device.queue.onSubmittedWorkDone();
   device.destroy();device=null;
   metadata.transferBytes=copy.byteLength;
   postMessage({metadata,relay:{tokens:copy,dims,stage}},[copy.buffer]);
   return;
  }
  if(stage==='cluster'){
   const labels=Uint8Array.from(result.labels.data,Number),map=Float32Array.from(labels),features=combined.data.slice();for(const t of Object.values(result))t.dispose();combined.dispose();combined=null;await session.release();session=null;postMessage({map,features,metadata},[map.buffer,features.buffer]);
  }else{await session?.release();session=null;if(stage==='fusion'&&gpu){const features=combined.data.slice();combined.dispose();combined=null;postMessage({metadata,features},[features.buffer]);}else postMessage({metadata});}
 }catch(error){postMessage({error:serializeEngineError(error,'FOCAL_FAILED')});}
 finally{await session?.release();}
};
