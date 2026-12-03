import "../runtime-context.js?v=0.33.3";
import {disposeGpuDeviceGracefully} from '../unified-engine/src/neural-worker-cleanup.js';
import {requestStorageDevice,storageDeviceLimits} from '../unified-engine/src/gpu-limits.js';
import {closeGpuErrorScopes} from '../unified-engine/src/gpu-error-scope.js';
import {copyTypedArray} from '../unified-engine/src/allocation.js';
import {EngineError,requireValue} from '../unified-engine/src/errors.js';
const DISPATCHES_PER_SUBMISSION=8;
/** Explicit IEEE fma sequence; affine multiply and add retain separate passes.
 * Program/weights are immutable for the lifetime of a loaded model. */
export async function createNoiseprintPlusGPU(){
 const adapter=await navigator.gpu?.requestAdapter({powerPreference:'high-performance'});if(!adapter)throw new EngineError('GPU_UNAVAILABLE','No WebGPU adapter.');
 const device=await requestStorageDevice(adapter),pipelines=new Map();
 let resident,arena,busy=false,disposed=false,lost;
 const metrics={bufferAllocations:0,uploadedWeightBytes:0,arenaReuses:0,submissions:0,hostFences:0};
 device.lost.then(info=>{lost=info.message||'Noiseprint++ GPU device lost.';});
 const clearArena=()=>{if(arena){for(const buffer of Object.values(arena.buffers))buffer.destroy();arena=null;}};
 const clearWeights=()=>{clearArena();if(resident){for(const buffer of resident.initializers.values())buffer.destroy();resident=null;}};
 const createBuffer=(size,data,usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST)=>{
  if(size>device.limits.maxBufferSize||((usage&GPUBufferUsage.STORAGE)&&size>device.limits.maxStorageBufferBindingSize))throw new EngineError('MEMORY_LIMIT','Noiseprint++ GPU binding exceeds the device limit.',{details:{admissionScope:'fixed',requestedBytes:size,maximumBytes:Math.min(device.limits.maxBufferSize,device.limits.maxStorageBufferBindingSize)}});
  const buffer=device.createBuffer({size:Math.max(4,size),usage});metrics.bufferAllocations++;
  try{if(data)device.queue.writeBuffer(buffer,0,data);return buffer;}catch(error){buffer.destroy();throw error;}
 };
 const declarations=`@group(0) @binding(0) var<storage,read> x:array<f32>; @group(0) @binding(1) var<storage,read> w:array<f32>; @group(0) @binding(2) var<storage,read> b:array<f32>; @group(0) @binding(3) var<storage,read_write> z:array<f32>; struct Params {x:u32,y:u32,z:u32,w:u32,fullWidth:u32,offsetX:u32,pad1:u32,pad2:u32}; @group(0) @binding(4) var<uniform> p:Params;`;
 async function pipeline(op,ci,co){
  const key=[op,ci,co].join('/');if(pipelines.has(key))return pipelines.get(key);
  const body=op==='Conv'?(co%4===0?"\n  let tiles=(p.x+3u)/4u;\n  let perChannel=tiles*p.y;\n  let c=4u*(id/perChannel);\n  let tileIndex=id%perChannel;\n  let r=tileIndex/tiles;\n  let col=4u*(tileIndex%tiles);\n  let n=p.x*p.y;\n  let globalCount=p.fullWidth*p.z;\n  let globalBase=(r+p.w)*p.fullWidth+col+p.offsetX;\n  let positions=vec4<u32>(globalBase)+vec4<u32>(0u,1u,2u,3u);\n  var core=positions<vec4<u32>(globalCount/64u*64u);\n  if(CO_VALUE<=16u && globalCount%1024u==0u){\n    core=(positions>=vec4<u32>(16u)) & (positions<vec4<u32>(globalCount-48u));\n  }\n  let bias0=vec4<f32>(b[c+0u]); var acc0=select(vec4<f32>(0.),bias0,core);\nlet bias1=vec4<f32>(b[c+1u]); var acc1=select(vec4<f32>(0.),bias1,core);\nlet bias2=vec4<f32>(b[c+2u]); var acc2=select(vec4<f32>(0.),bias2,core);\nlet bias3=vec4<f32>(b[c+3u]); var acc3=select(vec4<f32>(0.),bias3,core);\n  let start=i32(col)-1;\n  for(var ch=0u;ch<CI_VALUE;ch++){\n    for(var ky=0;ky<3;ky++){\n      let y=i32(r)+ky-1;\n      var v0=0.;\nvar v1=0.;\nvar v2=0.;\nvar v3=0.;\nvar v4=0.;\nvar v5=0.;\n      if(y>=0 && y<i32(p.y)){\n        let rowBase=ch*n+u32(y)*p.x;\n        if(start>=0 && start+5<i32(p.x)){\n          let base=rowBase+u32(start);\n          v0=x[base+0u];\nv1=x[base+1u];\nv2=x[base+2u];\nv3=x[base+3u];\nv4=x[base+4u];\nv5=x[base+5u];\n        }else{\n          if(start+0>=0 && start+0<i32(p.x)){v0=x[rowBase+u32(start+0)];}\nif(start+1>=0 && start+1<i32(p.x)){v1=x[rowBase+u32(start+1)];}\nif(start+2>=0 && start+2<i32(p.x)){v2=x[rowBase+u32(start+2)];}\nif(start+3>=0 && start+3<i32(p.x)){v3=x[rowBase+u32(start+3)];}\nif(start+4>=0 && start+4<i32(p.x)){v4=x[rowBase+u32(start+4)];}\nif(start+5>=0 && start+5<i32(p.x)){v5=x[rowBase+u32(start+5)];}\n        }\n      }\n      let stripe0=vec4<f32>(v0,v1,v2,v3);\nlet stripe1=vec4<f32>(v1,v2,v3,v4);\nlet stripe2=vec4<f32>(v2,v3,v4,v5);\nlet weightBase0=(((c+0u)*CI_VALUE+ch)*3u+u32(ky))*3u;\nacc0=fma(stripe0,vec4<f32>(w[weightBase0+0u]),acc0);\nacc0=fma(stripe1,vec4<f32>(w[weightBase0+1u]),acc0);\nacc0=fma(stripe2,vec4<f32>(w[weightBase0+2u]),acc0);\nlet weightBase1=(((c+1u)*CI_VALUE+ch)*3u+u32(ky))*3u;\nacc1=fma(stripe0,vec4<f32>(w[weightBase1+0u]),acc1);\nacc1=fma(stripe1,vec4<f32>(w[weightBase1+1u]),acc1);\nacc1=fma(stripe2,vec4<f32>(w[weightBase1+2u]),acc1);\nlet weightBase2=(((c+2u)*CI_VALUE+ch)*3u+u32(ky))*3u;\nacc2=fma(stripe0,vec4<f32>(w[weightBase2+0u]),acc2);\nacc2=fma(stripe1,vec4<f32>(w[weightBase2+1u]),acc2);\nacc2=fma(stripe2,vec4<f32>(w[weightBase2+2u]),acc2);\nlet weightBase3=(((c+3u)*CI_VALUE+ch)*3u+u32(ky))*3u;\nacc3=fma(stripe0,vec4<f32>(w[weightBase3+0u]),acc3);\nacc3=fma(stripe1,vec4<f32>(w[weightBase3+1u]),acc3);\nacc3=fma(stripe2,vec4<f32>(w[weightBase3+2u]),acc3);\n    }\n  }\n  let result0=select(acc0+bias0,acc0,core); let outBase0=(c+0u)*n+r*p.x+col;\nif(col+0u<p.x){z[outBase0+0u]=result0.x;}\nif(col+1u<p.x){z[outBase0+1u]=result0.y;}\nif(col+2u<p.x){z[outBase0+2u]=result0.z;}\nif(col+3u<p.x){z[outBase0+3u]=result0.w;}\nlet result1=select(acc1+bias1,acc1,core); let outBase1=(c+1u)*n+r*p.x+col;\nif(col+0u<p.x){z[outBase1+0u]=result1.x;}\nif(col+1u<p.x){z[outBase1+1u]=result1.y;}\nif(col+2u<p.x){z[outBase1+2u]=result1.z;}\nif(col+3u<p.x){z[outBase1+3u]=result1.w;}\nlet result2=select(acc2+bias2,acc2,core); let outBase2=(c+2u)*n+r*p.x+col;\nif(col+0u<p.x){z[outBase2+0u]=result2.x;}\nif(col+1u<p.x){z[outBase2+1u]=result2.y;}\nif(col+2u<p.x){z[outBase2+2u]=result2.z;}\nif(col+3u<p.x){z[outBase2+3u]=result2.w;}\nlet result3=select(acc3+bias3,acc3,core); let outBase3=(c+3u)*n+r*p.x+col;\nif(col+0u<p.x){z[outBase3+0u]=result3.x;}\nif(col+1u<p.x){z[outBase3+1u]=result3.y;}\nif(col+2u<p.x){z[outBase3+2u]=result3.z;}\nif(col+3u<p.x){z[outBase3+3u]=result3.w;}":"\n  let tiles=(p.x+3u)/4u;\n  let perChannel=tiles*p.y;\n  let c=id/perChannel;\n  let tileIndex=id%perChannel;\n  let r=tileIndex/tiles;\n  let col=4u*(tileIndex%tiles);\n  let n=p.x*p.y;\n  let globalCount=p.fullWidth*p.z;\n  let globalBase=(r+p.w)*p.fullWidth+col+p.offsetX;\n  let positions=vec4<u32>(globalBase)+vec4<u32>(0u,1u,2u,3u);\n  var core=positions<vec4<u32>(globalCount/64u*64u);\n  if(CO_VALUE<=16u && globalCount%1024u==0u){\n    core=(positions>=vec4<u32>(16u)) & (positions<vec4<u32>(globalCount-48u));\n  }\n  let bias=vec4<f32>(b[c]);\n  var acc=select(vec4<f32>(0.),bias,core);\n  let start=i32(col)-1;\n  for(var ch=0u;ch<CI_VALUE;ch++){\n    for(var ky=0;ky<3;ky++){\n      let y=i32(r)+ky-1;\n      var v0=0.;\nvar v1=0.;\nvar v2=0.;\nvar v3=0.;\nvar v4=0.;\nvar v5=0.;\n      if(y>=0 && y<i32(p.y)){\n        let rowBase=ch*n+u32(y)*p.x;\n        if(start>=0 && start+5<i32(p.x)){\n          let base=rowBase+u32(start);\n          v0=x[base+0u];\nv1=x[base+1u];\nv2=x[base+2u];\nv3=x[base+3u];\nv4=x[base+4u];\nv5=x[base+5u];\n        }else{\n          if(start+0>=0 && start+0<i32(p.x)){v0=x[rowBase+u32(start+0)];}\nif(start+1>=0 && start+1<i32(p.x)){v1=x[rowBase+u32(start+1)];}\nif(start+2>=0 && start+2<i32(p.x)){v2=x[rowBase+u32(start+2)];}\nif(start+3>=0 && start+3<i32(p.x)){v3=x[rowBase+u32(start+3)];}\nif(start+4>=0 && start+4<i32(p.x)){v4=x[rowBase+u32(start+4)];}\nif(start+5>=0 && start+5<i32(p.x)){v5=x[rowBase+u32(start+5)];}\n        }\n      }\n      let weightBase=((c*CI_VALUE+ch)*3u+u32(ky))*3u;\n      acc=fma(vec4<f32>(v0,v1,v2,v3),vec4<f32>(w[weightBase+0u]),acc);\nacc=fma(vec4<f32>(v1,v2,v3,v4),vec4<f32>(w[weightBase+1u]),acc);\nacc=fma(vec4<f32>(v2,v3,v4,v5),vec4<f32>(w[weightBase+2u]),acc);\n    }\n  }\n  let result=select(acc+bias,acc,core);\n  let outBase=c*n+r*p.x+col;\n  if(col+0u<p.x){z[outBase+0u]=result.x;}\nif(col+1u<p.x){z[outBase+1u]=result.y;}\nif(col+2u<p.x){z[outBase+2u]=result.z;}\nif(col+3u<p.x){z[outBase+3u]=result.w;}").replaceAll('CI_VALUE',ci+'u').replaceAll('CO_VALUE',co+'u'):
   op==='Relu'?'z[id]=max(x[id],0.);':op==='Mul'?'z[id]=x[id]*w[id/(p.x*p.y)];':'z[id]=x[id]+w[id/(p.x*p.y)];';
  const module=device.createShaderModule({code:declarations+`@compute @workgroup_size(128) fn main(@builtin(global_invocation_id) gid:vec3<u32>){let id=gid.x+gid.y*65535u*128u;if(id>=${op==='Conv'?'((p.x+3u)/4u)':'p.x'}*p.y*${op==='Conv'&&co%4===0?co/4:co}u){return;}`+body+'}'});
  const value=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'main'}});pipelines.set(key,value);return value;
 }
 let gracefulDisposal;
 return {
  async run(program,weights,input,{globalHeight=input.dims[2],offsetY=0,globalWidth=input.dims[3],offsetX=0}={}){
   if(disposed)throw new EngineError('DISPOSED','Noiseprint++ GPU disposed.');
   if(lost)throw new EngineError('NEURAL_EXECUTION',lost);
   if(busy)throw new EngineError('BUSY','Noiseprint++ GPU already executing.');
   const count=d=>d.reduce((a,b)=>a*b,1),[batch,,h,w]=input.dims;
   requireValue(batch===1,'Noiseprint++ requires a single image.');
   busy=true;device.pushErrorScope('validation');device.pushErrorScope('out-of-memory');let scoped=true,success=false;
   try{
    if(resident?.program!==program||resident.weights!==weights){
     clearWeights();resident={program,weights,initializers:new Map()};
     for(const [name,t]of Object.entries(program.initializers)){resident.initializers.set(name,createBuffer(count(t.dims)*4,weights.subarray(t.offset,t.offset+count(t.dims))));metrics.uploadedWeightBytes+=count(t.dims)*4;}
    }
    const initializers=resident.initializers,plan=[],capacities=[input.data.byteLength,4];let ci=input.dims[1];
    for(const [index,node]of program.nodes.entries()){
     const co=node.op==='Conv'?program.initializers[node.inputs[1]].dims[0]:ci,size=co*h*w*4;
     plan.push({node,ci,co});capacities[(index+1)%2]=Math.max(capacities[(index+1)%2],size);ci=co;
    }
    requireValue(ci===1&&plan.length>0,'Noiseprint++ must produce one output channel.');
    // Two alternating arenas bound activation memory independent of graph
    // depth. Ordered compute passes preserve every operator's rounding point.
    const bytes=h*w*4;
    if(!arena||arena.capacities.some((size,i)=>size<capacities[i])||arena.readBytes<bytes){
     // Previous useful jobs completed readback. Retire before growth so old
     // and new activation arenas never coexist at an unaccounted memory peak.
     clearArena();arena={capacities,readBytes:bytes,buffers:{}};
     for(let i=0;i<2;i++)arena.buffers['activation'+i]=createBuffer(capacities[i],undefined,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC);
     arena.buffers.params=createBuffer(32,undefined,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);
     arena.buffers.zero=createBuffer(256,new Float32Array(64));
     arena.buffers.read=createBuffer(bytes,undefined,GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ);
    }else metrics.arenaReuses++;
    const activations=[arena.buffers.activation0,arena.buffers.activation1],{params,zero,read}=arena.buffers;
    device.queue.writeBuffer(activations[0],0,input.data);
    device.queue.writeBuffer(params,0,Uint32Array.of(w,h,globalHeight,offsetY,globalWidth,offsetX,0,0));
    let encoder=device.createCommandEncoder();
    for(const [index,{node,ci,co}]of plan.entries()){
     const current=activations[index%2],output=activations[(index+1)%2],kernel=await pipeline(node.op,ci,co);
     const entries=[current,initializers.get(node.inputs[1])??zero,initializers.get(node.inputs[2])??zero,output,params].map((b,binding)=>({binding,resource:{buffer:b}}));
     // Only declare resources actually read by a shader in its inferred layout.
     const bindings=node.op==='Conv'?[0,1,2,3,4]:node.op==='Relu'?[0,3,4]:[0,1,3,4];
     const bind=device.createBindGroup({layout:kernel.getBindGroupLayout(0),entries:entries.filter(e=>bindings.includes(e.binding))}),pass=encoder.beginComputePass();pass.setPipeline(kernel);pass.setBindGroup(0,bind);const groups=Math.ceil((node.op==='Conv'&&co%4===0?co/4:co)*h*(node.op==='Conv'?Math.ceil(w/4):w)/128);pass.dispatchWorkgroups(Math.min(groups,65535),Math.ceil(groups/65535));pass.end();
     if((index+1)%DISPATCHES_PER_SUBMISSION===0&&index+1<plan.length){
      // Queue order supplies dependencies; only the final CPU consumer waits.
      // One bounded model job is in flight, with no synthetic warm-up.
      device.queue.submit([encoder.finish()]);metrics.submissions++;encoder=device.createCommandEncoder();
     }
    }
    encoder.copyBufferToBuffer(activations[plan.length%2],0,read,0,bytes);device.queue.submit([encoder.finish()]);metrics.submissions++;await read.mapAsync(GPUMapMode.READ,0,bytes);let data;try{data=copyTypedArray(new Float32Array(read.getMappedRange(0,bytes)),{label:'neural-gpu-readback'});}finally{read.unmap();}
    scoped=false;const failure=await closeGpuErrorScopes(device,{label:'noiseprint-plus-gpu.js',validationCode:'NEURAL_EXECUTION'});if(failure)throw failure;
    success=true;return {data,dims:[1,1,h,w],metrics:{...metrics}};
   }catch(error){if(scoped){scoped=false;throw await closeGpuErrorScopes(device,{cause:error,label:'noiseprint-plus-gpu.js',validationCode:'NEURAL_EXECUTION'});}throw error;}finally{if(!success)clearWeights();try{if(scoped){await device.popErrorScope();await device.popErrorScope();}}finally{busy=false;}}
  },get residentBytes(){return [...(resident?.initializers?.values()??[]),...Object.values(arena?.buffers??{})].reduce((total,b)=>total+b.size,0);},get metrics(){return {...metrics,deviceLimits:storageDeviceLimits(device)};},disposeGracefully(){if(busy)return Promise.reject(new EngineError('BUSY','An active Noiseprint++ GPU job cannot be disposed cooperatively.'));return gracefulDisposal??=(async()=>{disposed=true;const actions=[...[...new Set([...(resident?.initializers?.values()??[]),...Object.values(arena?.buffers??{})])].map(buffer=>()=>buffer.destroy()),()=>{arena=null;resident=null;pipelines.clear();}];return disposeGpuDeviceGracefully(device,actions);})();},dispose(){if(disposed)return;disposed=true;clearWeights();pipelines.clear();device.destroy();}
 };
}
