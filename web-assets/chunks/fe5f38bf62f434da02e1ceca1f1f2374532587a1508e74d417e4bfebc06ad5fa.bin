import "../../runtime-context.js?v=0.33.3";
import {siftMetric,siftUniforms} from './dense-sift-atlas-wgsl.js';
import {densePmMetricWgsl} from './dense-pm-metric-wgsl.js';
import {densePmBlockedWgsl} from './dense-pm-blocked-wgsl.js';
import {FRONTS,HALO,ROWS} from './dense-front-plan.js';

function directory(simple,histogram){
  if(simple)return `
fn maskAt(i:u32)->u32{return 1u;}
fn slotAt(i:u32)->u32{return i;}
fn selectPool(k:u32,which:u32)->u32{return k;}
`;
  return `
fn maskAt(i:u32)->u32{
 let base=(i>>5u)*6u;let shift=i&31u;
 return ((packed[base+2u]>>shift)&1u)|(((packed[base+4u]>>shift)&1u)<<1u);
}
fn slotAt(i:u32)->u32{
 let base=(i>>5u)*6u;
 return ${histogram?'i':'packed[base+1u]-countOneBits(packed[base]>>(i&31u))'};
}
fn selectPool(k:u32,which:u32)->u32{
 let off=2u+2u*which;
 var lo=0u;var hi=p.e.w;
 while(lo<hi){
  let mid=(lo+hi)>>1u;
  if(packed[mid*6u+off+1u]<=k){lo=mid+1u;}else{hi=mid;}
 }
 let base=lo*6u+off;
 var bits=packed[base];
 var rank=k-(packed[base+1u]-countOneBits(bits));
 while(rank>0u){bits&=bits-1u;rank--;}
 return lo*32u+countTrailingZeros(bits);
}
`;
}

// Split the atlas across ordinary sampled textures. No optional binding arrays,
// no filtering or fp16 conversion. One switch for the native descriptor page.
function textures(plan){
  const {textures,perBank,same,rowSlots,texels,rows}=plan;
  const declarations=Array.from({length:textures},(_,i)=>
    `@group(0) @binding(${4+i}) var bank${i}:texture_2d_array<u32>;`).join('\n');
  const choices=Array.from({length:textures},(_,i)=>
    `case ${i}u:{return bitcast<vec4f>(textureLoad(bank${i},xy,layer,0));}`).join('\n');
  return `${declarations}
fn four(slot:u32,k:u32,side:u32)->vec4f{
 let x=(slot%${rowSlots}u)*${texels}u+k;
 let row=slot/${rowSlots}u;
 let xy=vec2i(i32(x),i32(row%${rows}u));
 let z=row/${rows}u;
 let layer=i32(z%64u);
 switch(z/64u + ${same?'0u':'side*'+perBank+'u'}){
  ${choices}
  default:{return vec4f(0.0);}
 }
}
var<private> refValues:array<vec4f,${texels}>;
fn originValues(slot:u32){
 for(var k=0u;k<${texels}u;k++){refValues[k]=four(slot,k,0u);}
}
fn distanceTo(slot:u32,best:f32)->f32{
 var d=0.0;
 for(var k=0u;k<${texels}u;k++){
  let delta=refValues[k]-four(slot,k,1u);let square=delta*delta;
  d=fma(1.0,d,square.x);d=fma(1.0,d,square.y);
  d=fma(1.0,d,square.z);d=fma(1.0,d,square.w);
  if(d>=best){break;}
 }
 return d;
}
`;
}

// Import the exact random search, parent offers and metric of the reference.
// A change of their contract must fail explicitly instead of dropping a term.
function shared(dimensions,mode){
  const metric=densePmMetricWgsl(dimensions,mode);
  const a=metric.indexOf('fn random('),b=metric.indexOf('fn offer(');
  const blocked=densePmBlockedWgsl(dimensions);
  const c=blocked.indexOf('let dxs='),d=blocked.indexOf('physical+=value.z-previousCount;',c);
  if(a<0||b<=a||c<0||d<=c)throw Error('PatchMatch reference anchors changed');
  const predicate=metric.slice(a,b).replaceAll('packed[i]','maskAt(i)')
    .replaceAll('packed[u32(j)]','maskAt(u32(j))');
  const proposals=blocked.slice(c,d).trim();
  if(proposals.at(-1)!=='}'||!proposals.includes('parentMatch(')||
     !proposals.includes('2246822519u'))throw Error('PatchMatch propagation contract changed');
  return {predicate,proposals:proposals.slice(0,-1)};
}

export function frontShader(plan,mode){
  const {predicate,proposals}=shared(plan.dimensions,mode);
  const stride=plan.symmetric?2:3;
  const reciprocal=plan.symmetric?'':`
   var back=INF;
   if(value.x<width*height&&permitted(value.x,i32(i))){
    // Components lie in (-2,2), so even 128 squared differences total < 2048.
    ${plan.same?'back=value.y;':'originValues(slotAt(value.x));back=bitcast<u32>(distanceTo(slotAt(i),4096.0));'}
   }
   nextState[dst+2u]=back;`;
  return `
struct Params{a:vec4u,b:vec4u,c:vec4u,d:vec4u,e:vec4u,f:vec4u,g:vec4u${plan.histPages?siftUniforms:''}};
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read> packed:array<u32>;
@group(0) @binding(2) var<storage,read> previous:array<vec2u>;
@group(0) @binding(3) var<storage,read_write> nextState:array<u32>;
const INF=0x7f800000u;
const MISS=0xffffffffu;
${directory(plan.simple,plan.histPages)}
${predicate}
${plan.histPages?siftMetric(plan):textures(plan)}
fn offer(i:u32,j:i32,old:vec3u)->vec3u{
 if(!permitted(i,j)){return old;}
 var v=old;v.z++;
 if(v.x==u32(j)||v.y==0u){return v;}
 let best=bitcast<f32>(v.y);
 let dist=distanceTo(slotAt(u32(j)),best);
 if(dist<best){v.x=u32(j);v.y=bitcast<u32>(dist);}
 return v;
}
fn initial(i:u32,flags:u32)->vec3u{
 var v=vec3u(MISS,INF,0u);
 let which=select(0u,1u,p.d.x!=0u&&(flags&1u)!=0u);
 let count=select(p.c.z,p.c.w,which!=0u);
 if(count!=0u){
  var state=p.b.w^((i+1u)*2654435761u);
  if(state==0u){state=1u;}
  for(var attempt=0u;attempt<64u&&v.x==MISS;attempt++){
   state=random(state);
   v=offer(i,i32(selectPool(state%count,which)),v);
  }
 }
 return v;
}
var<workgroup> history:array<u32,448>;
var<workgroup> sums:array<vec2u,64>;
fn parentMatch(nx:i32,ny:i32,firstY:i32)->i32{
 let w=i32(p.a.x);let h=i32(p.a.y);
 if(nx<0||nx>=w||ny<0||ny>=h){return -1;}
 let back=p.b.y!=0u;let xx=select(nx,w-1-nx,back);let yy=select(ny,h-1-ny,back);
 let q=u32(xx+2*yy);
 if(q>=p.b.x){
  let lane=yy-firstY;
  if(lane<0||lane>=64){return -1;}
  return bitcast<i32>(history[(q-p.b.x)%7u*64u+u32(lane)]);
 }
 if(q<p.c.x){return bitcast<i32>(previous[(q+${HALO}u-p.c.x)*p.a.y+u32(yy)].x);}
 return bitcast<i32>(nextState[((q-p.c.x)*p.a.y+u32(yy))*${stride}u]);
}
@compute @workgroup_size(64)
fn propagate(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let width=p.a.x;let height=p.a.y;let firstY=i32(group.x)*${ROWS}-${FRONTS};
 let yy=firstY+i32(lane);let negative=p.b.y!=0u;let sign=select(1,-1,negative);
 var total=vec2u(0u);
 for(var t=0u;t<${FRONTS}u;t++){
  let q=p.b.x+t;let xx=i32(q)-2*yy;
  var value=vec3u(MISS,INF,0u);
  if(lane>=t&&q<p.c.x+p.c.y&&yy>=0&&yy<i32(height)&&xx>=0&&xx<i32(width)){
   let x=select(xx,i32(width)-1-xx,negative);let y=select(yy,i32(height)-1-yy,negative);
   let i=u32(y)*width+u32(x);let slot=(q-p.c.x)*height+u32(yy);
   let flags=maskAt(i);
   if(flags!=0u){
    originValues(slotAt(i));
    if(p.b.z==0u){value=initial(i,flags);}
    else{value=vec3u(previous[slot+${HALO}u*height],0u);}
    ${proposals}
   }
   total.y+=value.z;
   if(lane>=${FRONTS}u){
    total.x+=value.z;
    let dst=slot*${stride}u;
    nextState[dst]=value.x;nextState[dst+1u]=value.y;
    ${reciprocal}
   }
  }
  history[t%7u*64u+lane]=value.x;workgroupBarrier();
 }
 ${plan.histPages?'if(badSift){atomicStore(&domainFault,1u);}':''}
 sums[lane]=total;workgroupBarrier();
 if(lane==0u){
  var counts=vec2u(0u);for(var k=0u;k<64u;k++){counts+=sums[k];}
  let idx=p.e.x+3u*(p.e.z*p.e.y+group.x);
  nextState[idx]=counts.x;nextState[idx+1u]=counts.y;nextState[idx+2u]=${plan.histPages?'select(p.g.z,~p.g.z,atomicLoad(&domainFault)!=0u)':'p.g.z'};
 }
}
`;
}
