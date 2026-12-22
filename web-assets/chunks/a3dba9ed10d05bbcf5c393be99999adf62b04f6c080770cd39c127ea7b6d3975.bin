import {displayGeometry} from '../display-sampling.js';
import {EngineError} from '../errors.js';

import {dinoSize} from './geometry.js';
import {paintDino} from './display.js';
export function createOwnedDinoClient(options){return createDinoClient(options,true);}
export function createDinoClient({method,memoryBudgetBytes},owned=false) {
  let terminatedAfterLoss=false;
  let worker,live,pending,counter=0,frame,closing,problem,resident=0,retiring=false;
  const leases=new Map();
  const external=()=>[...leases.values()].reduce((a,b)=>a+b,0);
  const bytes=()=>live?live.rgb.byteLength+live.mask.byteLength+live.probability.byteLength:0;
  function memory(){
    const total=resident+bytes()+(frame?.data.byteLength??0)+external();
    return {residentBytes:resident,resultBytes:bytes(),frameBytes:frame?.data.byteLength??0,
      externalBytes:external(),budgetBytes:memoryBudgetBytes,accountedBytes:total,active:Boolean(pending)};
  }
  function ready(){
    if(problem)throw problem;
    if(retiring)throw new EngineError('DISPOSED','DinoLizer arrêté.');
    if(pending)throw new EngineError('BUSY','DinoLizer est occupé.');
  }
  function admitRead(bytes){
    ready();
    if(memory().accountedBytes+bytes>memoryBudgetBytes)
      throw new EngineError('MEMORY_LIMIT','Mémoire insuffisante pour lire le résultat DinoLizer.');
  }
  function request(packet,{signal,onProgress}={}){
    const id=++counter;
    const channel=worker??=new Worker(new URL('./worker.js',import.meta.url),{type:'module',name:method});
    return new Promise((resolve,reject)=>{
      let done=false;
      const abort=()=>{
        if(done)return;
        try{channel.postMessage({id,action:'cancel'});}catch(e){lost(e);}
      };
      function settle(f,v){
        done=true;
        signal?.removeEventListener('abort',abort);
        f(v);
      }
      function lost(event){
        if(channel!==worker)return;
        problem??=new EngineError('WORKER_FAILED',event?.message||'Communication DinoLizer interrompue.');
        worker=null;channel.terminate();terminatedAfterLoss=true;
        if(!done)settle(reject,problem);
      }
      channel.onerror=channel.onmessageerror=lost;
      let observerError;
      channel.onmessage=({data})=>{
        if(channel!==worker||done)return;
        if(!data||data.id!==id)return lost();
        if(data.progress){
          try{onProgress?.(data.progress);}catch(error){observerError=error;abort();}
          return;
        }
        if(!Number.isSafeInteger(data.residentBytes)||data.residentBytes<0)return lost();
        resident=data.residentBytes;
        if(observerError)return settle(reject,observerError);
        if(data.error)return settle(reject,new EngineError(data.code||'INFERENCE_ERROR',data.error));
        if(signal?.aborted)return settle(reject,new EngineError('CANCELLED','DinoLizer annulé.'));
        settle(resolve,data);
      };
      signal?.addEventListener('abort',abort,{once:true});
      try{channel.postMessage({...packet,id},packet.canonical?[packet.canonical.rgb.buffer]:[]);}catch(e){lost(e);}
    });
  }
async function analyzeSource(blob,original,expectedSourceSha256,budget,hooks){
    const packet={method,expectedSourceSha256,budget};
    const check=()=>{
      if(problem)throw problem;
      if(retiring||hooks.signal?.aborted)throw new EngineError('CANCELLED','DinoLizer annulé.');
    };
    check();
    const available=!!original&&typeof original.read==='function'&&
      /^[a-f0-9]{64}$/.test(expectedSourceSha256)&&original.sha256===expectedSourceSha256;
    const direct=available&&original.boundFile&&blob instanceof Blob&&/^tiff?$/i.test(original.format);
    let reason='tiff';
    if(!direct){
      const first=await request({...packet,blob,canReadOriginal:available},hooks);
      if(!first.needsCanonical)return first;
      check();
      if(!available||first.sourceSha256!==expectedSourceSha256)
        throw new EngineError('SOURCE_CHANGED','L’original de DinoLizer ne correspond pas au fichier.');
      reason=first.decodeError;
    }
    const {width,height,sha256,format}=original;
    const size=dinoSize(width,height,budget);
    const step=Math.max(1,Math.floor(1048576/(3*width)));
    const peakBandBytes=3*width*Math.min(height,step);
    if(resident+size*3+peakBandBytes>budget)
      throw new EngineError('MEMORY_LIMIT','Mémoire insuffisante pour lire l’original de DinoLizer.');
    // One model input, never a full RGBA canvas or a copy of the owner's surface.
    const rgb=new Uint8Array(3*size);
    let bands=0;
    for(let y=0;y<height;y+=step){
      check();
      const rows=Math.min(step,height-y);
      const slice=await original.read({x:0,y,width,height:rows});
      check();
      if(slice?.format!=='rgb8'||slice.width!==width||slice.height!==rows||
         !(slice.data instanceof Uint8Array||slice.data instanceof Uint8ClampedArray)||
         slice.data.length!==3*width*rows)
        throw new EngineError('INVALID_INPUT','Bande RGB de l’original DinoLizer invalide.');
      rgb.set(slice.data,3*width*y);
      bands++;
    }
    const canonical={rgb,width,height,sha256,format,bands,peakBandBytes,reason};
    const result=await request({...packet,canonical},hooks);
    if(result.needsCanonical)throw new EngineError('INVALID_INPUT','Reprise DinoLizer inattendue.');
    return result;
  }
  function dispose(){
    if(closing)return closing;
    retiring=true;
    const prior=pending;
    const task=Promise.resolve().then(async()=>{
      if(prior)try{await prior;}catch{}
      live=frame=null;
      if(problem)throw problem;
      if(!worker)return {acknowledged:true,worker:false,residentBytes:0};
      const r=await request({action:'dispose'});
      if(!r.acknowledged||r.residentBytes!==0)
        throw new EngineError('RETIREMENT_PENDING','Restitution DinoLizer non confirmée.');
      const closed=worker;worker=null;closed?.terminate();
      return {acknowledged:true,worker:true,residentBytes:r.residentBytes,
        retiredBytes:r.retiredBytes,device:r.device,reason:r.reason};
    });
    closing=task;
    // disposeGpuOwner keeps a failed native retirement for an explicit retry.
    // A lost channel has no remaining owner that can return a new receipt.
    void task.catch(()=>{if(worker&&!problem&&closing===task)closing=null;});
    return task;
  }

  // Only the tool owner may close a loan after a definitive channel loss.
  // Termination proves no more work can be sent. It is not a GPU fence.
  async function disposeOwned(){
    if(leases.size)throw new EngineError('BUSY','Un export DinoLizer utilise encore le prêt.');
    try{return await dispose();}
    catch(error){
      if(error!==problem||!terminatedAfterLoss||worker||pending||live||frame||leases.size)throw error;
      return {worker:false,channelLost:true,device:'unconfirmed'};
    }
  }
  function result(id){
    if(!live||id!==live.id)throw new EngineError('CACHE_MISS','Résultat DinoLizer expiré.');
    return live;
  }
  function display(id,view,tile){
    const r=result(id),{width,height,x,y,step}=displayGeometry(r,tile);
    admitRead(3*width*height);
    return paintDino(r,view,{width,height,x,y,step});
  }
  return {
    ready:{windowBytes:4*1024**2},
    reserveExternalMemory({bytes}){
      if(!Number.isSafeInteger(bytes)||bytes<=0)throw new EngineError('INVALID_INPUT','Réservation mémoire non valide.');
      ready();
      if(memory().accountedBytes+bytes>memoryBudgetBytes)
        throw new EngineError('MEMORY_LIMIT','Mémoire insuffisante pour cet export.');
      const id=method+'-export-'+(++counter);
      leases.set(id,bytes);
      return {id,bytes};
    },
    releaseExternalMemory(id){leases.delete(id);},
    async analyzeBlob(name,blob,params,{signal,onProgress,expectedSourceSha256,backend,original}={}){
      if(name!==method||!['auto','webgpu',undefined].includes(backend)||Object.keys(params??{}).length)throw Error('DinoLizer analyse l’image entière sur WebGPU.');
      ready();
      if(live)throw new EngineError('BUSY','DinoLizer est occupé.');
      if(signal?.aborted)throw new EngineError('CANCELLED','DinoLizer annulé.');
      const budget=memoryBudgetBytes-external();
      pending=analyzeSource(blob,original,expectedSourceSha256,budget,{signal,onProgress});
      try{live=await pending;}finally{pending=null;}
      live.id=method+'-'+(++counter);
      return {id:live.id,method,width:live.width,height:live.height,fields:{map:{dtype:'float32'},mask:{dtype:'uint8'}}};
    },
    metadata:descriptor=>result(descriptor.id).info,
    readArray(id,key,start,count){
      const r=result(id),a=key==='mask'?r.mask:key==='map'||key==='probability'?r.probability:null;
      if(!a||!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<0||start<0||start+count>a.length)throw Error('Champ DinoLizer indisponible.');
      admitRead(a.BYTES_PER_ELEMENT*count);
      return a.slice(start,start+count);
    },
    readDisplay:(id,view,tile)=>({pixels:display(id,view,tile)}),
    renderWindow(id,view,r){
      if(frame)throw new EngineError('BUSY','Une fenêtre attend encore sa restitution.');
      const {width,height,data}=display(id,view,{x:r.x,y:r.y,w:r.width,h:r.height,step:1});
      frame={id:id+'-frame-'+(++counter),data};
      return {width,height,id:frame.id,bytes:data.byteLength};
    },
    readExport(id,offset,n){if(id!==frame?.id)throw Error('Export expiré.');return frame.data.slice(offset,offset+n);},
    releaseExport(id){if(id===frame?.id)frame=null;},
    release(id){if(id===live?.id)live=frame=null;},
    memory,dispose:owned?disposeOwned:dispose,
  };
}
