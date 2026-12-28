import "../../runtime-context.js?v=0.33.3";
import {EngineError,checkAbort,normalizeResourceError} from './errors.js';
// Only use these wrappers around an actual WebGPU API call. Admission,
// scheduler, source I/O, user callbacks and input errors retain their identities.
export function nativeGpuBoundaryError(error,{signal}={}){
 let code;try{code=error?.code;}catch{return error;}
 if(typeof code==='string'&&code)return error;
 if(typeof DOMException==='function'&&error instanceof DOMException){
  if(signal?.aborted)try{checkAbort(signal);}catch(cancelled){return cancelled;}
  return normalizeResourceError(new EngineError('GPU_FAILED',error.message||'Native WebGPU operation failed.',{cause:error}),{allocationKind:'gpu'});
 }
 return normalizeResourceError(error,{allocationKind:'gpu'});
}
export function nativeGpuSync(operation,options){try{return operation();}catch(error){throw nativeGpuBoundaryError(error,options);}}
export async function nativeGpuAsync(operation,options){try{return await operation();}catch(error){throw nativeGpuBoundaryError(error,options);}}
export function gpuFallbackError(error){let code;try{code=error?.code;}catch{return false;}return ['UNSUPPORTED_BACKEND','GPU_UNAVAILABLE','GPU_FAILED','GPU_OUT_OF_MEMORY','GPU_LIMIT','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(code);}

// An adapter belongs to its requesting realm and may be consumed only once.
// Sessions request their own adapter. Keep only the admission result, never a
// GPUAdapter, device, model, input or benchmark. A fallback adapter can also
// be described as Vulkan, so do not infer hardware from a backend name.
function softwareAdapter(adapter){
 try{if(adapter.isFallbackAdapter===true)return true;}catch{}
 let info;
 try{info=adapter.info;}catch{return false;}
 if(info?.isFallbackAdapter===true)return true;
 return /swiftshader|llvmpipe|lavapipe|softpipe|software|\bwarp\b|basic render driver/i
   .test([info?.vendor,info?.architecture,info?.device,info?.description].join(' '));
}
export async function requestNativeWebGpuAdapter({signal}={}){
 const gpu=globalThis.navigator?.gpu,attempts=[];
 let cause;
 checkAbort(signal);
 if(typeof gpu?.requestAdapter==='function'){
  for(const preference of ['high-performance','default']){
   let adapter;
   try{adapter=await gpu.requestAdapter(preference==='default'?undefined:{powerPreference:preference});}
   catch(error){
    cause=error;
    attempts.push({preference,outcome:'request-failed',message:error?.message??String(error)});
    checkAbort(signal);continue;
   }
   checkAbort(signal);
   if(adapter&&typeof adapter.requestDevice==='function'&&!softwareAdapter(adapter))return adapter;
   attempts.push({preference,outcome:!adapter?'no-adapter':typeof adapter.requestDevice!=='function'?'no-device-api':'software-adapter'});
  }
 }
 throw new EngineError('GPU_UNAVAILABLE','The browser did not provide a native WebGPU adapter.',
  {cause,details:{webgpuAdapter:{available:typeof gpu?.requestAdapter==='function',attempts}}});
}

// The extension and the bundled engine both import this shared module. A
// negative result suppresses bursts of requests, not future analyses after
// a device change. Explicit requests can immediately retry a failed lookup.
let admission,serial=0;
function currentAdmission(gpu){
 if(admission?.gpu!==gpu||admission?.request!==gpu?.requestAdapter||
    admission?.retryAt!==undefined&&admission.retryAt<=performance.now())admission=undefined;
 return admission;
}
export function nativeGpuAdmission(){
 const gpu=globalThis.navigator?.gpu,state=currentAdmission(gpu);
 if(typeof gpu?.requestAdapter!=='function')return {adapter:false,reason:'api-unavailable'};
 return {adapter:state?.available,reason:state?.reason,dispatch:state?.dispatch,generation:state?.generation};
}
export function invalidateNativeGpuAdmission(generation){
 if(generation===admission?.generation)admission=undefined;
}
export function noteNativeGpuExecution(generation,evidence){
 const state=currentAdmission(globalThis.navigator?.gpu);
 if(state?.available&&state.generation===generation&&evidence?.observed===true&&evidence.dispatches>0&&evidence.submissions>0)
  state.dispatch=true;
}
function startAdmission(gpu){
 const state={gpu,request:gpu.requestAdapter,generation:++serial};
 admission=state;
 state.pending=requestNativeWebGpuAdapter().then(()=>{
  state.available=true;
 },error=>{
  if(error?.code!=='GPU_UNAVAILABLE'){if(admission===state)admission=undefined;throw error;}
  state.available=false;state.error=error;
  state.reason=error.details.webgpuAdapter.attempts.at(-1)?.outcome??'api-unavailable';
  state.retryAt=performance.now()+2000;
 });
 return state;
}
async function waitForAdmission(pending,signal){
 if(!signal)return pending;
 let cancel;
 try{
  await Promise.race([pending,new Promise((_,reject)=>{
   cancel=()=>reject(new EngineError('CANCELLED','Task cancelled.'));
   signal.addEventListener('abort',cancel,{once:true});
   if(signal.aborted)cancel();
  })]);
 }finally{signal.removeEventListener('abort',cancel);}
}
// Preserve auto after successful admission so existing per-graph memory
// recovery and CPU fallback still apply. Explicit CPU work never probes.
export async function resolveNativeGpuBackend(backend='auto',signal){
 if(backend!=='auto'&&backend!=='webgpu')return backend;
 checkAbort(signal);
 for(;;){
  const gpu=globalThis.navigator?.gpu;
  let state=currentAdmission(gpu);
  if(typeof gpu?.requestAdapter!=='function'){
   if(backend==='webgpu')throw new EngineError('GPU_UNAVAILABLE','WebGPU adapter API unavailable.');
   return 'cpu';
  }
  if(!state||backend==='webgpu'&&state.available===false)state=startAdmission(gpu);
  if(state.available===undefined){
   await waitForAdmission(state.pending,signal);
   checkAbort(signal);
   if(state!==currentAdmission(globalThis.navigator?.gpu))continue;
  }
  if(state.available)return backend;
  if(backend==='webgpu')throw state.error;
  return 'cpu';
 }
}
export async function nativeNeuralProvider(backend,signal){
 return (await resolveNativeGpuBackend(backend,signal))==='cpu'?'wasm':'webgpu';
}
