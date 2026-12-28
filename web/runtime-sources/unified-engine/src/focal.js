import "../../runtime-context.js?v=0.33.3";
import {nativeNeuralProvider} from './gpu-native-boundary.js';
import {installWorkerMessageProtocol,workerMessageFailure} from './worker-message-protocol.js';
import {deserializeWorkerError} from './errors.js';
import {prepareResearchRows} from './m3-research-rows.js';
import {FOCAL_MODEL} from './focal-assets.js';export {FOCAL_MODEL};
import {EngineError,requireValue,checkAbort} from './errors.js';import {researchGraphStage} from './m3-asset.js';
const MiB=1024**2,stages=['embedding',...Array.from({length:24},(_,i)=>'block-'+String(i).padStart(2,'0')),'neck','hrnet','fusion','cluster'];let next=0;
export class FocalEngine{
 constructor(image,budget,profile){requireValue(image?.format==='rgb8'&&Number.isInteger(image.width)&&image.width>0&&Number.isSafeInteger(image.width*image.height*3)&&Number.isInteger(image.height)&&image.height>0&&(typeof image.readRows==='function'||image.data instanceof Uint8Array&&image.data.length===image.width*image.height*3),'FOCAL requires RGB8 pixels.');requireValue(budget&&typeof budget.reserve==='function'&&profile&&Number.isInteger(profile.maxWorkers)&&profile.maxWorkers>0,'FOCAL requires shared memory admission and worker profile.');this.image=image;this.budget=budget;this.profile=profile;this.prefix='m3-focal-'+(++next)+'/';this.lifetime=new AbortController();this.disposed=false;this.running=false;}
 stop(){const worker=this.worker;this.worker=null;const lifetime=this.workerLifetime;if(lifetime){lifetime.worker.removeEventListener?.('error',lifetime.fail);this.workerLifetime=null;}worker?.terminate();this.reject?.(new EngineError('CANCELLED','FOCAL stopped.'));this.reject=null;}
 dispose(){this.disposed=true;this.lifetime.abort();this.stop();this.budget.clearPrefix(this.prefix);}
 rpc(job,transfer=[]){return new Promise((resolve,reject)=>{
  if(this.reject){reject(new EngineError('BUSY','FOCAL worker already has a pending request.'));return;}
  const worker=this.worker;if(!worker){reject(new EngineError('CANCELLED','FOCAL worker is unavailable.'));return;}
  // A runtime failure may arrive while the next pinned graph is loading.
  // Keep its cause for the worker lifetime, not only an individual RPC.
  if(this.workerLifetime?.worker!==worker){
   const prior=this.workerLifetime;prior?.worker.removeEventListener?.('error',prior.fail);
   const lifetime={worker,error:null};lifetime.fail=event=>{lifetime.error??=new EngineError('WORKER_FAILED',event?.message??'FOCAL worker failed.');if(this.worker===worker)this.reject?.(lifetime.error);};
   worker.addEventListener?.('error',lifetime.fail);this.workerLifetime=lifetime;
  }
  const lifetime=this.workerLifetime;if(lifetime.error){reject(lifetime.error);return;}
  let settled=false,protocol,workerError;
  const finish=(fn,value)=>{if(settled)return;settled=true;protocol?.dispose();if(worker.onerror===workerError)worker.onerror=null;if(this.reject===fail)this.reject=null;fn(value);},fail=error=>finish(reject,error),bad=reason=>{throw workerMessageFailure('FOCAL','message',reason);};
  this.reject=fail;
  protocol=installWorkerMessageProtocol(worker,data=>{
   if(data.error!==undefined){if(!data.error||typeof data.error!=='object'||Array.isArray(data.error)||typeof data.error.message!=='string')bad('invalid-error');fail(deserializeWorkerError(data.error,data.message));return;}
   if(job.task==='init'){if(data.ready!==true)bad('invalid-ready');}
   else{
    const m=data.metadata;if(!m||m.stage!==job.stage||!['wasm','webgpu'].includes(m.provider)||!Number.isSafeInteger(m.heapBytes)||m.heapBytes<1||!Number.isSafeInteger(m.threads)||m.threads<1)bad('invalid-stage-metadata');
    if(job.branch){
     const x=data.branch;
     if(!x||!(x.source instanceof Float32Array)||x.source.length!==3*1024*1024||
        !(x.values instanceof Float32Array)||x.values.length!==32*256*256||
        x.source.buffer===x.values.buffer)bad('invalid-focal-branch');
    }else if(data.branch!==undefined)bad('unexpected-focal-branch');
    if(job.handoff){
     const x=data.relay;
     if(!x||
        !(x.tokens instanceof Float32Array)||x.tokens.length!==4096*1024||
        !Array.isArray(x.dims)||x.dims.length<2||x.dims.length>5||
        !x.dims.every(n=>Number.isSafeInteger(n)&&n>=1)||x.dims.reduce((a,b)=>a*b,1)!==x.tokens.length||
        x.stage!==job.stage)bad('invalid-focal-relay');
    }else if(data.relay!==undefined)bad('unexpected-focal-relay');
    if((job.stage==='cluster'||data.features!==undefined)&&(!(data.features instanceof Float32Array)||data.features.length!==4096*288))bad('invalid-feature-geometry');
    if(job.stage==='cluster'&&(!(data.map instanceof Float32Array)||data.map.length!==4096))bad('invalid-map-geometry');
   }
   finish(resolve,data);
  },{label:'FOCAL',onFailure:fail});
  workerError=lifetime.fail;worker.onerror=workerError;
  try{protocol.post(job,transfer);}catch(error){fail(error);}
 });}
 async analyze(params={},hooks={}){
  requireValue(!this.running&&!this.disposed&&typeof Worker!=='undefined'&&params&&Object.keys(params).length===0,'FOCAL unavailable, busy, or unsupported parameters.');const {model,backend='auto',onProgress}=hooks,signal=hooks.signal?AbortSignal.any([hooks.signal,this.lifetime.signal]):this.lifetime.signal;requireValue(['auto','cpu','webgpu'].includes(backend),'Invalid FOCAL backend.');
  for(const stage of stages){const g=model?.graphs?.[stage],identity=FOCAL_MODEL.graphs[stage];requireValue(g&&g.sha256===identity.sha256&&(g.data instanceof Uint8Array||typeof g.url==='string'),'FOCAL requires every pinned graph as explicit bytes or URL.');}
  checkAbort(signal);this.running=true;const abort=()=>this.stop();signal.addEventListener('abort',abort,{once:true});let freeResult,prepared,returned=false;
  try{
   const key=this.prefix+backend,hit=this.budget.get(key);let output=hit?.value;
   if(!output){
    if(this.image.readRows)prepared=await prepareResearchRows(this.image,{method:'focal',budget:this.budget,signal,onProgress:e=>onProgress?.({...e,fraction:0})});
    let provider=await nativeNeuralProvider(backend,signal),maximumHeapBytes=512*MiB;const failures=[];let attempts=0;
    for(;;){
     const compact=provider==='webgpu'&&this.profile.workingSet?.form==='phone'&&this.profile.workingSet.narrow===true;
     const prepareHeapBytes=prepared?0:Math.ceil((this.image.data.byteLength+32*MiB)/65536)*65536,maxGraph=Math.max(...Object.values(FOCAL_MODEL.graphs).map(g=>g.bytes)),supplied=Object.values(model.graphs).reduce((n,g)=>n+(g.data?.byteLength??0),0),gpuBytes=provider==='webgpu'?768*MiB:0,admitted=maximumHeapBytes+prepareHeapBytes+(prepared?prepared.tensor.byteLength*2:this.image.data.byteLength*2)+maxGraph*3+supplied+gpuBytes+160*MiB+(compact?44*MiB:0);let freeWorker;
     try{freeWorker=this.budget.reserve(admitted);}catch(error){if(provider==='webgpu'&&backend==='auto'){failures.push({provider,stage:'admission',code:error.code});provider='wasm';continue;}throw error;}
     try{
      checkAbort(signal);this.worker=new Worker(new URL('./focal-worker.js',import.meta.url),{type:'module'});await this.rpc({task:'init',graphCache:compact,...(prepared?{prepared:prepared.tensor}:{image:this.image}),provider,maximumHeapBytes,prepareHeapBytes,threads:Math.min(8,this.profile.maxWorkers)});const runs=[];let final,savedBranch;
      const order=compact?['hrnet',...stages.filter(s=>s!=='hrnet')]:stages;
      for(let i=0;i<stages.length;i++){
       checkAbort(signal);const stage=order[i];
       // The WebGPU distribution omits some CPU-only clustering kernels.
       // Keep the native clustering in the full WASM runtime, after neural work.
       if(stage==='cluster'&&provider==='webgpu'){const features=final.features;this.stop();this.worker=new Worker(new URL('./focal-worker.js',import.meta.url),{type:'module'});await this.rpc({task:'init',provider:'wasm',features,maximumHeapBytes,threads:Math.min(8,this.profile.maxWorkers)});}
       const supplied=model.graphs[stage],identity=FOCAL_MODEL.graphs[stage];onProgress?.({phase:'focal-'+stage,fraction:i/stages.length});checkAbort(signal);
       // Only the current stage's weights cross the worker boundary. Large
       // ViT-L distributions can therefore remain external and stream on demand.
       const block=await researchGraphStage(this,supplied,identity,signal);checkAbort(signal);
       const drainGpu=this.profile.workingSet?.form==='phone'&&this.profile.workingSet.narrow===true;
       // Fixed 24-block ViT-L. Carry one exact checkpoint per six blocks
       // on narrow phones. No re-execution and no change of provider.
       const branch=compact&&stage==='hrnet';
       const handoff=compact&&['block-05','block-11','block-17'].includes(stage);
       const parked=compact&&stage==='fusion'?savedBranch:null;
       if(compact&&stage==='fusion'&&!parked)throw Error('Missing HRNet output');
       if(parked)block.transfer.push(parked.buffer);
       if(drainGpu&&provider==='webgpu'&&stage!=='cluster'&&stage!=='fusion'){
        onProgress?.({phase:'focal-'+stage,provider,stage:'gpu-wait',fraction:i/stages.length});
        checkAbort(signal);
       }
       final=await this.rpc({task:'stage',stage,model:block.model,drainGpu,handoff,branch,parked},block.transfer);
       if(parked)savedBranch=null;if(final.metadata.heapBytes>maximumHeapBytes)throw new EngineError('MEMORY_LIMIT','FOCAL runtime exceeded admitted heap.');runs.push(final.metadata);
       if(branch){
        const {source,values}=final.branch;
        savedBranch=values;
        this.stop();checkAbort(signal);
        this.worker=new Worker(new URL('./focal-worker.js',import.meta.url),{type:'module'});
        await this.rpc({task:'init',provider,prepared:source,maximumHeapBytes,threads:Math.min(8,this.profile.maxWorkers)},
          [source.buffer]);
        checkAbort(signal);
       }
       if(handoff){
        const {relay}=final;
        this.stop();checkAbort(signal);
        this.worker=new Worker(new URL('./focal-worker.js',import.meta.url),{type:'module'});
        await this.rpc({task:'init',provider,relay,maximumHeapBytes,threads:Math.min(8,this.profile.maxWorkers)},
          [relay.tokens.buffer]);
        checkAbort(signal);
        onProgress?.({phase:'focal-handoff',completed:i-1,total:24,fraction:(i+1)/stages.length});
       }
      }
      checkAbort(signal);output={map:final.map,features:final.features,metadata:{image_shape:[this.image.height,this.image.width],analysis_shape:[1024,1024],native_shape:[64,64],seed:123,clusters:2,smallest_region_is_candidate:true,unused_checkpoint_heads:['fc.weight','fc.bias'],provider,runs,failures,attempts:attempts+1,maximumHeapBytes,gpuEstimatedBytes:gpuBytes,workerAdmittedBytes:admitted,preflightExecutions:0,qualification:'native-floating-arithmetic-differences-measured'}};freeResult=this.budget.reserve(output.map.byteLength+output.features.byteLength+16384);this.budget.put(key,{value:output,byteLength:output.map.byteLength+output.features.byteLength+16384});break;
     }catch(error){checkAbort(signal);failures.push({provider,stage:'useful-work',code:error.code,message:error.message});if(provider==='webgpu'&&backend==='auto'&&['FOCAL_FAILED','WORKER_FAILED','MEMORY_LIMIT'].includes(error.code)){provider='wasm';attempts++;continue;}if(error.code==='MEMORY_LIMIT'&&maximumHeapBytes<2048*MiB&&attempts<3){maximumHeapBytes=Math.min(2048*MiB,maximumHeapBytes*2);attempts++;continue;}throw error;}
     finally{this.stop();freeWorker();}
    }
   }
   freeResult??=this.budget.reserve((output.map.byteLength+output.features.byteLength+16384)*2);const owned=structuredClone(output);owned.metadata.result_reused=!!hit;checkAbort(signal);onProgress?.({phase:'complete',fraction:1});checkAbort(signal);returned=true;let released=false;return {...owned,release(){if(!released){released=true;freeResult();}}};
  }finally{prepared?.release();signal.removeEventListener('abort',abort);this.stop();if(!returned)freeResult?.();this.running=false;}
 }
}
