// No automation API here. The page pulls its orders and waits for durable
// acknowledgement. Killing this page never authorizes it to restart a job.
import {uiCase,validTiming} from './frame.mjs';
import {admitted} from './sources.mjs';

const protocol='sherloq.page-channel/1';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const id=()=>crypto.randomUUID().replaceAll('-','');
const digest=k=>typeof k==='string'&&/^[a-f0-9]{64}$/.test(k);
const status=text=>{document.body.textContent=text;};
let session,serial=0,phase='startup',startupStep='context',active,missed=0,progressMisses=0;

async function exchange(path,body) {
  const blob=JSON.stringify(body);
  for(let tries=0;tries<4;tries++){
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),4200);
    try {
      // WebKit can send Origin: null on a same-origin POST under no-referrer.
      // The redirected page contains no launch ticket. Keep the strict
      // Origin check on the server and never send a cross-origin referrer.
      const r=await fetch('/port/'+path,{method:'POST',body:blob,mode:'same-origin',credentials:'same-origin',
        referrerPolicy:'same-origin',cache:'no-store',redirect:'error',
        headers:{'Content-Type':'application/json'},signal:controller.signal});
      if(r.ok)return await r.json();
      if(r.status<500)break;
    } catch { /* Replay these bytes without another product call. */ }
    finally {clearTimeout(timer);}
    await wait(100*(tries+1));
  }
  throw Error('Channel unavailable');
}

async function task(job,hardware,testCase){
  let queue=Promise.resolve(),pending=0,ended=false,failed=false,link,outstanding;
  const delayed=[];
  let omitted=0,tail;
  // Both reporters track at most 32 active waits. Reserve one open and one
  // closing edge per owner and family, without raising the ordinary backlog.
  const retain=(list,item)=>{
    if(!item.edge){
      if(list.length>=3||item.snapshot.length>2**20){omitted++;return;}
    }else if(list.length>=64&&list.filter(x=>x.edge===item.edge).length>=64){
      list.splice(list.findIndex(x=>x.edge===item.edge),1);
      omitted++;
    }
    list.push(item);
  };
  const messageFor=snapshot=>{
    const body=JSON.parse(snapshot);
    const counters={...(missed&&{heartbeatMisses:missed}),...(progressMisses&&{progressMisses}),
      ...(omitted&&{deferredOmitted:omitted})};
    if(body.type==='progress')Object.assign(body.detail,counters);
    // A view or other single operation can return without a checkpoint or
    // any further progress notifications after the heartbeat is recovered.
    if((missed||progressMisses||omitted)&&job.collect&&body.type==='result')
      body.result.pageTransport=counters;
    return {session,serial:++serial,body};
  };
  const deliver=async(message,durable)=>{
    const receipt=await exchange('event',message);
    if(receipt.serial!==message.serial||durable&&!digest(receipt.link))throw Error('Unconfirmed delivery');
    if(message.body.type==='result')link=receipt.link;
  };
  // Only transient observations can lose an acknowledgement during active
  // work. Retain the exact already-numbered message until it is reconciled.
  // A checkpoint, a partial mode outcome, the preflight or a terminal reply
  // still requires actual delivery before any new work may begin.
  const recover=async()=>{
    while(outstanding||delayed.length){
      outstanding??=messageFor(delayed.shift().snapshot);
      try{await deliver(outstanding,false);}
      catch(error){
        if(outstanding.body.detail.phase==='heartbeat')missed++;
        else progressMisses++;
        throw error;
      }
      outstanding=null;
    }
  };
  const enqueue=(body,durable=false,edge=null)=>{
    if(ended)throw Error('Closed attempt');
    const heartbeat=body.type==='progress'&&!durable&&!body.detail.partial&&body.detail.phase==='heartbeat';
    const transient=heartbeat||job.collect&&body.type==='progress'&&!durable&&
      !body.detail.partial&&body.detail.phase!=='page-start';
    const snapshot=JSON.stringify({...body,attempt:job.attempt});
    const item={snapshot,edge};
    // Consecutive transitions share one queue entry. Never move a wait
    // across a checkpoint, result or an already numbered retry.
    if(edge&&tail){retain(tail.items,item);return tail.tracked;}
    tail=null;
    if(body.type!=='progress')ended=true;
    pending++;
    const submit=async item=>{
      if(failed)throw Error('Previous message unavailable');
      try{await recover();}
      catch(error){
        if(!transient)throw error;
        if(!heartbeat)retain(delayed,item);
        return;
      }
      if(!transient)return deliver(messageFor(item.snapshot),durable);
      outstanding=messageFor(item.snapshot);
      // The next pulse or terminal delivery retries this exact serial.
      // Resolving a progress callback here is never a durable receipt.
      await recover().catch(()=>{});
    };
    const items=edge?[item]:null;
    const tracked=items?queue.then(async()=>{
      while(items.length)await submit(items.shift());
      if(tail?.items===items)tail=null;
    }):queue.then(()=>submit(item));
    if(edge)tail={items,tracked};
    // Product progress notifications may deliberately be fire-and-forget.
    queue=tracked.then(()=>{pending--;},()=>{failed=true;pending--;});
    return tracked;
  };
  const progress=(attempt,detail)=>{
    if(job.attempt!==attempt)throw Error('Wrong attempt');
    if(ended)return Promise.resolve();
    const edge=job.collect&&!detail.receipt&&!detail.partial&&(
      ['dependency-wait','dependency-resumed','dependency-cleared'].includes(detail.phase)?'dependency':
      detail.phase==='resource-wait'&&['waiting','resumed','cleared'].includes(detail.waitStage)?'resource':null);
    if(pending>2&&!edge&&!detail.receipt&&!detail.partial&&!['starting','input-ready','imported','run','output'].includes(detail.phase)){
      if(job.collect&&detail.phase!=='heartbeat')omitted++;
      return Promise.resolve();
    }
    return enqueue({type:'progress',detail},!!detail.receipt,edge);
  };
  globalThis.labProgress=progress;
  // Only a page-originated heartbeat indicates page contact. It can never
  // substitute for a new checkpoint or prove that computation advanced.
  const beat=setInterval(()=>{if(!pending&&!ended&&!failed)
    void progress(job.attempt,{phase:'heartbeat',source:'page'});},1500);
  try {
    await progress(job.attempt,{phase:'page-start'});
    const result=['proxy','studio','views'].includes(job.row.kind)?
      await uiCase(job,hardware,progress):await testCase(job);
    phase='result';
    await enqueue({type:'result',result},true);
    phase='confirm';
    if((await exchange('confirm',{session,link})).committed!==link)throw Error('Ack lost');
  } catch(error) {
    if(!ended&&!failed){
      const code=typeof error?.code==='string'?error.code:error?.name;
      const site=(String(error?.stack??'').match(/(?:\/)([a-zA-Z0-9._-]{1,70}\.m?js:\d{1,8}:\d{1,8})\b/)||[])[1];
      await enqueue({type:'error',code,...(job.collect&&{site})});
    }
    throw Error('Page stopped');
  } finally {
    clearInterval(beat);
    delete globalThis.labProgress;
  }
}

async function run(page,engine){
  if(!globalThis.isSecureContext||!globalThis.crossOriginIsolated||
    location.hostname!=='127.0.0.1'||window.top!==window)throw Error('Local page required');
  status('SHERLOQ · Vérification du navigateur');
  startupStep='import';
  const {initialize,testCase}=engine??await import('/lab/browser/engine.mjs');
  startupStep='initialize';
  const ready=await initialize();
  startupStep='hello';
  const greeting=await exchange('hello',{schema:protocol,page,ready});
  if(greeting.schema!==protocol||!/^[a-f0-9]{32}$/.test(greeting.session))throw Error('Bad session');
  session=greeting.session;
  const seen=new Set();
  for(;;){
    active=undefined;phase='next';missed=0;progressMisses=0;
    status('SHERLOQ · En attente de travail');
    const order=await exchange('next',{session});
    if(order.job===null){await wait(140);continue;}
    const {attempt,row}=order.job;
    if(!/^[a-f0-9]{32}$/.test(attempt)||seen.has(attempt)||seen.size>=100000||!row||
       !validTiming(order.job)||!admitted(order.job))throw Error('Wrong assignment');
    seen.add(attempt);
    status('SHERLOQ · Essai '+seen.size);
    if(order.disruption==='silent')return; // contact-loss drill only
    active=attempt;phase='task';
    await task(order.job,ready.hardware,testCase);
  }
}

// The transport itself may be gone. A local blank document replaces only a
// failed main loop. No timeout or lack of a new assignment triggers this.
export async function pageLoop(engine){
  const page=id();
  try{await run(page,engine);}
  catch{
    try{status('SHERLOQ · Contact interrompu');}catch{}
    if(window.top!==window)return;
    const gap=phase==='startup'?'/'+startupStep:progressMisses?(missed?'/both':'/progress'):(missed?'/gap':'');
    try{location.replace('about:blank#sherloq-stop/'+page+'/'+(active??'idle')+'/'+phase+gap);}
    catch{window.close();}
  }
}
if(typeof window!=='undefined')void pageLoop();
