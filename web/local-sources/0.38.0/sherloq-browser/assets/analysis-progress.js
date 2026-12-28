import {createTimeline} from './progress-timeline.js?v=0.38.0';

// The display is a consumer, never an owner, of the workload. No promise,
// error classification, watchdog or cancellation is tied to this estimate.
export function createProgressDisplay({bar,publish,visible=()=>true,now=()=>performance.now(),
 // In non-visual consumers, only real events advance the display.
 request=fn=>globalThis.requestAnimationFrame?.(fn)??null,cancel=id=>globalThis.cancelAnimationFrame?.(id)}){
 const failed=new WeakSet(),page=bar?.ownerDocument??globalThis.document;
 let current=null,frame=null;
 const stopFrame=()=>{if(frame!==null){cancel(frame);frame=null;}};
 const write=(value,ticket)=>{
  if(ticket!==current)return;
  if(value!==1&&value>0)value=Math.min(.995,value);
  ticket.raw=value;
  value=ticket.low+(ticket.high-ticket.low)*value;
  if(ticket.last===value)return;
  ticket.last=value;
  bar.value=value;
  publish?.(value);
  ticket.report?.(value);
 };
 function stop(ticket=current){
  if(current&&ticket===current){
   stopFrame();page?.removeEventListener?.('visibilitychange',refresh);current=null;
  }
 }
 // The browser may suspend the very callback that would observe hiding.
 // Listen only for the lifetime of this run, including PDF and export flows.
 function time(ticket){
  const t=now();
  if(page?.visibilityState==='hidden'||!visible()){
   if(ticket.hiddenAt===null){
    ticket.hiddenAt=t;
    ticket.model.exclude();
    stopFrame();
   }
   return ticket.hiddenAt-ticket.hiddenMs;
  }
  if(ticket.hiddenAt!==null){
   ticket.hiddenMs+=t-ticket.hiddenAt;
   ticket.hiddenAt=null;
   // Work may have continued while the browser suspended animation.
   // The next real increment provides a clean anchor.
   ticket.model.exclude();
  }
  return t-ticket.hiddenMs;
 }
 function refresh(){
  if(!current)return;
  if(frame===null||page?.visibilityState==='hidden'||!visible())tick(current,true);
 }
 function tick(ticket,force=false){
  if(ticket!==current)return;
  if(!ticket.valid()){stop(ticket);return;}
  const t=time(ticket),active=ticket.hiddenAt===null;
  if(force||t-ticket.at>=30){
   ticket.at=t;
   write(ticket.model.sample(t),ticket);
  }
  if(active&&ticket===current&&frame===null&&(ticket.model.animating||ticket.raw!==ticket.model.value)){
   // Coalesce bursts of worker messages, but render each requested frame.
   frame=request(()=>{frame=null;tick(ticket,true);});
  }
 }
 function begin(spec,valid=()=>true,report){
  stop();
  const ticket={model:createTimeline(spec,now()),low:spec.from??0,high:spec.to??1,valid,report,at:-Infinity,waiting:false,hiddenAt:null,hiddenMs:0};
  current=ticket;
  page?.addEventListener?.('visibilitychange',refresh);
  const apply=(kind,...args)=>{
   if(current!==ticket)return;
   if(!valid()){stop(ticket);return;}
   if(kind==='range'){
    const [a,b,f,key,detail]=args;
    ticket.model.range(a,b,f,key,time(ticket),detail);
   }else ticket.model[kind](...args,time(ticket));
   tick(ticket,kind==='render');
   return ticket.last;
  };
  const flow={
   compute:()=>apply('compute'),
   event:event=>apply('step',event),
   part:(fraction,key='aggregate')=>apply('part',fraction,key),
   range:(a,b,f,key,detail)=>apply('range',a,b,f,key,detail),
   render:()=>apply('render'),
   exclude:retry=>ticket.model.exclude(retry),
   finish(){
    if(current!==ticket)return;
    if(valid())write(ticket.model.finish(time(ticket)),ticket);
    stop(ticket);
   },
   // A successful numerical result may arrive before the first full frame.
   // Keep the remaining display interval until that exact surface is painted.
   ready(surface,painted){
    if(current!==ticket)return;
    if(failed.has(surface)){stop(ticket);return;}
    if(surface&&painted!==surface){
     ticket.surface=surface;ticket.waiting=true;flow.render();
    }else flow.finish();
   },
   leave(){if(!ticket.waiting)stop(ticket);},
   stop(){stop(ticket);}
  };
  ticket.flow=flow;
  write(0,ticket);tick(ticket);
  return flow;
 }
 return {begin,stop:()=>stop(),get current(){return current?.flow;},
  presented(surface){if(surface)failed.delete(surface);if(surface&&current?.surface===surface)current.flow.finish();},
  failed(surface){
   if(!surface||typeof surface!=='object')return;
   failed.add(surface);
   if(current?.surface===surface)stop(current);
  },
  refresh
 };
}
