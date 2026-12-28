import "../../runtime-context.js?v=0.33.3";
import {nativeNeuralProvider} from './gpu-native-boundary.js';
import {createSafireParameterPreview} from './safire-parameter-preview.js';
import {previewUnavailable} from './cached-parameter-preview.js';
import {deserializeWorkerError} from './errors.js';
import {prepareResearchRows} from './m3-research-rows.js';
import {EngineError,requireValue,checkAbort} from './errors.js';import {researchGraph} from './m3-asset.js';
export const SAFIRE_MODEL=Object.freeze({weightSha256:'65bdf6880380162d57f77d71b3fd367c3f16aebca316f942a821da16e9225b12',graphs:{encoder:{file:'safire-encoder-bounded.onnx',bytes:376537472,sha256:'37689702b9bdb5214795afa285c9be647394c4f7d176a0de790fb930662d7fd3'},decoder:{file:'safire-decoder.onnx',bytes:16503379,sha256:'ba7414738be54de7b05bfe89d873eb0a35f517ca9bf384d7b26ab2679fa51b58'}}});
const MiB=1024**2,bytesOf=p=>Object.values(p).reduce((n,v)=>n+(ArrayBuffer.isView(v)?v.byteLength:4096),0);let next=0;
export function safireParams(input={}){const p={side:16,groups:3,kind:'kmeans',eps:.2,minimum:1,binary:false,...input};requireValue([4,8,16,24,32].includes(p.side)&&Number.isInteger(p.groups)&&p.groups>=1&&p.groups<=16&&['kmeans','dbscan'].includes(p.kind)&&Number.isFinite(p.eps)&&p.eps>0&&Number.isInteger(p.minimum)&&p.minimum>=1&&p.minimum<=2147483647&&typeof p.binary==='boolean','Invalid SAFIRE grouping or sampling settings.');return p;}
export class SafireEngine{
 constructor(image,budget,profile){requireValue(image?.format==='rgb8'&&Number.isInteger(image.width)&&image.width>0&&Number.isSafeInteger(image.width*image.height*3)&&Number.isInteger(image.height)&&image.height>0&&(typeof image.readRows==='function'||image.data instanceof Uint8Array&&image.data.length===image.width*image.height*3),'SAFIRE requires RGB8 pixels.');requireValue(budget&&typeof budget.reserve==='function'&&profile&&Number.isInteger(profile.maxWorkers)&&profile.maxWorkers>0,'SAFIRE requires a shared memory budget and worker profile.');this.image=image;this.budget=budget;this.profile=profile;this.prefix='m3-safire-'+(++next)+'/';this.lifetime=new AbortController();this.disposed=false;this.running=false;this.counts={proposals:0,compositions:0};}
 stop(){this.worker?.terminate();this.worker=null;this.reject?.(new EngineError('CANCELLED','SAFIRE stopped.'));this.reject=null;}
 dispose(){if(this.closing)return this.closing;this.disposed=true;this.lifetime.abort();this.stop();const task=(async()=>{await this.active;this.budget.clearPrefix(this.prefix);await this.parameterPreview?.dispose();})();this.closing=task;void task.finally(()=>{if(this.closing===task)this.closing=null;}).catch(()=>{});return task;}
 async preview(image,input={},view={},preview={},hooks={}){
  requireValue(!this.running&&!this.disposed&&!this.proposalLoans,'SAFIRE unavailable or busy.');const params=safireParams(input),backend=hooks.backend??'auto';requireValue(['auto','cpu','webgpu'].includes(backend),'Invalid SAFIRE backend.');const proposals=this.budget.get(this.prefix+params.side+'/'+backend)?.value;if(!proposals)previewUnavailable('The native SAFIRE proposal grid is not retained.');
  this.running=true;let settled;this.active=new Promise(resolve=>{settled=resolve;});try{this.parameterPreview??=createSafireParameterPreview(this.budget);return await this.parameterPreview.render(image,proposals,params,view,preview,{signal:hooks.signal?AbortSignal.any([hooks.signal,this.lifetime.signal]):this.lifetime.signal});}finally{this.running=false;this.active=null;settled();}
 }
 async rpc(job,onProgress){const worker=new Worker(new URL('./safire-worker.js',import.meta.url),{type:'module'});this.worker=worker;try{return await new Promise((resolve,reject)=>{this.reject=reject;worker.onmessage=({data})=>{if(data.progress){try{onProgress?.(data.progress);}catch(error){reject(error);}return;}data.error?reject(deserializeWorkerError(data.error,data.message)):resolve(data);};worker.onerror=e=>reject(new EngineError('WORKER_FAILED',e.message));worker.postMessage(job);});}finally{this.reject=null;worker.terminate();if(this.worker===worker)this.worker=null;}}
 async extractProposals(input={},hooks={}){return this.analyze(input,{...hooks,proposalsOnly:true});}
 async analyze(input={},hooks={}){
  requireValue(!this.running&&!this.disposed&&!this.proposalLoans&&typeof Worker!=='undefined','SAFIRE unavailable or busy.');const params=safireParams(input),{model,backend='auto',onProgress}=hooks,signal=hooks.signal?AbortSignal.any([hooks.signal,this.lifetime.signal]):this.lifetime.signal;
  requireValue(['auto','cpu','webgpu'].includes(backend),'Invalid SAFIRE backend.');if(!hooks.requireCached)for(const [name,g] of Object.entries(SAFIRE_MODEL.graphs))requireValue((model?.graphs?.[name]?.data instanceof Uint8Array||typeof model?.graphs?.[name]?.url==='string')&&model.graphs[name].sha256===g.sha256,'SAFIRE requires explicit pinned encoder and decoder graphs.');checkAbort(signal);
  this.running=true;let settled;this.active=new Promise(resolve=>{settled=resolve;});const releases=[],admit=n=>{const free=this.budget.reserve(n);releases.push(free);return free;},abort=()=>this.stop();signal.addEventListener('abort',abort,{once:true});let freeUnreturned,prepared,proposalReservation;
  try{
   const cacheKey=this.prefix+params.side+'/'+backend,hit=this.budget.get(cacheKey);let proposals=hit?.value;
   if(!proposals&&hooks.requireCached)previewUnavailable('The native SAFIRE proposal grid is not retained.');
   if(proposals){if(hooks.proposalsOnly)this.budget.take(cacheKey);try{proposalReservation=admit(bytesOf(proposals));}catch(error){if(hooks.proposalsOnly)this.budget.put(cacheKey,hit);throw error;}}else{
    if(this.image.readRows)prepared=await prepareResearchRows(this.image,{method:'safire',budget:this.budget,signal,onProgress:e=>onProgress?.({...e,fraction:0})});
    const plannedProvider=await nativeNeuralProvider(backend,signal);
    const compact=this.profile.workingSet?.form==='phone'&&this.profile.workingSet.narrow===true&&
     !this.profile.batchGraphPrefix&&Object.values(model.graphs).every(g=>!g.data&&typeof g.url==='string')&&
     plannedProvider==='webgpu';
    const runtimeModel={};
    // Open only the selected transport after its budget was actually granted.
    const originalBytes=Object.values(SAFIRE_MODEL.graphs).reduce((n,g)=>n+g.bytes*2,0);
    const plain=async()=>{
      for(const [name,g] of Object.entries(SAFIRE_MODEL.graphs))
       runtimeModel[name]=await researchGraph(this,model.graphs[name],g,signal);
      checkAbort(signal);
    };
    let freeModels;
    if(compact){
     // Decoder and integrity check, one 12 MiB backbone state and one 3 MiB
     // adaptor, plus up to 6.1 MB read ahead and bounded transport scratch.
     freeModels=admit(Math.max(SAFIRE_MODEL.graphs.decoder.bytes*2,57*MiB)+48*MiB);
     for(const [name,g] of Object.entries(SAFIRE_MODEL.graphs)){
       runtimeModel[name]={...g,url:new URL(model.graphs[name].url,globalThis.location.href).href};
     }
    }else{
     freeModels=admit(originalBytes);
     await plain();
    }
    const count=params.side**2,prepareHeapBytes=prepared?0:Math.ceil((this.image.data.byteLength+32*MiB)/65536)*65536,postHeapBytes=32*MiB;let maximumHeapBytes=(compact?512:1536)*MiB,promptBatch=compact?4:16,provider=plannedProvider;const failures=[];let attempts=0;
    for(;;){
     checkAbort(signal);
     const staged=compact&&provider==='webgpu';
     if(compact&&!staged&&runtimeModel.encoder.url){
      freeModels();freeModels=admit(originalBytes);
      maximumHeapBytes=1536*MiB;promptBatch=16;
      await plain();
     }
     const gpuBytes=provider==='webgpu'?1024*MiB:0,overhead=(prepared?prepared.tensor.byteLength*2:this.image.data.byteLength*2)+count*(65536*8+256*12+64)+128*MiB;let freeWorker;
     try{freeWorker=this.budget.reserve(maximumHeapBytes+prepareHeapBytes+postHeapBytes+gpuBytes+overhead);}catch(error){if(provider==='webgpu'&&backend==='auto'){failures.push({provider,stage:'admission',code:error.code});provider='wasm';continue;}throw error;}
     try{this.counts.proposals++;proposals=await this.rpc({task:'proposals',staged,gpuBytes,...(prepared?{prepared:prepared.tensor}:{image:this.image}),side:params.side,model:runtimeModel,provider,maximumHeapBytes,prepareHeapBytes,postHeapBytes,promptBatch,threads:Math.min(8,this.profile.maxWorkers)},e=>onProgress?.({...e,fraction:e.fraction*.9}));checkAbort(signal);
       if(staged){proposalReservation=freeWorker.split(bytesOf(proposals));releases.push(proposalReservation);}
       else proposalReservation=admit(bytesOf(proposals));proposals.metadata={...proposals.metadata,failures,gpuEstimatedBytes:gpuBytes,attempts:attempts+1};break;}
     catch(error){checkAbort(signal);failures.push({provider,stage:'useful-work',code:error.code,message:error.message});if(provider==='webgpu'&&backend==='auto'&&['SAFIRE_FAILED','WORKER_FAILED','MEMORY_LIMIT'].includes(error.code)){provider='wasm';attempts++;continue;}if(error.code==='MEMORY_LIMIT'&&attempts<4){if(maximumHeapBytes<2048*MiB)maximumHeapBytes=2048*MiB;else if(promptBatch>1)promptBatch=Math.max(1,promptBatch/2);else throw error;attempts++;continue;}throw error;}
     finally{freeWorker();}
    }
    freeModels();checkAbort(signal);this.budget.put(cacheKey,{value:proposals,byteLength:bytesOf(proposals)});
   }
   if(hooks.proposalsOnly){
    checkAbort(signal);this.budget.take(cacheKey);const owned=proposalReservation,reused=!!hit;releases.splice(releases.indexOf(owned),1);this.proposalLoans=(this.proposalLoans??0)+1;let returned=false;const owner=this;
    return{proposals,reused,release(){if(returned)return;returned=true;owner.proposalLoans--;owned();if(!owner.disposed)owner.budget.put(cacheKey,{value:proposals,byteLength:bytesOf(proposals)});}};
   }
   onProgress?.({phase:'safire-clustering',fraction:.92});checkAbort(signal);const channels=params.kind==='dbscan'?64:Math.min(proposals.confidence.length,params.binary?2:params.groups),postHeapBytes=Math.ceil((channels*(65536+1024*1024)*4+32*MiB)/(16*MiB))*16*MiB,freeCompose=admit(postHeapBytes+bytesOf(proposals)+(channels*4+5)*1024*1024+16*MiB);this.counts.compositions++;
   const maps=await this.rpc({task:'compose',proposals,params,postHeapBytes});checkAbort(signal);const chosen=maps.chosen,output={map:maps.map,source_probabilities:maps.source_probabilities,source_labels:maps.source_labels,prompt_features:proposals.features.slice(),prompt_confidence:proposals.confidence.slice(),prompt_clusters:maps.prompt_clusters,points:proposals.points.slice(),metadata:{image_shape:[this.image.height,this.image.width],analysis_shape:[1024,1024],sources:chosen.length,chosen_prompt_ids:chosen.map(i=>proposals.validIds[i]),valid_prompts:proposals.confidence.length,total_prompts:params.side**2,binary:params.binary,cluster:params.kind,seed:1701,points_per_batch:proposals.metadata.promptBatch,proposals_reused:!!hit,coordinates:'analysis-1024-pixel-centres',...maps.metadata,inference:proposals.metadata,counts:{...this.counts},preflightExecutions:0,qualification:'native-floating-arithmetic-differences-measured'}};
   const freeOutput=this.budget.reserve(bytesOf(output));freeUnreturned=freeOutput;freeCompose();checkAbort(signal);onProgress?.({phase:'complete',fraction:1});checkAbort(signal);freeUnreturned=null;let released=false;return {...output,release(){if(!released){released=true;freeOutput();}}};
  }finally{try{prepared?.release();signal.removeEventListener('abort',abort);this.stop();releases.forEach(f=>f());freeUnreturned?.();}finally{this.running=false;this.active=null;settled();}}
 }
}
