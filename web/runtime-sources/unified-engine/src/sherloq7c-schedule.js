import "../../runtime-context.js?v=0.33.3";
// Scheduling is independent of the requested algorithm. The native controller
// retains its ordering, 3-step Fast cap, Precision certificate and cache keys.
import {EngineError} from './errors.js';
import {createBoundedGpuInitializer} from '../vendor/frozen-sherloq7c183/experiments/resident-bounded-gpu-initializer.mjs';
import {runPair} from './sherloq7c-paired-gpu.js';

const MiB=1024**2;
const recoverable=e=>(['GPU_LIMIT','GPU_UNAVAILABLE','GPU_MEMORY','GPU_SHADER','GPU_VALIDATION','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(e?.code)||(e instanceof DOMException&&['NotSupportedError','OperationError'].includes(e.name)))&&!e.cleanupError&&!e.cleanupErrors&&!e.retryCleanup;
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
function seed(args,metrics){
 const n=args.source.width*args.source.height;
 return {initial:args.seedDestination,metrics:{...metrics,seedMode:'schwarz',requestedSeedMode:'conditioned',
  selectedMode:'schwarz',seedStorage:'borrowed-native-f32-scratch',seedBytes:0,seedCapacityBytes:4*n},release(){}};
}

// Do not change the historical seed family, tiling, or native admission.
// The memory margin covers the full native heap estimate plus the live GPU
// window, export and transfer banks. Reserve still checks each allocation.
function exclusion(a,parent){
 const {source,preparation:p,budget}=a,n=source.width*source.height;
 if(!a.seedDestination?.writeSpan||!a.graph?.readLevelSpan||p.components<=64||!p.edges)return 'native-layout';
 const ratio=p.minNeighborGap/p.weakScale;
 if(!Number.isFinite(ratio)||ratio<1/8||(p.components>.75*n&&ratio<.5))return 'conditioned-pdhg';
 if(parent.recovering||parent.isBackingUnderPressure?.('wasm')||
  Math.min(parent.limit-parent.total(),budget.limit-budget.total())<380*n+96*MiB)return 'memory';
 return null;
}

export function createPairRunner(engine,gpu,parent,scheduling='overlap'){
 if(!['serial','reuse','overlap'].includes(scheduling))throw new TypeError('Unknown 7C schedule');
 // One runner per serialized engine. A stable initializer preserves graph and
 // pair reuse. Never retain a source through this optional speculation guard.
 let job;
 const warm={fast:new WeakSet(),precision:new WeakSet()};
 function scheduler(mode){
  const standard=createBoundedGpuInitializer({mode,seedMode:'conditioned',momentum:.99});
  return async a=>{
   const j=job;
   if(a.micro===0){
    j.warm.add(a.source);
    if(!j.active)return standard(a);
    const task=j.active;
    task.requested=performance.now();
    task.gate.resolve(a.seedDestination);
    const {value,error}=await task.done;
    j.active=null;
    if(error){
     if(a.signal?.aborted||!recoverable(error))throw error;
     j.reason='zero-retry-'+error.code;
     return standard(a);
    }
    j.trace={schedule:scheduling,sharedGraph:true,zeroGpuMs:task.completed-task.submitted,
      concurrentMs:Math.max(0,Math.min(task.completed,task.requested)-task.submitted),
      waitForZeroMs:performance.now()-task.requested,windowBytes:value.plan.windowBytes+128};
    return seed(a,value);
   }
   j.reason=!j.pair?'single-target':j.warm.has(a.source)?'prior-zero':exclusion(a,parent);
   if(j.reason)return standard(a);
   const {source,preparation:p,graph,signal,budget,micro,precision,smallPalette}=a;
   const gate=deferred(),first=deferred();
   const task={gate,destination:gate.promise,waitForCpu:scheduling==='reuse',
    zeroIterations:precision==='1e-2'?4096:1024,
    first:metrics=>{task.began=performance.now();first.resolve({metrics})}};
   const iterations=smallPalette&&micro===1&&precision==='1e-2'?512:1024;
   j.active=task;
   task.done=runPair({width:source.width,height:source.height,graph,median:p.median,weakScale:p.weakScale,
     normalizer:p.normalizer,readLevelSpan:(target,offset)=>graph.readLevelSpan(target,offset)},micro,{
     pair:task,seed:a.seedDestination,signal,onProgress:a.onProgress,iterations,momentum:.99,pairComponents:true,
     batchIterations:512,windowBytes:Math.floor((budget.limit-budget.total())*.8),reserve:n=>budget.reserve(n)
    }).then(value=>({value}),error=>({error}));
   const {metrics,error}=await Promise.race([first.promise,task.done]);
   if(metrics)return seed(a,metrics);
   j.active=null;
   if(signal?.aborted||!recoverable(error))throw error;
   j.reason='serial-retry-'+error.code;
   return standard(a);
  };
 }
 const auto=scheduler('auto'),required=scheduler('required');
 return async(source,params,hooks)=>{
  const mode=params.computationMode??'precision';
  const skip=scheduling==='serial'?'requested':!gpu||params.backend==='cpu'?'cpu':hooks.initialize?'external':!globalThis.navigator?.gpu?'gpu-unavailable':null;
  const j=job={pair:!!params.micro&&((params.prepareRevelationRange??(mode==='fast'))||params.revelation!==1),warm:warm[mode],reason:skip};
  const budgetBytes=engine.budget.limit,availableBytes=budgetBytes-engine.budget.total();
  let result;
  try{
   result=await engine.run(source,params,skip?hooks:{...hooks,initialize:params.backend==='webgpu'?required:auto});
   const m=result.metrics;
   const trace={requestedSchedule:scheduling,requestedMode:mode,effectiveMode:m.effectiveComputationMode,
    version:1,budgetBytes,availableBytes,nativeVariant:m.nativeSelection?.variant,requestedBackend:params.backend,width:result.width,height:result.height,maxSide:m.maxSide,
    workingPrecision:m.workingPrecision,approximate:m.approximate,strictPrecisionMet:m.strictPrecisionMet,
    range:m.certifiedRevelationRange??m.preparedRevelationRange??null,
    actualGPUWork:m.actualGPUWork,fallback:m.fallbackReason??null,
    precision:m.requestedPrecision,micro:m.micro,revelation:m.revelation,
    initializers:[m.preparedInitialization,m.preparedZeroInitialization].map(g=>g?{method:g.seedMode,storage:g.seedStorage,iterations:g.iterations,bands:g.plan?.bands,batchIterations:g.batchIterations,sharedGraph:!!g.sharedGraph,reason:g.reason??null}:null),
    steps:m.preparedTargets?.map(t=>({micro:t.micro,backend:t.preparationBackend,graph:t.graphLayout,preconditioner:t.preconditioner,
      curvatureBits:t.curvatureCacheBits,massBits:t.nativeMassEncodingBits,krylovVectors:t.krylovVectors,newton:t.sweeps,cg:t.cgIterations,seedAccepted:t.seedAccepted,cached:!!t.zeroPackedCache})),stateHit:!!m.reuse?.stateHit,zeroCacheHit:!!m.work?.zeroTargetCacheHits,
    ...(j.trace??{schedule:m.reuse?.stateHit?'cache':'serial',reason:j.reason??(j.active?'zero-reused':'no-pair')})};
   // Optional replay guard for the same input and build. Revelation, timing,
   // batching and scheduling can vary. A mismatch never returns a surface.
   trace.pathKey=JSON.stringify([trace.version,trace.width,trace.height,trace.micro,trace.precision,
    trace.requestedMode,trace.effectiveMode,trace.nativeVariant,trace.workingPrecision,
    trace.initializers.map(g=>g&&[g.method,g.iterations,g.bands]),trace.steps]);
   if(hooks.require7CPath!==undefined&&hooks.require7CPath!==trace.pathKey){
    await result.release();result=null;
    throw new EngineError('NUMERICAL_PATH_MISMATCH','7C numerical path differs from the requested replay.',{details:{execution7C:trace}});
   }
   result.metrics=Object.freeze({...m,execution7C:Object.freeze(trace)});
   return result;
  }finally{
   job=null;
   // The native controller can skip the second solve on a cache hit, or
   // cancel before it borrows the second scratch vector. Drain either way.
   if(j.active){
    j.active.gate.resolve(null);
    const {error}=await j.active.done;
    if(error&&(!hooks.signal?.aborted||error.cleanupErrors)){await result?.release();throw error}
   }
  }
 };
}
