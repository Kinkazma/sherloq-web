import "../../runtime-context.js?v=0.33.3";
import {checkAbort,EngineError} from './errors.js';

// Four signed outgoing duals per pixel (E, S, SE, SW). Adjacent work items
// never write the same edge. The two dispatches form a global iteration.
const shader=`
struct Params {w:u32,n:u32,sigma:f32,eta:f32,lo:f32,inv:f32,seedScale:f32,pad:f32}
@group(0) @binding(0) var<uniform> p:Params;
@group(0) @binding(1) var<storage,read> level:array<u32>;
@group(0) @binding(2) var<storage,read> lut:array<vec4f>;
@group(0) @binding(3) var<storage,read_write> edge:array<vec4f>;
@group(0) @binding(4) var<storage,read_write> state:array<vec2f>;
@compute @workgroup_size(256)
fn seed(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=p.n){return;}
 state[i]=vec2f(((f32(level[i])-p.lo)*p.inv-0.5)*p.seedScale);
}
fn z(i:u32)->f32{return state[i].y;}
@compute @workgroup_size(256)
fn dual(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=p.n){return;}
 let x=i%p.w;let s=i+p.w;
 let idx=vec4u(i+1,s,s+1,s-1);
 let ok=vec4<bool>((x+1 < p.w),(s < p.n),(x+1 < p.w) && (s < p.n),(x > 0) && (s < p.n));
 let j=select(vec4u(i),idx,ok);
 let d=vec4i(vec4u(level[j.x],level[j.y],level[j.z],level[j.w]))-vec4i(i32(level[i]));
 let a=abs(d);
 let c0=lut[a.x];let c1=lut[a.y];let c2=lut[a.z];let c3=lut[a.w];
 let floorD=vec4f(c0.x,c1.x,c2.x,c3.x);
 let m=vec4f(1,1,0.70710678,0.70710678);
 let weight=m*vec4f(c0.y,c1.y,c2.y,c3.y);
 let f=m*vec4f(c0.z,c1.z,c2.z,c3.z);
 let targetD=vec4f(c0.w,c1.w,c2.w,c3.w);
 let signD=vec4f(sign(d));
 let q=edge[i]+p.sigma*(vec4f(z(j.x),z(j.y),z(j.z),z(j.w))-z(i));
 let b=(signD*q-p.sigma*floorD+f*(targetD-floorD))/(p.sigma+f);
 let slack=0.5*(b+sqrt(b*b+4*weight/(p.sigma+f)));
 edge[i]=q-signD*p.sigma*(floorD+slack);
}
@compute @workgroup_size(256)
fn primal(@builtin(global_invocation_id) id:vec3u){
 let i=id.x;if(i>=p.n){return;}
 let x=i%p.w;var force=dot(edge[i],vec4f(1));
 if(x>0){force-=edge[i-1].x;}
 if(i>=p.w){
  let j=i-p.w;force-=edge[j].y;
  if(x>0){force-=edge[j-1].z;}
  if(x+1<p.w){force-=edge[j+1].w;}
 }
 let old=state[i].x;let v=0.5+old+10*p.eta*force;
 // Reflect about 1/2, then solve the near logarithmic barrier exactly
 // while updating the far barrier by two fixed-point steps.
 let t=min(v,1-v);var y=clamp(t,0.,0.5);
 for(var k=0;k<2;k++){let a=t-p.eta/(1-y);y=0.5*(a+sqrt(a*a+4*p.eta));}
 let next=select(y,1-y,v>0.5)-0.5;state[i]=vec2f(next,2*next-old);
}`;

export function gpuRunner(budget){
 let device,pipes,bank;
 function empty(){
  if(!bank)return;
  for(const b of bank.buffers)b.destroy();
  for(const done of bank.retire)done();
  bank.free();bank=null;
 }
 function close(){empty();device?.destroy();device=pipes=null;}
 async function start(){
  if(pipes)return;
  const adapter=await globalThis.navigator?.gpu?.requestAdapter();
  if(!adapter||adapter.info?.isFallbackAdapter)throw new EngineError('GPU_UNAVAILABLE','Hardware WebGPU unavailable');
  device=await adapter.requestDevice();
  const current=device;
  current.lost.then(()=>{if(current===device)close();});
  const module=device.createShaderModule({code:shader});
  const layout=device.createBindGroupLayout({entries:[0,1,2,3,4].map(binding=>({
   binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:!binding?'uniform':binding<3?'read-only-storage':'storage'}
  }))});
  const pipelineLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
  const [dual,primal,seed]=await Promise.all(['dual','primal','seed'].map(entryPoint=>current.createComputePipelineAsync({layout:pipelineLayout,compute:{module,entryPoint}})));
  if(device!==current)throw new EngineError('GPU_LOST','WebGPU device lost');
  pipes={dual,primal,seed,layout};
 }
 async function solve(level,lut,w,sigma,steps,out,signal,stats,first,last,source){
  await start();checkAbort(signal);
  const d=device,n=level.length,groups=Math.ceil(n/256),u=GPUBufferUsage;
  if(n*16>d.limits.maxStorageBufferBindingSize||groups>d.limits.maxComputeWorkgroupsPerDimension)
   throw new EngineError('GPU_LIMIT','Mini working grid exceeds WebGPU limits');
  const sizes=[32,4*n,1048576,16*n,8*n,8*n];
  const usages=[u.UNIFORM,u.STORAGE,u.STORAGE,u.STORAGE,u.STORAGE|u.COPY_SRC,u.MAP_READ];
  let submitted=false,mapped=false,scopes=true;
  d.pushErrorScope('validation');d.pushErrorScope('out-of-memory');
  const pop=async()=>{
   scopes=false;
   const [oom,validation]=await Promise.all([d.popErrorScope(),d.popErrorScope()]);
   if(oom||validation)throw new EngineError(oom?'GPU_OUT_OF_MEMORY':'GPU_VALIDATION',(oom||validation).message);
  };
  try{
   if(bank&&bank.n<n)empty();
   if(!bank){
    bank={n,free:budget.reserve(sizes.reduce((a,b)=>a+b)),buffers:[],retire:[]};
    for(let i=0;i<sizes.length;i++){
     const buffer=d.createBuffer({size:sizes[i],usage:usages[i]|u.COPY_DST});
     bank.buffers.push(buffer);
     bank.retire.push(budget.registerBacking('gpu',sizes[i],{owner:'sherloq-mini',label:'GPU '+i,identity:buffer}));
    }
    bank.bind=d.createBindGroup({layout:pipes.layout,entries:bank.buffers.slice(0,5).map((buffer,binding)=>({binding,resource:{buffer}}))});
    stats.gpuCreated=sizes;
   }else stats.gpuReused=(stats.gpuReused||0)+6;
   const [params,levels,coeff,edge,state,read]=bank.buffers;
   const shape=new Uint32Array([w,n,0,0,0,0,0,0]);new Float32Array(shape.buffer).set([sigma,.006/sigma,stats.lo,1/(stats.hi-stats.lo),stats.seed],2);
   d.queue.writeBuffer(params,0,shape);
   if(bank.source?.deref()!==source||bank.offset!==level.byteOffset||bank.length!==n){
    d.queue.writeBuffer(levels,0,level);
    stats.levelUpload=(stats.levelUpload||0)+level.byteLength;
    if(typeof WeakRef==='function')bank.source=new WeakRef(source);
    bank.offset=level.byteOffset;bank.length=n;
   }
   if(!first||!bank.coefficients){
    d.queue.writeBuffer(coeff,0,lut);bank.coefficients=true;
    stats.lutUpload=(stats.lutUpload||0)+lut.byteLength;
   }
   const encoder=d.createCommandEncoder();
   encoder.clearBuffer(edge);
   const pass=encoder.beginComputePass();pass.setBindGroup(0,bank.bind);pass.setPipeline(pipes.seed);pass.dispatchWorkgroups(groups);
   for(let i=0;i<steps;i++){
    pass.setPipeline(pipes.dual);pass.dispatchWorkgroups(groups);
    pass.setPipeline(pipes.primal);pass.dispatchWorkgroups(groups);
   }
   // Read only the core. All overlapping halo rows retire on the device.
   const bytes=(last-first)*8;
   pass.end();encoder.copyBufferToBuffer(state,8*first,read,0,bytes);
   d.queue.submit([encoder.finish()]);submitted=true;
   const errors=pop();
   const result=await Promise.allSettled([errors,read.mapAsync(GPUMapMode.READ,0,bytes)]);
   if(d!==device)throw new EngineError('GPU_LOST','WebGPU device lost during readback');
   mapped=result[1].status==='fulfilled';
   for(const r of result)if(r.status==='rejected')throw r.reason;
   checkAbort(signal);
   const v=new Float32Array(read.getMappedRange(0,bytes));
   for(let i=first;i<last;i++)out[i]=0.5+v[2*(i-first)];
   stats.dispatches=(stats.dispatches||0)+1+2*steps;
   read.unmap();mapped=false;
  }finally{
   if(mapped)bank?.buffers[5].unmap();
   if(scopes)await pop();
   if(submitted&&signal?.aborted)await d.queue.onSubmittedWorkDone();
  }
 }
 async function run(level,lut,w,sigma,steps,out,signal,stats){
  try{
   await start();checkAbort(signal);
   const capacity=budget.limit-budget.total()+(bank?bank.free.bytes:0);
   const pixels=Math.min(Math.max(4194304,6*w*steps),device.limits.maxStorageBufferBindingSize/16,
    device.limits.maxComputeWorkgroupsPerDimension*256,(capacity-1048608)/36);
   const height=level.length/w,fit=Math.min(height,Math.floor(pixels/w));
   if(fit<height&&fit<=2*steps)throw new EngineError('GPU_LIMIT','Insufficient space for a WebGPU band');
   // Both outside edges need no halo. Equalize band storage so the first
   // allocation serves every dispatch, including the final short tail.
   const count=fit===height?1:Math.ceil((height-2*steps)/(fit-2*steps));
   const rows=Math.ceil((height+2*(count-1)*steps)/count);
   for(let band=0;band<count;band++){
    const a=band*(rows-2*steps),b=Math.min(height,a+rows);
    const first=band?steps:0,last=b-a-(band===count-1?0:steps);
    await solve(level.subarray(a*w,b*w),lut,w,sigma,steps,out.subarray(a*w,b*w),signal,stats,first*w,last*w,level);
    stats.bands=(stats.bands||0)+1;
   }
  }catch(e){close();throw e;}
 }
 return {run,start,empty,close};
}
