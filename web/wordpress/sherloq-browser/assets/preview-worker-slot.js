import {EngineError} from './unified-engine/src/errors.js';

// A single slot per Original engine, never a process-wide pool. Do not retain
// an assigned source, a live result, a proxy load in flight or an unknown heap.
// Every borrower receives a fresh façade and obtains its own parent credit.
export const PREVIEW_WORKER_SLOT=Symbol.for('sherloq.workspace.preview-worker-slot');
const empty=memory=>['retainedBytes','activeReservationBytes','cacheBytes','knownHeapCapacityBytes']
 .every(name=>memory?.[name]===0);

export function createPreviewWorkerSlot(createWorker){
 let parked,closing=false;
 async function destroy(engine){
  const ack=await engine.dispose();
  if(ack===false||ack===0||ack?.acknowledged===false)
   throw new EngineError('BUSY','Preview worker did not retire.');
 }
 async function drain(){
  const item=parked;
  if(!item)return;
  item.disposal??=destroy(item.worker).catch(error=>{item.disposal=null;item.rejected=true;throw error;});
  await item.disposal;
  if(parked===item)parked=null;
 }
 async function acquire(options){
  const key=JSON.stringify(options);
  if(options?.provisionalDisplayOnly!==true)throw new EngineError('INVALID_INPUT','Preview scope required.');
  if(parked&&(parked.key!==key||parked.disposal||parked.rejected))await drain();
  if(closing)throw new EngineError('DISPOSED','Workspace has closed.');
  const item=parked?.key===key&&!parked.rejected&&!parked.disposal?parked:null;
  if(item)parked=null;
  const worker=item?.worker??createWorker(options);
  let usable=false,changed=false,discard=false,inFlight=0,ended=false,closingTask,settled=false;
  const use=method=>async(...args)=>{
   if(ended)throw new EngineError('DISPOSED','Preview borrower has retired.');
   inFlight++;
   if(method!=='capabilities')changed=true;
   try{
    const reply=await worker[method](...args);
    if(method==='capabilities')usable=empty(reply?.memory);
    return reply;
   }catch(error){changed=true;throw error;}
   finally{inFlight--;}
  };
  return {
   capabilities:use('capabilities'),load:use('load'),unload:use('unload'),run:use('run'),
   readDisplay:use('readDisplay'),releaseTable:use('releaseTable'),releaseSurface:use('releaseSurface'),
   reserveExternalMemory:use('reserveExternalMemory'),releaseExternalMemory:use('releaseExternalMemory'),
   reused:!!item,
   dispose({reclaimed=false}={}){
    if(settled)return;
    if(closingTask)return closingTask;
    ended=true;
    // Preparation often ends after the capability handshake. At that point
    // there is nothing to unload. After a load/run, require an explicit reset
    // receipt from that same worker. Never reclaim via a nested funded call.
    const retire=async()=>{
     let allowed=!discard&&!closing&&!reclaimed&&!parked&&!inFlight;
     if(allowed&&changed){
      try{allowed=(await worker.preparePreviewReuse?.())?.reusable===true;}
      catch{allowed=false;}
     }else allowed=allowed&&usable;
     const returning=allowed&&!closing&&!parked;
     if(returning)parked={key,worker};
     else await destroy(worker);
     settled=true;
     return {parked:returning};
    };
    closingTask=retire().catch(error=>{discard=true;closingTask=null;throw error;});
    return closingTask;
   }
  };
 }
 return {acquire,dispose(){closing=true;return drain();}};
}
