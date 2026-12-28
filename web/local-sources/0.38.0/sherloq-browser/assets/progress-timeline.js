import {isRecovery,locateWork} from './progress-patterns.js?v=0.38.0';
import {expectedTime} from './progress-learning.js?v=0.38.0';
import {beginPace,interpolate} from './progress-pace.js?v=0.38.0';

const clamp=x=>Math.max(0,Math.min(1,x));
// Extrapolate at the measured speed, then coast to a finite ceiling. A
// stalled worker cannot cross a boundary or show success. No work timeout.
function predict(elapsed,duration,opening){
 // Initializing a network has no throughput counter. Let the estimate
 // taper if loading takes longer on this device. The phase ceiling is hard.
 if(opening){
  const x=Math.max(0,elapsed)/Math.max(1,duration);
  if(x<=.5)return x;
  const tail=Math.max(0,1-((x-.5)/4)**2);
  return 1-.25*tail*tail/x;
 }
 const t=clamp(elapsed/Math.max(1,duration*1.6));
 return t<.4?1.6*t:1-(1-t)**2;
}
export function createTimeline(spec,started){
 const estimate=expectedTime(spec);
 const history=new Map(),state={priorCycles:estimate.cycles,postStart:estimate.postStart};
 const graph=spec.operation==='m2.trufor-v3'||spec.operation==='m2.trufor-mini2p';
 const dino=spec.operation==='m2.dinolizer'||spec.operation==='m2.dinolizer-mini';
 const cat=spec.operation==='m2.catnet';
 // More image windows add work to SPAI's encoder, not to session startup.
 if(spec.operation==='ai.generation.spai'){
  state.loadRatio=1/Math.max(1,.8+.2*((spec.width*spec.height/1e6)||1)**.89);
 }
 if(graph)state.area=(spec.width*spec.height/1e6)||1;
 if(spec.cold!==false&&graph){
  const area=state.area;
  // Large native images spend most of their time in the 32 blocks.
  // Their measured first interval already includes opening the graph.
  const ratio=area/2.1,share=.94/(1+ratio*Math.max(1,ratio));
  state.openingShare=share>.10?share:0;
 }
 if(spec.operation==='analysis.complete'||spec.operation==='analysis.clones'){
  const mp=spec.width*spec.height/1e6||1;
  // D2PRL uses a fixed input grid. Dense descriptors scale with the source.
  state.weights={patchmatch:Math.max(.45,mp*5),sift:.12,forgeryscope:.14,d2prl:1,ela:.04};
 }
 let loading=false,paced=false,recovered=false;
 let begin=null,rendered=null,valid=true,last,initial;
 let floor=0,anchor=started,from=0,until=estimate.start*.92,transit=estimate.times[0];
 let observed=0,active,pace;
 const scale=x=>estimate.start+(estimate.end-estimate.start)*x;
 function sample(now){
  const fraction=paced?interpolate(now-anchor,transit,paced==='stage'):predict(now-anchor,transit,loading);
  const value=from+(until-from)*fraction;
  floor=Math.max(floor,value);
  return floor;
 }
 function move(now,target,ceiling,duration,opening=false,steady=false){
  sample(now);
  loading=opening;paced=steady;
  from=floor=Math.max(floor,target);
  anchor=now;until=Math.max(ceiling,from);transit=duration;
  return from;
 }
 function compute(now){
  if(begin!==null)return;
  begin=now;
  if(dino&&spec.cold!==false){
   // The first window arrives only after opening the model AND reading
   // back the first group. Its fixed share decreases on larger images.
   const mp=Math.max(1,spec.width*spec.height/1e6||1);
   const mini=spec.operation.endsWith('-mini');
   const share=(mini?.68:.43)/(1+(mp-1)*(mini?.43:.64));
   move(now,estimate.start,scale(share),estimate.times[1]*share,true);
   return;
  }
  if(graph){
   const cap=state.openingShare?Math.min(.04,state.openingShare/3):.01;
   const wait=estimate.initial??(spec.cold===false?100:800+Math.min(800,state.area*280));
   move(now,estimate.start,scale(cap),wait,false,'stage');
   return;
  }
  const cap=spec.operation==='ai.generation.spai'?.028:
   spec.operation==='tampering.contrast'?.91:
   cat?.42:
   /^m2\.trufor/.test(spec.operation)?.065:
   spec.operation==='file.export'?(spec.variant==='energy-json'?.14:spec.variant==='energy-npz'?.57:.65):
   /^(?:tabs\.|batch\.)/.test(spec.operation)?.04:
   /^(?:jpeg\.|metadata\.|m2\.|ai\.|analysis\.|composite|tampering\.|noise\.noisesniffer|inspection\.sherloq7c)/.test(spec.operation)?.12:
   /^(?:colors\.pca|detail\.(?:wavelets|frequency)|noise\.blocking)$/.test(spec.operation)?.1:.91;
  const duration=estimate.times[1]*cap*(cat?1.3:1);
  move(now,estimate.start,scale(cap),duration);
 }
 function rememberEnd(now){
  if(begin==null||!last)return;
  const item=history.get(last);
  if(item)item.finish=now-begin;
 }
 function exclude(retry=false){
  valid=false;
  if(retry){
   if(recovered)return;
   recovered=true;
   // A recovery can change the backend or the execution plan. New clean
   // intervals may guide this attempt locally, but never a future run.
   estimate.blocks.clear();estimate.strides.clear();
   estimate.previous=estimate.previousStrides=estimate.segments=undefined;
  }
  pace?.interrupt();
 }
 function step(event,now){
  if(rendered!==null)return;
  const phase=event?.phase??event?.stage;
  if(isRecovery(event))exclude(true);
  if(begin===null){
   // Import, preparation and preflight have their own counters. Reaching the
   // end of one of them never advances past entry to the actual calculation.
   return sample(now);
  }
  if(dino&&phase==='inference'&&state.dinoSetup==null){
   // Spread the remaining time over the real window count. The first
   // group is already paid for even when the work area was enlarged.
   state.dinoSetup=clamp((sample(now)-estimate.start)/(estimate.end-estimate.start));
  }
  if(cat&&state.catSetup==null&&/^(?:original-sha256|decode|catnet-|model-load)/.test(phase)){
   // The cold worker can take seconds before its first signal. Keep exactly
   // the progress already shown, then allocate the remaining span to HRNet.
   state.catSetup=clamp((sample(now)-estimate.start)/(estimate.end-estimate.start));
  }
  const task=locateWork(spec.operation,event,state);
  if(!task)return sample(now);
  initial??=now-begin;
  return accept(task,now,event);
 }
 function accept(task,now,signal={}){
  const {total,attempt,completed}=signal;
  const {key,unit}=task;
  let {a,b,f}=task;
  if(!Number.isFinite(a)||!Number.isFinite(b)||a>b||a<0||b>1||f!=null&&!Number.isFinite(f))return sample(now);
  if(unit!=='unknown'&&scale(b)<floor&&!estimate.segments?.has(key))return sample(now);
  const known=task.fixed||key==='groups'?null:estimate.segments?.get(key);
  if(known&&known.b>=known.a&&known.b<=1){
   const keep=unit==='unknown'?.1:.34;
   a=a*keep+known.a*(1-keep);
   b=b*keep+known.b*(1-keep);
  }
  const changed=key!==last||active?.attempt!==attempt||
   total!=null&&active?.total!==total;
  if(changed){
   rememberEnd(now);
   if(history.has(key))history.get(key).repeat=true;
   else if(history.size<128)history.set(key,{start:last?now-begin:0});
   observed=f??0;
   last=key;active={total,attempt};
   if(f!=null&&Number.isSafeInteger(completed)&&Number.isSafeInteger(total)&&total>0&&completed/total===f){
    task.initial=f>0?f:1/total;
   }
   pace=beginPace(estimate,task,signal,now);
  }else if(f!=null&&f>observed){
   pace.advance(f,now);
   observed=f;
  }else if(!changed){
   // Repeated heartbeats and retries must not advance or postpone the bar.
   return sample(now);
  }
  const left=scale(a),right=scale(b);
  const confirmed=left+(right-left)*observed;
  // A desktop prior can be much too short on a phone. Use the elapsed
  // share until actual measurements of matching blocks take over.
  const effort=graph&&!unit&&a>0&&!state.openingShare?Math.max(estimate.times[1],(now-begin)/a):estimate.times[1];
  const unitCost=pace.duration;
  const duration=unitCost??known?.duration??task.duration??effort*(b-a);
  if((task.duration||known?.duration&&unit!=='unknown')&&f==null){
   return move(now,left,right,Math.max(1,duration),false,known?.duration?'block':'stage');
  }
  if(task.loading&&f==null)return move(now,left,left+.999*(right-left),Math.max(1,duration),true);
  const tail=Math.max(0,1-observed);
  // One measured group at a time. Never spend the following group's
  // interval while the current one is unconfirmed.
  if(pace.stride&&f!=null&&unit!=='unknown'&&key!=='groups'){
   const pixels=signal.nextPixels;
   const pending=Number.isSafeInteger(pixels)&&pixels>0&&Number.isSafeInteger(total)&&total>=pixels;
   const stride=pending?pixels/total:task.increment??pace.stride;
   const next=Math.min(tail,stride,task.limit??1);
   const elapsed=pending?pace.timeFor(pixels):null;
   return move(now,confirmed,confirmed+(right-left)*next,elapsed??duration*next,false,true);
  }
  const lookahead=Math.min(task.limit??1,unitCost!=null?Math.min(tail,.24):f===null?.86:Math.min(tail,.32));
  return move(now,confirmed,confirmed+(right-left)*lookahead*.94,Math.max(1,duration*lookahead));
 }
 function render(now){
  if(rendered!==null)return sample(now);
  compute(now);
  rememberEnd(now);
  rendered=now;
  return move(now,estimate.end,.995,estimate.times[2]);
 }
 return {sample,compute,step,render,
  range(a,b,f,key,now,detail){
   if(rendered!==null||!Number.isFinite(a)||!Number.isFinite(b)||a>b)return;
   compute(now);return accept({fixed:true,key:key+'@'+a,a:clamp(a),b:clamp(b),f:Number.isFinite(f)?clamp(f):null,
    unit:detail?.unit,limit:detail?.limit,loading:detail?.loading,duration:detail?.duration,increment:detail?.increment,weighted:detail?.weighted},now,detail?.signal);
  },
  part(f,key,now){
   if(rendered!==null||!Number.isFinite(f))return;
   compute(now);return accept({fixed:true,key,a:0,b:1,f:clamp(f),limit:.02},now);
  },
  get animating(){return until-floor>1e-5;},
  get value(){return floor;},
  exclude,
  finish(now){
   render(now);
   if(valid)estimate.learn([begin-started,rendered-begin,now-rendered],history,state.cycles,initial);
   return from=until=floor=1;
  }
 };
}
