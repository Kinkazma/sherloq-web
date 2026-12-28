import {repeatedCost} from './progress-learning.js?v=0.38.0';

// A timing sample describes work between two reports, not a notification.
// Reports from a worker can arrive in a burst after one GPU submission.
// Keep one clock per active interval. The keys never include file names.
export function beginPace(estimate,task,signal,now){
 const {total}=signal;
 const first=task.f??0;
 const {key,unit}=task;
 const named=unit==='unknown'||key==='groups'?null:unit||('counter:'+key);
 const match=named&&Number.isSafeInteger(total)&&total>0?named+'@'+total:null;
 const prior=match&&(repeatedCost(estimate.blocks,named,total)??repeatedCost(estimate.previous,named,total));
 let duration=prior||undefined;
 let stride=match&&(estimate.strides.get(match)??estimate.previousStrides?.get(match));
 let anchor=now,work=first,previous=first,interrupted=false,resetAnchor=false;
 const windows=Number.isSafeInteger(signal.nextPixels)?new Map():null;
 let period;
 // At the first notification the reporting quantum is still unknown. An
 // explicit count can bound the forecast even before its speed is measured.
 const quantum=task.increment??task.initial;
 if(!stride&&quantum)stride=quantum;
 function advance(f,time){
  const step=f-previous;
  previous=f;
  if(resetAnchor){anchor=time;work=f;resetAnchor=false;return;}
  const elapsed=time-anchor,delta=f-work;
  if(delta>0&&elapsed>=12){
   const full=elapsed/delta;
   if(Number.isFinite(full)){
    // For a weighted schedule, the fraction already accounts for
    // different costs. Estimate speed on the whole observed segment.
    duration=task.weighted&&!interrupted&&f-first>.05?(time-now)/(f-first):
     duration==null?full:.48*full+.52*duration;
    if(windows){
     // In a multi-lane pass, time between commits depends on the work
     // already in flight. Compare the same area, not raw pixel counts.
     const size=Math.round(delta*total),earlier=windows.get(size);
     if(earlier||windows.size<16)windows.set(size,earlier==null?elapsed:(earlier+elapsed)/2);
     period=period==null?elapsed:.48*elapsed+.52*period;
    }
    // A clipped last group must not shrink full groups of the next block.
    // Time a burst as a whole, but reserve just its next increment.
    if(f<1||!stride||work===0)stride=step;
    anchor=time;work=f;
   }
  }
  if(!interrupted&&f===1&&first<.6&&time-now>=12&&match){
   // Take the final signal itself, not the beginning of the next operation.
   // Their gap can contain a readback, setup or time in the user interface.
   repeatedCost(estimate.blocks,named,total,(time-now)/(1-first));
   if(stride&&estimate.blocks.has(match))estimate.strides.set(match,stride);
  }
 }
 function timeFor(size){
  return windows?.get(size)??period;
 }
 function interrupt(){interrupted=true;resetAnchor=true;}
 return {advance,interrupt,timeFor,get duration(){return duration;},get stride(){return stride;}};
}

// Linear up to the end of the prediction, then approach the next boundary
// from below. No elapsed time can confirm work or trigger a timeout.
export function interpolate(elapsed,duration,provisional=false){
 const t=Math.max(0,elapsed)/Math.max(1,duration);
 const tail=provisional?.22:.04,entry=1-tail;
 if(t<=entry)return t;
 const late=(t-entry)/tail;
 // A late block can still move a little, without spending the next one.
 const remaining=provisional?tail*Math.exp(-late):tail/(1+late);
 return Math.min(.999,1-remaining);
}
