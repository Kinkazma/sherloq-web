import "../../runtime-context.js?v=0.33.3";
import {createProxyController} from '../vendor/frozen-sherloq7c183/experiments/proxy7c-core.mjs';
import {resampleSourceToU16} from '../vendor/frozen-sherloq7c183/experiments/resample-rgb16.mjs';
import {createResidentMemoryPolicy,createResidentRgb16,createResidentOutput} from '../vendor/frozen-sherloq7c183/engine/src/sherloq7c-resident-memory.js';
import {checkAbort,createCooperator,requireValue} from './errors.js';
import {allocateOwnedTypedArray} from './allocation.js';
import {displayGeometry} from './display-sampling.js';
import {gpuRunner} from './sherloq-mini-gpu.js';
import {cpuRunner} from './sherloq-mini-cpu.js';


const allocate=(budget,Type,n,label)=>allocateOwnedTypedArray(Type,n,{budget,label,owner:'sherloq-mini'});

// The weighted contact histogram gives both robust scales and the global
// normalization without sorting edges or forming a sparse Hessian.
async function prepare(source,take,hist,pause){
 const {width:w,height:h}=source,n=w*h;
 const level=take(Uint32Array,n,'levels');
 let lo=65535,hi=0;
 for(let i=0;i<n;i++){
  const a=level[i]=source.maxAt(i);lo=Math.min(lo,a);hi=Math.max(hi,a);
  const x=i%w;
  if(x)hist[Math.abs(a-level[i-1])]++;
  if(i>=w){
   hist[Math.abs(a-level[i-w])]++;
   if(x)hist[Math.abs(a-level[i-w-1])]+=Math.SQRT1_2;
   if(x+1<w)hist[Math.abs(a-level[i-w+1])]+=Math.SQRT1_2;
  }
  if(!(i&65535))await pause();
 }
 let total=0,weak=0,median=0,sum=0,normal=0;
 for(let i=1;i<=hi-lo;i++)total+=hist[i];
 for(let i=1;i<=hi-lo;i++){
  sum+=hist[i];if(!weak&&sum>=.01*total)weak=i;
  if(sum>=.5*total){median=i;break;}
 }
 for(let i=1;i<=hi-lo;i++)normal+=hist[i]*Math.sqrt(i/(i+median));
 return {level,lo,hi,flat:hist[0]/(total+hist[0]||1),uniformGap:total>0&&hist[median]===total,weak,median,scale:normal?n/normal:0};
}
function coefficients(lut,{weak,median,scale,hi,lo},micro){
 const gain=Math.max(4*16**micro,(.5+7.5*micro)*257/weak);
 for(let i=1;i<=hi-lo;i++){
  const d=i/65535,w=scale*Math.sqrt(i/(i+median)),t=gain*d/(1+(gain-1)*d);
  lut[4*i]=.1*d;lut[4*i+1]=w;lut[4*i+2]=20*w/(1+(i/(8*weak))**4)/(t*t);lut[4*i+3]=t;
 }
}

// Display downsampling never needs the intermediate RGB of skipped pixels.
// A single scratch row handles segmented 16-bit inputs. Only the displayed
// pixels cross the worker boundary. Native windows keep the original reader.
async function samplePreview(source,pair,scalar,g,budget,signal){
 const pause=createCooperator(signal),{width,height,step}=g;
 checkAbort(signal);
 const release=source.retain();pair.retain();
 let output,row;
 try{
  output=allocate(budget,Uint8Array,3*width*height,'display RGB8');
  const flat=source.data;
  if(!flat)row=allocate(budget,Uint16Array,3*g.w,'display scanline');
  for(let y=0;y<height;y++){
   const first=(g.y+y*step)*source.width+g.x;
   const samples=flat||source.readRgb16Span(row.data,3*first);
   let pos=flat?3*first:0;
   for(let x=0;x<width;x++,pos+=3*step){
    const a=samples[pos],b=samples[pos+1],c=samples[pos+2],v=Math.max(a,b,c)/65535;
    const gain=v?scalar(first+x*step)/v:0,i=3*(y*width+x);
    output.data[i]=Math.round(a*gain/257);
    output.data[i+1]=Math.round(b*gain/257);
    output.data[i+2]=Math.round(c*gain/257);
   }
   if(!(y&31))await pause();
  }
  checkAbort(signal);
  const pixels={width,height,format:'rgb8',data:output.data};
  return {pixels,metrics:{sourceBytes:6*height*(flat?width:g.w)+8*width*height},
   release:output.release};
 }catch(e){output?.release();throw e;}
 finally{row?.release();pair.drop();release();}
}

// Each resolution owns a private cache, keyed by immutable source in the
// proxy controller. A retained window owner pins both endpoints even after
// eviction. Only the result's scalar reader depends on revelation.
export function createMini(budget,allowGPU,parentBudget){
 const gpu=gpuRunner(budget),cpu=cpuRunner(budget);
 let active=false,retireCache;
 const unregister=parentBudget?.registerReclaimer?.(()=>{
  if(!active){gpu.empty();cpu.clear();retireCache?.();}
 },{owner:'sherloq-mini',label:'idle workspaces and endpoints'});
 function createEngine(){
  let prepared,zero,lut,provider;
  const pairs=new Map(),storage=[];
  function take(Type,n,label){
   const a=allocate(budget,Type,n,label);storage.push(a);return a.data;
  }
  function evict(){
   const [key,pair]=pairs.entries().next().value;
   pairs.delete(key);pair.drop();
  }
  function clear(){
   while(pairs.size)evict();
   for(const a of storage)a.release();storage.length=0;
   prepared=zero=lut=provider=null;
  }
  async function run(source,{micro=0,revelation=0,backend='auto'},{signal,onProgress,preview}){
   requireValue([micro,revelation].every(x=>Number.isFinite(x)&&x>=0&&x<=1)&&['cpu','auto','webgpu'].includes(backend),'Invalid Sherloq-Mini settings.');
   requireValue(allowGPU||backend!=='webgpu','WebGPU disabled.');
   const pause=createCooperator(signal),start=performance.now(),w=source.width,n=w*source.height;
   checkAbort(signal);
   if(provider!==backend){clear();provider=backend;}
   const stats={solves:0,sourceHit:!!prepared,pairHit:pairs.has(micro),zeroHit:!!zero};
   let owner;
   try{
    let pair=pairs.get(micro);
    if(pair){pairs.delete(micro);pairs.set(micro,pair);}
    else{
     if(backend==='cpu')gpu.empty();
     while(pairs.size&&(pairs.size>=3||budget.limit-budget.total()<12*n+2**20))evict();
     if(budget.limit-budget.total()<16*n+2**21){gpu.empty();cpu.clear();}
     let initialization;
     if(!prepared){
      const hist=allocate(budget,Float64Array,65536,'contacts');
      try{
       // Compile independent kernels while reducing the source. Never leave a
       // pending device request behind on cancellation or admission failure.
       const [setup,wasm,input]=await Promise.allSettled([
        allowGPU&&backend!=='cpu'?gpu.start():null,
        cpu.preload(),prepare(source,take,hist.data,pause)
       ]);
       checkAbort(signal);
       if(input.status==='rejected')throw input.reason;
       if(wasm.status==='rejected')throw wasm.reason;
       if(setup.status==='rejected'){initialization=setup.reason;gpu.close();}
       prepared=input.value;
      }finally{hist.release();}
     }
     const p=prepared,{lo,hi,level}=p,span=hi-lo;
     // Long ramps need a smaller primal step. On broad plateaus the
     // neutral seed avoids amplifying an arbitrary near-constant input.
     const ramp=p.uniformGap&&span>32*p.median;
     const plateau=p.flat>.35&&!ramp;
     const steps=plateau?192:144,sigma=ramp?240:plateau&&!p.uniformGap?90:18;
     Object.assign(stats,{seed:plateau?0:.95,flat:p.flat,steps,sigma,lo,hi,prepareMs:performance.now()-start});
     onProgress?.({phase:'sherloq-mini',fraction:.14});
     owner=allocate(budget,Float32Array,2*n,'revelation endpoints');
     const base=owner.data.subarray(0,n),full=owner.data.subarray(n);
     let actual='cpu',fallback=null;
     if(!span){base.fill(lo/65535);full.fill(lo/65535);}
     else{
      lut??=take(Float32Array,4*(span+1),'coefficients');
      const solve=async(m,out)=>{
       coefficients(lut,p,m);
       stats.solves++;checkAbort(signal);
       if(allowGPU&&backend!=='cpu'&&!fallback){
        try{if(initialization)throw initialization;await gpu.run(level,lut,w,sigma,steps,out,signal,stats);actual='webgpu';cpu.stop();return;}
        catch(e){
         checkAbort(signal);
         if(backend==='webgpu'||!['GPU_UNAVAILABLE','GPU_LIMIT','GPU_LOST','GPU_OUT_OF_MEMORY','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(e.code)&&!['OperationError','AbortError','NotSupportedError'].includes(e.name))throw e;
         fallback=e.code||e.message;
        }
       }
       await cpu.run(level,lut,w,sigma,steps,out,signal,stats);actual='cpu';
      };
      if(!zero){
       const data=take(Float32Array,n,'unprojected zero microcontrast');
       await solve(0,data);zero={data,actual,fallback};
       if(micro)onProgress?.({phase:'sherloq-mini',fraction:.49});
      }
      actual=zero.actual;fallback=zero.fallback;
      if(micro)await solve(micro,full);else full.set(zero.data);
      for(let i=0;i<n;i++)base[i]=(level[i]-lo)/span+(full[i]-zero.data[i]);
      stats.solveMs=performance.now()-start-stats.prepareMs;
      onProgress?.({phase:'sherloq-mini',fraction:.85});checkAbort(signal);
      if(budget.limit-budget.total()<28*n+393216)gpu.empty();
      await cpu.repair(level,base,full,w,lo,hi,stats);
      stats.repairMs=performance.now()-start-stats.prepareMs-stats.solveMs;
     }
     checkAbort(signal);
     let refs=1;const bank=owner;
     pair={base,full,actual,fallback,retain(){refs++;},drop(){if(!--refs)bank.release();}};
     pairs.set(micro,pair);owner=null;
    }
    onProgress?.({phase:'sherloq-mini',fraction:1});checkAbort(signal);
    const {base,full,actual,fallback}=pair;
    const scalar=i=>revelation===1?full[i]:revelation===0?base[i]:(1-revelation)*base[i]+revelation*full[i];
    const result=createResidentOutput(source,scalar,{budget,releaseState(){preview.sample=null;pair.drop();},
     metrics:{version:'Sherloq-Mini',computationMode:'mini',effectiveComputationMode:'mini',micro,revelation,approximate:true,
      strictPrecisionMet:false,workingPrecision:'float32',actualBackend:actual,actualGPUWork:!!stats.dispatches,
      preparedRevelationRange:[0,1],cache:stats.pairHit?'hit':'miss',
      fallbackReason:fallback,mini:stats,elapsedMs:performance.now()-start}});
    pair.retain();
    preview.sample=(g,signal)=>samplePreview(source,pair,scalar,g,budget,signal);
    return result;
   }catch(error){owner?.release();clear();gpu.empty();cpu.clear();throw error;}
  }
  retireCache=clear;
  return {run,createSource:(input,hooks)=>createResidentRgb16(input,{...hooks,budget}),dispose(){clear();if(retireCache===clear)retireCache=null;}};
 }
 const proxy=createProxyController({budget,memoryBudgetBytes:budget.limit,maxCachedResolutions:1},{
  createPolicy:createResidentMemoryPolicy,createResidentSource:createResidentRgb16,resample:resampleSourceToU16,createEngine
 });
 return {
  async run(source,params,hooks){
   const preview={};let result;active=true;
   try{result=await proxy.run(source,params,{...hooks,preview});}finally{active=false;}
   // The domain describes the actual raster only. Mini has no certificate.
   const {certificateDomain,...metrics}=result.metrics;
   async function readSampledWindow(tile,{signal}={}){
    requireValue(!!preview.sample,'Sherloq-Mini view released.');
    const g=displayGeometry(result,tile);
    if(g.step>1)return preview.sample(g,signal);
    const part=await result.readWindow({x:g.x,y:g.y,width:g.w,height:g.h},{format:'rgb8',signal});
    return {pixels:{width:g.width,height:g.height,format:'rgb8',data:part.data},metrics:{sourceBytes:part.byteLength},release:part.release};
   }
   return {...result,readSampledWindow,metrics:{...metrics,domain:{...certificateDomain,certifiesOriginalNative:false}}};
  },
  async clearCache(){gpu.empty();cpu.clear();await proxy.clearCache();},
  async dispose(){unregister?.();gpu.close();cpu.clear();await proxy.dispose();}
 };
}
