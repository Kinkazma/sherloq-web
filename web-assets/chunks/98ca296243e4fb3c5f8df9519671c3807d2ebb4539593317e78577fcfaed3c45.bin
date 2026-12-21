import "../../runtime-context.js?v=0.33.3";
import {siftAtlas} from './dense-sift-atlas.js';
import {chooseFronts,frontLayout} from './dense-front-plan.js';
import {runFronts} from './dense-front-run.js';
import {chooseTransport,streamedBank,texturePlan} from './dense-sift-plan.js';
import {createOrderedReverse} from './dense-sift-ordered.js';
import {compactView} from './dense-sift-compact.js';
import {checkAbort,createCooperator,requireValue} from './errors.js';
import {DensePmGpu} from './dense-pm-gpu.js';
import {createDensePmReverse,densePmReverseHeapBound} from './dense-pm-reverse.js';
import {getExecutionScheduler} from './execution-scheduler.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {onceDenseRetirement,denseConstructionOwner,retireDenseOwners,cleanupDenseOwners} from './dense-owner-retirement.js';
import {acquireDensePmJob} from './dense-pm-job-gate.js';
import {describeDensePmGeometry} from './dense-pm-geometry.js';

// Preserve native field IDs while gathering only eligible descriptor vectors.
// The publication remains a complete native-coordinate field for coherence.

export async function tryRunStoredDensePmGpu(input,options={},sequence){
 let report={};
 let out=await runStoredGpu(input,options,sequence,report);
 // The adapter can expose a smaller binding than the host estimate.
 // Retire that attempt before opening a different transport.
 if(!out&&report.retry&&options.streamSift===undefined){
  checkAbort(options.signal);
  report={};out=await runStoredGpu(input,{...options,streamSift:true},sequence,report);
 }
 if(!out&&report.frontRetry&&!options.denseTransport){
  checkAbort(options.signal);
  out=await runStoredGpu(input,{...options,denseTransport:'fronts'},sequence,{});
 }
 return out;
}
async function runStoredGpu(input,options,sequence,report){
 const compact=input.first?.kind==='compact-sift';
 if(compact)input={...input,dimensions:128};

 const {budget,signal,maxWorkers=1,enableDenseGpu=false,backend='auto',onRetirementOwner}=options,{width,height,dimensions,first,second=first,mask,axes}=input,n=width*height;
 const announce=(stage,detail={})=>options.onProgress?.({phase:'patchmatch-gpu-plan',stage,dimensions,
   total:n,budgetBytes:budget?.limit,denseForm:options.denseForm,workers:maxWorkers,
   availableBytes:budget?.total?Math.max(0,budget.limit-budget.total()):undefined,...detail});
 const decline=(stage,error,detail={})=>{
  if(options.denseTransport!=='fronts'&&['GPU_LIMIT','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code)&&
    (dimensions===12||options.streamSift!==false)&&!report.retry&&stage!=='workspace'&&stage!=='front-execution')report.frontRetry=true;
  announce(stage,{...report,...detail,reason:error?.code??stage,
    ...(error?.details&&{requestedBytes:error.details.requestedBytes,shortfallBytes:error.details.shortfallBytes,
      gpuStage:error.details.gpuStage,gpuErrorKind:error.details.gpuErrorKind,bankUploads:error.details.bankUploads}),
    ...(error?.message?{message:error.message.slice(0,200)}:{})});
  return null;
 };
 if(!enableDenseGpu||backend==='cpu'||(!compact&&(!first?.readInto||!second?.readInto))||!mask?.readInto||!Number.isSafeInteger(n)||width<1||height<1||![12,128].includes(dimensions)||width*width+height*height>=0x7fffffff){
  if(sequence)await sequence.trim(Infinity);
  return decline(!enableDenseGpu?'gpu-profile':backend==='cpu'?'cpu-request':'descriptor-layout');
 }
 if(sequence)await sequence.trim(n*9+(axes?(width+height)*4:0)+8*1024**2);
 const jobGate=await acquireDensePmJob(budget,signal),charges=[],workspace=onceDenseRetirement(()=>retireDenseOwners(charges)),charge=bytes=>{const free=budget.reserve(bytes);charges.push(onceDenseRetirement(free));};
 try{charge(n*9+(axes?(width+height)*4:0)+8*1024**2);}catch(error){jobGate();if(['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code))return decline('workspace',error);throw error;}
 const scheduler=getExecutionScheduler(budget,{maxWorkers}),temporary=[],outputs=[],cooperate=createCooperator(signal);let provider,entry,keep=false,reverse,nativeBacking,nativeCapacity=0,output,success=false,failed=false,primary,cpuLease,temporaryOwner,outputOwner,readBytes=0,readCalls=0;
 const retireBody=onceDenseRetirement(async()=>{await retireDenseOwners(temporary);await workspace();jobGate();});
 try{
  temporaryOwner=denseConstructionOwner(temporary,{onRetirementOwner},retireBody);outputOwner=denseConstructionOwner(outputs,{onRetirementOwner});
  const allocate=(Type,length)=>{try{return new Type(length);}catch(error){if(error instanceof RangeError)return null;throw error;}};
  const ownArray=(value,label)=>{let backing=budget.registerBacking?.('array-buffer',value.byteLength,{owner:'patchmatch',label,identity:value.buffer}),done=false;temporary.push(onceDenseRetirement(async()=>{const bytes=await backing?.();backing=null;if(!done){if(bytes!==0)budget.notifyBackingRelease?.('array-buffer',bytes??value.byteLength);done=true;}}));return value;};
  const readInto=async(store,bytes,offset=0)=>{checkAbort(signal);await store.readInto(bytes,offset);readBytes+=bytes.byteLength;readCalls++;await cooperate();};
  const read=async(store,array)=>{const bytes=new Uint8Array(array.buffer,array.byteOffset,array.byteLength);requireValue(store.byteLength===bytes.byteLength,'Dense stored bank length mismatch');for(let offset=0;offset<bytes.length;offset+=1024**2)await readInto(store,bytes.subarray(offset,Math.min(bytes.length,offset+1024**2)),offset);};
  cpuLease=await scheduler.acquire({cpu:1,signal,resourceOwner:'patchmatch',label:'dense-stored-native-plan'});
  let nativeAxes=null;if(axes){nativeAxes=[];requireValue(Array.isArray(axes)&&axes.length===2,'Invalid stored native axes');for(let axis=0;axis<2;axis++){const allocated=allocate(Float32Array,axis?height:width);if(!allocated)return null;const values=ownArray(allocated,'dense-stored-axis-'+axis);if(axes[axis] instanceof Float32Array){requireValue(axes[axis].length===values.length,'Native axis length mismatch');values.set(axes[axis]);}else{requireValue(axes[axis]?.byteLength===values.byteLength&&typeof axes[axis].readInto==='function','Native axis store length mismatch');await readInto(axes[axis],new Uint8Array(values.buffer));}nativeAxes.push(values);}}
  const geometry=describeDensePmGeometry(width,height,{...options,axes:nativeAxes});if(!geometry)return decline('geometry');
  const maskArray=allocate(Uint8Array,n);if(!maskArray)return null;const allowed=ownArray(maskArray,'dense-stored-mask');await read(mask,allowed);
  let source=first,target=second;
  const filtered=compact&&(first.quarter||second.quarter);
  if(compact){
   const same=['hist','norms','turns','diverse','width','height','patch','offset','viewWidth','viewHeight','mirror','quarter']
     .every(k=>first[k]===second[k])&&first.weights.every((v,i)=>Object.is(v,second.weights[i]));
   // The existing 8 MiB host workspace covers the two bounded decoders.
   source=compactView(first,width,height,signal);
   target=same?source:compactView(second,width,height,signal);
   if(first.quarter)await source.filter(allowed);
   if(target!==source&&second.quarter)await target.filter(allowed);
  }
  let count=0;for(const value of allowed){if(value>3)return null;if(value)count++;}if(count<2)return decline('eligible',null,{activePixels:count});
  const packed=count<n;
  const elements=(packed?count:n)*dimensions,bankBytes=elements*4*(first===second?1:2),nativeBytes=densePmReverseHeapBound(first===second?0:elements*4,first===second?0:elements*4,n,axes?(width+height)*4:0,packed?count:undefined);
  const stream=dimensions===128&&chooseTransport({count,bankBytes,nativeBytes,budget,compact,
    streamSift:options.streamSift,denseForm:options.denseForm});
  let previousDevice,previousPipelines,pipelineKey,initialPrepareMs=0;
  // Avoid opening a first device just to discover that the expanded
  // SIFT texture by itself cannot fit alongside the caller's 9-byte field.
  const oversized=compact&&stream&&texturePlan(count).bytes*(source===target?1:2)>budget.limit-9*n;
  const fronts=oversized||chooseFronts({options,count,n,bankBytes,nativeBytes,dimensions,stream,compact});
  if(fronts){
   let layout=frontLayout({width,height,count,dimensions,same:source===target,
     mask:allowed,geometry,compare:options.compare});
   if(compact)layout=siftAtlas(layout,first,second,budget,false,sequence?.has?.(layout.key));
   Object.assign(report,{transport:layout.histPages?'sift-histograms':'atlas-fronts',activePixels:count,bankBytes});
   announce('bank-plan',report);
   await cpuLease.release();cpuLease=null;
   if(sequence)entry=await sequence.borrow(layout.key,4,maxWorkers);
   provider=entry?.gpu??new DensePmGpu(budget,{maxWorkers});
   temporary.push(onceDenseRetirement(()=>entry?sequence.finish(entry,keep):provider.dispose()));
   previousDevice=provider.device;pipelineKey=layout.key;previousPipelines=provider.pipelines.get(pipelineKey);
   const stores=compact?[first,second].flatMap(b=>[b.hist,b.norms,b.diverse,b.turns]):[first,second];
   try{
    output=await runFronts(provider,layout,options,{mask:allowed,axes:nativeAxes,source:layout.histPages?first:source,target:layout.histPages?second:target,stores,geometry,ownArray,
      announce:(stage,details)=>{Object.assign(report,details);announce(stage,report);}});
   }catch(error){
    if(provider.mayFallback(error)&&!error.cleanupErrors?.length){
     report.frontRetry=false;
     return decline('front-execution',error,{frontRetry:false});
    }
    throw error;
   }
   reverse={symmetricScoreReuse:layout.symmetric};
  }else{
  const indices=packed?allocate(Int32Array,count):undefined;if(packed&&!indices)return null;const activeIndices=packed?ownArray(indices,'dense-stored-active-native-indices'):undefined;let slot=0;if(packed)for(let i=0;i<n;i++)if(allowed[i])activeIndices[slot++]=i;
  if(compact&&!stream)return decline(options.streamSift===false?'requested-layout':'texture-extent',null,{activePixels:count,bankBytes});
  const metric=(stream?texturePlan(count).prefix:'')+geometry.mode+(packed?'-active':'');
  const key=dimensions+'/'+metric,required=stream?n*16:Math.max(elements*4,n*16);
  Object.assign(report,{activePixels:count,bankBytes,requiredBytes:required,transport:stream?'texture':'buffer'});
  announce('bank-plan',report);
  if(!stream&&nativeBytes>=2**31)return decline('wasm-limit');
  const bytes=stream?(packed?n*4:0):bankBytes+nativeBytes;
  if(sequence)await sequence.trim(bytes);
  try{if(bytes)charge(bytes);}catch(error){
   if(['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code)){
    report.retry=!stream&&dimensions===128&&count<=1048576;
    return decline('bank-credit',error);
   }
   throw error;
  }
  if(cpuLease){await cpuLease.release();cpuLease=null;}
  if(sequence)entry=await sequence.borrow(key,required,maxWorkers);
  provider=entry?.gpu??new DensePmGpu(budget,{maxWorkers});
  temporary.push(onceDenseRetirement(()=>entry?sequence.finish(entry,keep):provider.dispose()));
  previousDevice=provider.device;pipelineKey=key;previousPipelines=provider.pipelines.get(key);const prepareAt=performance.now();
  try{await provider.prepare(dimensions,required,signal,metric);}
  catch(error){
   if(provider.mayFallback(error)){
    report.retry=!stream&&dimensions===128&&count<=1048576&&error.code==='GPU_LIMIT';
    return decline('gpu-prepare',error);
   }
   throw error;
  }
  const limits=provider.device?.limits;
  announce('pipeline-ready',{...report,maxStorageBufferBindingSize:limits?.maxStorageBufferBindingSize,
    maxBufferSize:limits?.maxBufferSize,maxTextureDimension2D:limits?.maxTextureDimension2D});
  initialPrepareMs=performance.now()-prepareAt;
  cpuLease=await scheduler.acquire({cpu:1,signal,resourceOwner:'patchmatch',label:'dense-stored-bank-publication'});
  let a,b;
  if(stream){
   a=streamedBank(source,count);b=source===target?a:streamedBank(target,count);
   reverse={apply:createOrderedReverse({mask:allowed,activeIndices,signal}),symmetricScoreReuse:a===b};
  }else{
  const sourceArray=allocate(Float32Array,elements);if(!sourceArray)return null;a=ownArray(sourceArray,'dense-stored-first');b=a;if(first!==second){const targetArray=allocate(Float32Array,elements);if(!targetArray)return null;b=ownArray(targetArray,'dense-stored-second');}
  const gather=async(store,array)=>{requireValue(store.byteLength===n*dimensions*4,'Dense native source bank length mismatch');if(!packed){await read(store,array);return;}for(let begin=0;begin<count;){let end=begin+1;while(end<count&&end-begin<8192&&activeIndices[end]===activeIndices[begin]+end-begin)end++;await readInto(store,new Uint8Array(array.buffer,array.byteOffset+begin*dimensions*4,(end-begin)*dimensions*4),activeIndices[begin]*dimensions*4);begin=end;}};
  await gather(first,a);if(b!==a)await gather(second,b);
  nativeBacking=budget.registerBacking?.('wasm',nativeBytes,{owner:'patchmatch',label:'dense-stored-native-reverse',state:'reserved'});temporary.push(onceDenseRetirement(async()=>{await reverse?.dispose();reverse=null;await nativeBacking?.();nativeBacking=null;if(nativeCapacity)budget.notifyBackingRelease?.('wasm',nativeCapacity);nativeCapacity=0;}));
  reverse=await createDensePmReverse(a,b,allowed,width,height,{...options,dimensions,axes:nativeAxes,activeIndices,reuseSymmetricScores:a===b,nativeDistanceInvariant:true});nativeCapacity=reverse.heapBytes;nativeBacking?.materialize(nativeCapacity);}
  await cpuLease.release();cpuLease=null;
  try{output=await provider.run({...options,first:a,second:b,mask:allowed,width,height,dimensions,axes:nativeAxes,activeIndices},{signal,onProgress:options.onProgress,reverse:async state=>{const lease=await scheduler.acquire({cpu:1,signal,resourceOwner:'patchmatch',label:'dense-stored-native-reverse'});try{return reverse.apply(state);}finally{await lease.release();}}});}catch(error){if(provider.mayFallback(error)){
    report.retry=!stream&&dimensions===128&&count<=1048576&&['MEMORY_LIMIT','MEMORY_ALLOCATION','GPU_LIMIT'].includes(error.code);
    return decline('gpu-execution',error);
   }throw error;}
  }
  temporary.push(onceDenseRetirement(()=>output.release()));const targets=await createSegmentedBytes(n*4,{...options,owner:'patchmatch',label:'dense-gpu-targets'});outputs.push(targets);const distancesSquared=await createSegmentedBytes(n*4,{...options,owner:'patchmatch',label:'dense-gpu-distances'});outputs.push(distancesSquared);
  const write=async(store,value)=>{const bytes=new Uint8Array(value.buffer,value.byteOffset,value.byteLength);for(let offset=0;offset<bytes.length;offset+=1024**2){checkAbort(signal);await store.write(bytes.subarray(offset,Math.min(bytes.length,offset+1024**2)),offset);await cooperate();}await store.flush();};await write(targets,output.targets);await write(distancesSquared,output.distancesSquared);
  if(compact){
   const directRead=output.metrics.histograms===true;
   output.metrics.decodedBankReadBytes=directRead?0:output.metrics.sourceStoreReadBytes;
   if(directRead){readBytes+=output.metrics.sourceStoreReadBytes;readCalls+=output.metrics.sourceStoreReadCalls;}
   output.metrics.sourceStoreReadBytes=source.readBytes+(target===source?0:target.readBytes);
   output.metrics.sourceStoreReadCalls=source.readCalls+(target===source?0:target.readCalls);
  }
  let effectiveMask=mask;
  if(filtered){
   effectiveMask=await createSegmentedBytes(n,{...options,owner:'patchmatch',label:'dense-filtered-mask'});
   outputs.push(effectiveMask);await write(effectiveMask,allowed);
  }
  const comparisons=output.comparisons,execution={...output.metrics,
    initialPrepareMs,compileMs:initialPrepareMs+output.metrics.compileMs,
    deviceReused:!!previousDevice&&previousDevice===provider.device,
    pipelinesReused:!!previousPipelines&&previousPipelines===provider.pipelines.get(pipelineKey),
    bankStorage:output.metrics.histograms?'sift-histogram-fronts':fronts?'global-atlas-ordered-fronts':stream?(compact?'decoded-sift-textures':'stored-sift-textures'):packed?'eligible-native-coordinate-stores':'full-source-coordinate-stores',nativeReverseScoreReuse:reverse.symmetricScoreReuse===true,nativeReverseHeapCapacityBytes:nativeCapacity,sourceStoreReadBytes:readBytes+(output.metrics.sourceStoreReadBytes??0),sourceStoreReadCalls:readCalls+(output.metrics.sourceStoreReadCalls??0),sourceBankLogicalBytes:n*dimensions*4*(first===second?1:2)};
  keep=true;await temporaryOwner.dispose();checkAbort(signal);outputOwner.publish();success=true;return{width,height,targets,distancesSquared,allowed:effectiveMask,ownsAllowed:!!filtered,comparisons,metrics:{execution},descriptorStorage:'stored-native-float32-gpu-matching',dispose:outputOwner.dispose};
 }catch(error){failed=true;primary=error;throw error;}
 finally{let cleanupFailed=false,cleanupPrimary;const attempt=async action=>{try{await action();}catch(error){if(!cleanupFailed){cleanupFailed=true;cleanupPrimary=error;}}};if(cpuLease)await attempt(()=>cpuLease.release());if(!success)await attempt(()=>cleanupDenseOwners(()=>retireDenseOwners([temporaryOwner??retireBody,outputOwner]),{failed,primary}));if(cleanupFailed){if(!failed)throw cleanupPrimary;if(primary&&typeof primary==='object')try{primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanupPrimary];}catch{}}}
}

// Field indices stay stable across scheduling changes and retries.
export function trackDenseField(settings,pass,index,count,first){
 const send=settings.onProgress;
 if(typeof send!=='function')return;
 const descriptor=first?.kind==='compact-sift'?'compact-sift':pass.method?'sift':'zernike';
 const context={denseField:index,denseFields:count,descriptor,patch:pass.patch,
   targetPatch:pass.targetPatch,quarterTurn:+pass.quarterTurn,reflection:+pass.reflection};
 settings.onProgress=event=>send({...event,field:event.field??index,...context});
}

// One analysis, one pipeline key. No input bank, output, lease or signal is
// stored in this owner. The field keeps its own gate and retirement ledger.
export async function withStoredDensePmSequence({budget,onRetirementOwner},enabled,run){
 if(!enabled||!budget.registerAsyncReclaimer)return run(tryRunStoredDensePmGpu);
 let slot,closed=false,failed=false,primary;
 const valid=entry=>!entry.retiring&&entry.gpu.device&&!entry.gpu.lost&&!entry.gpu.closed&&
  !entry.gpu.busy&&!entry.gpu.retirementNeeded&&!entry.gpu.pending.size&&!entry.gpu.pendingResults.size&&
  entry.gpu.unregister===entry.unregister&&!budget.recovering&&!budget.isBackingUnderPressure?.('gpu');
 const drop=async entry=>{
  if(!entry)return;
  entry.retiring=true;
  await entry.dispose();
  if(slot===entry)slot=null;
 };
 const owner=denseConstructionOwner([],{onRetirementOwner},()=>drop(slot));
 function open(maxWorkers){
  const gpu=new DensePmGpu(budget,{maxWorkers});
  const entry={gpu,idle:false,dispose:onceDenseRetirement(()=>gpu.dispose())};
  // Use the GPU owner's registration slot. A reclaim starting between fields
  // must be acknowledged before another prepare can borrow the same device.
  entry.unregister=gpu.unregister=budget.registerAsyncReclaimer(async()=>{
   if(slot!==entry||!entry.idle)return 0;
   const before=budget.total();
   await drop(entry);
   return Math.max(0,before-budget.total());
  },{allocationKind:'gpu',owner:'dense-pm',label:'idle-dense-pm'});
  return entry;
 }
 const sequence={
  has(key){return !!slot&&valid(slot)&&slot.gpu.pipelines.has(key);},
  async trim(bytes){
   requireValue(!closed&&(!slot||slot.idle),'Dense GPU sequence unavailable.');
   if(slot&&(!valid(slot)||budget.total()+bytes>budget.limit))await drop(slot);
  },
  async borrow(key,bytes,maxWorkers){
   if(slot&&(!valid(slot)||!slot.gpu.pipelines.has(key)||
     bytes>slot.gpu.device.limits.maxStorageBufferBindingSize||bytes>slot.gpu.device.limits.maxBufferSize))await drop(slot);
   slot??=open(maxWorkers);
   slot.idle=false;
   return slot;
  },
  async finish(entry,keep){
   if(keep&&!closed&&valid(entry)){
    entry.idle=true;
    budget.notifyReclaimable?.();
   }
   else await drop(entry);
  }
 };
 try{return await run((input,options)=>tryRunStoredDensePmGpu(input,options,sequence));}
 catch(error){failed=true;primary=error;throw error;}
 finally{closed=true;await cleanupDenseOwners(()=>owner.dispose(),{failed,primary});}
}
