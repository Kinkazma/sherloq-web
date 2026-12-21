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
    acquire(maximum,margin=0){
      return serial(async()=>{
        if(!pending){
          const free=await available(key);
          limit=Math.max(held,Math.min(maximum,free-margin));
        }
        if(closed)throw new EngineError('CANCELLED','Phone owner retired');
        if(!(limit>0))throw new EngineError('MEMORY_LIMIT','No phone credit available');
        pending++;accounts.set(key,limit);revision++;
        return limit;
      });
    },
    settle(bytes){
      if(closed||!pending)return;
      // Missing or malformed ownership evidence never returns credit.
      held=Number.isSafeInteger(bytes)&&bytes>=0?bytes:limit;
      if(--pending===0){accounts.set(key,held);revision++;}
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

const panels=new WeakMap();
export function postPhonePanel(peer,id,options,maximum,send,fail){
  let slot=panels.get(peer);
  if(!slot){
    slot=phoneSlot();panels.set(peer,slot);
    slot.ids=new Set();
  }
  // The Original needs its borrowed-window headroom during the child's
  // command. It remains free for other work until actually requested.
  slot.acquire(maximum,providerMargin).then(bytes=>{
    slot.ids.add(id);
    try{send({...options,phoneCredit:bytes});}
    catch(error){slot.ids.delete(id);slot.unsent();fail(error);}
  },fail);
}

// Account the acknowledgement inside the protocol, before resolving the
// caller. Browser microtasks may run between listeners on the same Worker.
export function settlePhonePanel(peer,data){
  if(!Object.hasOwn(data,'phoneOwned'))return;
  const slot=panels.get(peer);
  if(slot?.ids.delete(data.id))slot.settle(data.phoneOwned);
}

export function terminatePanel(peer){
  if(!peer)return;
  peer.terminate();
  panels.get(peer)?.retire();panels.delete(peer);
}
