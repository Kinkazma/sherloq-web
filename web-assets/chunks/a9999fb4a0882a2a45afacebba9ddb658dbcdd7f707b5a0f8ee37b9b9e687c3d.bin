// A fresh dedicated worker owns one WebGPU device and one ORT heap.
// Reuse the packaged JSEP runtime for the graphs that cannot run with
// the asyncify provider on small WebKit devices.
import {installGpuBufferLedger} from '../../unified-engine/src/gpu-buffer-ledger.js';
import {fetchM3Asset} from '../../unified-engine/src/m3-asset.js';

const wasm=new URL('../../unified-engine/vendor/segmentation/ort-wasm-simd-threaded.jsep.wasm',import.meta.url);
const identity={bytes:28312028,sha256:'3ad23231b5bd6d9dda55a7f84606315e0bf35b6750c28ee993c987c54cacab0f'};
export async function graphRuntime(job,gpuBytes){
  const pages=job.maximumHeapBytes/65536;
  if(!Number.isSafeInteger(pages)||pages<=0||!Number.isSafeInteger(gpuBytes)||gpuBytes<=0)
    throw Error('Missing GPU or heap admission');
  const ledger=installGpuBufferLedger();
  if(!ledger)throw Error('Missing GPU buffer ledger');
  ledger.setMaximumBytes(gpuBytes);
  globalThis.__sherloqNeuralMemoryPages=pages;
  const factoryUrl=new URL('./gpu-factory.mjs',import.meta.url).href;
  const ort=await import('./spai-stream.mjs');
  ort.compactGraphCache(job.tiledAttention?'adaifl':job.staged===true);
  ort.env.wasm.numThreads=self.crossOriginIsolated?job.threads:1;
  ort.env.wasm.wasmBinary=await fetchM3Asset(wasm,identity);
  ort.env.wasm.wasmPaths={mjs:factoryUrl,wasm:wasm.href};
  ort.env.wasm.proxy=false;
  ort.env.webgpu.powerPreference='high-performance';
  return {ort,factoryUrl,ledger,guard:guardDevice};
}

const devices=new WeakMap();
// A dying GPU may leave a map or an inference promise unresolved. Only a
// device-loss event ends this wait. Keep a single observer per GPUDevice.
export async function guardDevice(device,call){
  if(!device?.lost?.then)throw Error('Missing GPU device for this call');
  let state=devices.get(device);
  if(!state){
    state={waiters:new Set(),loss:null};
    devices.set(device,state);
    const lost=info=>{
      const error=Error('WebGPU device lost during inference ('+(info?.reason||'unknown')+')');
      error.details={deviceLost:true,provider:'webgpu',stage:'inference'};
      state.loss=error;
      for(const fail of state.waiters)fail(error);
    };
    device.lost.then(lost,lost);
  }
  if(state.loss)throw state.loss;
  let fail;
  const loss=new Promise((_,reject)=>{fail=reject;state.waiters.add(reject)});
  try{return await Promise.race([Promise.resolve().then(call),loss])}
  finally{state.waiters.delete(fail)}
}
