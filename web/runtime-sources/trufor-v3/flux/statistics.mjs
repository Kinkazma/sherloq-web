import {nativeStrip} from './decoder.mjs';
import {checkAbort} from '../../unified-engine/src/errors.js';

const inputs=`
@group(0) @binding(0) var<storage,read> confidence:array<f32>;
@group(0) @binding(1) var<storage,read> delta:array<f32>;
@group(0) @binding(2) var<storage,read> logWeight:array<f32>;`;

// Materialize Mul before ReduceSum, as in the original kernels. Fusing
// a multiply into the accumulating add changes the second moment.
const moments=inputs+`
@group(0) @binding(3) var<storage,read_write> terms:array<vec4f>;
@group(0) @binding(4) var<uniform> p:array<vec4u,2>;
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id:vec3u){
  if(id.x>=p[0].w){return;}
  let i=id.y*p[0].w+id.x;
  let x=vec2f(confidence[i],delta[i]);
  let first=exp(vec2f(bitcast<f32>(p[1].x),logWeight[i]))*x;
  terms[i]=vec4f(first,first*x);
}`;

// Keep the four reductions per field in the original order:
// -logsumexp(log(w)-x), logsumexp(log(w)+x), E[x], E[x²].
// Lane i visits global pixel i, i+256, ... regardless of the strip height.
const reduce=inputs+`
@group(0) @binding(3) var<storage,read_write> state:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> result:array<vec4f>;
@group(0) @binding(5) var<storage,read> terms:array<vec4f>;
@group(0) @binding(6) var<uniform> p:array<vec4u,2>;
var<workgroup> tmp:array<vec4f,256>;
@compute @workgroup_size(256)
fn main(@builtin(local_invocation_index) lane:u32,@builtin(workgroup_id) id:vec3u){
  let start=p[0].x;
  let count=p[0].y;
  let total=p[0].z;
  let pos=lane+256u*id.x;
  var s=state[pos];
  for(var i=(lane+256u-start%256u)%256u;i<count;i+=256u){
    var x=confidence[i];
    var lw=bitcast<f32>(p[1].x);
    if(id.x==1u){
      x=delta[i];
      lw=logWeight[i];
    }
    let t=terms[i];
    s+=vec4f(exp(lw-x),exp(lw+x),t[id.x],t[2u+id.x]);
  }
  state[pos]=s;
  if(start+count!=total){return;}
  tmp[lane]=s;
  workgroupBarrier();
  var n=min(256u,total);
  while(n>1u){
    let halfSize=(n+1u)/2u;
    if(lane<n/2u){tmp[lane]+=tmp[lane+halfSize];}
    n=halfSize;
    workgroupBarrier();
  }
  if(lane==0u){
    let v=tmp[0];
    result[id.x]=vec4f(-log(v.x),log(v.y),v.zw);
  }
}`;

// ONNX Runtime Web 1.30 runs LogSoftmax in Wasm. Match MLAS's four FP32
// accumulators, horizontal reduction and final 0..3 elements, continuing
// across the original flattened image. A Float64 sum shifts the classifier.
async function logSum(confidence,maximum,step,signal){
  const {w,h}=confidence,limit=w*h-w*h%4,f=Math.fround;
  const sums=new Float32Array(4);
  let tail=0;
  for(let y=0;y<h;){
    const n=Math.min(h-y,await step());
    const row=await confidence.borrow(y,n);
    try{
      const v=row.data;
      for(let i=0;i<v.length;i++){
        const j=y*w+i;
        const term=f(Math.exp(f(v[i]-maximum)));
        if(j<limit)sums[j%4]+=term;
        else{
          if(j===limit)tail=f(f(sums[0]+sums[2])+f(sums[1]+sums[3]));
          tail=f(tail+term);
        }
      }
    }finally{row.release();}
    checkAbort(signal);
    y+=n;
  }
  const sum=limit===h*w?f(f(sums[0]+sums[2])+f(sums[1]+sums[3])):tail;
  return f(Math.log(sum));
}

export async function finish(ctx,width,height,{loc,conf,activation}){
  const {stores,rows,gpu}=ctx;
  const map=await stores.create(height,width),confidence=await stores.create(height,width);
  const step=()=>rows(width,{copies:28,halo:4});
  const state=gpu.tensor([2,256,4]),features=gpu.tensor([1,8]);
  const params=new Uint32Array(8),bits=new Float32Array(params.buffer);
  const length=width*height;
  let maximum=-Infinity;
  // Reuse the unpublished confidence bank for ONNX Log(Sigmoid). This is
  // exactly the operand of the global LogSoftmax, including GPU rounding.
  for(let top=0;top<height;){
    const n=Math.min(await step(),height-top);
    const b=await nativeStrip(ctx,conf,width,height,top,n);
    const [l]=await gpu.run('logconf',b);
    gpu.drop(b);
    await gpu.read(l,v=>{
      for(let i=0;i<v.length;i++)maximum=Math.max(maximum,v[i]);
      return confidence.write(top,v);
    });
    gpu.drop(l);
    ctx.progress('statistics',0,top+n,height);
    top+=n;
  }
  if(!Number.isFinite(maximum))throw Error('Invalid V3 confidence normalization');
  const normalizer=await logSum(confidence,maximum,step,ctx.signal);
  bits[4]=-Math.log(length);
  for(let top=0;top<height;){
    const n=Math.min(await step(),height-top);
    // Finish the two FP32 subtractions before the WebGPU reductions. Metal
    // can otherwise reassociate them with each other and with the logits.
    const l=await gpu.upload([n*width],async v=>{
      await confidence.read(top,v);
      for(let i=0;i<v.length;i++)v[i]=Math.fround(v[i]-maximum)-normalizer;
    },0);
    const a=await nativeStrip(ctx,loc,width,height,top,n);
    const b=await nativeStrip(ctx,conf,width,height,top,n);
    const [m,p,d]=await gpu.run('maps',a,b);
    gpu.drop(a);
    params.set([top*width,n*width,length,width]);
    const terms=gpu.fullOutput('terms',[n,width,4]);
    await gpu.compute('moments',moments,[b,d,l,terms],params,Math.ceil(width/64),n);
    await gpu.compute('global score',reduce,[b,d,l,state,features,terms],params,2);
    gpu.drop(terms,d,l,b);
    await gpu.read(m,v=>{
      ctx.fields.map.append(v,top*width);
      return map.write(top,v);
    });
    await gpu.read(p,v=>{
      ctx.fields.confidence.append(v,top*width);
      return confidence.write(top,v);
    });
    gpu.drop(m,p);
    ctx.progress('statistics',1,top+n,height);
    top+=n;
  }
  gpu.drop(state);
  const [result]=await gpu.run('score',features);
  let score;
  await gpu.read(result,v=>{score=v[0];});
  gpu.drop(features,result);
  if(!Number.isFinite(score))throw Error('Invalid V3 score');
  return {score,map:map.data,confidence:confidence.data,activation:activation.data};
}
