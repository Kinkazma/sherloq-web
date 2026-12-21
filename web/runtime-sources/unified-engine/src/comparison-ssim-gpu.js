import "../../runtime-context.js?v=0.33.3";
import {comparisonGpuBoundaryError} from './comparison-gpu-errors.js';
import {GPU_POSITIVE_F64_WGSL} from './gpu-f64-positive.js';
import {EngineError,requireValue,checkAbort,controlCheckpoint} from './errors.js';
import {getExecutionScheduler} from './execution-scheduler.js';
import {requestStorageDevice} from './gpu-limits.js';
// Bit patterns from the pinned OpenCV4.11 getGaussianKernel(11,1.5,CV_64F).
// Reconstructed by scripts/build-comparison-ssim-kernel.py, never a f32 kernel.
const kernelBits=Uint32Array.from([3039436142,1062263126,451257781,1065295840,1977106278,1067609777,3907617816,1069285135,4113242611,1070285763,178819775,1070663254,4113242611,1070285763,3907617816,1069285135,1977106278,1067609777,451257781,1065295840,3039436142,1062263126]);
export const ssimGaussian64Shader=GPU_POSITIVE_F64_WGSL+`
@group(0)@binding(0)var<storage,read> input:array<vec2<u32>>;
@group(0)@binding(1)var<storage,read> weights:array<vec2<u32>>;
@group(0)@binding(2)var<storage,read_write> error:array<atomic<u32>>;
@group(0)@binding(3)var<storage,read_write> output:array<vec2<u32>>;
@group(0)@binding(4)var<uniform> shape:vec4<u32>;
fn reflect(at:i32,length:u32)->u32{if(length==1u){return 0u;}let period=i32(length*2u-2u);var v=at%period;if(v<0){v+=period;}if(v>=i32(length)){v=period-v;}return u32(v);}
fn muladd(a:vec2<u32>,b:vec2<u32>,c:vec2<u32>)->vec2<u32>{let result=positiveFma64(a,b,c);if(result.z!=0u){atomicOr(&error[0],1u);}return result.xy;}
@compute@workgroup_size(128)fn horizontal(@builtin(global_invocation_id)gid:vec3<u32>){let i=gid.x;if(i>=shape.x*shape.y){return;}if(shape.x==1u){output[i]=input[i];return;}let x=i%shape.x;let y=i/shape.x;var sum=vec2<u32>(0u);for(var j=0u;j<11u;j++){sum=muladd(input[y*shape.x+reflect(i32(x)+i32(j)-5,shape.x)],weights[j],sum);}output[i]=sum;}
@compute@workgroup_size(128)fn vertical(@builtin(global_invocation_id)gid:vec3<u32>){let i=gid.x;if(i>=shape.x*shape.y){return;}if(shape.y==1u){output[i]=input[i];return;}let x=i%shape.x;let y=i/shape.x;var sum=muladd(input[i],weights[5],vec2<u32>(0u));for(var j=1u;j<=5u;j++){let above=input[reflect(i32(y)-i32(j),shape.y)*shape.x+x];let below=input[reflect(i32(y)+i32(j),shape.y)*shape.x+x];let pair=muladd(above,vec2<u32>(0u,1072693248u),below);sum=muladd(pair,weights[5u+j],sum);}output[i]=sum;}
`;
export function ssimGaussianGpuPlan(width,height,limits){
 requireValue(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&width*height<=1048576,'Invalid bounded SSIM Gaussian geometry.');const bytes=width*height*8,groups=Math.ceil(width*height/128),binding=Math.min(limits.maxStorageBufferBindingSize,limits.maxBufferSize);
 if(bytes>binding||groups>limits.maxComputeWorkgroupsPerDimension)throw new EngineError('GPU_LIMIT','SSIM Gaussian exceeds GPU geometry.');return{bytes,groups,temporaryBytes:bytes*6+256};
}
export async function createSsimGaussianGpu({budget,scheduler=getExecutionScheduler(budget)}={}){
 requireValue(budget?.reserve,'SSIM GPU requires its shared budget.');let adapter;try{adapter=await globalThis.navigator?.gpu?.requestAdapter({powerPreference:'high-performance'});}catch(error){throw comparisonGpuBoundaryError(error);}if(!adapter)throw new EngineError('GPU_UNAVAILABLE','SSIM WebGPU unavailable.');
 let device,credit,pipelines,disposed=false,busy=false,lost=false,pending,closing,retired=false,deviceDestroyed=false;const life=new AbortController(),metrics={calls:0,pixels:0,milliseconds:0};
 try{credit=budget.reserve(4*1024**2);device=await requestStorageDevice(adapter,{desiredBytes:8*1048576,label:'ssim-binary64'});device.lost.then(()=>lost=true);}catch(error){device?.destroy();credit?.();throw comparisonGpuBoundaryError(error);}
 return{
  async run(input,width,height,{signal,bands}={}){
   if(disposed)throw new EngineError('DISPOSED','SSIM GPU is closed.');if(busy)throw new EngineError('BUSY','SSIM GPU is busy.');if(lost)throw new EngineError('GPU_FAILED','SSIM GPU device lost.');
   const combined=signal?AbortSignal.any([signal,life.signal]):life.signal;checkAbort(combined);const plan=ssimGaussianGpuPlan(width,height,device.limits);requireValue(input instanceof Float64Array&&input.byteLength===plan.bytes,'Invalid SSIM Gaussian binary64 input.');
   busy=true;let finish;pending=new Promise(r=>finish=r);const started=performance.now(),buffers=[],backings=[];let release,resultRelease,resultBacking,lease,operation,scopes=0,series,queueUsed=false,mapping,read,errorRead,returned=false,failed=false,gpuBoundary=false;
   try{
    let stamp=performance.now();for(let i=0;i<input.length;i++){const v=input[i];requireValue(Number.isFinite(v)&&v>=0&&!Object.is(v,-0)&&(v===0||v>=2**-300)&&v<=65536,'SSIM Gaussian requires its admitted positive domain.');if((i&8191)===0&&performance.now()-stamp>8){await controlCheckpoint(combined);stamp=performance.now();}}
    if(bands){
      series=bands.take(device,width+'/'+height,plan.temporaryBytes,n=>budget.reserve(n));
      release=series.release;
      for(const entry of series.entries){buffers.push(entry.buffer);backings.push(entry.release);}
    }else release=budget.reserve(plan.temporaryBytes);
    resultRelease=budget.reserve(plan.bytes);operation=budget.beginOperation?.({owner:'comparison',id:'ssim-binary64/gaussian'});lease=await scheduler.acquire({cpu:0,gpu:1,signal:combined,resourceOwner:'comparison',operation,label:'ssim-exact-binary64-gaussian'});gpuBoundary=true;device.pushErrorScope('validation');device.pushErrorScope('out-of-memory');scopes=2;
    if(!pipelines){const module=device.createShaderModule({code:ssimGaussian64Shader}),info=await module.getCompilationInfo();if(info.messages.some(v=>v.type==='error'))throw new EngineError('GPU_FAILED',info.messages.filter(v=>v.type==='error').map(v=>v.message).join('\n'));const horizontal=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'horizontal'}}),vertical=await device.createComputePipelineAsync({layout:'auto',compute:{module,entryPoint:'vertical'}});pipelines={horizontal,vertical};}
    const fresh=(size,usage)=>{const b=device.createBuffer({size,usage});buffers.push(b);backings.push(budget.registerBacking?.('gpu',size,{owner:'comparison',label:'ssim-exact-gaussian'}));return b;};
    const make=(size,usage)=>{
      if(series?.reused)return series.next(size,usage);
      const buffer=fresh(size,usage);
      series?.entries.push({buffer,bytes:size,usage,release:backings.at(-1)});
      return buffer;
    };
    const source=make(plan.bytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),horizontal=make(plan.bytes,GPUBufferUsage.STORAGE),out=make(plan.bytes,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC),weights=make(88,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST),uniform=make(16,GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST);read=make(plan.bytes,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST);
    const error=fresh(4,GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC);
    errorRead=fresh(4,GPUBufferUsage.MAP_READ|GPUBufferUsage.COPY_DST);
    device.queue.writeBuffer(source,0,input);queueUsed=true;
    if(!series?.reused){device.queue.writeBuffer(weights,0,kernelBits);device.queue.writeBuffer(uniform,0,Uint32Array.of(width,height,0,0));}
    const encoder=device.createCommandEncoder();for(const[pipeline,src,dst]of[[pipelines.horizontal,source,horizontal],[pipelines.vertical,horizontal,out]]){const pass=encoder.beginComputePass();pass.setPipeline(pipeline);pass.setBindGroup(0,device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[src,weights,error,dst,uniform].map((buffer,binding)=>({binding,resource:{buffer}}))}));pass.dispatchWorkgroups(plan.groups);pass.end();}encoder.copyBufferToBuffer(out,0,read,0,plan.bytes);encoder.copyBufferToBuffer(error,0,errorRead,0,4);checkAbort(combined);device.queue.submit([encoder.finish()]);operation?.setState('waiting-child');mapping=Promise.allSettled([read.mapAsync(GPUMapMode.READ),errorRead.mapAsync(GPUMapMode.READ)]);const mapped=await mapping;mapping=null;const refused=mapped.find(v=>v.status==='rejected');if(refused)throw refused.reason;checkAbort(combined);
    backings.push(budget.registerBacking?.('gpu-mapped',plan.bytes+4,{owner:'comparison',label:'ssim-exact-gaussian-map'}));if(new Uint32Array(errorRead.getMappedRange())[0])throw new EngineError('GPU_LIMIT','SSIM software binary64 arithmetic requested CPU fallback.');let data=new Float64Array(read.getMappedRange()).slice();resultBacking=budget.registerBacking?.('array-buffer',plan.bytes,{owner:'comparison',label:'ssim-exact-gaussian-result'});read.unmap();errorRead.unmap();
    const oom=await device.popErrorScope();scopes--;const invalid=await device.popErrorScope();scopes--;if(oom||invalid)throw new EngineError(oom?'MEMORY_ALLOCATION':'GPU_FAILED',(oom??invalid).message);checkAbort(combined);if(lost)throw new EngineError('GPU_FAILED','SSIM GPU device lost.');operation?.commit();returned=true;metrics.calls++;metrics.pixels+=input.length;let alive=true;return{data,release(){if(alive){alive=false;resultBacking?.();resultRelease();data=null;}}};
   }catch(error){failed=true;throw gpuBoundary?comparisonGpuBoundaryError(error,{signal:combined}):error;}finally{
    let cleanupFailed=false,cleanupError;const attempt=async action=>{try{await action();}catch(error){if(!cleanupFailed){cleanupFailed=true;cleanupError=error;}}};if(mapping)await attempt(()=>mapping);for(const r of[read,errorRead])if(r?.mapState==='mapped')await attempt(()=>r.unmap());if(queueUsed)await attempt(async()=>{try{await device.queue.onSubmittedWorkDone();}catch(error){device.destroy();lost=true;throw error;}});while(scopes-->0)await attempt(()=>device.popErrorScope());
    if(series&&returned&&!cleanupFailed&&!combined.aborted&&!lost&&!disposed){
      await attempt(()=>{
        if(series.keep()){
          buffers.splice(0,series.entries.length);
          backings.splice(0,series.entries.length);
        }
      });
    }
    for(const b of buffers)await attempt(()=>b.destroy());for(const free of backings)await attempt(()=>free?.());if(!returned||cleanupFailed){await attempt(()=>resultBacking?.());await attempt(()=>resultRelease?.());}await attempt(()=>release?.());await attempt(()=>lease?.release());await attempt(()=>operation?.release());busy=false;finish();metrics.milliseconds+=performance.now()-started;if(cleanupFailed&&!failed)throw cleanupError;
   }
  },get metrics(){return{...metrics};},dispose(){if(retired)return Promise.resolve();if(closing)return closing;disposed=true;life.abort();const task=(async()=>{await pending;await device.queue.onSubmittedWorkDone().catch(()=>{});if(!deviceDestroyed){device.destroy();deviceDestroyed=true;}pipelines=null;credit();retired=true;})();closing=task;void task.finally(()=>{if(closing===task)closing=null;}).catch(()=>{});return task;}
 };
}
