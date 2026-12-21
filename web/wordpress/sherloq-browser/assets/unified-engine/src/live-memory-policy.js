import "../../runtime-context.js?v=0.33.3";
import {COMPUTE_PROFILES,planTabletWork} from './profiles.js';

const MiB=1024**2;
// Host free memory excludes our materialized backing, but reservations are not
// resident bytes. Adding the latter would create fictitious room on every poll.
export class LiveMemoryPolicy {
 constructor(budget,{profile='aggressive',ceiling=Infinity,now=Date.now}={}){this.budget=budget;this.fraction=COMPUTE_PROFILES[profile].ramFraction;this.ceiling=ceiling;this.now=now;this.last=null;this.growth=null;this.revision=0;}
 update(hints){
  const {systemMemoryAvailableBytes:available,systemMemoryCapacityBytes:capacity,systemMemoryObservedAt:at}=hints??{},age=this.now()-at;
  if(!Number.isSafeInteger(available)||!Number.isSafeInteger(capacity)||capacity<=0||available<0||available>capacity||!Number.isFinite(age)||age<0||age>5000||at<=(this.last?.observedAt??-Infinity))return {accepted:false,reason:'invalid-stale-or-repeated-observation',...this.snapshot()};
  let owned=0;for(const backing of this.budget.resources.backings)if(backing.kind==='array-buffer'||backing.kind==='wasm')owned+=backing.materializedBytes;
  if(this.budget.tabletMemory)return this.budget.tabletMemory.host(at,available,capacity,owned);
  const target=Math.min(this.ceiling,Math.max(32*MiB,Math.floor(Math.min(capacity*this.fraction,owned+available*this.fraction)/MiB)*MiB));
  const previous=this.budget.limit,deadband=Math.max(32*MiB,previous*.03);
  let reason='within-hysteresis',next=previous;
  if(target<previous-deadband){next=target;this.growth=null;reason='host-headroom-decreased';}
  else if(target>previous+deadband){
   // Two distinct observations confirm a rise; shrink promptly, regrow without
   // chasing one noisy sample. No task, GC or capacity experiment is executed.
   if(this.growth!==null){next=Math.min(target,this.growth);this.growth=null;reason='host-headroom-increased';}else{this.growth=target;reason='awaiting-growth-confirmation';}
  }else this.growth=null;
  this.last={observedAt:at,availableBytes:available,capacityBytes:capacity,materializedCpuBackingBytes:owned,targetBytes:target,reason};
  if(next!==previous){this.budget.setLimit(next);this.revision++;}
  return {accepted:true,...this.snapshot()};
 }
 snapshot(){return {revision:this.revision,budgetBytes:this.budget.limit,observation:this.last&&{...this.last},policy:'future-admissions-only; materialized CPU backing plus host headroom; no allocation guarantee'};}
}

// One real budget. Host observations guide the next admission, not a second
// pot of available bytes. A step is relative to the current budget.
function tabletSteps(live,profile,state){
 const {budget,fraction,ceiling}=live;
 const step=b=>b>=8*MiB?Math.floor(b/(8*MiB))*MiB:Math.max(1,Math.floor(b/8));
 const down=b=>Math.max(Math.min(32*MiB,b),b-step(b));
 const history=[];
 const rejected=new WeakSet();
 let evidence=null,entry=null,failed=null,episodes=new WeakSet();
 function resize(bytes,reason){
  const page=budget.pageAllowance,before=page?.learned??budget.limit;
  state.reason=reason;
  if(bytes===before)return;
  if(bytes>before)entry=before;
  else{
   while(history.length&&history.at(-1)>bytes)history.pop();
   entry=null;
  }
  state.lastUsefulBytes=history.at(-1)??null;
  if(page){page.learned=bytes;page.apply();}
  else{budget.setLimit(bytes);profile.memoryBudgetBytes=bytes;}
  if(!live.last&&state.initialUnknown)
   profile.memoryBudgetSource=bytes===state.initialBytes?'unknown-memory-fallback':'useful-work-session';
  live.revision++;
  if(profile.liveMemory)profile.liveMemory=live.snapshot();
 }
 function useful(bytes){
  // A small success at a larger allowance does not prove the increase.
  if(bytes<=0||entry!==null&&bytes<=entry)return;
  const current=budget.limit;
  if(history.at(-1)!==current){
   history.push(current);
   if(history.length>2)history.shift();
  }
  state.lastUsefulBytes=current;
  if(failed&&current<=failed){
   if(failed-current<2)failed=null;
   if(state.waitingForWork){state.waitingForWork=false;episodes=new WeakSet();}
   else if(entry!==null)failed=null;
  }
  entry=null;
 }
 function next(target){
  const b=budget.pageAllowance?.learned??budget.limit;
  if(state.waitingForWork||failed!==null&&entry!==null)return b;
  // Following a refusal, first try half the remaining gap. To reopen the
  // failed level we require proof of actual work inside that gap.
  const safe=failed===null?Infinity:b+Math.floor((failed-b)/2);
  return Math.min(target,Math.max(32*MiB,b+step(b)),safe,
    Math.max(b,budget.pageAllowance?.ceiling??Infinity));
 }
 function refusal(error,episode){
  if(!['MEMORY_ALLOCATION','GPU_OUT_OF_MEMORY'].includes(error?.code)||
     ['worker','fixed'].includes(error.details?.admissionScope)||
     error.details?.nativeHeapExhausted||rejected.has(error))return false;
  // Even the last failed retry can bubble through a second recovery loop.
  rejected.add(error);
  if(episode&&episodes.has(episode))return false;
  if(episode)episodes.add(episode);
  state.nativeRefusals++;
  state.waitingForWork=true;
  failed=budget.limit;
  evidence=null;
  const previous=history.findLast(bytes=>bytes<failed);
  const fallback=Math.max(down(failed),previous??0);
  return {limit:fallback,reason:previous===fallback?'last-useful-level':'allocator-refusal'};
 }
 function observe(at,available,capacity,materialized){
  const current=budget.pageAllowance?.learned??budget.limit;
  // The host excludes resident CPU backing from "available". Give back only
  // the deduplicated charged portion. Budget.total() already debits reservations.
  const owned=Math.min(materialized,budget.total());
  const rounded=x=>Math.max(1,x>=MiB?Math.floor(x/MiB)*MiB:Math.floor(x));
  const hard=Math.min(ceiling,rounded(capacity*fraction));
  const target=Math.min(hard,rounded(owned+available*fraction));
  const physical=Math.min(hard,owned+available);
  const previous=evidence;
  const direction=Math.sign(target-current);
  let bytes=current,reason='within-hysteresis';
  const paired=previous?.direction===direction;
  const same=target===previous?.target;
  evidence={target,direction,physical};
  if(!available||hard<current){
   bytes=Math.min(current,!available?target:hard);
   reason=!available?'host-exhausted':'capacity-limit';
   evidence=null;
  }else if(direction&&(!paired||(!same&&Math.abs(target-current)<=Math.max(32*MiB,current*.03)))){
   reason=direction>0?'awaiting-growth-confirmation':'awaiting-decrease-confirmation';
  }else if(direction>0){
   bytes=next(Math.min(target,previous.target));
   reason=bytes>current?'host-step-up':'awaiting-useful-work';
  }else if(direction<0){
   // A mild signal is smoothed. Two observations that cannot physically
   // cover even the next lower rung take priority over the step size.
   const rung=Math.max(down(current),target,previous.target);
   const pressure=rung>Math.max(physical,previous.physical);
   bytes=pressure?target:rung;
   reason=pressure?'confirmed-host-pressure':'host-step-down';
  }
  if(!reason.startsWith('awaiting-'))state.confirmedHost=true;
  live.last={observedAt:at,availableBytes:available,capacityBytes:capacity,
   materializedCpuBackingBytes:owned,targetBytes:target,reason};
  resize(bytes,reason);
  return {accepted:true,...live.snapshot()};
 }
 return {observe,useful,next,resize,refusal};
}

// One ledger per engine. The initial unknown-RAM allowance is provisional.
// Only the session's own committed work can earn a larger retry.
export function trackTabletMemory(live,profile,execution,auto=true){
 const {budget,fraction,ceiling}=live;
 const unknown=profile.workingSet.uncertain;
 const state=profile.workingSet.memory={initialBytes:budget.limit,provenBytes:0,
  attempts:0,accepted:0,rollbacks:0,nativeRefusals:0,initialUnknown:unknown,
  lastUsefulBytes:null,waitingForWork:false,confirmedHost:false};
 const steps=tabletSteps(live,profile,state);
 if(profile.memoryBudgetSource==='system-available-snapshot'){
  const h=profile.hints;
  steps.observe(h.systemMemoryObservedAt,h.systemMemoryAvailableBytes,h.systemMemoryCapacityBytes,0);
  state.confirmedHost=true;
 }
 const heap=profile.hints.heapLimitBytes;
 // A heap hint is only useful while a host/RAM announcement is unavailable.
 const bound=Number.isFinite(heap)&&heap>0?
  Math.min(ceiling,Math.floor(heap*COMPUTE_PROFILES[profile.id].heapFraction)):ceiling;
 let spent=0,pending=null;
 const eligible=()=>unknown&&!live.last&&!state.waitingForWork&&
    budget.limit<Math.min(bound,budget.pageAllowance?.ceiling??Infinity);
 function finish(ok){
  if(!pending)return;
  const {before,target,proof,consumed,peak,unsubscribe}=pending;
  unsubscribe();
  pending=null;
  if(ok&&budget.limit===target&&(consumed||budget.total()>before||(peak<target&&budget.peak>=target))){
   spent=proof;state.accepted++;steps.useful(target);
  }else{
   state.rollbacks++;
   if(budget.limit===target)steps.resize(before,'trial-rollback');
  }
 }
 budget.tabletMemory={
  plan(){return planTabletWork(profile,live,execution,!auto);},
  // The registry has deduplicated the underlying identities. Exclude cache
  // entries, unmapped reservations and mapped views of GPU allocations.
  commit(){
   if(pending||budget.total()>budget.limit)return;
   const accounted=budget.active+budget.retained;
   if(accounted<=0||!state.waitingForWork&&accounted<=state.provenBytes&&state.lastUsefulBytes===budget.limit)return;
   let bytes=0;
   for(const b of budget.resources.backings){
    if(b.kind==='gpu-mapped'||(b.reclaimable&&!b.pins))continue;
    bytes+=b.materializedBytes;
    if(bytes>=accounted)break;
   }
   const proven=Math.min(accounted,bytes);
   state.provenBytes=Math.max(state.provenBytes,proven);
   steps.useful(proven);
  },
  host(...args){
   finish(false);
   return steps.observe(...args);
  },
  refusal(error,episode){
   const failed=steps.refusal(error,episode);
   if(!failed)return;
   if(pending)finish(false);
   else steps.resize(failed.limit,failed.reason);
  },
  review(ticket,error,needed){
   const d=error.details,proof=state.provenBytes,before=budget.limit;
   if(!eligible()||pending||proof<=spent||!budget.resources.has(ticket)||
      budget.resources.pressures.size!==1||d?.budgetBytes!==before||d.admissionScope==='worker'||
      !Number.isSafeInteger(d.shortfallBytes)||d.shortfallBytes<=0||
      !Number.isSafeInteger(d.requestedBytes)||d.requestedBytes<=0||
      !Number.isSafeInteger(needed)||needed<d.requestedBytes)return;
   // The retry must reacquire its rolled-back prefix, but never charge
   // the old deficit again after reclaim has made some room.
   const target=budget.total()+needed;
   if(!Number.isSafeInteger(target)||target<=before||target>steps.next(bound)||
      target-before>Math.floor(proof-proof*fraction))return;
   // A retry can choose a smaller plan or find a cached result. A successful
   // return alone is no evidence that the extra credits were used.
   const trial=pending={before,target,proof,peak:budget.peak,consumed:false};
   trial.unsubscribe=budget.subscribe(()=>{if(budget.total()>before)trial.consumed=true;});
   state.attempts++;
   steps.resize(target,'useful-retry');
   return ok=>{if(pending===trial)finish(ok);};
  }
 };
 budget.tabletMemory.plan();
}
