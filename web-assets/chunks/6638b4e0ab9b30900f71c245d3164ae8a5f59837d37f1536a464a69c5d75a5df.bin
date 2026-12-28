import {displayGeometry} from '../display-sampling.js';
import {EngineError,checkAbort,requireValue} from '../errors.js';
import {storageBlocked} from '../result-residency.js';
import {pageDinoResult,readDinoPlane,paintStoredDino,retireDinoStorage} from './residency.js';

import {dinoSize} from './geometry.js';
import {paintDino} from './display.js';
export function createOwnedDinoClient(options){return createDinoClient(options,true);}
export function createDinoClient({method,memoryBudgetBytes},owned=false) {
  let terminatedAfterLoss=false;
  let worker,live,pending,counter=0,frame,closing,problem,resident=0,retiring=false;
  const leases=new Map(),readers=new Set(),hardLimitBytes=memoryBudgetBytes;
  let idle=false,active=0,releaseTask,cooling,rendering=false;
  const external=()=>[...leases.values()].reduce((a,b)=>a+b,0);
  const bytes=()=>live?.rgb?live.rgb.byteLength+live.mask.byteLength+live.probability.byteLength:0;
  function memory(){
    const retainedBytes=resident+bytes()+(frame?.data.byteLength??0);
    const activeReservationBytes=external()+active,total=retainedBytes+activeReservationBytes;
    return {residentBytes:resident,resultBytes:bytes(),frameBytes:frame?.data.byteLength??0,
      externalBytes:external(),budgetBytes:memoryBudgetBytes,accountedBytes:total,active:Boolean(pending||readers.size||releaseTask),
      retainedBytes,activeReservationBytes,cacheBytes:0,policyAvailableBytes:Math.max(0,memoryBudgetBytes-total)};
  }
  function ready(){
    if(problem)throw problem;
    if(retiring)throw new EngineError('DISPOSED','DinoLizer arrêté.');
    if(pending||releaseTask)throw new EngineError('BUSY','DinoLizer est occupé.');
  }
  function admitRead(bytes){
    ready();
    if(memory().accountedBytes+bytes>memoryBudgetBytes)
      throw new EngineError('MEMORY_LIMIT','Mémoire insuffisante pour lire le résultat DinoLizer.');
  }
  // Storage and view staging share the original loan, including IndexedDB pages.
  const budget={reserve(n){
    if(n>memory().policyAvailableBytes)throw new EngineError('MEMORY_LIMIT','DinoLizer staging exceeds the current ceiling.');
    active+=n;
    return ()=>{active-=n;};
  }};
  function readStored(n,fn,accept){
    const release=budget.reserve(n);
    const task=Promise.resolve().then(fn).then(value=>{
      release();return accept?accept(value):value;
    },error=>{release();throw error;}).finally(()=>readers.delete(task));
    readers.add(task);return task;
  }
  function quiescent(){
    ready();
    if(leases.size||frame||rendering||readers.size||live?.releasing)
      throw new EngineError('BUSY','DinoLizer still has a reader or export.');
  }
  async function setIdleLimit(bytes=hardLimitBytes,{resume=false}={}){
    quiescent();
    requireValue(Number.isSafeInteger(bytes)&&bytes>0&&bytes<=hardLimitBytes&&typeof resume==='boolean','Invalid DinoLizer memory ceiling.');
    if(bytes<memory().accountedBytes)throw new EngineError('MEMORY_LIMIT','DinoLizer is still using this memory.');
    // The model cannot allocate between jobs. The next request transmits the
    // newly funded budget before any model work or original RGB read.
    memoryBudgetBytes=bytes;idle=!resume&&bytes<hardLimitBytes;
    const snapshot=memory();
    return {...snapshot,memory:snapshot,hardLimitBytes,idle};
  }
  async function prepareReuse(){
    quiescent();
    if(live)return {reusable:false,reason:'published-result'};
    return {reusable:true,methods:[method],hardLimitBytes,idle,memory:memory()};
  }
  async function coolResults({signal,targetBytes=Infinity,cacheTargetBytes=0}={}){
    quiescent();checkAbort(signal);
    requireValue(targetBytes===Infinity||Number.isSafeInteger(targetBytes)&&targetBytes>=0,'Invalid DinoLizer cooling target.');
    requireValue(cacheTargetBytes===Infinity||Number.isSafeInteger(cacheTargetBytes)&&cacheTargetBytes>=0,'Invalid DinoLizer graph retirement target.');
    const before=memory(),report={before,cooled:true,hardLimitBytes,idle,results:live?1:0,
      idleGraphBytes:0,idleGraphCostMs:0,cacheReleasedBytes:0,
      releasedBytes:0,writtenBytes:0,moved:0,already:0,busy:0,unavailable:0,failures:[]};
    if(!targetBytes)return {...report,memory:before};
    if(live?.rgb){
      const abort=()=>cooling?.abort();
      cooling=new AbortController();
      signal?.addEventListener('abort',abort,{once:true});
      pending=pageDinoResult(live,budget,cooling.signal);
      try{
        report.releasedBytes=report.writtenBytes=await pending;
        report.moved=3;
      }catch(error){
        checkAbort(cooling.signal);
        if(storageBlocked(error))report.storageBlocked=true;
        if(error?.code==='STORAGE_UNAVAILABLE')report.unavailable=3;
        else report.failures.push(error?.code??error?.name??'STORAGE_IO');
      }finally{
        signal?.removeEventListener('abort',abort);
        pending=cooling=null;
      }
    }else if(live)report.already=3;
    return {...report,memory:memory()};
  }
  function release(id){
    if(id!==live?.id||!live)return;
    if(releaseTask)return releaseTask;
    if(retiring)return closing;
    if(!live.storage&&!pending&&!readers.size){live=null;return;}
    const r=live;r.releasing=true;
    releaseTask=Promise.allSettled([pending,...readers]).then(async()=>{
      await retireDinoStorage(r);
      if(live===r)live=null;
    }).finally(()=>{releaseTask=null;});
    return releaseTask;
  }
  // An idle channel must not retain an input Blob, hooks or a completed
  // request through its listeners. A stale event cannot retire a new job.
  function observeIdle(channel){
    const lost=event=>{
      if(channel!==worker||channel.onerror!==lost)return;
      problem??=new EngineError('WORKER_FAILED',event?.message||'Communication DinoLizer interrompue.');
      worker=null;channel.terminate();terminatedAfterLoss=true;
    };
    channel.onmessage=null;channel.onerror=channel.onmessageerror=lost;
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
        if(channel===worker&&channel.onerror===lost)observeIdle(channel);
        f(v);
      }
      function lost(event){
        if(done||channel!==worker||channel.onerror!==lost)return;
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
    cooling?.abort();
    const prior=pending;
    const task=Promise.resolve().then(async()=>{
      if(prior)try{await prior;}catch{}
      if(releaseTask)await releaseTask;
      await Promise.allSettled([...readers]);
      await retireDinoStorage(live);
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
    void task.catch(()=>{if((live?.storage||worker&&!problem)&&closing===task)closing=null;});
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
    if(!live||live.releasing||id!==live.id)throw new EngineError('CACHE_MISS','Résultat DinoLizer expiré.');
    return live;
  }
  function display(id,view,tile,accept){
    const r=result(id),g=displayGeometry(r,tile),n=3*g.width*g.height;
    admitRead(n);
    if(r.rgb)return accept(paintDino(r,view,g));
    return readStored(n,()=>paintStoredDino(r,view,g,budget),accept);
  }
  return {
    coolResults,setIdleLimit,prepareReuse,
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
      if(live||idle||frame||readers.size)throw new EngineError('BUSY','DinoLizer est occupé.');
      if(signal?.aborted)throw new EngineError('CANCELLED','DinoLizer annulé.');
      const budget=memoryBudgetBytes-external();
      pending=analyzeSource(blob,original,expectedSourceSha256,budget,{signal,onProgress});
      try{live=await pending;}finally{pending=null;}
      live.id=method+'-'+(++counter);
      return {id:live.id,method,width:live.width,height:live.height,fields:{map:{dtype:'float32'},mask:{dtype:'uint8'}}};
    },
    metadata:descriptor=>result(descriptor.id).info,
    readArray(id,key,start,count){
      const r=result(id),mask=key==='mask';
      if(!(mask||key==='map'||key==='probability')||!Number.isSafeInteger(start)||!Number.isSafeInteger(count)||count<0||start<0||start+count>r.width*r.height)
        throw Error('Champ DinoLizer indisponible.');
      const n=(mask?1:4)*count;
      admitRead(n);
      return r.rgb?(mask?r.mask:r.probability).slice(start,start+count)
        :readStored(n,()=>readDinoPlane(r,mask,start,count));
    },
    readDisplay:(id,view,tile)=>display(id,view,tile,pixels=>({pixels})),
    renderWindow(id,view,r){
      if(frame||rendering)throw new EngineError('BUSY','Une fenêtre attend encore sa restitution.');
      const value=display(id,view,{x:r.x,y:r.y,w:r.width,h:r.height,step:1},({width,height,data})=>{
        frame={id:id+'-frame-'+(++counter),data};
        return {width,height,id:frame.id,bytes:data.byteLength};
      });
      if(!value?.then)return value;
      rendering=true;
      return value.finally(()=>{rendering=false;});
    },
    readExport(id,offset,n){
      if(!frame||id!==frame.id)throw Error('Export expiré.');
      requireValue(Number.isSafeInteger(offset)&&Number.isSafeInteger(n)&&offset>=0&&n>=0&&offset<=frame.data.length-n,'Invalid DinoLizer export window.');
      admitRead(n);return frame.data.slice(offset,offset+n);
    },
    releaseExport(id){if(id===frame?.id)frame=null;},
    release,
    memory,dispose:owned?disposeOwned:dispose,
  };
}
