// Bind to the application's public diagnostic channel, never to its fetch,
// retry or cancellation paths. This function is serialized into the page.
export function observeWorkspace(){
  if(globalThis!==top)return;
  const hook=Symbol.for('sherloq.lab.observe'),read=Symbol.for('sherloq.lab.read');
  if(globalThis[hook])return;
  const waiting=new Map(),uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
  let attached=false,changed=false,unsubscribe,retired=false,slot=0;
  const slots=new WeakMap();
  const counts={events:0,errors:0,warnings:0,uncaught:0,rejections:0,failures:0,waits:0,retries:0,
    resumed:0,cancelled:0,inactive:0,retired:0,unbound:0,omitted:0};
  function event(e){
    if(retired||!e||typeof e!=='object')return;
    counts.events++;
    if(e.level==='error')counts.errors++;
    if(e.level==='warning')counts.warnings++;
    switch(e.kind){
      case 'uncaught':counts.uncaught++;return;
      case 'unhandledrejection':counts.rejections++;return;
      case 'dependency.failed':counts.failures++;return;
      case 'dependency.retry':counts.retries++;return;
      case 'dependency.wait-inactive-owner':counts.inactive++;return;
      case 'dependency.owner-retired':
        if(uuid.test(e.familyId)&&e.retirement==='worker-terminate-returned'&&
           e.diagnosticRetirementOnly===true&&e.resourceAcknowledged===false){
          for(const [k,v] of waiting)if(v.family===e.familyId){waiting.delete(k);counts.retired++;}
        }
        return;
      case 'dependency.wait':case 'dependency.resumed':case 'dependency.ready':case 'dependency.cancelled':break;
      default:return;
    }
    const o=e.dependencyWaitOwner;
    if(o?.schema!=='sherloq.dependency-wait-owner/1'||!uuid.test(o.context)||o.context!==e.context||
       !Number.isSafeInteger(o.requestId)||o.requestId<=0||o.familyId!==null&&!uuid.test(o.familyId)||
       typeof e.key!=='string'||e.key.length>4096){counts.unbound++;return;}
    const name=JSON.stringify([o.familyId,o.context,o.requestId,e.key]);
    if(e.kind==='dependency.wait'){
      counts.waits++;
      if(waiting.size>=32){counts.omitted++;return;}
      const status=e.error?.details?.status,code=e.error?.code;
      waiting.set(name,{family:o.familyId,code:typeof code==='string'&&/^[A-Z][A-Z_0-9]{0,55}$/.test(code)?code:null,
        status:Number.isInteger(status)&&status>=100&&status<=599?status:null});
      if(!changed){
        changed=true;
        // Let all subscribers update, including immediate cancellation of
        // an already-aborted request. A wakeup is not an end-of-task signal.
        queueMicrotask(()=>{changed=false;if(!retired&&waiting.size)void globalThis.sherloqWaitNotice?.()?.catch(()=>{});});
      }
    }else if(waiting.delete(name)){
      if(e.kind==='dependency.cancelled')counts.cancelled++;
      else counts.resumed++;
    }
  }
  function bind(){
    const runtime=globalThis[Symbol.for('sherloq.runtime.context')];
    if(!attached&&typeof runtime?.subscribe==='function'){
      unsubscribe=runtime.subscribe(event);attached=true;
    }
  }
  Object.defineProperty(globalThis,hook,{configurable:true,value:bind});
  Object.defineProperty(globalThis,read,{configurable:true,value:final=>{
    try{
      bind();
      const banner=document.getElementById('dependency-retry');
      const visible=el=>!!el&&!el.hidden&&el.getClientRects().length>0&&getComputedStyle(el).visibility==='visible';
      const buttons=visible(banner)?[...banner.querySelectorAll('button.primary')].filter(
        b=>!b.disabled&&visible(b)).length:0;
      const current=waiting.values().next().value;
      // A failed HTTP request, inactivity, or a stale owner is insufficient.
      const snapshot={attached,...counts,pending:waiting.size,retryButtons:buttons,
        ...(current&&{code:current.code,httpStatus:current.status})};
      // Read only the active panel. Never export its identifier or its report.
      if(!final)try{
        const state=globalThis.labWorkspace?.state;
        const panel=state?.documents?.get(state.active),ctl=panel?.controller;
        const sample=ctl?.snapshot?.();
        if(!panel?.closed&&(sample?.busy===true||ctl?.busy===true)&&
           Number.isFinite(sample?.progress)&&sample.progress>=0&&sample.progress<=1){
          if(!slots.has(ctl))slots.set(ctl,++slot);
          snapshot.counter={slot:slots.get(ctl),panel:sample.progress};
        }else if(ctl)slots.delete(ctl);
      }catch{/* A detached panel does not invalidate the page heartbeat. */}
      return snapshot;
    }finally{
      if(final){
        retired=true;
        try{unsubscribe?.();}finally{waiting.clear();delete globalThis[hook];delete globalThis[read];}
      }
    }
  }});
  bind();
}

function readActivity(final=false){
  return globalThis[Symbol.for('sherloq.lab.read')]?.(final)??null;
}

// The page, never a Node timer alone, must have replied before a heartbeat.
// An explicit retry control and a live owner mark an unattended attempt that
// cannot continue autonomously. No click, retry, diagnosis or timeout.
export async function watchInterface(page,job,guard,emit,operation,onWait){
  if(typeof page.exposeBinding!=='function')return operation(); // text-only test doubles
  let closed=false,timer,checking=false,notify,asked=false,lost=false,failed,waiting=false;
  const blocked=new Promise(resolve=>{notify=resolve;});
  const loss=new Promise((_,reject)=>{failed=reject;});
  function unavailable(){lost=true;failed(Error('Page unavailable'));}
  const send=detail=>emit({type:'progress',attempt:job.attempt,detail});
  const sample=async()=>{
    if(closed)return;
    if(checking){asked=true;return;}
    checking=true;
    try{
      const observed=await page.evaluate(readActivity);
      if(closed||!observed)return;
      const {counter,...data}=observed;
      if(data.attached&&data.pending>0&&data.retryButtons>0){
        guard.runtime=data;
        await send({phase:'dependency-wait',requested:'auto',observation:{runtime:data}});
        if(!closed)notify(onWait(data));
      }else{
        await send({phase:'heartbeat',source:'page'});
        if(!closed&&data.attached&&(data.pending>0)!==waiting){
          waiting=data.pending>0;
          await send({phase:waiting?'dependency-wait':'dependency-cleared',requested:'auto',pending:data.pending});
        }
        if(!closed&&Number.isSafeInteger(counter?.slot)&&Number.isFinite(counter.panel))
          await send({phase:'panel-sample',requested:'auto',slot:counter.slot,panel:counter.panel});
      }
    }catch{ /* A reload can invalidate one read. Silence is never a cancellation. */ }
    finally{
      checking=false;
      if(asked&&!closed){asked=false;void sample();}
    }
  };
  await page.exposeBinding('sherloqWaitNotice',source=>{
    if(source.page===page&&source.frame===page.mainFrame())void sample();
  });
  await page.addInitScript(observeWorkspace);
  await page.evaluate(observeWorkspace);
  page.once('close',unavailable);
  page.once('crash',unavailable);
  timer=setInterval(sample,2500);
  timer.unref?.();
  try{
    return await Promise.race([Promise.resolve().then(operation),blocked,loss]);
  }finally{
    closed=true;clearInterval(timer);
    try{
      if(!lost){
        const last=await Promise.race([page.evaluate(readActivity,true),loss]).catch(()=>null);
        if(!guard.runtime&&last?.attached)guard.runtime=last;
      }
    }finally{
      page.off('close',unavailable);
      page.off('crash',unavailable);
    }
  }
}
