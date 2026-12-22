import {requestNativeWebGpuAdapter} from '../../native-webgpu-adapter.js';
import {checkAbort} from '../../unified-engine/src/errors.js';
import {installShaderBounds,stats} from '../shader-bounds-v2.mjs';
import * as ort from '../ort/ort.webgpu.min.mjs';
import * as flow from '../ort/file.mjs';
import {heapBytes,fragmentHeap} from '../ort/factory.tablet.mjs';
import {sourceSha256,planSha256} from './plan.mjs';
import {names,largestFragment,loadSource,retireSource,withFragment} from './weights.mjs';
import {group,retire} from './residency.mjs';

function create(data){
  return ort.InferenceSession.create(data,{
    // Keep storage through submission. "disabled" can destroy an input
    // while the native EP is still encoding the command buffer.
    executionProviders:[{name:'webgpu',storageBufferCacheMode:'lazyRelease'}],
    graphOptimizationLevel:'all',preferredOutputLocation:'gpu-buffer'
  });
}

function configure(install=installShaderBounds){
  install();
  const wasm=new URL('../ort/ort-wasm-simd-threaded.asyncify.wasm',import.meta.url).href;
  const mjs=new URL('../ort/factory.tablet.mjs',import.meta.url).href;
  globalThis.__m3MaximumWasmPages=32768;
  ort.env.wasm.numThreads=1;
  ort.env.wasm.proxy=false;
  ort.env.wasm.wasmPaths={mjs,wasm};
}

// No call signal, progress observer, source array or image is captured in
// the object that the worker keeps between requests.
const standard={loadSource,retireSource,withFragment,sourceSha256,planSha256,largestFragment,names,stats};
function host(budget,graph,phone,reader=standard){
  const {loadSource,retireSource,withFragment,sourceSha256,planSha256,largestFragment,names,stats}=reader;
  const sessions=new Map();
  let source,closing;
  const counters={modelLoads:0,modelReadBytes:0,modelWrittenBytes:0,
    sessionOpens:0,peakSessions:0,fragmentOpenMs:0,
    directFragments:0,directFragmentBytes:0,stagedFragmentBytes:0};
  async function detach(){
    const old=source;
    source=undefined;
    if(old)await retireSource(old);
  }
  async function close(){
    try{await retire(sessions);}finally{await detach();}
  }
  async function acquire(name,signal){
    checkAbort(signal);
    if(closing||!source)throw Error('Closed V3 weight source');
    const start=performance.now();
    try{
      if(model.windowed)await retire(sessions,group(name));
      const session=await withFragment(source,name,budget,signal,counters,create,fragmentHeap());
      sessions.set(name,session);
      counters.sessionOpens++;
      counters.peakSessions=Math.max(counters.peakSessions,sessions.size);
      flow.syncHeap();
      model.device??=ort.env.webgpu.device;
      if(!model.device||model.device!==ort.env.webgpu.device)throw Error('V3 execution provider changed device');
      checkAbort(signal);
      return session;
    }catch(e){
      const issue=flow.refusal()??e;
      if(issue?.code==='CANCELLED'||issue?.name==='AbortError')throw issue;
      const error=issue instanceof Error&&Object.isExtensible(issue)?issue:
        new Error('Native V3 session creation failed',{cause:issue});
      error.details={...error.details,fragment:name};
      throw error;
    }finally{counters.fragmentOpenMs+=performance.now()-start;}
  }
  async function load(signal,windowed){
    source=await loadSource(graph,budget,signal,{windowed,phone});
    model.windowed=windowed;
    model.weightStorage=source.backend;
    model.phone=phone===true;
    counters.modelLoads++;
    if(source.file)counters.modelWrittenBytes+=graph.bytes;
  }
  // Keep the device while making room for the weight store.
  async function constrain(signal){
    if(model.windowed)return;
    await retire(sessions,'score');
    await load(signal,true);
  }
  async function restart(signal){
    if(closing)throw Error('Closed V3 host');
    await retire(sessions);
    checkAbort(signal);
    flow.attach(budget,heapBytes);
    if(!source)await load(signal,true);
    model.device=undefined;
    await acquire('score',signal);
  }
  async function prepare(signal,windowed,onProgress){
    await load(signal,windowed);
    const initial=windowed?['score']:names;
    for(const name of initial){
      await acquire(name,signal);
      if(!(sessions.size%8)||sessions.size===initial.length)
        onProgress?.({phase:reader.phase??'trufor-v3-onnx',completed:sessions.size,total:initial.length});
    }
    if(!windowed)await detach();
    checkAbort(signal);
  }
  const model={session:{release:()=>closing??=close()},ort,sessions,largestFragment,planSha256,
    verifiedSha256:sourceSha256,bounds:stats,heapBytes,acquire,constrain,restart,counters};
  return {model,prepare};
}

export async function openPaged({budget,model:v3,signal,onProgress,windowed=false,phone=false}){
  const start=performance.now();
  if(v3.guardProfile!=='v2')throw Error('Unsupported paged V3 shader guard');
  if(v3.stream&&(v3.stream.planSha256!==planSha256||v3.stream.sessions!==names.length))
    throw Error('Unexpected V3 stream plan');
  return openFragments({budget,graph:v3.graph,signal,onProgress,windowed,phone,start},standard);
}

// Each dedicated product worker supplies its own pinned reader and shader
// guard. This helper never selects a model based on the input dimensions.
export async function openFragments({budget,graph,signal,onProgress,windowed,phone,start},reader){
  configure(reader.install);
  if(!heapBytes())ort.env.webgpu.adapter=await requestNativeWebGpuAdapter({signal});
  flow.attach(budget,heapBytes);
  const {model,prepare}=host(budget,graph,phone,reader);
  try{
    await prepare(signal,windowed,onProgress);
    budget.v3Measured=true;
    model.createMs=performance.now()-start;
    return model;
  }catch(error){
    try{await model.session.release();}catch(cleanup){if(cleanup!==error)error.cleanupError=cleanup;}
    throw error;
  }
}
