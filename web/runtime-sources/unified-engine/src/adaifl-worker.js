import "../../runtime-context.js?v=0.33.3";
import {installUsefulGpuDispatchEvidence} from './useful-gpu-dispatch-evidence.js';
const usefulGpuDispatches=installUsefulGpuDispatchEvidence();
import {serializeEngineError} from './errors.js';
import {M3_ORT_ASSETS} from './m3-ort-assets.js';import {fetchM3Asset} from './m3-asset.js';import {prepareAdaifl} from './adaifl-prepare.js';
let ledger,guard,ort,provider,device,factoryUrl,image,tokens,producer;const features=[],owners=[],saved=new Set();
self.onmessage=async({data:job})=>{const usefulGpuStart=usefulGpuDispatches?.snapshot();
 let session;
 try{
  if(job.task==='init'){
   if(job.graphCache&&job.provider==='webgpu'){
    provider='webgpu';
    const {graphRuntime}=await import('../../extension-engine/runtime/m3-mobile.mjs');
    ({ort,factoryUrl,ledger,guard}=await graphRuntime({...job,tiledAttention:true},1024*1024**2));
   }else{
   provider=job.provider;globalThis.__m3MaximumWasmPages=job.maximumHeapBytes/65536;const gpu=provider==='webgpu',identity=M3_ORT_ASSETS[gpu?'gpu':'cpu'];ort=await import(gpu?'../vendor/m3-ort/ort.webgpu.min.mjs':'../vendor/m3-ort/ort.wasm.min.mjs');factoryUrl=new URL(gpu?'../vendor/m3-ort/factory.asyncify.mjs':'../vendor/m3-ort/factory.mjs',import.meta.url).href;
   ort.env.wasm.wasmBinary=await fetchM3Asset(new URL(identity.path,import.meta.url),identity);ort.env.wasm.wasmPaths={mjs:factoryUrl,wasm:new URL(identity.path,import.meta.url).href};ort.env.wasm.numThreads=self.crossOriginIsolated?job.threads:1;ort.env.wasm.proxy=false;
   if(gpu){const adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'});if(!adapter)throw Error('WebGPU adapter unavailable');const keys=['maxStorageBufferBindingSize','maxBufferSize','maxComputeWorkgroupStorageSize','maxComputeInvocationsPerWorkgroup','maxComputeWorkgroupSizeX','maxComputeWorkgroupSizeY','maxComputeWorkgroupSizeZ','maxComputeWorkgroupsPerDimension','maxStorageBuffersPerShaderStage'];device=await adapter.requestDevice({requiredLimits:Object.fromEntries(keys.map(k=>[k,adapter.limits[k]]))});}
   }
   image=new ort.Tensor('float32',job.prepared??prepareAdaifl(job.image),[1,3,1024,1024]);postMessage({ready:true});return;
  }
  const {stage,model}=job,gpu=provider==='webgpu',options={executionProviders:[gpu?{name:'webgpu',...(ledger?{}:{device}),preferredLayout:'NCHW'}:'wasm'],graphOptimizationLevel:'all'};const keep=['block-02','block-05','block-08','block-11'].includes(stage);
  const park=Boolean(ledger&&job.drainGpu);
  if(gpu&&!park&&stage!=='decoder')options.preferredOutputLocation={output:'gpu-buffer'};
  const graph=ledger&&job.drainGpu&&stage.startsWith('block-')
    ?await (await import('../../extension-engine/adaifl-tuiles.mjs')).tileBlock(ort,stage,model)
    :model;
  session=await ort.InferenceSession.create(graph,options);
  if(ledger)device=ort.env.webgpu.device;
  const feeds=stage==='embedding'?{image}:stage==='decoder'?Object.fromEntries(['a','b','c','d'].map((k,i)=>[k,features[i]])):{tokens},result=await (guard?guard(device,()=>session.run(feeds)):session.run(feeds));
  // A GPU output may be returned before its producer has finished. Bound the
  // queue between blocks on a narrow phone, without copying tensors to CPU.
  if(job.drainGpu&&gpu&&device?.queue?.onSubmittedWorkDone)
    await (guard?guard(device,()=>device.queue.onSubmittedWorkDone()):device.queue.onSubmittedWorkDone());
  if(tokens&&!saved.has(tokens))tokens.dispose();if(producer&&!owners.includes(producer))await producer.release();producer=null;
  if(stage==='embedding'){image.dispose();image=null;}
  const {heapBytes}=await import(factoryUrl),metadata={stage,provider,gpuExecution:usefulGpuDispatches?.since(usefulGpuStart),heapBytes:heapBytes(),...(ledger?{transport:'jsep',gpuMemory:ledger.snapshot()}:{}),threads:ort.env.wasm.numThreads};
  if(stage==='decoder'){
   const map=result.output.data.slice(),mask=Uint8Array.from(map,v=>v>.5?1:0);result.output.dispose();for(const t of features)t.dispose();for(const s of owners)await s.release();await session.release();session=null;postMessage({map,mask,metadata},[map.buffer,mask.buffer]);
  }else{
   tokens=result.output;
   if(park&&tokens.location!=='cpu')throw Error('Missing host copy of AdaIFL features');
   if(gpu&&!park){producer=session;session=null;}
   if(keep){features.push(tokens);saved.add(tokens);if(producer)owners.push(producer);}
   await session?.release();session=null;
   if(park)await ledger.settle();
   postMessage({metadata});
  }
 }catch(error){postMessage({error:serializeEngineError(error,'ADAIFL_FAILED')});}
 finally{await session?.release();}
};
