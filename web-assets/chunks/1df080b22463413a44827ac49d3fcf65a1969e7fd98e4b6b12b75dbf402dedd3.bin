import "../../runtime-context.js?v=0.33.3";
import {checkAbort,requireValue} from './errors.js';
import {FRONTS,HALO} from './dense-front-plan.js';

const INF=0x7f800000;
// Sweeping x+2y in oriented coordinates. The only inter-strip dependency
// is the six already published fronts. Descriptor access remains global.
export function stageFronts(dst,{width,height},state,start,length,iteration){
  const negative=iteration&1,n=width*height;
  const {targets,scores}=state;
  const end=iteration?start+length:start;
  for(let q=Math.max(0,start-HALO);q<end;q++){
    const lo=Math.max(0,Math.ceil((q-width+1)/2)),hi=Math.min(height-1,q>>1);
    let at=2*((q-start+HALO)*height+lo);
    for(let y=lo,i=q+(width-2)*lo;y<=hi;y++,i+=width-2){
      const k=negative?n-1-i:i;
      dst[at++]=targets[k];dst[at++]=scores[k];
    }
  }
  return ((iteration?length:0)+HALO)*height*8;
}

export function acceptFronts(src,plan,strip,state,start,length,iteration,metrics,fail){
  const {width,height,n}=plan,{stride,groups}=strip,negative=iteration&1;
  const {targets,scores,reciprocal}=state;
  let logical=0,physical=0;
  for(let q=start;q<start+length;q++){
    const lo=Math.max(0,Math.ceil((q-width+1)/2)),hi=Math.min(height-1,q>>1);
    let at=stride*((q-start)*height+lo);
    for(let y=lo,i=q+(width-2)*lo;y<=hi;y++,i+=width-2){
      const k=negative?n-1-i:i;
      targets[k]=src[at++];scores[k]=src[at++];
      if(reciprocal)reciprocal[k]=src[at++];
    }
  }
  let at=length*height*stride;
  const end=at+3*groups*Math.ceil(length/FRONTS);
  const stamp=1+start+iteration*(width+2*height-2);
  for(;at<end;at+=3){
    if(plan.histPages&&src[at+2]===(~stamp>>>0))fail('GPU_LIMIT','SIFT vector outside the normalized domain');
    if(src[at+2]!==(stamp>>>0))fail('GPU_FAILED','Stale or incomplete dense front readback');
    logical+=src[at];physical+=src[at+1];
  }
  metrics.physicalOffers+=physical;
  return logical;
}

// Every candidate sees the live (not snapshotted) inverse. Unsigned bits of
// nonnegative f32 scores preserve strict order. No reverse descriptor reads
// are necessary for the symmetric case. Never choose a different tie winner.
export function invertFronts({targets,scores,reciprocal},mask,signal){
  checkAbort(signal);
  let comparisons=0;
  for(let i=0;i<targets.length;i++){
    if((i&65535)===0)checkAbort(signal);
    const j=targets[i];
    if(j===-1){
      requireValue(scores[i]===INF,'Target missing from finite dense score');
      continue;
    }
    const score=scores[i];
    if(j<0||j>=targets.length||j===i||!mask[i]||!mask[j]||score>=INF)
      requireValue(false,'Invalid propagated PatchMatch target');
    const offer=reciprocal?reciprocal[i]:score;
    if(offer===INF)continue;
    if(offer>INF)requireValue(false,'Invalid reciprocal score');
    comparisons++;
    if(targets[j]===i||offer>=scores[j])continue;
    targets[j]=i;scores[j]=offer;
    if(reciprocal&&j>i)reciprocal[j]=score;
  }
  return comparisons;
}

export function frontUniforms(dest,plan,strip,options,geometry,iteration,start,length){
  const {width,height,dimensions,words,count0,count1}=plan;
  const {seed=729,compare=false}=options;
  const maximum=Math.ceil(geometry.searchMax);
  const phase=1+(maximum===Math.floor(geometry.searchMax)?0:2);
  const steps=Math.ceil(length/FRONTS);
  for(let index=0;index<steps;index++){
    dest.set([width,height,dimensions,phase,start+index*FRONTS,iteration&1,iteration,seed,
      start,length,count0,count1,+compare,geometry.lower[0],geometry.upper[0],maximum,
      length*height*strip.stride,strip.groups,index,words,
      geometry.lower[1],geometry.upper[1],geometry.gapX2??0,geometry.gapY2??0,
      words*6,words*6+width,1+start+iteration*(width+2*height-2),plan.histOffset??0],index*64);
    if(plan.params)dest.set(plan.params,index*64+28);
  }
  return steps;
}
