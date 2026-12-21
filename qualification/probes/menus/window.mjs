// A context ends before the observed response. The process has its own,
// later shutdown receipt bound to the supervisor's last durable journal link.
import {catalog} from '../../interaction/menu-catalog.mjs';
import {isDeepStrictEqual} from 'node:util';
import {createPageGuard} from '../observed/worker.mjs';
import {openPage} from './context.mjs';
import {watchInterface} from '../observed/activity.mjs';

const navigation=new Set(catalog.tools.map(tool=>'menu-'+tool.id));
const token=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value);
const identity=({hardware,...application})=>application;

export function menuOrder(count,names){
  if(!Number.isInteger(count)||count<2||count>6||!Array.isArray(names)||!names.length||
      names.length>navigation.size||new Set(names).size!==names.length||
      !names.every(name=>navigation.has(name)))throw Error('Unexpected menu order');
  return new Set(names);
}

function slot(origin,unexpected){
  const item={scripts:[],retired:false};
  item.observer=createPageGuard(origin,{onLoss(){
    if(item.retired)unexpected();
    else item.loss?.();
  }});
  return item;
}

// Use the original guard's shutdown phase, page-loss handling, close trace
// and exception filtering. Do not pass the browser owner or server here.
async function detach(item,browser){
  const {context,page,observer}=item;
  let closed=false;
  await observer.close(context&&{async close(){
    await context.close();
    closed=true;
  }});
  return {fresh:item.fresh===true,sameApplication:item.same===true,closed,closeEvent:item.event===true,
    pageClosed:page?.isClosed()===true,empty:browser.contexts().length===0};
}

export async function runMenuWindow({count,names,browser,server,lines,announce,emit,close,interact,
    refresh=()=>{},open=openPage}){
  const allowed=menuOrder(count,names);
  const attempts=new Set(),contexts=new WeakSet(),history=[];
  let id,last=null,current,active=false,retired=false,stopping=false,late=false,initial;
  const bound=s=>s&&s.id===id&&s.family==='interface'&&s.index===attempts.size&&
    s.reused===(attempts.size>1)&&Object.keys(s).length===4;
  const unexpected=()=>{late=true;};
  const stale=()=>late||history.some(h=>JSON.stringify(h.observer.guard)!==h.seal||h.scripts.length!==h.n);

  async function prepare(item){
    if(browser.contexts().length||stale())throw Error('Previous context outstanding');
    const {ready,context,page}=await open(browser,server,item.observer,item.scripts,ctx=>{
      item.context=ctx;
      ctx.once('close',()=>{item.event=true;});
    });
    item.page=page;
    const listed=browser.contexts();
    item.fresh=context===item.context&&listed.length===1&&listed[0]===context&&!contexts.has(context)&&
      context.pages().length===1&&context.pages()[0]===page&&page.context()===context;
    contexts.add(context);
    if(!item.fresh||!ready?.assets?.['tool-workspace.js']||item.observer.lost)
      throw Error('Bad menu context');
    initial??=ready;
    item.same=isDeepStrictEqual(identity(initial),identity(ready));
    if(!item.same)throw Error('Different application');
  }

  async function measure(job,item){
    const {observer}=item;
    let serial=0,answer,step='menu-context';
    const progress=async(phase,facts={})=>{
      if(stopping)return;
      if(item.retired||item!==current){unexpected();throw Error('Late milestone');}
      if(!/^[a-zA-Z0-9.-]{1,60}$/.test(phase)||++serial>180||JSON.stringify(facts).length>4096)
        throw Error('Bad milestone');
      step=phase;
      await emit({type:'progress',attempt:job.attempt,detail:{phase,requested:'auto',index:serial,
        observation:observer.milestone(phase,serial,facts)}});
    };
    item.loss=()=>{if(serial<180)void progress('page-loss').catch(unexpected);};
    try{
      if(!item.page)await prepare(item);
      if(stopping)return;
      if(stale()||observer.lost)throw Error('Lost context');
      answer=await watchInterface(item.page,job,observer.guard,emit,()=>interact(item.page,job.interaction,progress),
        runtime=>({scenario:job.interaction,status:'excluded',step,reason:'dependency-wait',runtime}));
      if(!answer||answer.scenario!==job.interaction||'follow' in answer)throw Error('Reply mismatch');
    }catch{
      answer={scenario:job.interaction,status:'failed',step,reason:'driver'};
    }
    if(stopping)return;
    observer.guard.workspaceScripts=await Promise.all(item.scripts);
    const menuContext=await detach(item,browser);
    if(stopping)return;
    // The guard's "closed" concerns the whole browser and must not be used
    // for an individual context. Preserve the observed facts even on refusal.
    const {closed,...guard}=observer.guard;
    guard.session=job.session;
    guard.menuContext=menuContext;
    guard.attemptClosed=Object.values(menuContext).every(b=>b===true)&&!observer.lost&&
      guard.trace.events.filter(e=>e.kind==='close'&&e.code==='page-shutdown').length===1;
    item.retired=true;
    history.push({observer,seal:JSON.stringify(observer.guard),released:guard.attemptClosed,
      scripts:item.scripts,n:guard.workspaceScripts.length});
    guard.continueSession=guard.attemptClosed&&attempts.size<count&&allowed.size>0&&!stale()&&
      !guard.errors&&!guard.blocked&&answer.status==='finished';
    retired=!guard.continueSession;
    active=false;
    await emit({type:'observed',attempt:job.attempt,guard,answer});
  }

  const queue=lines[Symbol.asyncIterator]();
  current=slot(server.origin,unexpected);
  await prepare(current);
  await announce(initial);
  for await(const line of queue){
    if(line.length>4096)throw Error('Bad menu request');
    const job=JSON.parse(line);
    if(job.type==='finish-series'){
      if(!last||job.attempt!==last||!bound(job.session)||typeof job.link!=='string'||
          !/^[a-f0-9]{64}$/.test(job.link))throw Error('Wrong closure');
      stopping=true;
      const stopped=await close();
      const resources=stopped&&!active&&history.length===attempts.size&&
        history.every(h=>h.released&&!h.observer.lost)&&!browser.contexts().length;
      const closed=resources&&!stale();
      await emit({type:'series-closed',attempt:last,session:job.session,link:job.link,closed,
        ...(!closed&&{refused:!resources?'resources':'late-event'})});
      return closed;
    }
    id??=job.session?.id;
    if(active||retired||stale()||attempts.size>=count||job.type!=='witness'||job.requested!=='auto'||
        job.previous!==last||!allowed.has(job.interaction)||Object.keys(job).length!==6||
        !token(id)||!token(job.attempt)||attempts.has(job.attempt))throw Error('Unexpected menu');
    attempts.add(job.attempt);
    allowed.delete(job.interaction);
    if(!bound(job.session))throw Error('Wrong slot');
    if(last)current=slot(server.origin,unexpected);
    active=true;
    last=job.attempt;
    refresh();
    await emit({type:'series-received',attempt:last,session:job.session,previous:job.previous,
      requested:'auto',case:'interaction.'+job.interaction,sample:null});
    // Continue receiving the shutdown token even if the current page hangs.
    void measure(job,current).catch(()=>lines.close());
  }
  throw Error('Unconfirmed menu window');
}
