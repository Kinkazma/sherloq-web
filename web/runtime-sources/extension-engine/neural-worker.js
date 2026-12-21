// One listener per GPUDevice, never one .lost.then() per window. The slot
// is held only during a call. A lost device cannot retire more GPU work.
const watchers=new WeakMap();
function observeDevice(device){
  let state=watchers.get(device);
  if(state)return state;
  state={pending:null,loss:null};
  watchers.set(device,state);
  const lost=info=>{
    state.loss={reason:info?.reason==='destroyed'?'destroyed':'unknown',
      message:String(info?.message??'').slice(0,240)};
    state.pending?.();
  };
  device.lost.then(lost,lost);
  return state;
}

function gpuBoundary(device,call,counters){
  if(!device?.lost?.then)throw new EngineError('GPU_UNAVAILABLE','Missing WebGPU device.');
  const state=observeDevice(device);
  return (stage,action)=>new Promise((resolve,reject)=>{
    const onLoss=()=>{
      const {reason,message}=state.loss;
      const details={deviceLost:true,deviceReason:reason,provider:'webgpu',stage,call};
      // Counters on a retired device are optional. Never wait for them.
      try{
        const stats=counters?.();
        for(const key of ['dispatches','submissions']){
          const value=stats?.[key];
          if(Number.isSafeInteger(value)&&value>=0)details[key]=value;
        }
      }catch{}
      state.pending=null;
      reject(new EngineError('GPU_DEVICE_LOST',
        'WebGPU device lost during '+stage+' (call '+call+', '+reason+')'+(message?': '+message:''),{details}));
    };
    if(state.loss){onLoss();return;}
    if(state.pending){reject(new Error('Concurrent GPU call in single-session worker'));return;}
    state.pending=onLoss;
    function finish(done,value){
      if(state.pending!==onLoss)return;
      state.pending=null;
      done(value);
    }
    try{Promise.resolve(action()).then(v=>finish(resolve,v),e=>finish(reject,e));}
    catch(e){finish(reject,e);}
  });
}

function publishDeviceLoss(error,ledger){
  const report={error:serializeEngineError(error)};
  try{
    const snapshot=ledger?.snapshot();
    if(snapshot){report.gpuBytes=snapshot.bufferBytes;report.gpuMemory=snapshot;}
  }catch{}
  // The runtime heap may no longer be accessible. The pool retires the worker.
  self.postMessage(report);
}

let gpuCall=0;
// Validation progressive. Aucune session n'est créée avant vérification
// complète du nombre d'octets et du SHA-256 du graphe épinglé.
async function loadSpaiGraph(spec,target,createSHA256){
  const digest=await createSHA256();
  const response=await fetch(spec.url);
  if(!response.ok||!response.body)throw Error('SPAI download: '+response.status);
  const block=1024**2;
  let reader,byob=true,offset=0;
  try{reader=response.body.getReader({mode:'byob'});}
  catch(e){if(!(e instanceof TypeError))throw e;byob=false;reader=response.body.getReader();}
  try{
    let buffer=byob?new ArrayBuffer(block):null;
    for(;;){
      const {value,done}=byob?await reader.read(new Uint8Array(buffer)):await reader.read();
      if(done)break;
      if(value.length>target.length-offset)throw Error('SPAI model length mismatch');
      for(let i=0;i<value.length;i+=block){
        const part=value.subarray(i,i+block);
        target.set(part,offset);digest.update(part);offset+=part.length;
      }
      if(byob)buffer=value.buffer;
    }
  }finally{try{await reader.cancel();}finally{reader.releaseLock();}}
  if(offset!==spec.bytes||offset!==target.length)throw Error('SPAI model length mismatch');
  if(digest.digest('hex')!==spec.sha256)throw Error('SPAI model identity mismatch');
}

import {installUsefulGpuDispatchEvidence} from '../unified-engine/src/useful-gpu-dispatch-evidence.js';
const usefulGpuDispatches=installUsefulGpuDispatchEvidence();
import "../runtime-context.js?v=0.21.0";
// Derived from the existing SHERLOQ neural-graph-worker; shared protocol, lifecycle, and numerical runtime retained.
// Adds WebGPU validation/error scopes around session.run so shader validation failures cannot be published as detections.
import {installGpuBufferLedger} from './gpu-buffer-ledger.js';
import {closeGpuErrorScopes} from '../unified-engine/src/gpu-error-scope.js';
import {allocateTypedArray,allocateWasmMemory} from '../unified-engine/src/allocation.js';
import {neuralRuntimeError} from '../unified-engine/src/neural-runtime-error.js';
// The worker owns its actual ORT instance. Termination cancels initialization,
// download, CPU inference or GPU inference and destroys the model cache.
import {neuralOutputTransfer} from '../unified-engine/src/neural-output-transfer.js';
import {EngineError,serializeEngineError} from '../unified-engine/src/errors.js';
import {installWorkerMessageProtocol,workerMessageFailure} from '../unified-engine/src/worker-message-protocol.js';
const reusable=new Map();
const gpuLedger=installGpuBufferLedger();
let session,ort,runtime,asset,cfaModule,cfaProgram,cfaWeights,cfaGPU,execute,resourceReady;
const runtimeLifecycle={runtimeInitializations:0,modelInitializations:0,modelSwitches:0};
function waitForExecution(initializationMs,heapBytes){
 return new Promise(resolve=>{execute=resolve;self.postMessage({executionReady:true,initializationMs,heapBytes});});
}
function acquireResource(kind){return new Promise(resolve=>{resourceReady=resolve;self.postMessage({executionResource:kind});});}
async function modelBytes(spec,provider){
  const response=await fetch(spec.url);if(!response.ok)throw Error('Model download: '+response.status);
  const bytes=allocateTypedArray(Uint8Array,spec.bytes,{label:'neural-model-bytes'}),reader=response.body.getReader();let offset=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;if(offset+value.length>bytes.length)throw Error('Model length mismatch');bytes.set(value,offset);offset+=value.length;}}
  finally{await reader.cancel();reader.releaseLock();}
  if(offset!==bytes.length)throw Error('Model length mismatch');
  let sha;
  if(provider==='wasm'&&spec.compactSpai===true&&spec.bytes===453096948&&spec.sha256==='fcff9d05d2d1d2adff6288303206160e3b94bb28d6391c00bab9f34085558cdc'){
    const {createSHA256}=await import('../unified-engine/vendor/hash-wasm/hashes.js');
    const digest=await createSHA256();
    for(let p=0;p<bytes.length;p+=1048576)digest.update(bytes.subarray(p,p+1048576));
    sha=digest.digest('hex');
  }else sha=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  if(sha!==spec.sha256)throw Error('Model identity mismatch');return bytes;
}
installWorkerMessageProtocol(self,async data=>{
  if(data.command==='resource-ready'){if(!resourceReady)throw workerMessageFailure('neural-endpoint','message','unexpected-resource-ready');const resume=resourceReady;resourceReady=null;resume();return;}
 if(data.command==='execute'){if(!execute)throw workerMessageFailure('neural-endpoint','message','unexpected-execute');const resume=execute;execute=null;resume();return;}
  if(!data.runtime||typeof data.runtime!=='object'||!data.asset||!data.inputs||data.command!==undefined)throw workerMessageFailure('neural-endpoint','message','invalid-job');
  let usefulGpuStart;const initializationStart=performance.now();let initialized=false,phase='initialization';
  const feeds={};let outputs,boundary,lost=false;
  if(['cfa','noiseprint-plus'].includes(data.runtime.executor)){
   try{
    if(!cfaModule){
     initialized=true;
     asset=data.asset;self.postMessage({phase:'model-load'});
     const [weights,program,factory]=await Promise.all([modelBytes(asset),modelBytes(asset.program),import(data.runtime.factoryUrl)]);
     cfaWeights=new Float32Array(weights.buffer);cfaProgram=JSON.parse(new TextDecoder().decode(program));
     cfaModule=await factory.default({wasmMemory:allocateWasmMemory({initial:256,maximum:data.memoryMaximumBytes/65536},{label:'neural-native-heap'}),locateFile:name=>name.endsWith('.wasm')?data.runtime.wasmUrl:name});
     if(data.provider==='webgpu'){
      const gpu=await import(data.runtime.executor==='cfa'?'../unified-engine/src/cfa-gpu.js':'../unified-engine/src/noiseprint-plus-gpu.js');
      cfaGPU=await (data.runtime.executor==='cfa'?gpu.createCfaGPU():gpu.createNoiseprintPlusGPU());
     }
    }
    if(asset.sha256!==data.asset.sha256)throw Error('Worker model changed');
    await waitForExecution(initialized?performance.now()-initializationStart:0,cfaModule?.HEAPU8.byteLength??runtime?.heapBytes?.());phase='inference';usefulGpuStart=usefulGpuDispatches?.snapshot();
    self.postMessage({phase:'inference'});let tensor,name;
    if(data.runtime.executor==='cfa'){
     const {runCfaProgram,runCfaProgramHybrid}=await import('../unified-engine/src/cfa-program.js'),options={block:data.inputs.block.data[0],...(data.provider==='webgpu'?{acquireCpu:()=>acquireResource('cpu'),acquireGpu:()=>acquireResource('gpu'),releaseCpu:()=>self.postMessage({releaseExecution:true})}:{})};
     if(data.provider==='webgpu')tensor=await runCfaProgramHybrid(cfaModule,cfaProgram,cfaWeights,data.inputs.rgb,cfaGPU,options);
     else tensor=runCfaProgram(cfaModule,cfaProgram,cfaWeights,data.inputs.rgb,options);name='log_probabilities';
    }else{
     const options={globalHeight:data.inputs.global_height.data[0],offsetY:data.inputs.offset_y.data[0],globalWidth:data.inputs.global_width?.data[0]??data.inputs.rgb.dims[3],offsetX:data.inputs.offset_x?.data[0]??0};
     if(data.provider==='webgpu')tensor=await cfaGPU.run(cfaProgram,cfaWeights,data.inputs.rgb,options);
     else{const {runNoiseprintPlusProgram}=await import('../unified-engine/src/noiseprint-plus-program.js');tensor=runNoiseprintPlusProgram(cfaModule,cfaProgram,cfaWeights,data.inputs.rgb,options);}
     name='noiseprint';
    }
    if(tensor.data.byteLength>data.outputBytes)throw Error('Model output exceeds admitted size');
    self.postMessage({result:{[name]:tensor},heapBytes:cfaModule.HEAPU8.byteLength,gpuBytes:cfaGPU?.residentBytes,provider:data.provider,gpuExecution:usefulGpuDispatches?.since(usefulGpuStart),runtime:{executor:data.runtime.executor+'-native-order-v1',gpu:tensor.gpu??tensor.metrics}},[tensor.data.buffer]);
  }catch(error){self.postMessage({error:serializeEngineError(neuralRuntimeError(error,{provider:data.provider,phase,heapBytes:cfaModule?.HEAPU8.byteLength??runtime?.heapBytes?.()??0,maximumBytes:data.memoryMaximumBytes}),'NEURAL_EXECUTION')});}
   return;
  }
  try{
    if(data.provider==='webgpu')gpuLedger?.setMaximumBytes(data.gpuMaximumBytes);
    if(session&&asset.sha256!==data.asset.sha256){
      self.postMessage({phase:'model-release'});
      for(const cached of reusable.values())cached.tensor.dispose();reusable.clear();
      const old=session;session=null;if(data.provider==='webgpu'){
        const retire=gpuBoundary(ort.env.webgpu.device,gpuCall+1);
        await retire('session-release',()=>old.release());
      }else await old.release();asset=null;runtimeLifecycle.modelSwitches++;
    }
    if(!ort){
      initialized=true;
      globalThis.__sherloqNeuralMemoryPages=data.memoryMaximumBytes/65536;
      runtime=await import(data.runtime.factoryUrl);ort=await import(data.runtime.ortUrl);
      ort.env.wasm.numThreads=data.threads;ort.env.wasm.wasmPaths={mjs:data.runtime.factoryUrl,wasm:data.runtime.wasmUrl};
      if(data.provider==='webgpu')ort.env.webgpu.powerPreference='high-performance';
      runtimeLifecycle.runtimeInitializations++;
    }
    if(!session){
      initialized=true;asset=data.asset;
      self.postMessage({phase:'model-load'});
      const stream=data.provider==='webgpu'&&asset.compactSpai===true&&asset.bytes===453096948&&asset.sha256==='fcff9d05d2d1d2adff6288303206160e3b94bb28d6391c00bab9f34085558cdc';
      if(stream&&(!gpuLedger||typeof ort.spaiStream!=='function'))throw Error('Missing SPAI stream or GPU ledger');
      const sessionOptions={executionProviders:[data.provider==='webgpu'&&asset.preferredLayout?{name:'webgpu',preferredLayout:asset.preferredLayout}:data.provider],graphOptimizationLevel:asset.graphOptimizationLevel??'all',enableCpuMemArena:false,enableMemPattern:false};
      const staged=data.provider==='webgpu'&&phoneGraphBudget(asset);
      if(staged||stream&&asset.phoneStages===true){
        if(!gpuLedger||typeof ort.spaiStream!=='function')throw Error('Missing stream or GPU ledger');
        const [{openGraphStages},{default:plan},{createSHA256}]=await Promise.all([
          import('./graph-stages.mjs'),!staged?import('./spai-stages.mjs'):
           asset.method==='bfree'?import('./bfree-stages.mjs'):import('./doctamper-stages.mjs'),
          import('../unified-engine/vendor/hash-wasm/hashes.js')]);
        if(staged&&asset.method==='doctamper')ort.compactGraphCache();
        session=await openGraphStages(ort,asset,plan,sessionOptions,createSHA256,()=>{
          runtimeLifecycle.stageInitializations=(runtimeLifecycle.stageInitializations??0)+1;
          if(asset.method==='doctamper')self.postMessage({phase:'model-stage-'+runtimeLifecycle.stageInitializations});
        });
      }else{
      const bytes=stream?ort.spaiStream(asset.bytes,async dst=>{
        const {createSHA256}=await import('../unified-engine/vendor/hash-wasm/hashes.js');
        await loadSpaiGraph(asset,dst,createSHA256);
      }):await modelBytes(asset,data.provider);
      session=await ort.InferenceSession.create(bytes,sessionOptions);
      }
      runtimeLifecycle.modelInitializations++;
    }
    if(asset.sha256!==data.asset.sha256)throw Error('Worker model changed');
    await waitForExecution(initialized?performance.now()-initializationStart:0,cfaModule?.HEAPU8.byteLength??runtime?.heapBytes?.());phase='inference';usefulGpuStart=usefulGpuDispatches?.snapshot();
    if(data.provider==='webgpu'){
      const device=ort.env.webgpu.device;
      boundary=gpuBoundary(device,++gpuCall,()=>usefulGpuDispatches?.since(usefulGpuStart));
    }
    for(const [name,cached]of reusable)if(!Object.hasOwn(data.reusableInputs??{},name)){cached.tensor.dispose();reusable.delete(name);}
    for(const [name,key]of Object.entries(data.reusableInputs??{})){
      let cached=reusable.get(name);
      if(cached?.key!==key){
        cached?.tensor.dispose();reusable.delete(name);const item=data.inputs[name];if(!item)throw Error('Missing immutable neural input');let tensor;
        if(data.provider==='webgpu'){
          const device=ort.env.webgpu.device,size=item.data.byteLength;if(size>device.limits.maxStorageBufferBindingSize||size>device.limits.maxBufferSize)throw new EngineError('MEMORY_LIMIT','Reusable GPU input exceeds buffer memory limit',{details:{admissionScope:'fixed',requestedBytes:size,maximumBytes:Math.min(device.limits.maxStorageBufferBindingSize,device.limits.maxBufferSize)}});
          device.pushErrorScope('validation');device.pushErrorScope('out-of-memory');let buffer,scoped=true;
          try{buffer=device.createBuffer({size:Math.max(4,size),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC});device.queue.writeBuffer(buffer,0,item.data);scoped=false;const failure=await boundary('input-scopes',()=>closeGpuErrorScopes(device,{label:'reusable-neural-input',requestedBytes:size}));if(failure)throw failure;tensor=ort.Tensor.fromGpuBuffer(buffer,{dataType:'float32',dims:item.dims,dispose:()=>buffer.destroy()});}catch(error){if(error?.code==='GPU_DEVICE_LOST')throw error;buffer?.destroy();if(scoped)throw await boundary('input-scopes',()=>closeGpuErrorScopes(device,{cause:error,label:'reusable-neural-input',requestedBytes:size}));throw error;}
        }else tensor=new ort.Tensor('float32',item.data,item.dims);
        cached={key,tensor};reusable.set(name,cached);
      }feeds[name]=cached.tensor;
    }
    for(const [name,item]of Object.entries(data.inputs))if(!feeds[name])feeds[name]=new ort.Tensor(item.type??'float32',item.data,item.dims);
    self.postMessage({phase:'inference'});
    if(data.provider==='webgpu'){
      const device=ort.env.webgpu.device;
      device.pushErrorScope('validation');device.pushErrorScope('out-of-memory');
      let cause;
      try{outputs=await boundary('session-run',()=>session.run(feeds));}
      catch(error){if(error?.code==='GPU_DEVICE_LOST')throw error;cause=error;}
      const failure=await boundary('error-scopes',()=>closeGpuErrorScopes(device,
        {cause,label:'extension-neural-inference',validationCode:'NEURAL_EXECUTION'}));
      if(failure)throw failure;
    }else outputs=await session.run(feeds);
    for(const [name,tensor]of Object.entries(outputs))if(tensor.data instanceof Float32Array||tensor.data instanceof Float64Array){
      for(const value of tensor.data)if(!Number.isFinite(value))throw new EngineError('NEURAL_EXECUTION','Nonfinite model output: '+name);
    }
    phase='output';const {result,transfers,copiedOutputBytes}=neuralOutputTransfer(outputs,feeds,data.outputBytes);
    const gpuMemory=boundary?await boundary('buffer-retirement',()=>gpuLedger?.settle()):undefined;
    self.postMessage({result,copiedOutputBytes,heapBytes:runtime.heapBytes(),gpuBytes:gpuMemory?.bufferBytes,gpuMemory,runtime:ort.env.versions,runtimeLifecycle:{...runtimeLifecycle},provider:data.provider,gpuExecution:usefulGpuDispatches?.since(usefulGpuStart)},transfers);
  }catch(error){lost=error?.code==='GPU_DEVICE_LOST';
    if(lost){publishDeviceLoss(error,gpuLedger);return;}
    error=(data.provider==='webgpu'?gpuLedger?.failure():null)??error;const gpuMemory=data.provider==='webgpu'?gpuLedger?.snapshot():undefined;self.postMessage({gpuBytes:gpuMemory?.bufferBytes,gpuMemory,error:serializeEngineError(neuralRuntimeError(error,{provider:data.provider,phase,heapBytes:cfaModule?.HEAPU8.byteLength??runtime?.heapBytes?.()??0,maximumBytes:data.memoryMaximumBytes}),'NEURAL_EXECUTION')});}
  finally{if(!lost)for(const [name,t]of Object.entries(feeds))if(reusable.get(name)?.tensor!==t)t.dispose();if(!lost)for(const t of Object.values(outputs??{}))t.dispose();}
},{label:'neural-endpoint',onFailure:error=>self.postMessage({error:serializeEngineError(error)})});

// Same calculation used for admission and the enforced worker grant.
function fixedPhoneGraph(asset) {
  if(asset?.phoneStages!==true)return;
  if(asset.method==='bfree'&&asset.bytes===346253355&&
      asset.sha256==='aafa23f59e64ec4257a6ba3ad29955db5ff517baab0a257062d728fce0d3e3ee'){
    return {path:'models/bfree/encoder.onnx',peak:90918960,transfer:16};
  }
  if(asset.method==='doctamper'&&asset.bytes===268570166&&
      asset.sha256==='a8c8ab115523350f03f42005f0b724ed8fee828acd283b47b3cf44678dfc4f73'){
    return {path:'models/doctamper/doctamper.onnx',peak:75970493,transfer:64};
  }
}
function phoneGraphBudget(asset){
  const graph=fixedPhoneGraph(asset);
  if(!graph||!Number.isSafeInteger(asset.gpuWasmWorkspaceBytes)||asset.gpuWasmWorkspaceBytes<0)return;
  const unit=1024**2;
  const heap=Math.ceil((64*unit+2*graph.peak+asset.gpuWasmWorkspaceBytes)/(16*unit))*16*unit;
  // DTD has 51.3 MB of early weights during opening and less than 16 MB of
  // shared feature maps at inference. These two lifetimes do not overlap.
  return {heap,host:graph.transfer*unit,path:graph.path};
}

