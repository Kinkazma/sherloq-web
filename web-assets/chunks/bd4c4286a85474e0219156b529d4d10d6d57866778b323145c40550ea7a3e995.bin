import {d2prlInputSide} from './input-side.js';
import {loadRoleModel} from './role-model.js';
import {installWorkerMessageProtocol} from '../../src/worker-message-protocol.js';
import {serializeEngineError} from '../../src/errors.js';
import {validateRoleRuntime,validateRoleFactory,validateRoleHeap,validateRoleInputs} from './role-runtime.js';
// Single useful inference per worker: no internal pool, probes or warm-up.
installWorkerMessageProtocol(self,async data => {
  if(data.roleSession) return runRoleSession(data);
  let session,outputs,model,runtime,bound,runtimeBytes=0;const feeds={};
  const SIDE=d2prlInputSide(data.inputSide);
  const reportHeap=()=>{const bytes=runtime?.heapBytes()??0;if(bytes){validateRoleHeap(bound,bytes);if(bytes!==runtimeBytes){self.postMessage({phase:'parameter-backing',backing:{id:Number.MAX_SAFE_INTEGER,action:runtimeBytes?'resize':'allocate',kind:'wasm',bytes,label:'ort-heap'}});runtimeBytes=bytes;}}};
  try {
    bound=validateRoleRuntime(data.roleRuntime??{runtimeId:'ort130-wasm-512mib',memoryMaximumBytes:512*1024**2},{modelBytes:data.modelBytes,modelSha256:data.modelSha256,inputs:data.modelInputs,outputs:data.modelOutputs});
    validateRoleInputs(bound,data.inputs,SIDE);
    runtime = await import(data.runtimeFactoryUrl);
    validateRoleFactory(bound,runtime);
    const ort = await import(data.ortUrl); ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = data.wasmPath;
    model=await loadRoleModel({modelUrl:data.modelUrl,modelBytes:data.modelBytes,modelSha256:data.modelSha256,onBacking:backing=>self.postMessage({phase:'parameter-backing',backing}),onRecovery:event=>self.postMessage({...event,phase:'resource-recovery'})});
    session=await ort.InferenceSession.create(model.data,{executionProviders:['wasm'],graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false});reportHeap();
    for (const [name, values] of Object.entries(data.inputs)) {
      for (const value of values) if (!Number.isFinite(value)) throw Error('Nonfinite role input');
      feeds[name] = new ort.Tensor('float32', values, [1, name === 'rgb' ? 3 : 1, SIDE, SIDE]);
    }
    self.postMessage({phase: 'inference'}); outputs = await session.run(feeds);reportHeap();
    const take=roleReply(feeds,outputs),target=take(outputs.target),source=take(outputs.source);
    if (target.length !== SIDE ** 2 || source.length !== SIDE ** 2) throw Error('Role output shape');
    self.postMessage({ok: true, target, source, ort: ort.env.versions, heapBytes: validateRoleHeap(bound,runtime.heapBytes()),parameterLoading:model.stats}, [target.buffer, source.buffer]);
  } catch (error) {try{reportHeap();}catch(heapError){error=heapError;}self.postMessage({ok: false, error: serializeEngineError(error)}); }
  finally { for (const t of Object.values(feeds)) t.dispose(); for (const t of Object.values(outputs ?? {})) t.dispose(); try{await session?.release();}finally{model?.release();} }
},{label:'d2prl-roles-bounded',onFailure:error=>self.postMessage({protocolFailure:true,ok:false,error:serializeEngineError(error)})});

// One model and one private ORT heap per worker. No input survives a reply.
let roleSession, runningRole=false;
async function runRoleSession(data){
  if(runningRole) throw Error('Concurrent role inference');
  runningRole=true;
  const {inputs,modelBytes,modelSha256,modelUrl,ortUrl,runtimeFactoryUrl,wasmPath}=data;
  const backing=b=>self.postMessage({phase:'parameter-backing',backing:b});
  const feeds={};
  let outputs,model,loader={reads:0,networkBytes:0,committedBytes:0,hashInstances:0};
  try{
    const side=d2prlInputSide(data.inputSide);
    const bound=validateRoleRuntime(data.roleRuntime,{modelBytes,modelSha256,inputs:data.modelInputs,outputs:data.modelOutputs});
    const identity=JSON.stringify([side,bound,modelUrl,modelSha256,ortUrl,runtimeFactoryUrl,wasmPath]);
    if(side!==448 || bound.runtimeId!=='ort130-wasm-256mib-d2prl' ||
       data.roleSession!==(roleSession?.uses??0)+1 || (roleSession && identity!==roleSession.identity))
      throw Error('Role session identity or sequence changed');
    validateRoleInputs(bound,inputs,side);
    const reused=!!roleSession;
    if(!reused){
      const runtime=await import(runtimeFactoryUrl);
      validateRoleFactory(bound,runtime);
      const ort=await import(ortUrl);
      ort.env.wasm.numThreads=1;
      ort.env.wasm.wasmPaths=wasmPath;
      model=await loadRoleModel({modelUrl,modelBytes,modelSha256,onBacking:backing,
        onRecovery:event=>self.postMessage({...event,phase:'resource-recovery'})});
      const session=await ort.InferenceSession.create(model.data,{executionProviders:['wasm'],
        graphOptimizationLevel:'disabled',enableCpuMemArena:false,enableMemPattern:false});
      roleSession={identity,session,ort,runtime,bytes:0,uses:0};
      loader=model.stats;
      model.release(); model=null;
    }
    const {session,ort,runtime}=roleSession;
    const reportHeap=()=>{
      const bytes=validateRoleHeap(bound,runtime.heapBytes());
      if(bytes!==roleSession.bytes)backing({id:Number.MAX_SAFE_INTEGER,
        action:roleSession.bytes?'resize':'allocate',kind:'wasm',bytes,label:'ort-heap'});
      roleSession.bytes=bytes;
    };
    reportHeap();
    let target,source;
    try{
      for(const [name,values] of Object.entries(inputs)){
        for(const value of values)if(!Number.isFinite(value))throw Error('Nonfinite role input');
        feeds[name]=new ort.Tensor('float32',values,[1,name==='rgb'?3:1,side,side]);
      }
      self.postMessage({phase:'inference'});
      outputs=await session.run(feeds);
      const take=roleReply(feeds,outputs);target=take(outputs.target);source=take(outputs.source);
      if(target.length!==side**2 || source.length!==side**2)throw Error('Role output shape');
    }finally{
      for(const t of Object.values(feeds))t.dispose();
      for(const t of Object.values(outputs??{}))t.dispose();
    }
    reportHeap();
    const uses=++roleSession.uses;
    self.postMessage({ok:true,target,source,ort:ort.env.versions,heapBytes:roleSession.bytes,
      parameterLoading:{...loader,retainedModelBytes:0,sessionUses:uses,sessionReuses:Number(reused),
        sessionInitializations:Number(!reused)}},[target.buffer,source.buffer]);
  }catch(error){
    self.postMessage({ok:false,error:serializeEngineError(error)});
  }finally{runningRole=false;model?.release();}
}

// Only complete, private ORT WASM results can be transferred as-is.
// Preserve copies for input aliases, sibling views and shared storage.
function roleReply(feeds,outputs){
  const blocked=new Set(Object.values(feeds).map(t=>t.data.buffer)),seen=new Set();
  for(const tensor of Object.values(outputs)){
    const b=tensor.data.buffer;
    if(seen.has(b))blocked.add(b);
    seen.add(b);
  }
  return tensor=>{
    const v=tensor.data,b=v.buffer;
    if(tensor.location==='cpu'&&tensor.type==='float32'&&Object.getPrototypeOf(v)===Float32Array.prototype&&
       b instanceof ArrayBuffer&&!b.resizable&&v.byteOffset===0&&v.byteLength>0&&v.byteLength===b.byteLength&&!blocked.has(b)){
      blocked.add(b);
      return v;
    }
    return v.slice();
  };
}
