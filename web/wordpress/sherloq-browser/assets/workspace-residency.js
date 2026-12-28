import {resolveComputeProfile} from './resource-policy.js?v=0.38.0';

// Estimate the benefit of moving a completed result. The application never
// discards a result in exchange for an option to recompute it. The score is a
// scheduling hint, not an admission decision or a measurement of free RAM.
const positive=value=>Number.isFinite(value)&&value>0?value:0;
export function resultPriority(info,{visits=1,age=1,demand=0}={}){
 const movable=Math.max(0,positive(info.bytes)-positive(info.sharedBytes));
 // A funded child may already account for the entire result. Its backing
 // and the enclosing allowance cannot be added twice as a prospective gain.
 const benefit=positive(info.displayBytes)+Math.max(movable,positive(info.creditBytes));
 const heat=1+Math.log2(1+visits)/(1+age);
 const cost=1+Math.log1p(positive(info.restoreMs))/4+Math.log1p(positive(info.computeMs))/12;
 return (benefit+Math.min(benefit,demand))/(heat*cost);
}

function announce(record,reason,stats,diagnose){
 // No names, sources, result values or raw exceptions in this event.
 const detail={tabId:record.id,tool:record.id,reason};
 for(const key of ['releasedBytes','writtenBytes','presentationBytes','planeBytes','moved','busy','unavailable','already','displayBytes','creditBytes','cacheReleasedBytes','pageCacheReleasedBytes'])
  detail[key]=positive(stats?.[key]);
 detail.failures=(stats?.failures?.length??0)+(stats?.cacheFailures?.length??0);
 if(stats?.storageBlocked)detail.storageBlocked=true;
 if(detail.failures){
  const code=stats.failures?.[0]??stats.cacheFailures?.[0];
  detail.code=typeof code==='string'&&/^(?:[A-Z][A-Z_0-9]{0,48}|[A-Za-z]{1,35}Error)$/.test(code)?code:'UNCLASSIFIED';
 }
 // A failed logger must not participate in ownership or admission.
 if(detail.moved||detail.creditBytes||detail.cacheReleasedBytes||detail.pageCacheReleasedBytes||detail.displayBytes||detail.failures||detail.storageBlocked){
  try{diagnose?.({level:detail.failures?'warn':'info',kind:'workspace.residency',...detail});}catch{}
 }
 try{globalThis.dispatchEvent?.(new CustomEvent('sherloq:residency',{detail}));}catch{}
}

export function createWorkspaceResidency({entries,profile,diagnose,emit=(...args)=>announce(...args,diagnose)}){
 const history=new WeakMap();
 let clock=0,flight=null;
 function entry(record){
  if(!history.has(record))history.set(record,{visits:0,stamp:clock,active:false,busy:false});
  return history.get(record);
 }
 // A failed store changes the cost of the next attempt for all tabs on this
 // origin. Retry on later admissions, not once per tab. There is no timer and
 // no excluded result. Closing a document can make room immediately.
 let turn=0,retryAt=0,backoff=0,lastCount=0;
 function eligible(record,creditOnly){
  return record.id!=='original'&&!record.kind&&!record.closed&&!record.loading&&
    (creditOnly||record.element.hidden)&&record.controller&&!record.controller.busy&&!record.controller.importing;
 }
 function candidates(requester,creditOnly){
  const list=[],config=resolveComputeProfile(profile()),mobile=!!config.workingSet;
  const incoming=requester?.controller?.residency?.();
  const demand=positive(incoming?.demandBytes),records=entries();
  let live=demand;
  if(records.length<lastCount)retryAt=turn;
  lastCount=records.length;
  for(const record of records){
   if(record===requester||!eligible(record,creditOnly))continue;
   const information=record.controller.residency?.();
   if(!information?.ready||creditOnly&&!information.creditBytes)continue;
   const {stamp,visits}=entry(record);
   const priority=resultPriority(information,{visits,age:clock-stamp,demand});
   const unique=Math.max(0,positive(information.bytes)-positive(information.sharedBytes));
   live+=positive(information.displayBytes)+Math.max(unique,positive(information.creditBytes));
   list.push({record,controller:record.controller,stamp,priority,information});
  }
  // Leave the desktop path alone while all outputs, presentation frames
  // and a second working set still fit. A financed child must repay its
  // excess even when other estimates are small.
  const excess=Math.max(0,live+demand-config.memoryBudgetBytes);
  const selected=list.filter(item=>item.information.creditBytes>0||excess>0||mobile);
  selected.sort((a,b)=>b.priority-a.priority||a.stamp-b.stamp);
  return {selected,excess,mobile};
 }
 function prepare(requester,reason='calculation'){
  if(flight)return flight.then(()=>prepare(requester,reason));
  if(requester?.closed)return null;
  const creditOnly=reason==='restore'||reason==='export';
  if(reason==='calculation')turn++;
  const {selected,excess,mobile}=candidates(requester,creditOnly);
  if(!selected.length)return null;
  const run=async()=>{
   let remaining=excess;
   for(const {record,controller,stamp,information} of selected){
    if(requester?.closed)break;
    if(!mobile&&!information.creditBytes&&remaining<=0)continue;
    const current=()=>eligible(record,creditOnly)&&record.controller===controller&&entry(record).stamp===stamp;
    if(!current())continue;
    let stats;
    const deferStorage=turn<retryAt;
    if(deferStorage&&!information.creditBytes&&!information.displayBytes)continue;
    try{
     const targetBytes=creditOnly?0:mobile||information.creditBytes?undefined:Math.ceil(remaining);
     stats=await controller.coolResults({current,targetBytes,reason,deferStorage});
     if(!stats)continue;
     remaining-=positive(stats.displayBytes)+Math.max(positive(stats.releasedBytes)+positive(stats.cacheReleasedBytes)+positive(stats.pageCacheReleasedBytes),positive(stats.creditBytes));
    }catch(error){stats={failures:[error?.code||error?.name||'STORAGE_ERROR']};}
    if(!creditOnly&&!deferStorage){
     if(stats.storageBlocked||stats.failures?.some(code=>['STORAGE_QUOTA','STORAGE_UNAVAILABLE','QuotaExceededError','NotAllowedError','SecurityError'].includes(code))){
      backoff=Math.min(16,backoff?backoff*2:2);retryAt=turn+backoff;
     }else if(stats.moved)retryAt=backoff=0;
    }
    emit(record,reason,stats);
   }
  };
  const task=run().finally(()=>{if(flight===task)flight=null;});
  flight=task;
  return task;
 }
 // Browsing old results must not rebuild an unbounded set of canvases.
 // Keep a small number of equivalent viewports on mobile. Here the ceiling
 // is for disposable background frames only, never for a computation.
 function trimAfterReading(activeRecord){
  const config=resolveComputeProfile(profile()),mobile=config.workingSet;
  const views=[];
  let sum=0,largest=0;
  for(const record of entries()){
   if(record===activeRecord||!eligible(record,false)||!record.controller.trimDisplay)continue;
   const info=record.controller.residency?.();
   const bytes=positive(info?.displayBytes);
   if(!info?.ready||!bytes)continue;
   const {visits,stamp}=entry(record);
   const priority=resultPriority({displayBytes:bytes,restoreMs:info.restoreMs},{visits,age:clock-stamp});
   views.push({record,stamp,priority});
   largest=Math.max(largest,bytes);
   sum+=bytes;
  }
  const ceiling=mobile?Math.min(config.memoryBudgetBytes/32,largest*(mobile.narrow?1:2)):config.memoryBudgetBytes/8;
  if(sum<=ceiling)return;
  views.sort((a,b)=>b.priority-a.priority||a.stamp-b.stamp);
  for(const {record,stamp} of views){
   if(sum<=ceiling)break;
   const current=()=>eligible(record,false)&&entry(record).stamp===stamp;
   if(!current())continue;
   try{
    const freed=positive(record.controller.trimDisplay(current));
    if(freed){sum-=freed;emit(record,'hidden-frame',{displayBytes:freed});}
   }catch(error){emit(record,'hidden-frame',{failures:[error?.code||'DISPLAY_ERROR']});}
  }
 }
 let revisitScheduled=false;
 function attention(record,active){
  const h=entry(record),departed=h.active&&!active;
  if(active&&!h.active){h.visits++;h.stamp=++clock;}
  h.active=active;
  const busy=!!record.controller?.calculating,settled=h.busy&&!busy;
  h.busy=busy;
  // Work may finish in a hidden tab after the next job has already started.
  if((departed||settled)&&eligible(record,false)){
   // Attention is notified in document order. Only decide once the other
   // panels have received their new state, including the newly visible one.
   if(settled)revisitScheduled='complete';
   else if(revisitScheduled)return;
   else revisitScheduled='departure';
   queueMicrotask(()=>{
    const why=revisitScheduled;
    if(!why)return;
    revisitScheduled=false;
    const records=entries(),activeRecord=records.find(r=>entry(r).active&&!r.closed);
    if(!activeRecord)return;
    if(why==='departure'&&!records.some(r=>!r.closed&&r.controller?.calculating)){
     if(!flight)trimAfterReading(activeRecord);
     return;
    }
    prepare(activeRecord,why==='complete'?'background-complete':'attention')?.catch(()=>{});
   });
  }
 }
 // A loan is still charged while a hidden model is warm. Another worker
 // may need some of that loan. Discard only idle, independently reloadable
 // graph workers, after confirming the shortfall can be covered. Never wait
 // for a competing sweep; its caller may own an Original source queue.
 let reclaiming=false;
 async function reclaim(requester,bytes){
  if(reclaiming||flight||requester?.closed||!Number.isSafeInteger(bytes)||bytes<=0)return 0;
  const list=[];
  let total=0;
  for(const record of entries()){
   if(record===requester||!eligible(record,false)||!record.controller.trimGraphs)continue;
   const information=record.controller.residency?.();
   const amount=positive(information?.idleGraphBytes);
   if(!amount)continue;
   const {stamp,visits}=entry(record);
   const heat=1+Math.log2(1+visits)/(1+clock-stamp);
   const cost=Math.max(1,positive(information.idleGraphCostMs))*heat/amount;
   list.push({record,controller:record.controller,stamp,cost});
   total+=amount;
  }
  if(total<bytes)return 0;
  reclaiming=true;
  let returned=0;
  try{
   list.sort((a,b)=>a.cost-b.cost||a.stamp-b.stamp);
   for(const {record,controller,stamp} of list){
    if(returned>=bytes||requester?.closed)break;
    const current=()=>!requester?.closed&&eligible(record,false)&&record.controller===controller&&entry(record).stamp===stamp;
    if(!current())continue;
    let stats;
    try{stats=await controller.trimGraphs({current,cacheTargetBytes:bytes-returned});}
    catch(error){stats={failures:[error?.code||'RETIREMENT_FAILED']};}
    if(!stats)continue;
    // The parent needs acknowledged credit, not a local estimate.
    returned+=positive(stats.creditBytes);
    emit(record,'pressure',stats);
   }
   return returned;
  }finally{reclaiming=false;}
 }
 return {attention,prepare,reclaim};
}
