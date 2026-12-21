import{mpsF16EvaluatorShader}from'./mps-f16-evaluator-wgsl.js';
import{INITIAL_CONSUMER_WGSL}from'./initial-source-wgsl.js';
import{borrowInitialRecipe}from'./initial-recipe.js';
// Private whole448/MPS iteration component. Uses the current numerical kernels;
// only command composition, checkpoint frequency and integer admission are new.
import{CANDIDATE_WGSL}from'./candidates-gpu.js';
import{FUSED_NONLOCAL_RANDOM_WGSL,FUSED_NONLOCAL_RANDOM_ENTRYPOINT}from'./fused-nonlocal-random-wgsl.js';
import{D2PRL_EVALUATOR_WGSL,specializeEvaluatorShader}from'./evaluator-gpu-kernel.js';
import{getD2prlDescriptorLease,validateD2prlDescriptor}from'./descriptor-ownership.js';
import{ITERATION_CERTIFICATE_WGSL}from'./iteration-certificate-wgsl.js';
import{preserveConvolutionPrimary}from'./convolution-retirement.js';
import{getExecutionScheduler}from'../../src/execution-scheduler.js';
import{requireValue,checkAbort,controlCheckpoint,EngineError,normalizeResourceError}from'../../src/errors.js';
const SIDE=448,N=SIDE*SIDE,SMALL=2**-100,frames=new WeakMap(),f=Math.fround;
const valid=(x,bound)=>Number.isFinite(x)&&Math.abs(x)<=bound&&(x===0||Math.abs(x)>=SMALL);
const stages=final=>final?[['zm','random'],['cnn','random'],['cnn','propagate']]:[['zm','random'],['cnn','random'],['zm','propagate'],['zm','propagate'],['cnn','propagate']];
export async function createIterationGpu({budget,adoptOwner,operation=(_label,work)=>work(),signal,progressMode,checkpointBatchSize=1,initialSourceMode='host',f16Mode='auto'}={}){
 requireValue(budget?.reserve&&typeof adoptOwner==='function'&&(checkpointBatchSize===1&&progressMode==='iteration-atomic'||checkpointBatchSize===2&&progressMode==='iteration-pair-atomic'),'Explicit iteration-atomic GPU parent before admission');
 requireValue(initialSourceMode==='host'||initialSourceMode==='recipe'&&checkpointBatchSize===2,'Declared initial-source mode');
 requireValue(['auto','disabled'].includes(f16Mode),'Explicit optional f16 scorer policy');
 const shaderCompilationRefusals=new WeakSet();
 const life=new AbortController(),resources=new Set(),runs=new Set(),selectedBuffers=new WeakSet(),lostWaiters=new Set(),lostErrors=new WeakSet(),numericErrors=new WeakSet(),unavailableErrors=new WeakSet();
 let device,lost=false,destroyed=false,closed=false,retired=false,closing,busy=false,activeDone=Promise.resolve(),pipelineFee,workspace,mappedWorkspace,binding,sourceInfo,lastOutput,pendingOutput,pendingBatch,uploaded=false,dirty=true,current=[0,0],gpu,half,prop,random,fused,certificate,score,initialPipeline,f16QualificationOwner,f16PipelineAllowance,f16Artifacts,useF16=false;
 let finishInitialization;const initializationDone=new Promise(r=>finishInitialization=r),initialSignal=signal?AbortSignal.any([signal,life.signal]):life.signal;
 const stats={iterations:0,evaluations:0,maps:0,checkpointBytes:0,initialUploadBytes:0,uniformUploadBytes:0,certificateFailures:0,queueAttempts:0,cpuReplayEvaluations:0};
 if(initialSourceMode==='recipe')Object.assign(stats,{initialDispatches:0,initialSourceWords:0,initialHostMaterializations:0});

 // A batch has two slots and at most five stages per slot. The pipeline
 // defines its own implicit layout. Buffers belong to this device until
 // disposal, their contents and uniforms are still written on every call.
 const pairGroups=[];
 const forgetGroups=()=>{pairGroups.length=0;};
 let removeGroupReclaimer;
 const pairedGroup=(cache,index,pipeline,entries)=>{
  const prior=cache?.[index];
  if(prior?.pipeline===pipeline&&prior.entries.length===entries.length&&entries.every((entry,i)=>{
   const old=prior.entries[i],a=old.resource,b=entry.resource;
   return old.binding===entry.binding&&a.buffer===b.buffer&&a.offset===b.offset&&a.size===b.size;
  }))return prior.group;
  const group=device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries});
  if(cache)cache[index]={pipeline,entries,group};
  return group;
 };
 const lostError=()=>{const error=new EngineError('GPU_FAILED','Iteration GPU context lost');lostErrors.add(error);return error;};
 const withLost=async promise=>{if(lost){void Promise.resolve(promise).catch(()=>{});throw lostError();}let reject;const terminal=new Promise((_,r)=>{reject=()=>r(lostError());lostWaiters.add(reject);});try{return await Promise.race([promise,terminal]);}finally{lostWaiters.delete(reject);}};
 const pop=async run=>{try{const error=await withLost(device.popErrorScope());run.scopes--;return error;}catch(error){run.scopeUnknown=true;run.scopeFailure=error;throw error;}};
 const write=(run,...args)=>{run.queued=true;run.ack=false;device.queue.writeBuffer(...args);};
 const push=(run,kind)=>{try{device.pushErrorScope(kind);run.scopes++;}catch(error){run.scopeUnknown=true;run.scopeFailure=error;throw error;}};
 const overlap=(a,b)=>a&&b&&a.buffer===b.buffer&&a.byteOffset<b.byteOffset+b.byteLength&&b.byteOffset<a.byteOffset+a.byteLength;
 const word=x=>Number.isInteger(x)&&x>=0&&x<=0xffffffff;
 const runOwner=run=>({async release(){
  if(run.mapping){try{await withLost(run.mapping);}catch(error){/* A settled map refusal is not an ACK; continue to the real fence below. */}run.mapping=null;}
  if(run.queued&&!run.ack&&!lost){await withLost(device.queue.onSubmittedWorkDone());run.ack=true;}
  if(!lost){if(run.scopeUnknown)throw run.scopeFailure;while(run.scopes>0)await pop(run);}else run.scopes=0;
  if(run.read?.mapState==='mapped')run.read.unmap();if(run.mappedBacking){await run.mappedBacking();run.mappedBacking=null;}if(run.temporary){await run.temporary();run.temporary=null;}if(run.lease){run.lease.release();run.lease=null;}runs.delete(run.record);run.recipeReader?.release();run.recipeReader=null;
 }});
 const drain=async()=>{const result=await Promise.allSettled([...runs].map(r=>r.release()));for(const row of result)if(row.status==='rejected')throw row.reason;};
 const closeDevice=async()=>{if(!device)return;if(!destroyed){device.destroy();destroyed=true;}await device.lost;lost=true;};
 const retireResource=async record=>{if(record.phase===0){record.buffer?.destroy();record.phase=1;}if(record.phase===1){await record.backing?.();record.phase=2;}if(record.phase===2){await record.fee?.();record.phase=3;}resources.delete(record);record.buffer=null;record.backing=null;record.fee=null;};
 const allocate=(label,size,usage)=>{checkAbort(initialSignal);requireValue(size<=binding,'Iteration binding limit');const record={phase:0,buffer:null,backing:null,fee:null};resources.add(record);record.fee=workspace.split(size);record.buffer=device.createBuffer({label,size,usage});record.backing=budget.registerBacking?.('gpu',size,{owner:'d2prl',label});return record.buffer;};
 const verifySources=()=>{for(let b=0;b<2;b++)requireValue(getD2prlDescriptorLease(sourceInfo.arrays[b])===sourceInfo.leases[b],'Descriptor identity changed');};
 const readInto=async(run,output,{bytes,certificateWord,selected,resourceOperation})=>{
  run.read=gpu.read;resourceOperation?.setState('io');try{run.mapping=withLost(gpu.read.mapAsync(GPUMapMode.READ,0,bytes)).then(()=>{run.ack=true;stats.maps++;stats.checkpointBytes+=bytes;},error=>{run.rejectedMap=error;throw error;});await run.mapping;}finally{resourceOperation?.setState('waiting-child');}
  const oom=await pop(run),invalid=await pop(run);if(oom||invalid)throw new EngineError(oom?'MEMORY_ALLOCATION':'GPU_FAILED',(oom??invalid).message);checkAbort(selected);
  run.mappedBacking=budget.registerBacking?.('gpu-mapped',bytes,{owner:'d2prl',label:'iteration-readback-mapped'});const mapped=gpu.read.getMappedRange(0,bytes);
  if(certificateWord!==undefined){const rejected=new Uint32Array(mapped)[certificateWord];if(rejected!==0xffffffff){stats.certificateFailures++;const error=new EngineError('GPU_NUMERIC_ADMISSION','Selected state failed resident certificate',{details:{firstRejected:rejected,side:SIDE}});numericErrors.add(error);throw error;}}
  output.set(new Float32Array(mapped,0,output.length));gpu.read.unmap();run.mapping=null;checkAbort(selected);verifySources();
 };
// The candidate buffer is free until the first evaluation. Stage one bank
 // of 36 channels or half a bank of 96 there, then transpose on the queue.
 // All byte offsets are multiples of 256. No extra storage or host copy.
 const packCode=`
 @group(0) @binding(0) var<storage,read> planes:array<u32>;
 @group(0) @binding(1) var<storage,read_write> packed:array<u32>;
 @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id:vec3<u32>){
  let n=448u*448u;let width=n/2u;let channels=arrayLength(&planes)/width;
  let p=id.x;
  for(var c=0u;c<channels;c+=2u){
   let a=planes[c*width+p];let b=planes[(c+1u)*width+p];
   let dst=p*channels+c/2u;
   packed[dst]=(a&65535u)|(b<<16u);
   packed[dst+channels/2u]=(a>>16u)|(b&0xffff0000u);
  }
 }`;
 let packPipeline,packFee;
 const packedEntries=entries=>packPipeline?entries.filter(e=>e.binding!==1&&e.binding!==3&&e.binding!==6):entries;
 const compileScores=async compile=>{
  const options={d2prlBuiltinDecode:Number(half.decode),d2prlBuiltinHalf:Number(half.round)};
  // The resident pair needs 496 N bytes, up to 264 N for upload, plus
  // a host checkpoint and its copy (2 x 48 N). Leave room for bookkeeping.
  const free=budget.limit-budget.total();
  if(checkpointBatchSize===2&&free>=856*N+8*1024**2&&
     !budget.recovering&&!budget.isBackingUnderPressure?.('gpu')){
   packFee=budget.reserve(2*1024**2);
   try{
    packPipeline=await compile(packCode);
    for(const channels of [36,96])score.push(await compile(mpsF16EvaluatorShader(channels,true),'main',options));
    stats.packedScorerPipelines=score.length;
    return;
   }catch(error){
    if(!shaderCompilationRefusals.has(error)&&!(
     globalThis.GPUPipelineError&&error instanceof GPUPipelineError&&error.reason==='validation'))throw error;
    // Nothing was uploaded yet. Discard these pipeline references first.
    packPipeline=null;score.length=0;stats.packedCompilationRejected=1;
    await packFee();packFee=null;
   }
  }
  for(const channels of [36,96])score.push(await compile(mpsF16EvaluatorShader(channels),'main',options));
 };
 const stageBank=(run,b)=>{
  const data=sourceInfo.arrays[b],bank=gpu.banks[b];
  if(!packPipeline){write(run,bank,0,data);return;}
  const bytes=b===0?data.byteLength:data.byteLength/2;
  for(let offset=0;offset<data.byteLength;offset+=bytes){
   const bindGroup=device.createBindGroup({layout:packPipeline.getBindGroupLayout(0),entries:[
    {binding:0,resource:{buffer:gpu.candidates,size:bytes}},
    {binding:1,resource:{buffer:bank,offset,size:bytes}}
   ]});
   write(run,gpu.candidates,0,data.subarray(offset/2,(offset+bytes)/2));
   const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();
   pass.setPipeline(packPipeline);pass.setBindGroup(0,bindGroup);
   pass.dispatchWorkgroups(N/128);pass.end();
   stats.packingQueueAttempts=(stats.packingQueueAttempts??0)+1;
   device.queue.submit([encoder.finish()]);
  }
 };

 const uploadSources=run=>{if(uploaded)return;for(let b=0;b<2;b++){stageBank(run,b);stats.initialUploadBytes+=sourceInfo.arrays[b].byteLength;}write(run,gpu.shape,0,new Uint32Array([SIDE,0,N,0]));for(const dummy of gpu.dummies)write(run,dummy,0,new Uint32Array(1));uploaded=true;};
 const owner={
  get stats(){return{...stats};},isContextLostError:error=>lostErrors.has(error),isUnavailableError:error=>unavailableErrors.has(error),isNumericAdmissionError:error=>numericErrors.has(error),get needsCheckpoint(){return dirty||!!pendingOutput;},
  acceptCheckpoint(output){requireValue(!closed&&!busy&&pendingOutput?.deref()===output,'One complete owned iteration checkpoint');lastOutput=pendingOutput;pendingOutput=null;dirty=false;},
  acceptBatchPrefix(output,prefix){
   requireValue(!closed&&!busy&&pendingBatch&&prefix===pendingBatch.accepted+1&&pendingBatch.slots[prefix-1]?.ready&&pendingBatch.outputs[prefix-1].deref()===output,'Next certified owned batch prefix');
   lastOutput=new WeakRef(output);pendingBatch.accepted=prefix;
   if(prefix===pendingBatch.outputs.length){pendingBatch=null;pendingOutput=null;dirty=false;}else dirty=true;
  },
  invalidateBatch(){requireValue(!closed&&!busy,'Idle batch invalidation');forgetGroups();pendingBatch=null;pendingOutput=null;dirty=true;},
  async initialize({zmFeatures,cnnFeatures,cnnFinalFeatures=cnnFeatures},{signal}={}){
   requireValue(!closed&&!busy&&!sourceInfo&&cnnFinalFeatures===cnnFeatures,'One immutable descriptor pair, same final CNN bank required');const selected=signal?AbortSignal.any([signal,life.signal]):life.signal;checkAbort(selected);busy=true;let finish;activeDone=new Promise(r=>finish=r);
   try{const arrays=[zmFeatures,cnnFeatures],leases=arrays.map(a=>getD2prlDescriptorLease(a));for(const[a,c]of[[zmFeatures,36],[cnnFeatures,96]]){requireValue(a instanceof Uint16Array&&a.length===c*N&&getD2prlDescriptorLease(a),'Published whole448 descriptor bank required');await validateD2prlDescriptor(a,{signal:selected});}checkAbort(selected);requireValue(leases.every((lease,i)=>lease&&getD2prlDescriptorLease(arrays[i])===lease),'Descriptor publication changed during validation');sourceInfo={arrays,leases};}finally{busy=false;finish();}
  },
  async prepareFrame({pairs,bounds,initial=false,adoptOwner:adopt,signal}={}){
   requireValue(!closed&&sourceInfo&&typeof adopt==='function','Iteration frame parent and source identity required');const frameLife=new AbortController(),selected=AbortSignal.any([signal,life.signal,frameLife.signal].filter(Boolean)),readers=new Set();let fee,packed,backings=[],done=false,frameClosed=false,closing,finishConstruction,failure,failed=false;const constructed=new Promise(r=>finishConstruction=r);
   const frame={initial,dispose(){if(done)return Promise.resolve();if(closing)return closing;frameClosed=true;frameLife.abort();const task=(async()=>{await constructed;await Promise.all([...readers].map(r=>r.promise));let bad=false,error;for(let i=0;i<backings.length;i++)if(backings[i])try{await backings[i]();backings[i]=null;}catch(e){if(!bad){bad=true;error=e;}}if(bad)throw error;await fee?.();fee=null;packed=null;frames.delete(frame);done=true;})();closing=task;void task.finally(()=>{if(closing===task)closing=null;}).catch(()=>{});return task;}};
   try{adopt(frame);checkAbort(selected);fee=budget.reserve(48*N+2048);packed=[];for(const branch of['zm','cnn']){const pair=pairs?.[branch];requireValue(pair?.x instanceof Float32Array&&pair.y instanceof Float32Array&&pair.x.length===N&&pair.y.length===N,'Whole pair before nonlocal');const a=new Float32Array(6*N);packed.push(a);backings.push(budget.registerBacking?.('array-buffer',a.byteLength,{owner:'d2prl',label:'iteration-host-frame',identity:a.buffer}));a.set(pair.x);a.set(pair.y,N);if(initial)for(const[i,key]of['minX','maxX','minY','maxY'].entries()){const value=bounds?.[branch]?.[key];requireValue(value instanceof Float32Array&&value.length===N,'Initial bounds');a.set(value,(2+i)*N);}}
    let stamp=performance.now();for(const a of packed)for(let i=0;i<N;i++){requireValue(valid(a[i],SIDE)&&valid(a[N+i],SIDE),'Iteration initial pair admission');if(initial){const lx=a[2*N+i],hx=a[3*N+i],ly=a[4*N+i],hy=a[5*N+i],dx=f(f(hx-lx)/2),dy=f(f(hy-ly)/2);requireValue(valid(lx,2*SIDE)&&valid(hx,2*SIDE)&&valid(ly,2*SIDE)&&valid(hy,2*SIDE)&&lx<=hx&&ly<=hy&&valid(dx,2*SIDE)&&valid(dy,2*SIDE),'Iteration initial bounds admission');}if((i&8191)===0){checkAbort(selected);if(performance.now()-stamp>=8){await controlCheckpoint(selected);stamp=performance.now();}}}checkAbort(selected);frames.set(frame,{packed,initial,sourceLeases:[...sourceInfo.leases],signal:selected,get closed(){return frameClosed;},borrow(){requireValue(!frameClosed&&readers.size===0,'One live frame reader');let finish;const reader={promise:new Promise(r=>finish=r),release(){readers.delete(reader);finish();}};readers.add(reader);return reader;}});
   }catch(error){failed=true;failure=error;}finally{finishConstruction();}
   if(failed){try{await frame.dispose();}catch(cleanup){preserveConvolutionPrimary(failure,cleanup);}throw failure;}return frame;
  },
  async prepareInitialRecipe({recipe,adoptOwner:adopt,signal}={}){
   requireValue(initialSourceMode==='recipe'&&!closed&&sourceInfo&&typeof adopt==='function','Resident initial recipe parent and immutable banks required');
   const frameLife=new AbortController(),selected=AbortSignal.any([signal,life.signal,frameLife.signal].filter(Boolean)),readers=new Set();let fee,loan,done=false,frameClosed=false,closing,finishConstruction;const constructed=new Promise(r=>finishConstruction=r);
   const frame={initial:true,dispose(){if(done)return Promise.resolve();if(closing)return closing;frameClosed=true;frameLife.abort();const task=(async()=>{await constructed;await Promise.all([...readers].map(r=>r.promise));await fee?.();fee=null;loan?.release();loan=null;frames.delete(frame);done=true;})();closing=task;void task.finally(()=>{if(closing===task)closing=null;}).catch(()=>{});return task;}};
   let failed=false,primary;
   try{adopt(frame);checkAbort(selected);fee=budget.reserve(2048);loan=borrowInitialRecipe(recipe);requireValue(loan.side===SIDE&&loan.count===N&&loan.sources.length===4,'Four qualified initial sources');verifySources();checkAbort(selected);
    frames.set(frame,{initial:true,recipe:true,loan,sourceLeases:sourceInfo.leases,signal:selected,get closed(){return frameClosed;},borrow(){checkAbort(selected);let finish,released=false;const reader={promise:new Promise(r=>finish=r)};readers.add(reader);return{release(){if(released)return;released=true;readers.delete(reader);finish();}};}});
   }catch(error){failed=true;primary=error;}finally{finishConstruction();}
   if(failed){try{await frame.dispose();}catch(cleanup){preserveConvolutionPrimary(primary,cleanup);}throw primary;}return frame;
  },
  async evaluate({schedule,previousNonlocal,frame,output,final=false,referenceThreads=8},{signal,onSubmitted,adoptGpuRetirement,resourceOperation}={}){
   requireValue(checkpointBatchSize===1&&!closed&&!busy&&!lost&&sourceInfo&&typeof adoptGpuRetirement==='function','Historical single-iteration GPU ownership/admission');requireValue(schedule?.active&&schedule.kind==='native-source-schedule'&&schedule.sources.length===(final?2:6)&&schedule.sources[0].count===2*N&&schedule.sources[1].count===2*N,'Exact live iteration sources');requireValue(output instanceof Float32Array&&output.length===4*N&&Number.isInteger(referenceThreads)&&referenceThreads>=1&&referenceThreads<=32,'Owned complete checkpoint output');requireValue(schedule.algorithm==='pytorch-2.8-mps-philox4x32-10-float32/v1'&&schedule.key?.length===2&&schedule.key.every(word)&&schedule.sources.every(s=>s.counter?.length===4&&s.counter.every(word)),'Native immutable source words');requireValue(!overlap(output,lastOutput?.deref())&&sourceInfo.arrays.every(a=>!overlap(output,a)),'Checkpoint output must not overwrite committed input');
   const inputFrame=frame?frames.get(frame):null;requireValue(!frame||inputFrame&&!inputFrame.closed&&inputFrame.sourceLeases.every((lease,i)=>lease===sourceInfo.leases[i]),'Private live source-matched initial/checkpoint frame');requireValue(!(dirty||pendingOutput)||inputFrame,'Iteration needs its last accepted host checkpoint');requireValue((inputFrame?.initial??false)||previousNonlocal?.length===2,'Previous nonlocal recipes or initial bounds required');
   checkAbort(signal);busy=true;let finish;activeDone=new Promise(r=>finish=r);const selected=AbortSignal.any([signal,life.signal,inputFrame?.signal].filter(Boolean)),run={queued:false,ack:true,scopes:0,mapping:null,lease:null,record:null,read:null,mappedBacking:null,temporary:null};run.record=runOwner(run);let primary,hasPrimary=false,frameReader;
   try{frameReader=inputFrame?.borrow();adoptGpuRetirement(()=>run.record.release());await drain();runs.add(run.record);checkAbort(selected);run.temporary=budget.reserve((uploaded?0:264*N)+(inputFrame?48*N:0)+4096);run.lease=await getExecutionScheduler(budget).acquire({cpu:0,gpu:1,signal:selected,resourceOwner:'d2prl',label:'d2prl-iteration-resident'});push(run,'validation');push(run,'out-of-memory');
    for(let branch=0;branch<2;branch++)requireValue(getD2prlDescriptorLease(sourceInfo.arrays[branch])===sourceInfo.leases[branch],'Descriptor identity changed');
    uploadSources(run);
    if(inputFrame){for(let b=0;b<2;b++){write(run,gpu.states[b][0],0,inputFrame.packed[b]);stats.initialUploadBytes+=inputFrame.packed[b].byteLength;}current=[0,0];}
    write(run,gpu.status,0,new Uint32Array([0xffffffff,0,0,0]));
    const encoder=device.createCommandEncoder(),list=stages(final);let randomIndex=0;
    for(const[index,[branchName,kind]]of list.entries()){
     const b=branchName==='zm'?0:1,channels=b===0?36:96,candidates=kind==='random'?5:13,source=gpu.states[b][current[b]],destination=gpu.states[b][1-current[b]];requireValue(selectedBuffers.has(source)&&selectedBuffers.has(destination),'Private selected-buffer provenance');
     const rng=kind==='random'?schedule.sources[randomIndex++]:null,previous=kind==='random'&&!inputFrame?.initial?previousNonlocal[b]:null,chosen=previous?fused:kind==='random'?random:prop,entries=[source,gpu.candidates,gpu.shape].map((buffer,binding)=>({binding,resource:{buffer}}));
     if(rng){const words=new Uint32Array(8);words.set(rng.counter);words.set(schedule.key,4);write(run,gpu.rng[b],0,words);entries.push({binding:3,resource:{buffer:gpu.rng[b]}});}
     if(previous){requireValue(previous.counters?.length===2&&previous.counters.every(c=>c.length===4&&c.every(word))&&previous.key?.length===2&&previous.key.every(word)&&previous.key.every((v,i)=>v===schedule.key[i]),'Frozen nonlocal recipe');const words=new Uint32Array(12);words.set(previous.counters[0]);words.set(previous.counters[1],4);words.set(previous.key,8);write(run,gpu.nonlocal[b],0,words);entries.push({binding:4,resource:{buffer:gpu.nonlocal[b]}});}
     const shape=new ArrayBuffer(64),u=new Uint32Array(shape),f32=new Float32Array(shape);u.set([SIDE,channels,candidates,0,N,referenceThreads,0,0]);f32.set([0,0,SIDE-1,SIDE-1],8);u.set([0,0,0,1],12);write(run,gpu.scoreShapes,256*index,new Uint8Array(shape));write(run,gpu.certShapes,256*index,new Uint32Array([N,index,0,0]));stats.uniformUploadBytes+=80+(rng?32:0)+(previous?48:0);
     const sample=encoder.beginComputePass();sample.setPipeline(chosen);sample.setBindGroup(0,device.createBindGroup({layout:chosen.getBindGroupLayout(0),entries}));sample.dispatchWorkgroups(Math.ceil(N/64));sample.end();
     const scorer=score[b],scoreEntries=[gpu.banks[b],gpu.dummies[0],gpu.candidates,gpu.dummies[1],destination].map((buffer,binding)=>({binding,resource:{buffer}}));scoreEntries.push({binding:5,resource:{buffer:gpu.scoreShapes,offset:256*index,size:64}},{binding:6,resource:{buffer:gpu.dummies[2]}});const compute=encoder.beginComputePass();compute.setPipeline(scorer);compute.setBindGroup(0,device.createBindGroup({layout:scorer.getBindGroupLayout(0),entries:packedEntries(scoreEntries)}));compute.dispatchWorkgroups(Math.ceil(N/64));compute.end();
     const cert=encoder.beginComputePass();cert.setPipeline(certificate);cert.setBindGroup(0,device.createBindGroup({layout:certificate.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:destination}},{binding:1,resource:{buffer:gpu.status}},{binding:2,resource:{buffer:gpu.certShapes,offset:256*index,size:16}}]}));cert.dispatchWorkgroups(Math.ceil(N/64));cert.end();current[b]=1-current[b];
    }
    for(let b=0;b<2;b++)encoder.copyBufferToBuffer(gpu.states[b][current[b]],0,gpu.read,b*8*N,8*N);encoder.copyBufferToBuffer(gpu.status,0,gpu.read,16*N,4);checkAbort(selected);run.queued=true;run.ack=false;stats.queueAttempts++;device.queue.submit([encoder.finish()]);onSubmitted?.();
    await readInto(run,output,{bytes:16*N+16,certificateWord:4*N,selected,resourceOperation});
   }catch(error){dirty=true;primary=error;hasPrimary=true;if(lostErrors.has(error)&&selected.aborted){try{checkAbort(selected);}catch(abort){primary=abort;throw abort;}}throw error;}
   finally{try{await run.record.release();}catch(cleanup){dirty=true;if(hasPrimary)preserveConvolutionPrimary(primary,cleanup);else throw cleanup;}finally{if(hasPrimary&&lost&&run.rejectedMap===primary&&primary!==null&&(typeof primary==='object'||typeof primary==='function'))lostErrors.add(primary);busy=false;frameReader?.release();finish();}}
   pendingOutput=new WeakRef(output);dirty=false;stats.iterations++;stats.evaluations+=stages(final).length;return output;
  },
  async evaluateBatch({schedules,previousNonlocal,frame,outputs,finals,referenceThreads=8},{signal,onSubmitted,adoptGpuRetirement,resourceOperation}={}){
   requireValue(checkpointBatchSize===2&&!closed&&!busy&&!lost&&sourceInfo&&typeof adoptGpuRetirement==='function','Explicit paired GPU ownership/admission');
   requireValue(Array.isArray(schedules)&&schedules.length>=1&&schedules.length<=2&&Array.isArray(outputs)&&outputs.length===schedules.length&&Array.isArray(finals)&&finals.length===schedules.length&&finals.every((v,i)=>typeof v==='boolean'&&(!v||i===finals.length-1)),'One or two ordered iterations');
   for(let slot=0;slot<schedules.length;slot++){
    const schedule=schedules[slot],final=finals[slot],output=outputs[slot];
    requireValue(schedule?.active&&schedule.kind==='native-source-schedule'&&schedule.sources.length===(final?2:6)&&schedule.sources[0].count===2*N&&schedule.sources[1].count===2*N,'Exact live calendar');
    requireValue(output instanceof Float32Array&&output.length===4*N&&Number.isInteger(referenceThreads)&&referenceThreads>=1&&referenceThreads<=32,'Owned complete checkpoint output');
    requireValue(schedule.algorithm==='pytorch-2.8-mps-philox4x32-10-float32/v1'&&schedule.key?.length===2&&schedule.key.every(word)&&schedule.sources.every(s=>s.counter?.length===4&&s.counter.every(word)),'Native immutable source words');
    requireValue(!overlap(output,lastOutput?.deref())&&sourceInfo.arrays.every(a=>!overlap(output,a))&&outputs.slice(0,slot).every(a=>!overlap(output,a)),'Pair outputs preserve last host and each other');
   }
   const inputFrame=frame?frames.get(frame):null;requireValue(!frame||inputFrame&&!inputFrame.closed&&inputFrame.sourceLeases.every((lease,i)=>lease===sourceInfo.leases[i]),'Private live source-matched frame');requireValue(!(dirty||pendingOutput)||inputFrame,'Batch requires its last accepted host checkpoint');requireValue((inputFrame?.initial??false)||previousNonlocal?.length===2,'Previous nonlocal recipes or initial bounds');
   checkAbort(signal);busy=true;let finish;activeDone=new Promise(r=>finish=r);const selected=AbortSignal.any([signal,life.signal,inputFrame?.signal].filter(Boolean)),run={queued:false,ack:true,scopes:0,mapping:null,lease:null,record:null,read:null,mappedBacking:null,temporary:null};run.record=runOwner(run);let primary,hasPrimary=false,frameReader,result;
   try{frameReader=inputFrame?.borrow();if(inputFrame?.recipe)run.recipeReader=frameReader;adoptGpuRetirement(()=>run.record.release());await drain();runs.add(run.record);checkAbort(selected);run.temporary=budget.reserve((uploaded?0:264*N)+(inputFrame?.recipe?96:inputFrame?48*N:0)+8192);run.lease=await getExecutionScheduler(budget).acquire({cpu:0,gpu:1,signal:selected,resourceOwner:'d2prl',label:'d2prl-iteration-pair'});push(run,'validation');push(run,'out-of-memory');verifySources();uploadSources(run);
    if(inputFrame){for(let b=0;b<2;b++){if(inputFrame.recipe){const words=new Uint32Array(12);words.set(inputFrame.loan.sources[2*b].counter);words.set(inputFrame.loan.sources[2*b+1].counter,4);words.set(inputFrame.loan.key,8);words.set([SIDE,N],10);write(run,gpu.initialSources[b],0,words);stats.uniformUploadBytes+=48;}else{write(run,gpu.states[b][0],0,inputFrame.packed[b]);stats.initialUploadBytes+=inputFrame.packed[b].byteLength;}}current=[0,0];}
    for(let slot=0;slot<schedules.length;slot++)write(run,gpu.batchStatuses[slot],0,new Uint32Array([0xffffffff,0,0,0]));
    
    const cache=closed||lost||budget.recovering||budget.isBackingUnderPressure?.('gpu')?null:pairGroups;
    if(!cache)forgetGroups();
    else removeGroupReclaimer??=budget.registerReclaimer?.(forgetGroups,{owner:'d2prl',allocationKind:'gpu',label:'d2prl-pair-bindings'});
    const encoder=device.createCommandEncoder();
    if(inputFrame?.recipe)for(let b=0;b<2;b++){
     const init=encoder.beginComputePass();init.setPipeline(initialPipeline);init.setBindGroup(0,device.createBindGroup({layout:initialPipeline.getBindGroupLayout(0),entries:[{binding:5,resource:{buffer:gpu.initialSources[b]}},{binding:6,resource:{buffer:gpu.states[b][0]}}]}));init.dispatchWorkgroups(Math.ceil(N/4/64));init.end();
     const check=encoder.beginComputePass();check.setPipeline(certificate);check.setBindGroup(0,device.createBindGroup({layout:certificate.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer:gpu.states[b][0]}},{binding:1,resource:{buffer:gpu.batchStatuses[0]}},{binding:2,resource:{buffer:gpu.certShapes,offset:0,size:16}}]}));check.dispatchWorkgroups(Math.ceil(N/64));check.end();
    }
    for(let slot=0;slot<schedules.length;slot++){
     const schedule=schedules[slot],list=stages(finals[slot]),initial=slot===0&&inputFrame?.initial;
     const previousRecipes=slot===0?previousNonlocal:[0,1].map(b=>({counters:[schedules[slot-1].sources[2+2*b].counter,schedules[slot-1].sources[3+2*b].counter],key:schedules[slot-1].key}));
     let randomIndex=0;
     for(const[index,[branchName,kind]]of list.entries()){
      const shapeIndex=slot*5+index,b=branchName==='zm'?0:1,channels=b===0?36:96,candidates=kind==='random'?5:13,source=gpu.states[b][current[b]],destination=gpu.states[b][1-current[b]];requireValue(selectedBuffers.has(source)&&selectedBuffers.has(destination),'Private selected-buffer provenance');
      const rng=kind==='random'?schedule.sources[randomIndex++]:null,previous=kind==='random'&&!initial?previousRecipes[b]:null,chosen=previous?fused:kind==='random'?random:prop,entries=[source,gpu.candidates,gpu.shape].map((buffer,binding)=>({binding,resource:{buffer}}));
      if(rng){const words=new Uint32Array(8);words.set(rng.counter);words.set(schedule.key,4);write(run,gpu.batchRng[slot][b],0,words);entries.push({binding:3,resource:{buffer:gpu.batchRng[slot][b]}});}
      if(previous){requireValue(previous.counters?.length===2&&previous.counters.every(c=>c.length===4&&c.every(word))&&previous.key?.length===2&&previous.key.every(word)&&previous.key.every((v,i)=>v===schedule.key[i]),'Frozen nonlocal recipe');const words=new Uint32Array(12);words.set(previous.counters[0]);words.set(previous.counters[1],4);words.set(previous.key,8);write(run,gpu.batchNonlocal[slot][b],0,words);entries.push({binding:4,resource:{buffer:gpu.batchNonlocal[slot][b]}});}
      const shape=new ArrayBuffer(64),u=new Uint32Array(shape),f32=new Float32Array(shape);u.set([SIDE,channels,candidates,0,N,referenceThreads,0,0]);f32.set([0,0,SIDE-1,SIDE-1],8);u.set([0,0,0,1],12);write(run,gpu.scoreShapes,256*shapeIndex,new Uint8Array(shape));write(run,gpu.certShapes,256*shapeIndex,new Uint32Array([N,index,0,0]));stats.uniformUploadBytes+=80+(rng?32:0)+(previous?48:0);
      const sample=encoder.beginComputePass();sample.setPipeline(chosen);sample.setBindGroup(0,pairedGroup(cache,3*shapeIndex+0,chosen,entries));sample.dispatchWorkgroups(Math.ceil(N/64));sample.end();
      const scorer=score[b],scoreEntries=[gpu.banks[b],gpu.dummies[0],gpu.candidates,gpu.dummies[1],destination].map((buffer,binding)=>({binding,resource:{buffer}}));scoreEntries.push({binding:5,resource:{buffer:gpu.scoreShapes,offset:256*shapeIndex,size:64}},{binding:6,resource:{buffer:gpu.dummies[2]}});const compute=encoder.beginComputePass();compute.setPipeline(scorer);compute.setBindGroup(0,pairedGroup(cache,3*shapeIndex+1,scorer,packedEntries(scoreEntries)));compute.dispatchWorkgroups(Math.ceil(N/64));compute.end();
      const cert=encoder.beginComputePass();cert.setPipeline(certificate);cert.setBindGroup(0,pairedGroup(cache,3*shapeIndex+2,certificate,[{binding:0,resource:{buffer:destination}},{binding:1,resource:{buffer:gpu.batchStatuses[slot]}},{binding:2,resource:{buffer:gpu.certShapes,offset:256*shapeIndex,size:16}}]));cert.dispatchWorkgroups(Math.ceil(N/64));cert.end();current[b]=1-current[b];
     }
     // Capture H1 before the next ping-pong stage can overwrite it.
     for(let b=0;b<2;b++)encoder.copyBufferToBuffer(gpu.states[b][current[b]],0,gpu.read,slot*16*N+b*8*N,8*N);
     encoder.copyBufferToBuffer(gpu.batchStatuses[slot],0,gpu.read,16*N*schedules.length+16*slot,16);
    }
    checkAbort(selected);run.queued=true;run.ack=false;stats.queueAttempts++;device.queue.submit([encoder.finish()]);if(inputFrame?.recipe){stats.initialDispatches+=2;stats.initialSourceWords+=4*N;}onSubmitted?.();
    const bytes=(16*N+16)*schedules.length;run.read=gpu.read;resourceOperation?.setState('io');try{run.mapping=withLost(gpu.read.mapAsync(GPUMapMode.READ,0,bytes)).then(()=>{run.ack=true;stats.maps++;stats.checkpointBytes+=bytes;},error=>{run.rejectedMap=error;throw error;});await run.mapping;}finally{resourceOperation?.setState('waiting-child');}
    const oom=await pop(run),invalid=await pop(run);if(oom||invalid)throw new EngineError(oom?'MEMORY_ALLOCATION':'GPU_FAILED',(oom??invalid).message);checkAbort(selected);verifySources();
    run.mappedBacking=budget.registerBacking?.('gpu-mapped',bytes,{owner:'d2prl',label:'iteration-pair-readback-mapped'});const mapped=gpu.read.getMappedRange(0,bytes),floats=new Float32Array(mapped),words=new Uint32Array(mapped),slots=[];let firstFailure;
    for(let slot=0;slot<schedules.length;slot++){
     const rejected=words[4*N*schedules.length+4*slot];
     if(firstFailure||rejected!==0xffffffff){if(!firstFailure){stats.certificateFailures++;firstFailure=new EngineError('GPU_NUMERIC_ADMISSION','Selected batch prefix failed resident certificate',{details:{firstRejected:rejected,firstRejectedIteration:slot,side:SIDE}});numericErrors.add(firstFailure);}slots.push({failed:true,error:firstFailure});}
     else{outputs[slot].set(floats.subarray(slot*4*N,(slot+1)*4*N));slots.push({ready:true,value:outputs[slot]});}
    }
    gpu.read.unmap();run.mapping=null;checkAbort(selected);result={slots};
   }catch(error){forgetGroups();dirty=true;primary=error;hasPrimary=true;if(lostErrors.has(error)&&selected.aborted){try{checkAbort(selected);}catch(abort){primary=abort;throw abort;}}throw error;}
   finally{try{await run.record.release();}catch(cleanup){forgetGroups();dirty=true;if(hasPrimary)preserveConvolutionPrimary(primary,cleanup);else throw cleanup;}finally{if(hasPrimary&&lost&&run.rejectedMap===primary&&primary!==null&&(typeof primary==='object'||typeof primary==='function'))lostErrors.add(primary);busy=false;if(!inputFrame?.recipe)frameReader?.release();finish();}}
   pendingBatch={outputs:outputs.map(a=>new WeakRef(a)),slots:result.slots,accepted:0};pendingOutput=new WeakRef(outputs.at(-1));dirty=true;stats.iterations+=result.slots.filter(s=>s.ready).length;stats.evaluations+=finals.reduce((n,final)=>n+stages(final).length,0);return result;
  },
  // Error replay only: CPU candidate transforms retain their literal f32/double
  // boundaries, while this method reuses the SAME MPS scorer and owned device.
  // No selected-state admission is imposed on this historical path.
  async scoreCpuCandidates({branch,offsetX,offsetY,candidates,output,referenceThreads=8},{signal,adoptGpuRetirement,resourceOperation}={}){
   const b=branch==='zm'?0:branch==='cnn'?1:-1;requireValue(!closed&&!busy&&!lost&&sourceInfo&&!pendingOutput&&b>=0&&typeof adoptGpuRetirement==='function','Historical replay owner required');requireValue(Number.isInteger(candidates)&&candidates>=1&&candidates<=13&&offsetX instanceof Float32Array&&offsetY instanceof Float32Array&&offsetX.length===candidates*N&&offsetY.length===candidates*N&&output instanceof Float32Array&&output.length===2*N&&Number.isInteger(referenceThreads)&&referenceThreads>=1&&referenceThreads<=32,'Historical candidate shape');requireValue(!overlap(output,offsetX)&&!overlap(output,offsetY)&&!overlap(output,lastOutput?.deref())&&sourceInfo.arrays.every(a=>!overlap(output,a)),'Replay output must preserve committed inputs');
   const selected=signal?AbortSignal.any([signal,life.signal]):life.signal;checkAbort(selected);busy=true;let finish;activeDone=new Promise(r=>finish=r);const run={queued:false,ack:true,scopes:0,mapping:null,lease:null,record:null,read:null,mappedBacking:null,temporary:null};run.record=runOwner(run);let primary,hasPrimary=false;
   try{adoptGpuRetirement(()=>run.record.release());await drain();runs.add(run.record);let stamp=performance.now();for(let i=0;i<offsetX.length;i++){requireValue(Number.isFinite(offsetX[i])&&Number.isFinite(offsetY[i]),'Nonfinite historical candidates');if((i&8191)===0){checkAbort(selected);if(performance.now()-stamp>=8){await controlCheckpoint(selected);stamp=performance.now();}}}verifySources();run.temporary=budget.reserve((uploaded?0:264*N)+offsetX.byteLength+offsetY.byteLength+4096);run.lease=await getExecutionScheduler(budget).acquire({cpu:0,gpu:1,signal:selected,resourceOwner:'d2prl',label:'d2prl-iteration-historical-score'});push(run,'validation');push(run,'out-of-memory');
    uploadSources(run);
    write(run,gpu.candidates,0,offsetX);write(run,gpu.candidates,offsetX.byteLength,offsetY);const shape=new ArrayBuffer(64),u=new Uint32Array(shape),f32=new Float32Array(shape);u.set([SIDE,b===0?36:96,candidates,0,N,referenceThreads,0,0]);f32.set([0,0,SIDE-1,SIDE-1],8);u.set([0,0,0,1],12);write(run,gpu.scoreShapes,0,new Uint8Array(shape));
    const destination=gpu.states[b][0],entries=[gpu.banks[b],gpu.dummies[0],gpu.candidates,gpu.dummies[1],destination].map((buffer,binding)=>({binding,resource:{buffer}}));entries.push({binding:5,resource:{buffer:gpu.scoreShapes,offset:0,size:64}},{binding:6,resource:{buffer:gpu.dummies[2]}});const encoder=device.createCommandEncoder(),pass=encoder.beginComputePass();pass.setPipeline(score[b]);pass.setBindGroup(0,device.createBindGroup({layout:score[b].getBindGroupLayout(0),entries:packedEntries(entries)}));pass.dispatchWorkgroups(Math.ceil(N/64));pass.end();encoder.copyBufferToBuffer(destination,0,gpu.read,0,8*N);checkAbort(selected);run.queued=true;run.ack=false;stats.queueAttempts++;device.queue.submit([encoder.finish()]);await readInto(run,output,{bytes:8*N,selected,resourceOperation});
   }catch(error){primary=error;hasPrimary=true;throw error;}finally{dirty=true;try{await run.record.release();}catch(cleanup){if(hasPrimary)preserveConvolutionPrimary(primary,cleanup);else throw cleanup;}finally{if(hasPrimary&&lost&&run.rejectedMap===primary&&primary!==null&&(typeof primary==='object'||typeof primary==='function'))lostErrors.add(primary);busy=false;finish();}}
   stats.cpuReplayEvaluations++;return output;
  },
  canResumeBatch(output){
   if(closed||lost||busy||!dirty||pendingOutput||lastOutput?.deref()!==output||
      !(output instanceof Float32Array)||output.length!==4*N)return false;
   for(let i=0;i<output.length;i++)if(!valid(output[i],SIDE))return false;
   return true;
  },
  acceptCpuCheckpoint(output){requireValue(!closed&&!busy&&!pendingOutput&&output instanceof Float32Array&&output.length===4*N,'Historical complete owned checkpoint');lastOutput=new WeakRef(output);dirty=true;},
  dispose(){if(retired)return Promise.resolve();if(closing)return closing;closed=true;forgetGroups();removeGroupReclaimer?.();removeGroupReclaimer=null;life.abort();const task=(async()=>{await closeDevice();await initializationDone;await closeDevice();await activeDone.catch(()=>{});await drain();let failed=false,primary;try{await f16QualificationOwner?.dispose();f16QualificationOwner=null;}catch(error){failed=true;primary=error;}for(const record of [...resources])try{await retireResource(record);}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;if(mappedWorkspace){await mappedWorkspace();mappedWorkspace=null;}await workspace?.();workspace=null;if(f16PipelineAllowance){await f16PipelineAllowance();f16PipelineAllowance=null;}packPipeline=null;if(packFee){await packFee();packFee=null;}f16Artifacts=null;await pipelineFee?.();pipelineFee=null;sourceInfo=null;lastOutput=null;pendingOutput=null;gpu=null;retired=true;})();closing=task;void task.finally(()=>{if(closing===task)closing=null;}).catch(()=>{});return task;}
 };
 let constructionError,constructionFailed=false;
 try{adoptOwner(owner);checkAbort(initialSignal);pipelineFee=budget.reserve((12+(initialSourceMode==='recipe'?2:0))*1024**2);const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});checkAbort(initialSignal);if(!adapter){const error=new EngineError('GPU_UNAVAILABLE','Iteration WebGPU adapter unavailable');unavailableErrors.add(error);throw error;}binding=Math.min(adapter.limits.maxStorageBufferBindingSize,512*1024**2);const f16Feature=f16Mode==='auto'&&adapter.features?.has?.('shader-f16')===true;device=await adapter.requestDevice({...(f16Feature?{requiredFeatures:['shader-f16']}:{}),requiredLimits:{maxStorageBufferBindingSize:binding,maxBufferSize:Math.min(adapter.limits.maxBufferSize,512*1024**2)}});device.lost.then(()=>{forgetGroups();lost=true;for(const reject of lostWaiters)reject();lostWaiters.clear();});checkAbort(initialSignal);
  const compile=async(code,entryPoint='main',constants)=>{checkAbort(initialSignal);const module=device.createShaderModule({code}),info=await module.getCompilationInfo();checkAbort(initialSignal);if(info.messages.some(x=>x.type==='error')){const error=new EngineError('GPU_FAILED',info.messages.map(x=>x.message).join('\n'));shaderCompilationRefusals.add(error);throw error;}const result=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint,...(constants?{constants}:{})}});checkAbort(initialSignal);return result;};
  // Same numerical strings and specializer as the current per-evaluation path.
  const module=device.createShaderModule({code:CANDIDATE_WGSL+FUSED_NONLOCAL_RANDOM_WGSL+(initialSourceMode==='recipe'?INITIAL_CONSUMER_WGSL:'')}),info=await module.getCompilationInfo();checkAbort(initialSignal);if(info.messages.some(x=>x.type==='error'))throw new EngineError('GPU_FAILED',info.messages.map(x=>x.message).join('\n'));
  prop=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});checkAbort(initialSignal);random=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'randomSourceMain'}});checkAbort(initialSignal);fused=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:FUSED_NONLOCAL_RANDOM_ENTRYPOINT}});checkAbort(initialSignal);useF16=f16Feature;half={decode:true,round:true,mode:'builtin-unprobed',reason:'runtime-probes-disabled',probed:false,qualified:false,cases:{decode:0,round:0}};Object.assign(stats,{halfConversion:{...half},f16QualificationPerformed:false,f16QualificationCases:0,f16SelectionBasis:'api-feature-and-useful-pipeline-compilation'});checkAbort(initialSignal);score=[];if(useF16){if(Number.isSafeInteger(budget.limit)&&budget.limit-budget.total()>=4*1024**2){f16PipelineAllowance=budget.reserve(4*1024**2);try{await compileScores(compile);}catch(error){if(!shaderCompilationRefusals.has(error)&&!(globalThis.GPUPipelineError&&error instanceof GPUPipelineError&&error.reason==='validation'))throw error;f16Artifacts=score;score=[];useF16=false;stats.f16ScorerCompilationRejected=1;}if(useF16){await f16PipelineAllowance();f16PipelineAllowance=null;}}else{useF16=false;stats.f16ScorerAdmissionSkipped=1;}}if(!useF16)for(const channels of[36,96])score.push(await compile(specializeEvaluatorShader(D2PRL_EVALUATOR_WGSL,{channels,arithmetic:'mps'}),'main',{d2prlBuiltinDecode:Number(half.decode),d2prlBuiltinHalf:Number(half.round)}));stats.f16ScorerPipelines=useF16?2:0;stats.f32ScorerPipelines=useF16?0:2;certificate=await compile(ITERATION_CERTIFICATE_WGSL);checkAbort(initialSignal);if(initialSourceMode==='recipe')initialPipeline=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'initialSourceMain'}});checkAbort(initialSignal);
  workspace=budget.reserve(464*N+8192+(checkpointBatchSize===2?32*N+2752:0)+(initialSourceMode==='recipe'?96:0));if(checkpointBatchSize===2)mappedWorkspace=workspace.split(32*N+32);const storage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST,source=storage|GPUBufferUsage.COPY_SRC;
  gpu={banks:[allocate('iteration-bank-zm',72*N,storage),allocate('iteration-bank-cnn',192*N,storage)],states:[],candidates:allocate('iteration-candidates',104*N,source),read:allocate('iteration-read',(16*N+16)*checkpointBatchSize,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST),status:allocate('iteration-certificate',16,source),shape:allocate('iteration-shape',16,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),scoreShapes:allocate('iteration-score-shapes',5*checkpointBatchSize*256,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),certShapes:allocate('iteration-cert-shapes',5*checkpointBatchSize*256,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST),rng:[],nonlocal:[],dummies:[]};
  for(let b=0;b<2;b++){gpu.states[b]=[allocate('iteration-state-'+b+'-0',24*N,source),allocate('iteration-state-'+b+'-1',8*N,source)];for(const buffer of gpu.states[b])selectedBuffers.add(buffer);gpu.rng.push(allocate('iteration-rng-'+b,32,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST));gpu.nonlocal.push(allocate('iteration-nonlocal-'+b,48,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST));}
  gpu.batchStatuses=[gpu.status];gpu.batchRng=[gpu.rng];gpu.batchNonlocal=[gpu.nonlocal];
  if(checkpointBatchSize===2){gpu.batchStatuses.push(allocate('iteration-certificate-1',16,source));gpu.batchRng[1]=[];gpu.batchNonlocal[1]=[];for(let b=0;b<2;b++){gpu.batchRng[1].push(allocate('iteration-rng-1-'+b,32,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST));gpu.batchNonlocal[1].push(allocate('iteration-nonlocal-1-'+b,48,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST));}}
  if(initialSourceMode==='recipe')gpu.initialSources=[0,1].map(b=>allocate('iteration-initial-source-'+b,48,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST));
  for(let i=0;i<3;i++)gpu.dummies.push(allocate('iteration-dummy-'+i,4,storage));checkAbort(initialSignal);
 }catch(error){constructionFailed=true;constructionError=error;}finally{finishInitialization();}
 if(constructionFailed){try{await owner.dispose();}catch(cleanup){preserveConvolutionPrimary(constructionError,cleanup);}throw normalizeResourceError(constructionError);}return owner;
}
