import "../../runtime-context.js?v=0.33.3";
import {siftQuotient} from './dense-sift-quotient.js';

// Params is the ordinary front uniform followed by two 32-byte views.
// Keep normalized components in private registers only for the current
// origin. Candidate bins are decoded in the same early-exit order.
export const siftUniforms=',h0:vec4u,w0:vec4f,h1:vec4u,w1:vec4f';

export function siftSamples(plan){
  const {textures,rowSlots,rows,perBank,same,hasTurns}=plan;
  const declarations=Array.from({length:textures},(_,i)=>
    `@group(0) @binding(${4+i}) var bank${i}:texture_2d_array<u32>;`).join('\n');
  const choices=Array.from({length:textures},(_,i)=>
    `case ${i}u:{return textureLoad(bank${i},xy,layer,0);}`).join('\n');
  return `${declarations}
${siftQuotient}
fn rowSift(i:u32,side:u32)->vec4u{
 let y=i/${rowSlots}u;
 let xy=vec2i(i32(i%${rowSlots}u),i32(y%${rows}u));
 let z=y/${rows}u;
 let layer=i32(z%64u);
 switch(z/64u + ${same?'0u':'side*'+perBank+'u'}){
  ${choices}
  default:{return vec4u(0u);}
 }
}
struct ViewSift{
 start:u32,step:u32,jump:u32,turn:u32,weight:vec4f,
 na:ScaleSift,nb:ScaleSift,nc:ScaleSift
};
fn viewSift(i:u32,side:u32)->ViewSift{
 let h=select(p.h0,p.h1,side==1u);
 let w=select(p.w0,p.w1,side==1u);
 let x=i%p.a.x;
 let left=select(x,p.a.x-1u-x,(h.w&1u)!=0u)+h.z;
 let top=i/p.a.x+h.z;
 let f=rowSift(p.g.w+top*(h.x-3u*h.y)+left,side);
 let n=bitcast<vec3f>(f.xyz);
 return ViewSift(top*h.x+left,h.y,h.y*h.x,f.w,w,
   divisorSift(n.x),divisorSift(n.y),divisorSift(n.z));
}
fn binsSift(view:ViewSift,k:u32,side:u32,verify:bool)->vec4f{
 let x=(k>>1u)&3u;let y=k>>3u;
 var xx=x;var yy=y;var halfBin=k&1u;
 ${hasTurns?`
 switch(view.turn){
   case 1u:{xx=3u-y;yy=x;}
   case 2u:{xx=3u-x;yy=3u-y;}
   case 3u:{xx=y;yy=3u-x;}
   default:{}
 }
 halfBin=(halfBin+(view.turn>>1u))&1u;`:''}
 let addr=2u*(view.start+xx*view.step+yy*view.jump);
 var bins=bitcast<vec4f>(rowSift(addr+halfBin,side));
 ${hasTurns?`
 if((view.turn&1u)!=0u){
   let other=bitcast<vec4f>(rowSift(addr+1u-halfBin,side));
   bins=vec4f(bins.zw,other.xy);
 }`:''}
 let w=view.weight[xx]*view.weight[yy];
 let a=divideSift(w*bins,view.na,verify);
 let b=divideSift(min(a,vec4f(0.2)),view.nb,verify);
 let c=divideSift(b,view.nc,verify);
 if(verify&&!all(abs(c)<vec4f(2.0))){badSift=true;}
 return c;
}
`;
}

export function siftMetric(plan){
  return siftSamples(plan)+`
var<workgroup> domainFault:atomic<u32>;
var<private> refValues:array<vec4f,32>;
fn originValues(slot:u32){
 let view=viewSift(slot,0u);
 for(var k=0u;k<32u;k++){refValues[k]=binsSift(view,k,0u,true);}
 ${plan.same?'':`if(p.b.z==0u){
  let other=viewSift(slot,1u);
  for(var k=0u;k<32u;k++){_ = binsSift(other,k,1u,true);}
 }`}
}
fn distanceTo(slot:u32,best:f32)->f32{
 let view=viewSift(slot,1u);
 var d=0.0;
 for(var k=0u;k<32u;k++){
  let delta=refValues[k]-binsSift(view,k,1u,false);
  let square=delta*delta;
  d=fma(1.0,d,square.x);d=fma(1.0,d,square.y);
  d=fma(1.0,d,square.z);d=fma(1.0,d,square.w);
  if(d>=best){break;}
 }
 return d;
}
`;
}
