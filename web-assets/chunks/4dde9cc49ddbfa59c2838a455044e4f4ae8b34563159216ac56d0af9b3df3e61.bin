import "../../runtime-context.js?v=0.33.3";
import {PHONE_LIMIT_BYTES} from './profiles.js';
import {EngineError,checkAbort} from './errors.js';

// One document, several independent engines (for example a batch and
// an individual analysis). Transfer the free part of the envelope on
// ownership changes only. A financed child is already charged to its parent.
const accounts=new Map();
// The provider derives and serves native source windows during a loan.
// Keep the same headroom as reservePanelCredit in tool-client.js.
const providerMargin=64*1024**2;
let queue=Promise.resolve(),current=null,revision=0;
const serial=fn=>{
  const task=queue.then(fn);
  queue=task.then(()=>{},()=>{});
  return task;
};

async function available(owner){
  if(current&&current!==owner){
    const previous=current;
    const size=await previous.snapshot();
    if(current===previous)accounts.set(previous,size);
  }
  let bytes=PHONE_LIMIT_BYTES;
  for(const [client,used] of accounts)if(client!==owner)bytes-=used;
  return Math.max(0,bytes);
}

export function phoneAccount(profile,notify){
  if(profile.workingSet?.form!=='phone')return null;
  let generation=0,credit=PHONE_LIMIT_BYTES,seen=-1;
  const loans=new Map();
  function prior(){
    let bytes=0;
    for(const loan of loans.values())if(loan.generation!==generation)bytes+=loan.bytes;
    return bytes;
  }
  const owner={
    async snapshot(){
      const id=generation;
      try{
        const data=await notify({pageLedger:'snapshot'});
        if(generation!==id)return prior();
        if(!Number.isSafeInteger(data?.ownedBytes)||data.ownedBytes<0)
          throw new EngineError('WORKER_MESSAGE_FAILED','Missing memory ownership receipt');
        return data.ownedBytes+prior();
      }catch(error){if(generation!==id)return prior();throw error;}
    },
    async invoke(method,args,signal,work,captured=false){
      const epoch=generation;
      return serial(async()=>{
        checkAbort(signal);
        if(epoch!==generation)throw new EngineError('WORKER_RETIRED','The memory owner changed');
        while(current!==owner||seen!==revision){
          const observed=revision;
          const next=Math.max(0,(await available(owner))-prior());
          if(epoch!==generation)throw new EngineError('WORKER_RETIRED','The memory owner changed');
          if(observed!==revision)continue;
          if(next!==credit){
            await notify({pageLedger:'grant',bytes:next});
            if(epoch!==generation)throw new EngineError('WORKER_RETIRED','The memory owner changed');
            credit=next;
          }
          current=owner;accounts.set(owner,0);seen=observed;
        }
        checkAbort(signal);
        const value=await work();
        if(method==='reserveExternalMemory'&&value?.id)
          loans.set(value.id,{bytes:value.bytes,generation:epoch,captured});
        if(method==='resizeExternalMemory'&&value?.id){
          const loan=loans.get(value.id);
          if(loan?.generation===epoch)loan.bytes=value.bytes;
        }
        if(method==='releaseExternalMemory'&&value!==0&&value!==false)loans.delete(args[0]);
        return value;
      });
    },
    retire(){
      const peer=generation++;
      credit=PHONE_LIMIT_BYTES;revision++;
      if(current===owner)current=null;
      if(loans.size)accounts.set(owner,prior());else accounts.delete(owner);
      // The worker registry, not the public release API, is responsible for
      // these particular leases. Repay only after its certified drain.
      return ()=>{
        for(const [id,loan] of loans)
          if(loan.captured&&loan.generation===peer)owner.retirePrior(id);
      };
    },
    // The issuing worker disappeared. Its registered child still owns its
    // grant until the child's own close has been acknowledged.
    retirePrior(id){
      const loan=loans.get(id);
      if(!loan||loan.generation===generation)return false;
      loans.delete(id);revision++;
      if(current!==owner){
        const left=Math.max(0,(accounts.get(owner)??0)-loan.bytes);
        if(left)accounts.set(owner,left);else accounts.delete(owner);
      }
      return true;
    },
  };
  return owner;
}

// Independently queued workers cannot hold the page queue while reading
// a borrowed Original. Reserve the envelope, then let its owner serve reads.
export function phoneSlot(){
  const key={};
  let held=0,limit=0,pending=0,closed=false;
  return {
    acquire(maximum,margin=0,{minimumBytes=0,reclaimIdleGraphs}={}){
      const attempt=ask=>serial(async()=>{
        if(closed)throw new EngineError('CANCELLED','Phone owner retired');
        if(!pending){
          const free=await available(key);
          const offered=Math.max(held,Math.min(maximum,free-margin));
          if(closed)throw new EngineError('CANCELLED','Phone owner retired');
          if(ask&&offered<minimumBytes)
            return {missing:minimumBytes+margin-free};
          limit=offered;
        }
        if(!(limit>0))throw new EngineError('MEMORY_LIMIT','No phone credit available');
        pending++;accounts.set(key,limit);revision++;
        return limit;
      });
      if(!reclaimIdleGraphs||!(minimumBytes>0&&minimumBytes<=maximum))return attempt(false);
      return attempt(true).then(async first=>{
        if(typeof first==='number')return first;
        // A graph retirement changes another phone account. Its acknowledgement
        // needs this same serial queue. Never wait for it inside the queue,
        // never issue a speculative loan, and never retry a posted command.
        if(!closed)try{await reclaimIdleGraphs(first.missing);}catch{}
        return attempt(false);
      });
    },
    settle(bytes){
      if(closed||!pending)return;
      // Missing or malformed ownership evidence never returns credit.
      const before=held,known=Number.isSafeInteger(bytes)&&bytes>=0;
      held=known?bytes:limit;
      if(--pending===0){
        accounts.set(key,held);revision++;
        // Only the former standing charge can count as a net repayment.
        // An offer made for the duration of a command is not resident RAM.
        if(known&&before>held)return before-held;
      }
    },
    unsent(){this.settle(held);},
    retire(){closed=true;accounts.delete(key);revision++;}
  };
}

export async function independentPhoneWorker(create,options,resolve,readsOriginal=false){
  const profile=resolve(options.computeProfile,options.resourceHints);
  if(profile.workingSet?.form!=='phone')return create(options);
  const slot=phoneSlot();
  try{
    const bytes=await slot.acquire(Math.min(options.memoryBudgetBytes??profile.memoryBudgetBytes,
      profile.workingSet.requestedLimit),readsOriginal?providerMargin:0);
    const client=await create({...options,memoryBudgetBytes:bytes,resourceHints:profile.hints});
    const fields=Object.getOwnPropertyDescriptors(client);
    fields.dispose={...fields.dispose,value:async(...args)=>{
      const ack=await client.dispose(...args);
      if(ack!==false&&ack!==0)slot.retire();
      return ack;
    }};
    return Object.create(Object.getPrototypeOf(client),fields);
  }catch(error){slot.retire();throw error;}
}

// The UI and the worker must agree on the minimum for a first command.
// This is the existing ELA admission, not another grant or fixed ceiling.
export function phonePanelEnvelope(options,maximum){
  const consumerBytes=Math.min(Math.max(0,options?.uiRGBBudgetBytes||0),Math.floor(maximum/3));
  const uiBytes=consumerBytes+Math.max(0,options?.uiReserveBytes||0);
  return {consumerBytes,uiBytes,minimumBytes:uiBytes+32*1024**2};
}

const panels=new WeakMap();
export function postPhonePanel(peer,id,options,maximum,send,fail,reclaimIdleGraphs){
  let slot=panels.get(peer);
  if(!slot){
    slot=phoneSlot();panels.set(peer,slot);
    slot.ids=new Set();
  }
  // The Original needs its borrowed-window headroom during the child's
  // command. It remains free for other work until actually requested.
  const initial=slot.initial??phonePanelEnvelope(options,maximum).minimumBytes;
  const minimumBytes=Math.max(initial,slot.wakeBytes??0);
  slot.acquire(maximum,providerMargin,{minimumBytes,reclaimIdleGraphs}).then(bytes=>{
    // A previous command may have parked the consumer while this request
    // was queued. Never send a read or start an export on a sleeping loan.
    if(slot.wakeBytes&&bytes<slot.wakeBytes){
      slot.unsent();
      fail(new EngineError('MEMORY_LIMIT','Insufficient page credit to resume the result.',{
        details:{stage:'resume-consumer',availableBytes:bytes,requiredBytes:slot.wakeBytes}
      }));
      return;
    }
    slot.initial??=initial;
    slot.ids.add(id);
    try{send({...options,phoneCredit:bytes});}
    catch(error){slot.ids.delete(id);slot.unsent();fail(error);}
  },fail);
}

// Account the acknowledgement inside the protocol, before resolving the
// caller. Browser microtasks may run between listeners on the same Worker.
export function settlePhonePanel(peer,data){
  if(data.progress!==undefined||data.chunk!==undefined)return;
  if(!Object.hasOwn(data,'phoneOwned')&&!Object.hasOwn(data,'result')&&!Object.hasOwn(data,'error'))return;
  const slot=panels.get(peer);
  if(!slot?.ids.delete(data.id))return;
  const owned=data.phoneOwned,minimum=data.phoneConsumerMinimum;
  if(Object.hasOwn(data,'phoneConsumerMinimum')){
    if(slot.ids.size||!Number.isSafeInteger(owned)||owned<0||
       !Number.isSafeInteger(minimum)||minimum<owned||minimum<slot.initial){
      // Never infer any available capacity from an inconsistent reply.
      slot.wakeBytes=Math.max(slot.initial,slot.wakeBytes??0);
      slot.settle(undefined);
      return;
    }
    slot.wakeBytes=minimum;
  }else if(Number.isSafeInteger(owned)&&owned>=0)slot.wakeBytes=0;
  const returned=slot.settle(owned);
  if(data.result?.parked===true)return returned;
}

// Optional ELA previews use the same ledger as the final result. An abort
// before posting leaves no work to cancel in the real worker. Once sent, the
// ordinary terminal response remains responsible for settling its credit.
export function postPhonePreview({worker,currentWorker,pending,nextId,options,resolveProfile,reclaimIdleGraphs},action,payload,{signal}={}){
  if(!worker||currentWorker()!==worker)return Promise.resolve({prepared:false,parked:true,reason:'worker-retired'});
  const cancelled=()=>new EngineError('CANCELLED','Preview cancelled.');
  if(signal?.aborted)return Promise.reject(cancelled());
  return new Promise((resolve,reject)=>{
    const id=nextId();
    const settle=fn=>value=>{signal?.removeEventListener('abort',abort);fn(value);};
    const request={resolve:settle(resolve),reject:settle(reject),action,provisionalPreview:action==='prepare-visible-preview',
      waitingForCredit:true,chunkSequence:0,chunkBusy:false};
    const abort=()=>{
      if(pending.get(id)!==request||request.cancelRequested)return;
      request.cancelRequested=true;
      if(!request.waitingForCredit)try{worker.postMessage({id,action:'cancel-preview'});}catch{}
    };
    const valid=()=>pending.get(id)===request&&!request.cancelRequested&&worker===currentWorker();
    const failed=error=>{if(pending.get(id)===request){pending.delete(id);request.reject(error);}};
    pending.set(id,request);
    signal?.addEventListener('abort',abort,{once:true});
    try{
      const opt=options(),maximum=resolveProfile(opt.computeProfile,opt.resourceHints).memoryBudgetBytes;
      postPhonePanel(worker,id,opt,maximum,limits=>{
        if(!valid())throw cancelled();
        request.waitingForCredit=false;
        worker.postMessage({id,action,payload,options:limits});
      },failed,reclaimIdleGraphs?bytes=>valid()?reclaimIdleGraphs(bytes):0:undefined);
    }catch(error){failed(error);}
  });
}

export function terminatePanel(peer){
  if(!peer)return;
  peer.terminate();
  panels.get(peer)?.retire();panels.delete(peer);
}
