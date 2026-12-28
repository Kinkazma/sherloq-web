import {EngineError} from './unified-engine/src/errors.js';

// Keep the original identity, source proof and retirement contract. The
// accounting ceiling can change only within the same financed mobile epoch.
export function createMobileElaOwner(create,form,options){
 if(form!=='phone'&&form!=='tablet')return create(options);
 let credit,held,peer,pending,repayment,closing=false;
 const source=Object.create(options.source,{getClient:{value:async()=>{
  const client=await options.source.getClient();
  return {async reserveNativeWorkspace(request){
   credit=await client.reserveNativeWorkspace(request);
   held=credit.bytes;
   return credit;
  }};
 }}});
 const owner=create({...options,source}),bind=owner.bind,retire=owner.retire;
 owner.resultAllowance=()=>credit?{held,ceiling:held,sleeping:held<credit.bytes}:null;
 owner.bind=worker=>{bind(worker);peer=worker;};
 owner.retire=async disposeChild=>{
  closing=true;
  await pending?.catch(()=>{});
  return retire(disposeChild);
 };
 const invalid=()=>new EngineError('WORKER_MESSAGE_FAILED','Unconfirmed ELA workspace allowance.');
 const active=worker=>{
  if(closing||peer!==worker)throw new EngineError('CANCELLED','Retired ELA workspace.');
 };
 async function resize(bytes){
  try{
   const ack=await credit.resize(held,bytes);
   if(ack?.id!==credit.id||ack.bytes!==bytes)throw invalid();
   held=bytes;repayment=null;
  }catch(error){
   // The reservation may already have changed in either direction. Only a
   // refused increase leaves the confirmed amount unambiguously unchanged.
   repayment=bytes>held&&error?.code==='MEMORY_LIMIT'?null:bytes;
   throw error;
  }
 }
 const serial=fn=>{
  // Wait for the previous transition without forwarding its failure to an
  // unrelated reader. Each command checks its own owner and reconciles debt.
  const task=pending?pending.then(()=>fn(),()=>fn()):Promise.resolve().then(fn);
  pending=task;
  const finish=()=>{if(task===pending)pending=null;};
  task.then(finish,finish);
  return task;
 };
 owner.dispatch=(worker,action,post)=>{
  if(closing)return Promise.reject(new EngineError('CANCELLED','Retired ELA workspace.'));
  const grant=owner.grant;
  if(!grant||!credit?.resize||!credit.available)return post();
  const fixed=grant.consumerBytes+grant.uiReserveBytes;
  // No extra round trip or async barrier while the funded worker is active.
  if(!pending&&!repayment&&held===credit.bytes&&action!=='cool-results'&&!closing&&peer===worker)
   return post(held-fixed);
  let submitted;
  const ready=serial(async()=>{
   active(worker);
   if(repayment){
    // Repeat the exact request before consulting available space. A grant
    // that was already applied is absent from that available-byte count.
    await resize(repayment);
    active(worker);
   }
   if(action==='cool-results'){
    const report=await post(held-fixed);
    const cap=report?.elaAllowance;
    if(!cap||closing)return report;
    if(cap.id!==grant.id||cap.epoch!==grant.epoch||!Number.isSafeInteger(cap.engineBytes)||
       cap.engineBytes<1||cap.engineBytes>held-fixed)throw invalid();
    const previous=held;
    if(cap.engineBytes+fixed<held)await resize(cap.engineBytes+fixed);
    return {...report,creditBytes:previous-held};
   }
   if(held<credit.bytes&&action!=='park-visible-preview'&&action!=='capabilities'){
    const available=await credit.available();
    if(!Number.isSafeInteger(available)||available<0)throw invalid();
    active(worker);
    const allowed=Math.min(credit.bytes,held+available);
    if(allowed>held)await resize(allowed);
    active(worker);
   }
   // Only the grant transition and posting are serialized here. The worker
   // already orders its own commands and receives cancellation immediately.
   submitted=post(held-fixed);
  });
  return action==='cool-results'?ready:ready.then(()=>submitted);
 };
 return owner;
}
