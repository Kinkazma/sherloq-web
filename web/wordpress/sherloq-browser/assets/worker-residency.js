import {EngineError} from './unified-engine/src/errors.js';

// A mismatched reply is not proof of worker death. Tag only local validation
// failures, not a broken transport or a failed inference from the child.
const unconfirmed=new WeakSet();
export const retryableCreditError=error=>unconfirmed.has(error);
export function creditAckError(message){
 const error=new EngineError('WORKER_MESSAGE_FAILED',message,{details:{stage:'credit-ack'}});
 unconfirmed.add(error);
 return error;
}

// The parent's reservation and the child's ceiling are two different things.
// Maintain child ceiling <= reservation in both directions. Serialising these
// transitions also covers direct calls from a composite surface or an export.
export function createWorkerResidency(owner,credit){
 if(!owner.coolResults||!owner.setIdleLimit||!credit.resize)return {};
 let pending=null,held=credit.bytes,ceiling=credit.bytes,sleeping=false;
 let maximum=credit.bytes,fullRequired=false,repayment=0,needsCredit=false;
 let idleGraphs=null;
 const serial=fn=>{
  const task=pending?pending.then(fn,()=>fn()):Promise.resolve().then(fn);
  pending=task;
  const finish=()=>{if(task===pending)pending=null;};
  task.then(finish,finish);
  return task;
 };
 async function limit(bytes,resume){
  // A lost child reply might have changed the ceiling. Force the next
  // reader to reconcile it while the old grant still covers the child.
  needsCredit=true;
  const receipt=await owner.setIdleLimit(bytes,{resume});
  if(receipt?.memory?.budgetBytes!==bytes||resume&&receipt.idle)
   throw creditAckError('Unconfirmed child memory allowance.');
  ceiling=bytes;sleeping=receipt.idle;needsCredit=false;
 }
 async function resize(bytes){
  if(bytes===held)return;
  try{
   const ack=await credit.resize(held,bytes);
   if(ack?.bytes!==bytes||ack?.id!==credit.id)
    throw creditAckError('Unconfirmed parent memory loan.');
   held=bytes;repayment=0;
  }catch(error){
   // A parent may have already applied the resize even if its answer was
   // lost. Repeat that exact request before using its available-byte count.
   repayment=bytes>held&&error?.code==='MEMORY_LIMIT'?0:bytes;
   needsCredit=true;
   throw error;
  }
 }
 async function repay(){
  if(!repayment)return;
  await resize(repayment);repayment=0;
 }
 const resumeResults=(analysis=false)=>{
  const needsFull=()=>analysis&&held<maximum;
  if(!pending&&!repayment&&!sleeping&&!needsCredit&&!needsFull())return;
  return serial(async()=>{
   await repay();
   if(!sleeping&&!needsCredit&&!needsFull())return;
   let available=await credit.available();
   // Only a new computation with a firm deficit warrants retiring graphs
   // belonging to other idle tools. A light read keeps their sessions warm.
   const required=fullRequired?maximum:Math.min(maximum,credit.projectionBytes??0);
   if(analysis&&Number.isSafeInteger(available)&&available>=0&&required>held+available&&
      await credit.reclaimIdleGraphs?.(required-held-available)>0)available=await credit.available();
   if(!Number.isSafeInteger(available)||available<0)
    throw creditAckError('Unknown parent availability.');
   const bytes=Math.max(held,Math.min(maximum,held+available));
   if(analysis&&fullRequired&&bytes<maximum)
    throw new EngineError('MEMORY_LIMIT','The runtime needs its original allowance to analyze a new source.',
       {details:{stage:'resume-grant',requiredBytes:maximum,obtainableBytes:bytes}});
   // A concurrent allocation can win this admission. Preserve the old loan
   // and report the failure without closing the channel or losing the result.
   await resize(bytes);
   await limit(Math.min(maximum,bytes),true);needsCredit=false;idleGraphs=null;
  });
 };
 const methods={
  resumeResults,
  needsFullAdmission:()=>fullRequired&&held<maximum,
  resultAllowance:()=>({held,ceiling,sleeping,...(sleeping&&!pending&&!needsCredit?idleGraphs:null)}),
  trimGraphs({current,cacheTargetBytes}){
   if(pending||!sleeping||!idleGraphs||repayment||needsCredit||!current())return;
   return methods.coolResults({current,targetBytes:0,cacheTargetBytes});
  },
  waitForResidency:()=>pending?.catch(()=>{}),
  coolResults(options={}){
   return serial(async()=>{
    await repay();
    if(options.cacheTargetBytes&&options.current?.()===false)return;
    const report=await owner.coolResults(options);
    if(!report?.cooled||options.current?.()===false)return report;
    const {budgetBytes,policyAvailableBytes}=report.memory??{};
    if(!Number.isSafeInteger(budgetBytes)||!Number.isSafeInteger(policyAvailableBytes)||
       policyAvailableBytes<0||budgetBytes>held||policyAvailableBytes>budgetBytes)return report;
    const cap=report.hardLimitBytes??credit.bytes,floor=report.minimumGrantBytes??1;
    if(!Number.isSafeInteger(cap)||cap<budgetBytes||cap<=0||
       !Number.isSafeInteger(floor)||floor<0||floor>Math.min(cap,maximum))return report;
    maximum=Math.min(maximum,cap);
    fullRequired=!!report.requiresFullGrant;
    const {idleGraphBytes,idleGraphCostMs}=report;
    idleGraphs=!fullRequired&&Number.isSafeInteger(idleGraphBytes)&&idleGraphBytes>0&&idleGraphBytes<=held&&
     Number.isFinite(idleGraphCostMs)&&idleGraphCostMs>=0?{idleGraphBytes,idleGraphCostMs}:null;
    const next=Math.max(1,floor,budgetBytes-policyAvailableBytes);
    if(next>=held)return report;
    const previous=held;
    await limit(next,false);
    // If repayment fails, keep the smaller child. The old loan still covers
    // it and remains reachable for resumption, a later retry or disposal.
    repayment=next;await repay();
    return {...report,creditBytes:previous-held};
   });
  }
 };
 // Do not touch the hot desktop path. On a financed worker only the first
 // consumer after paging needs another round trip.
 for(const name of ['analyze','analyzeBlob','analyzeNativeSource','readArray','metadata','render','readDisplay',
                    'renderWindow','beginExport','readExport','exportTo','reserveExternalMemory','reserveExport']){
  if(typeof owner[name]!=='function')continue;
  methods[name]=(...args)=>{
   // The archive pins its grant between beginExport and releaseExport.
   // Flag an underfunded read, but fund only the *next* opening.
   const ready=name==='readExport'?null:resumeResults(name.startsWith('analyze'));
   const invoke=()=>{
    if(held>=maximum)return owner[name](...args);
    const rejected=error=>{
     // A light read may have fit before a larger export. Re-evaluate the
     // next admission after a refusal, without replaying the failed operation.
     if(error?.code==='MEMORY_LIMIT')needsCredit=true;
     throw error;
    };
    try{
     const result=owner[name](...args);
     return typeof result?.then==='function'?Promise.resolve(result).catch(rejected):result;
    }catch(error){return rejected(error);}
   };
   return ready?ready.then(invoke):invoke();
  };
 }
 return methods;
}
