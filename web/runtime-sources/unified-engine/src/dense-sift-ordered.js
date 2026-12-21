import "../../runtime-context.js?v=0.33.3";
import {allocateTypedArray} from './allocation.js';
import {checkAbort,requireValue} from './errors.js';

// Private SIFT producer contract. x is a native target, y its exact forward
// score, z the offer count, w the reverse score (+Inf for a forbidden offer).
// Every live forward match is permitted. The caller owns mask and index storage
// and reserves 4*mask.length bytes for the optional inverse map.
const INF=0x7f800000;
export function createOrderedReverse({mask,activeIndices=null,signal}){
 checkAbort(signal);
 requireValue(mask instanceof Uint8Array&&mask.length>0&&mask.length<0x7fffffff&&mask.every(v=>v<=3),
  'Invalid dense SIFT mask');
 const packed=activeIndices!==null,n=mask.length;
 requireValue(!packed||activeIndices instanceof Int32Array&&activeIndices.length>=2&&activeIndices.length<=n,
  'Invalid dense SIFT active indices');
 const slots=packed?activeIndices.length:n;
 const inverse=packed?allocateTypedArray(Uint32Array,n,{label:'dense-sift-reverse-map'}):null;
 if(packed){
  let k=0;
  for(let i=0;i<n;i++)if(mask[i]){
   requireValue(activeIndices[k]===i,'Dense SIFT indices must cover the mask in native order');
   inverse[i]=++k;
  }
  requireValue(k===slots,'Dense SIFT active count differs from mask');
 }
 return function reverse(state){
  checkAbort(signal);
  requireValue(state instanceof Uint32Array&&state.length===slots*4,'Invalid dense SIFT reverse field');
  // Validate active IDs before earlier offers can overwrite an invalid target.
  for(let p=0;p<state.length;p+=4){
   const j=state[p]|0,offer=state[p+3];
   if(packed&&j>=0&&!(j<n&&inverse[j]))requireValue(false,'Active SIFT target outside mask');
   if(offer===INF)continue;
   const i=packed?activeIndices[p/4]:p/4;
   if(!(offer<INF&&state[p+1]<INF&&j>=0&&j<n&&i!==j&&mask[i]&&mask[j]))
    requireValue(false,'Invalid dense SIFT reverse offer');
  }
  for(let p=0;p<state.length;p+=4){
   if((p&65535)===0)checkAbort(signal);
   const offer=state[p+3];
   state[p+3]=0;
   if(offer===INF)continue;
   const i=packed?activeIndices[p/4]:p/4,j=state[p],q=4*(packed?inverse[j]-1:j);
   state[q+2]++;
   // Squared distances are nonnegative f32. Their unsigned bit patterns
   // preserve the strict order, including a tie with a previous winner.
   if(state[q]===i||offer>=state[q+1])continue;
   state[q]=i;
   state[q+1]=offer;
   // A later j now points to i. Its reciprocal is the exact old i -> j
   // score. It still counts, but cannot beat i's monotonically improving y.
   if(q>p)state[q+3]=state[p+1];
  }
  checkAbort(signal);
  return state;
 };
}
