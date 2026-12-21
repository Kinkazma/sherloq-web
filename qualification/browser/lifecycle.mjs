// SHERLOQ Web 0.35. Take measurements only at boundaries. No frame, Blob,
// handle, model or raw run is kept. No constructor hooks or forced GC.
const domains=['array-buffer','wasm','gpu','gpu-mapped'];
const hostKeys=['heapUsedBytes','heapCapacityBytes','rssBytes','originUsageBytes','originQuotaBytes',
  'arrayBufferBytes','sharedArrayBufferBytes','opfsBytes','cacheStorageBytes','physicalGpuBytes',
  'workers','models','sessions','tensors','gpuBuffers','gpuTextures','gpuDevices','pipelines',
  'bitmaps','canvases','objectURLs','listeners','pendingCallbacks','sharedReaders'];
const numeric=n=>Number.isSafeInteger(n)&&n>=0;
const pick=(obj,names)=>Object.fromEntries(names.filter(k=>numeric(obj?.[k])).map(k=>[k,obj[k]]));
const has=o=>Object.keys(o).length>0;
const count=a=>Array.isArray(a)?a.length:undefined;
const compact=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!=null));
const text=x=>typeof x==='string'?x.slice(0,96):undefined;
const now=()=>globalThis.performance?.now?.()??Date.now();
const read=x=>x?.snapshot?.()??x;

// Scope counters locally. Never forward a source name, URL, token or raw event.
// The first reading and first change bypass the ordinary sampling delay.
export function workReporter(send){
  const streams=new Map(),waits=new Map(),groups=new Map(),series=new Map();
  const v3Owners=new Map();
  let slot=0;
  const scalar=x=>x==null||numeric(x)||typeof x==='string'&&x.length<=256;
  function groupOf(owner,name){
    if(name==null||!scalar(owner)||!scalar(name))return;
    const key=JSON.stringify([owner,name]);
    if(!groups.has(key)&&groups.size<32)groups.set(key,{groupSlot:groups.size+1});
    return groups.get(key);
  }
  // The automatic session keeps one graph per D2PRL group and fragment.
  // Provider task IDs, on the other hand, change with every invocation.
  // Leave arbitrary percentages, tiles and repeating iterations unpaired.
  function graphSeries(e,group,detail){
    const {phase,groupAttempt,attempt,total,completed}=detail;
    if(e.group!=='d2prl'||!group?.running||group.ambiguous||!numeric(groupAttempt)||
       !groupAttempt||groupAttempt!==group.groupAttempt||e.groupAttempt!==groupAttempt||
       attempt!==groupAttempt||!numeric(total)||!total||!numeric(completed))return;
    // Strict fragment IDs include the native job. The other graph is run
    // separately for each zone, even when the node counts are identical.
    const strict=phase==='strict-fragment-unet';
    if(!strict&&(phase!=='unet'||e.stage!=='inference'))return;
    const [i,n,id]=strict?[e.fragmentIndex,e.fragments,e.fragmentId]:[e.zoneIndex,e.totalZones,e.zone];
    if(!numeric(i)||!numeric(n)||i>=n||typeof id!=='string'||!id||!scalar(id)||
       !scalar(e.jobId)||!scalar(e.jobKind))return;
    const key=JSON.stringify([group.groupSlot,phase,e.jobId,e.jobKind,i,n,id,total]);
    if(!series.has(key)&&series.size<32)series.set(key,{slot:series.size+1,high:-1});
    const graph=series.get(key);
    if(graph&&graph.attempt!==attempt){
      graph.attempt=attempt;
      graph.prior=graph.high;
      graph.reached=false;
    }
    return graph;
  }
  return (e,owner,outer)=>{
    if(!e)return;
    // Some tools announce the attempt separately, before interleaved groups.
    // Never transport a raw group/request name, key or state object.
    if(e.phase==='automatic-state'){
      const state=e.state,states=state?.states??state?.groups??{};
      const names=new Set([...Object.keys(state?.attempts??{}).slice(0,32),...Object.keys(states).slice(0,32)]);
      for(const name of names){
        const value=states[name],n=state?.attempts?.[name]??value?.attempt;
        const group=groupOf(owner,name);
        if(!group)continue;
        if(numeric(n)&&n<group.groupAttempt){group.ambiguous=true;continue;}
        group.running=numeric(n)&&(value?.state??value)==='running';
        if(numeric(n))group.groupAttempt=n;
        const ended=['cancelled','done','failed'].includes(value?.state??value);
        for(const [id,pending] of waits)if(pending.groupSlot===group.groupSlot&&
           (numeric(n)&&pending.groupAttempt<n||ended&&pending.groupAttempt===n)){
          waits.delete(id);
          void send({...pending,waitStage:'cleared'});
        }
      }
      return;
    }
    const inner=k=>e[k]??e.detail?.[k],get=k=>inner(k)??outer?.[k];
    const phase=typeof e.phase==='string'&&/^[a-zA-Z0-9._:-]{1,80}$/.test(e.phase)?e.phase:'unknown';
    const waitStage=get('waitStage')??get('stage');
    const wait=phase==='resource-wait'&&['waiting','resumed'].includes(waitStage);
    const detail={phase},completed=inner('completed'),total=inner('total'),fraction=inner('fraction');
    if(wait)detail.waitStage=waitStage;
    else if(numeric(completed)&&(!numeric(total)||completed<=total)){
      detail.completed=completed;
      if(numeric(total))detail.total=total;
    }else if(Number.isFinite(fraction)&&fraction>=0&&fraction<=1)detail.fraction=fraction;
    else if(Number.isFinite(e.panel)&&e.panel>=0&&e.panel<=1)detail.panel=e.panel;
    else if(numeric(e.computed))detail.computed=e.computed;
    else return;
    const name=get('group'),group=groupOf(owner,name);
    if(name!=null&&!group)return;
    const groupAttempt=get('groupAttempt')??group?.groupAttempt,attempt=get('attempt');
    if(group)detail.groupSlot=group.groupSlot;
    if(numeric(groupAttempt))detail.groupAttempt=groupAttempt;
    if(numeric(attempt))detail.attempt=attempt;
    // A successful recovery probe and the first completed unit after it
    // are distinct events. Counters belong to one run, not to the device.
    if(phase.startsWith('trufor-v3-')&&numeric(detail.completed)&&numeric(detail.total)&&
       detail.attempt>0&&numeric(e.rowsDone)&&numeric(e.restoredUnits)&&scalar(owner)){
      const key=JSON.stringify([owner,detail.groupSlot,detail.groupAttempt]);
      if(!v3Owners.has(key)&&v3Owners.size<32)v3Owners.set(key,v3Owners.size+1);
      if(v3Owners.has(key)){
        detail.v3Slot=v3Owners.get(key);
        detail.v3Step=phase.startsWith('trufor-v3-recover-')?'recover':
          phase.startsWith('trufor-v3-resumed-')?'resumed':'work';
        detail.rowsDone=e.rowsDone;
        detail.restoredUnits=e.restoredUnits;
      }
    }
    const graph=graphSeries(e,group,detail);
    if(graph)detail.seriesSlot=graph.slot;
    const scope=[owner,e.phase,detail.groupSlot,groupAttempt,attempt,detail.seriesSlot,get('operation'),
      ...(wait?[get('resource'),get('waitId'),get('requestId')]:
        [get('stage'),get('method'),get('model'),get('pairIndex'),get('comparisonIndex'),get('fragmentIndex'),e.index])];
    if(!scope.every(scalar))return;
    const id=JSON.stringify(scope);
    if(wait){
      // waiting and resumed are opposite edges of one wait, never two slots.
      if(waitStage==='waiting'){
        if(waits.has(id)||waits.size>=32)return;
        detail.slot=++slot;
        waits.set(id,detail);
      }else{
        if(!waits.has(id))return;
        detail.slot=waits.get(id).slot;
        waits.delete(id);
      }
      void send(detail);
      return;
    }
    const time=now();
    let stream=streams.get(id);
    if(!stream){
      if(streams.size>=32){
        const oldest=streams.keys().next().value;
        if(time<streams.get(oldest).next&&detail.v3Step!=='recover'&&detail.v3Step!=='resumed')return;
        streams.delete(oldest);
      }
      stream={slot:++slot,first:detail};
    }else{
      const changed=stream.first&&Object.keys(detail).some(k=>detail[k]!==stream.first[k]);
      if(changed)stream.first=null;
      else if(time<stream.next){
        // Keep the first return to the last reported count, the first count
        // above it and the terminal point even in a short sampling interval.
        if(!graph||!(completed===total&&!stream.ended||
          graph.prior>=0&&graph.high===graph.prior&&
          (completed>graph.prior||completed===graph.prior&&!graph.reached)))return;
      }
      streams.delete(id);
    }
    stream.next=time+1000;
    if(graph){
      graph.high=Math.max(graph.high,completed);
      if(completed>=graph.prior)graph.reached=true;
      if(completed===total)stream.ended=true;
    }
    streams.set(id,stream);
    void send({...detail,slot:stream.slot});
  };
}

// A dependency event must refer to a live, identified request. The local key
// stays here. An HTTP error or a retry button alone never implies a wait.
export function followDependencies(send,runtime=globalThis[Symbol.for('sherloq.runtime.context')]){
  const pending=new Map(),uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  return runtime?.subscribe?.(e=>{
    const before=pending.size,owner=e?.dependencyWaitOwner;
    if(e?.kind==='dependency.owner-retired'&&e.diagnosticRetirementOnly===true&&
       e.retirement==='worker-terminate-returned'&&e.resourceAcknowledged===false&&uuid.test(e.familyId)){
      for(const [id,family] of pending)if(family===e.familyId)pending.delete(id);
    }else{
      if(owner?.schema!=='sherloq.dependency-wait-owner/1'||!uuid.test(owner.context)||
         owner.context!==e.context||!numeric(owner.requestId)||!owner.requestId||
         owner.familyId!==null&&!uuid.test(owner.familyId)||typeof e.key!=='string'||e.key.length>4096)return;
      const id=JSON.stringify([owner.familyId,owner.context,owner.requestId,e.key]);
      if(e.kind==='dependency.wait'&&pending.size<32)pending.set(id,owner.familyId);
      else if(['dependency.resumed','dependency.cancelled','dependency.ready'].includes(e.kind))pending.delete(id);
    }
    const closed=e.kind==='dependency.resumed'?'dependency-resumed':'dependency-cleared';
    if(pending.size!==before)void send({phase:pending.size?'dependency-wait':closed,pending:pending.size});
  });
}
const policyKeys=['budgetBytes','policyAvailableBytes','retainedBytes','cacheBytes','activeReservationBytes',
  'peakAccountedBytes','activeRecoveries','allocationRequestedBytes',
  'allocationTargetedReleasedBytes','allocationOtherAccountedBytes'];
const resourceKeys=['reservedBytes','materializedBytes','pinnedBytes','reclaimableBytes','backings'];

// The storage estimate covers the entire origin, unlike the batch store.
// A delayed estimate cannot stall cleanup indefinitely.
async function browserSample(){
  const m=globalThis.performance?.memory;
  const host={heapUsedBytes:m?.usedJSHeapSize,heapCapacityBytes:m?.totalJSHeapSize};
  let timer;
  try{
    const store=globalThis.navigator?.storage;
    if(store?.estimate){
      const size=await Promise.race([store.estimate(),new Promise(resolve=>{timer=setTimeout(resolve,300);})]);
      host.originUsageBytes=size?.usage;
      host.originQuotaBytes=size?.quota;
    }
  }catch{/* An opaque origin or sandbox can deny storage statistics. */}
  finally{clearTimeout(timer);}
  return host;
}

function ownership(registry) {
  if(!registry?.domains)return;
  const result={},names=new Set();
  for(const key of domains){
    const row=registry.domains[key];
    if(!row)continue;
    const owners=row.owners?Object.keys(row.owners):null;
    owners?.forEach(name=>names.add(name));
    result[key]=compact({...pick(row,resourceKeys),owners:owners?.length,
      ownerLabels:owners?.length?owners.slice(0,8).map(text):undefined});
  }
  const r=registry.lastAllocationReclaim;
  // completed refers to the reclaim procedure itself, not the next allocation.
  const recovery=r?compact({requestedDomain:text(r.kind),...pick(r,['requestedBytes','targetedReleasedBytes',
    'otherAccountedBytes','ownersVisited']),completed:typeof r.completed==='boolean'?r.completed:undefined,
    retiredDomains:[...new Set((r.owners??[]).filter(o=>o?.retiredBytes>0).map(o=>text(o.kind)).filter(Boolean))],
    retrySucceeded:typeof r.retrySucceeded==='boolean'?r.retrySucceeded:undefined}):undefined;
  const known=domains.every(key=>registry.domains[key]?.owners);
  return compact({domains:result,distinctOwnerLabels:known?names.size:undefined,
    operations:count(registry.operations),waitingOwners:count(registry.waitingOwners),recovery});
}

function measure({budget,resources,scheduler},flag) {
  const b=read(budget), policy=pick(b,policyKeys);
  // cache.js Budget.total is policy accounting only, not RSS or backing.
  if(['retainedBytes','cacheBytes','activeReservationBytes'].every(k=>numeric(policy[k]))){
    policy.accountedBytes=policy.retainedBytes+policy.cacheBytes+policy.activeReservationBytes;
    if(policy.accountedBytes>policy.budgetBytes)flag('over-policy-budget');
  }
  const registry=ownership(read(resources)??budget?.resourceSnapshot?.()??b?.resources);
  for(const [key,d] of Object.entries(registry?.domains??{})){
    if(d.materializedBytes>d.reservedBytes||d.pinnedBytes>d.materializedBytes||
       d.reclaimableBytes>d.materializedBytes)flag('inconsistent-backing:'+key);
  }
  const s=read(scheduler);
  const slots=s?{...pick(s,['running','queued']),
    active:pick(s.active,['cpu','gpu']),capacity:pick(s.capacity,['cpu','gpu']),
    waiting:pick(s.waiting,['cpu','gpu','memory']),phaseDomains:pick(s.phaseDomains,domains)}:undefined;
  for(const key of ['cpu','gpu']){
    const lease=key+'LeaseMs';
    if(Number.isFinite(s?.[lease])&&s[lease]>=0)slots[lease]=s[lease];
    if(slots?.active[key]>slots?.capacity[key])flag('over-capacity:'+key);
  }
  return compact({policy:has(policy)?policy:undefined,registry,scheduler:slots});
}

function modelState(runner,model) {
  const store=model?.artifacts?.snapshot?.();
  const running=runner?.running;
  return compact({running:typeof running==='boolean'?running:undefined,
    images:count(model?.images),studies:count(model?.studies),
    artifacts:store?{backend:text(store.backend),...pick(store,['files','bytes','retainedResultBlobBytes'])}:undefined});
}

export function createLifecycle({sample=browserSample,budget,scheduler,resources}={}){
  const phases={}, runs=[], cleanupSteps=[], issues=new Set(), failures=[];
  let cleaning;
  const mark=(where,name)=>issues.add(where+':'+name);
  async function snapshot(phase,context={}){
    const point={host:{}};
    phases[phase]=point;
    try{point.host=pick(await sample(phase),hostKeys);}catch{mark(phase,'sample-unavailable');}
    try{Object.assign(point,measure({budget,scheduler,resources,...context},x=>mark(phase,x)));}
    catch{mark(phase,'accounting-unavailable');}
    try{point.batch=modelState(context.runner,context.model);}catch{mark(phase,'batch-unavailable');}
    return point;
  }
  function observe(run){
    const m=run?.metrics??{}, row=compact({operation:text(run?.operation),status:text(run?.status),
      code:text(run?.error?.code),storage:text(m.storage),...pick(m,['workers','workerJobs','gpuJobs',
        'temporaryStorageBytes','wasmHeapBytes','gpuBytes','cacheEntries','evictions','copiedOutputBytes']),
      sessionReused:typeof m.execution?.sessionReused==='boolean'?m.execution.sessionReused:undefined,
      sessionRuns:pick(m.execution,['sessionRuns']).sessionRuns});
    try{
      Object.assign(row,measure({budget:m.memory,resources:m.resources??m.resourceSnapshot,
        scheduler:m.scheduler},x=>mark('run'+runs.length,x)));
    }catch{mark('run'+runs.length,'accounting-unavailable');}
    runs.push(row);
    return row;
  }

  async function release(runner,model,context){
    let cause;
    async function step(action,owner,method){
      const start=now();
      if(!owner)return;
      if(typeof owner[method]!=='function'){mark(action,'unavailable');return;}
      try{
        const ack=await owner[method]();
        if(ack===false||ack===0)throw Object.assign(Error('Retirement refused'),{code:'RETIREMENT_NACK'});
        cleanupSteps.push({action,ok:true,ms:now()-start});
      }catch(error){
        cause??=error??Error('Cleanup failed');
        cleanupSteps.push({action,ok:false,ms:now()-start});
        failures.push({action,code:text(error?.code)??text(error?.name)??'CLEANUP_ERROR'});
        mark(action,'failed');
      }
    }
    const inputs={...context,runner,model};
    if(!phases.after)await snapshot('after',inputs);
    // batch-runner.js waits for the execution and owner retirement ACKs.
    await step('unload',runner,'clear');
    await snapshot('unloaded',inputs);
    await step('clear',model,'clear');
    // Single-use test model only. OPFS clear empties the index, while dispose
    // also removes this batch directory and releases its Web Lock. IDB has
    // the same lifecycle for its temporary database. No weight file deletion.
    await step('dispose',model?.artifacts,'dispose');
    const end=await snapshot('cleaned',inputs), prior=phases.before;
    if(end.batch?.running)mark('cleaned','runner-active');
    if(end.batch?.images||end.batch?.studies)mark('cleaned','retained-inputs');
    if(end.batch?.artifacts?.files||end.batch?.artifacts?.bytes||
        end.batch?.artifacts?.retainedResultBlobBytes)mark('cleaned','retained-artifacts');
    for(const [section,key] of [['policy','activeReservationBytes'],['policy','activeRecoveries'],
      ['scheduler','running'],['scheduler','queued'],['registry','operations'],['registry','waitingOwners']]){
      if(end[section]?.[key]>prior?.[section]?.[key])mark('cleaned','residual-'+key);
    }
    for(const key of domains)if(end.registry?.domains[key]?.pinnedBytes>prior?.registry?.domains[key]?.pinnedBytes)
      mark('cleaned','pins:'+key);
    if(failures.length)throw cause;
  }
  function cleanup(runner,model,context={}){
    return cleaning??=release(runner,model,context);
  }
  function report(){
    const end=phases.cleaned, unknown=hostKeys.filter(k=>!numeric(end?.host[k]));
    if(!end?.policy)unknown.push('postCleanupPolicy');
    if(!end?.scheduler)unknown.push('postCleanupScheduler');
    if(!numeric(end?.registry?.distinctOwnerLabels))unknown.push('postCleanupOwnership');
    if(!numeric(end?.batch?.artifacts?.files))unknown.push('temporaryStore');
    for(const action of ['unload','clear','dispose'])if(!cleanupSteps.some(s=>s.action===action))unknown.push(action);
    if([...runs,...Object.values(phases)].some(v=>v.registry?.recovery?.retrySucceeded===undefined&&v.registry?.recovery))
      unknown.push('allocationRetrySucceeded');
    return {phases:{...phases},runs:[...runs],cleanup:[...cleanupSteps],failures:[...failures],
      anomalies:[...issues],unknown};
  }
  return {snapshot,observe,cleanup,report};
}

// Least squares per original iteration, even with holes. Group by comparable
// scenario and device before calling. Positive drift warrants investigation,
// never a leak verdict. A growing heap alone is not an ownership signal.
export function endurance(reports,{warmup=2}={}){
  if(!Array.isArray(reports)||!Number.isSafeInteger(warmup)||warmup<0)throw RangeError('Endurance inputs');
  const series={},watch=[];
  const samples=reports.slice(warmup).map(r=>r?.phases?.cleaned);
  function trend(name,get,owned=false){
    let n=0,x=0,y=0,xx=0,xy=0,first,last,increases=0,decreases=0;
    for(let i=0;i<samples.length;i++){
      const v=get(samples[i]);
      if(!numeric(v))continue;
      if(v>last)increases++;
      if(v<last)decreases++;
      first??=v;last=v;n++;x+=i;y+=v;xx+=i*i;xy+=i*v;
    }
    const slope=n>=2?(n*xy-x*y)/(n*xx-x*x):null;
    series[name]={n,slope,delta:n?last-first:null};
    if(owned&&increases>=2&&!decreases&&slope>0)watch.push(name);
  }
  for(const key of hostKeys)
    trend(key,s=>s?.host?.[key],!key.endsWith('Bytes'));
  for(const key of ['accountedBytes','activeReservationBytes','retainedBytes','cacheBytes'])
    trend(key,s=>s?.policy?.[key],key==='activeReservationBytes');
  trend('artifactBytes',s=>s?.batch?.artifacts?.bytes,true);
  trend('distinctOwnerLabels',s=>s?.registry?.distinctOwnerLabels,true);
  for(const key of domains)for(const field of ['materializedBytes','pinnedBytes','backings'])
    trend(key+'.'+field,s=>s?.registry?.domains?.[key]?.[field],true);
  return {iterations:reports.length,warmup,series,watch};
}
