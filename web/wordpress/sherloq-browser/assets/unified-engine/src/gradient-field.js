import "../../runtime-context.js?v=0.33.3";
import {EngineError,requireValue,checkAbort,createCooperator,normalizeResourceError} from './errors.js';
import {nativeGradientField,gradientFieldIdentity,gradientFieldRadius,gradientFieldCostIdentity,validateGradientField,FIELD_METHODS} from './gradient-field-parameters.js';
import {grayInput,prefilter,derivativeBlock,coherenceBlock,angleInto,gradientKernel,gradientComponentStats,accumulateGradientComponents,componentInto} from './gradient-field-math.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {createRgbSurface,createMaskSurface} from './rgb-surface.js';
import {createRamByteCache,ramByteCacheBytes} from './ram-byte-cache.js';
import {gradientCacheStore} from './gradient-cache.js';
import {createPixelStoreCache} from './pixel-store-cache.js';
import {gradientToneLut} from './segmented-gradient.js';
import {Budget} from './cache.js';
import {contiguousSurface} from './image-sources.js';
import {getGradientFieldGpu} from './gradient-field-gpu.js';
import {withRetirementOwner} from './owner-retirement-error.js';
import {retireCompositeOwners} from './composite-owner-release.js';

function eligible({L,M,width,height,start,rows,params:p}){
  return [width,height,start,rows].every(Number.isSafeInteger) && width>0 && height>0 &&
    width*height<=0x0fffffff && start>=0 && rows>0 && start+rows<=height &&
    L instanceof Float64Array && M instanceof Uint8Array && L.length===M.length &&
    L.length===width*height && ['sobel','krawetz'].includes(p?.method) &&
    nativeGradientField(p) && (p.sampleMaximum??255)===255 && !p.preSigma;
}

function pack(L,M,dest=new Uint16Array(Math.ceil(L.length/2)*2)){
  if(dest.length<L.length||M.length!==L.length)throw RangeError('Dimensions de la bande');
  for(let i=0;i<L.length;i++){
    if(!M[i]){dest[i]=0;continue;}
    const v=Math.round(L[i]*255);
    if(!(v>=0&&v<=255))throw RangeError('Luminance hors RGB8');
    dest[i]=v+1;
  }
  if(dest.length>L.length)dest[L.length]=0;
  return dest;
}

function expand(pairs,params){
  const out=new Float64Array(pairs.length);
  const divisor=params.method==='sobel'?2040:7650;
  for(let i=0;i<pairs.length;i++)out[i]=pairs[i]/divisor;
  return out;
}

// Corps privé inséré dans gradient-field.js. Un propriétaire par analyse.
function useSimdGradient(enabled,backend,d,p,domain){
  return enabled&&backend==='cpu'&&!domain&&d.format==='rgb8'&&
    (p.method==='sobel'||p.method==='krawetz')&&nativeGradientField(p)&&
    (p.sampleMaximum??255)===255&&!p.preSigma;
}

function openGradientSimd(staging,width,height,rows,cached){
  const metrics={blocks:0,groups:0,simdPixels:0,heapBytes:0,reservedBytes:0,fallback:null};
  function skip(reason){metrics.fallback=reason;return {metrics};}
  if(cached)return skip('cached');
  if(width<10||height<3)return skip('no-vector');
  if(typeof WebAssembly!=='object'||typeof atob!=='function')return skip('unavailable');
  // La bande d'entrée comprend les deux lignes de recouvrement présentes.
  const page=65536,offset=page,max=width*Math.min(height,rows+2);
  const dest=offset+Math.ceil(max/8)*16;
  const capacity=page*Math.ceil((dest+4*width*rows)/page);
  // 1 page de plus pour le décodage du binaire. Les autres intermédiaires
  // gardent au moins 384 octets par pixel de bande et un demi-Mio.
  const charge=capacity+page;
  if(!Number.isSafeInteger(max)||max>0x0fffffff||capacity>268435456||
     typeof staging.split!=='function'||charge+384*max+8*page>staging.bytes)
    return skip('staging');
  const release=staging.split(charge);
  metrics.reservedBytes=charge;
  let wasm;
  function close(){wasm=null;release();}
  try{
    const raw=atob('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'),bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    wasm=new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    if(Number(wasm.__heap_base)!==offset||wasm.memory.buffer.byteLength!==page)
      throw new Error('Gradient SIMD layout');
    metrics.heapBytes=wasm.memory.buffer.byteLength;
    wasm.memory.grow(capacity/page-1);
    metrics.heapBytes=wasm.memory.buffer.byteLength;
  }catch(error){
    if(error instanceof WebAssembly.CompileError)return {...skip('compile'),close};
    if(error instanceof RangeError)return {...skip('capacity'),close};
    close();
    throw error;
  }
  function run(input){
    const {L,M,height:h,start,rows:count,params}=input;
    if(!eligible(input)||input.width!==width||L.length>max||count>rows)
      throw new RangeError('Gradient SIMD block');
    const heap=wasm.memory.buffer;
    pack(L,M,new Uint16Array(heap,offset,L.length));
    const groups=wasm.gradients(offset,dest,width,h,start,count,Number(params.method==='sobel'));
    metrics.blocks++;
    metrics.groups+=groups;
    metrics.simdPixels+=groups*8;
    return expand(new Int16Array(heap,dest,width*count*2),params);
  }
  return {run,metrics,close};
}

const MiB=1024**2;
export const gradientFieldSemantics=p=>`${p.method} signed luminance field; ${p.view==='native'?'historical RGB components and magnitude':p.view==='angle'?'HSV orientation (hue=angle; saturation=magnitude/max, value=(127+128*magnitude/max)/255; zero vector RGB127)':`structure-tensor coherence, Gaussian ${p.tensorSize} sigma ${p.tensorSigma}`}; ${p.luma}; excluded taps omitted BEFORE derivatives, prefilter and tensor; ${p.border} physical borders.`;
export function gradientFieldExecutionPlan({width:w,height:h,params:p,maxReadPixels=1024*1024,availableBytes,rowsPerBlock,effectiveBackend='cpu'}){
 const radius=gradientFieldRadius(p),tensorRadius=p.view==='coherence'?(p.tensorSize-1)/2:0,halo=Math.max(radius,tensorRadius),maxWindowRows=Math.floor(maxReadPixels/w),windowRows=Math.min(maxWindowRows,Math.floor((availableBytes-8*MiB)/(w*400)));
 const maxRows=h<=windowRows?h:windowRows-2*halo,rows=Math.min(h,rowsPerBlock??Math.max(1,Math.floor((effectiveBackend==='webgpu'?262144:65536)/w)),maxRows);
 return{radius,tensorRadius,halo,rows,stagingBytes:w*Math.min(h,rows+2*halo)*400+MiB};
}
export function gradientFieldHeadroom(width,height,p,{runtimeBytes=0,transportBytes=0,effectiveBackend='cpu',maxReadPixels=1024*1024}={}){
 if(![width,height,runtimeBytes,transportBytes].every(Number.isSafeInteger)||width<1||height<1||runtimeBytes<0||transportBytes<0)return null;
 if(p!==undefined&&(p===null||typeof p!=='object'||Array.isArray(p)))return null;
 const method=p?.method??'sobel';if(!FIELD_METHODS.includes(method))return null;
 try{p=validateGradientField(p??{},{method});}catch{return null;}
 const{halo,rows}=gradientFieldExecutionPlan({width,height,params:p,maxReadPixels,availableBytes:Number.MAX_SAFE_INTEGER,effectiveBackend}),window=width*Math.min(height,rows+2*halo);if(rows<1)return null;
 const bytes=runtimeBytes+width*height*42+window*400+16*MiB+transportBytes*12;
 return Number.isSafeInteger(bytes)&&bytes>0?{bytes,completeResidentAlternative:true,parallelWorkers:0,gradientField:true}:null;
}
export async function gradientFieldSurface(image,p,options={}){
 const gpu=getGradientFieldGpu(options.budget),observer=options.nativeGpuRetirement?.hasPort('base-gpu')?options.nativeGpuRetirement:null;if(observer)observer.enter('base-gpu',image.surface);
 try{return await executeGradientFieldSurface(image,p,options);}catch(error){
  if((options.backend??'auto')==='auto'&&!options.signal?.aborted&&!error?.cleanupOwner&&!('cleanupError' in Object(error))&&(!('cleanupErrors' in Object(error))||Array.isArray(error.cleanupErrors)&&error.cleanupErrors.length===0)&&gpu.mayFallback(error)){
   const result=await executeGradientFieldSurface(image,p,{...options,backend:'cpu'});
   gpu.observeGpuFailure(image,gradientFieldCostIdentity(p),error);result.metrics.gradientGpuFallback=error.code;return result;
  }throw error;
 }finally{if(observer)observer.finish('base-gpu',image.surface);}
}
async function executeGradientFieldSurface(image,p,{budget,signal,onProgress,rowsPerBlock,cacheKey,backend='auto',simdGradient,domain,view,presentationSurface,nativeGpuRetirement}={}){
 const source=domain?view:image.surface,d=source.descriptor,w=d.width,h=d.height,n=w*h,cooperate=createCooperator(signal),started=performance.now();
 requireValue(budget&&Number.isSafeInteger(n*16)&&['cpu','auto','webgpu'].includes(backend),'Invalid gradient field execution.');
 const observer=nativeGpuRetirement?.hasPort('base-gpu')?nativeGpuRetirement:null,gpu=getGradientFieldGpu(budget),cacheOwner=observer?.cacheOwner(gpu,'gradient-field-budget-cache'),policy=gradientFieldIdentity(p),gpuPolicy=gradientFieldCostIdentity(p),effectiveBackend=gpu.shouldRun(image,backend,gpuPolicy)?'webgpu':'cpu';
 const{radius,tensorRadius,halo,rows,stagingBytes}=gradientFieldExecutionPlan({width:w,height:h,params:p,maxReadPixels:source.maxReadPixels??1024*1024,availableBytes:budget.limit-budget.total(),rowsPerBlock,effectiveBackend});
 if(rows<1)throw new EngineError('MEMORY_LIMIT','The requested gradient support cannot fit one native row and its complete halo.');
 const vector=useSimdGradient(simdGradient,effectiveBackend,d,p,domain);let simd;
 const key=cacheKey&&cacheKey+(vector?'/field-simd-v1/':'/field-v1/')+policy+'/'+effectiveBackend,cacheBytes=ramByteCacheBytes(n*16,512),existing=key&&(image.pixelStoreCaches?.get('gradient-field')?.key===key?image.pixelStoreCaches.get('gradient-field'):budget.get(key));
 let cached=existing,cacheLease,base=cached?.value,pending,slopes,output,scope,staging,published=false,surface,scopeSurface,cacheReady=!!cached,failed=false,primary;let componentStats=cached?.value?.componentStats?Float64Array.from(cached.value.componentStats):gradientComponentStats();let sourceReads=0,derivativeMs=0,renderMs=0,gpuJobs=0;const histogram=new Float64Array(768),analysed=domain?.countIncluded??n;
 function mask(top,count){const M=new Uint8Array(w*count);if(!domain)M.fill(1);else for(let y=0;y<count;y++)for(const[a,b]of domain.rowIntervals(top+y))M.fill(1,y*w+a,y*w+b);return M;}
 function store(){return createSegmentedBytes(n*3,{budget,temporarySession:image.session,getTemporarySession:image.ensureTemporarySession,signal});}
 try{
  if(cached&&cached.byteLength){budget.remove(key);cacheLease=budget.reserve(cached.byteLength);}
  staging=budget.reserve(stagingBytes);
  if(vector)simd=openGradientSimd(staging,w,h,rows,!!cached);
  output=await store();if(domain)scope=await createSegmentedBytes(n,{budget,temporarySession:image.session,getTemporarySession:image.ensureTemporarySession,signal});
  if(!base&&key&&cacheBytes<=budget.limit-budget.total()){cacheLease=budget.reserve(cacheBytes);base=createRamByteCache(n*16);}
  if(!base&&key&&(image.session||image.ensureTemporarySession)){pending=await createPixelStoreCache(image,'gradient-field',key,n*16,{}, {budget,signal});base=pending.record.value;}
  slopes=base?.store??(base?gradientCacheStore(base,budget):await createSegmentedBytes(n*16,{budget,temporarySession:image.session,getTemporarySession:image.ensureTemporarySession,signal}));
  if(!cached){const at=performance.now();for(let y=0;y<h;y+=rows){await cooperate();checkAbort(signal);const count=Math.min(rows,h-y),top=Math.max(0,y-radius),bottom=Math.min(h,y+count+radius),rect={x:0,y:top,width:w,height:bottom-top},lease=await (domain?source.readMaskedWindow(rect,{signal}):source.readWindow(rect,{signal}));sourceReads++;
    let partFailed=false,partPrimary;try{const prepared=grayInput(lease.pixels.data,lease.pixels.membership,p,{linearLuminance:lease.pixels.nativeLinearLuminance}),L=prefilter(prepared.L,prepared.M,w,bottom-top,p);let field;
     if(effectiveBackend==='webgpu'){const retirementTicket=observer?.expect('base-gpu',gpu,'gradient-field-band');const answer=await gpu.run({L,M:prepared.M,width:w,height:bottom-top,start:y-top,rows:count,params:p,kernel:gradientKernel(p)},{signal,backend,nativeGpuRetirement:observer,retirementTicket,retirementCacheOwner:cacheOwner});field=answer.slopes;gpuJobs+=answer.gpuJobs;}
     else if(simd?.run)field=simd.run({L,M:prepared.M,width:w,height:bottom-top,start:y-top,rows:count,params:p});
     else field=derivativeBlock(L,prepared.M,w,bottom-top,p,{start:y-top,rows:count});
     if(p.nativeCoordinateStep>1)for(let i=0;i<field.length;i++)field[i]/=p.nativeCoordinateStep;
     accumulateGradientComponents(componentStats,field,prepared.M.subarray((y-top)*w,(y-top+count)*w));
     await slopes.write(new Uint8Array(field.buffer,field.byteOffset,field.byteLength),y*w*16);
    }catch(error){partFailed=true;partPrimary=error;throw error;}finally{await retireCompositeOwners([()=>lease.release()],partFailed?{primary:partPrimary,requireAck:true}:{requireAck:true});}onProgress?.(.6*(y+count)/h);
   }await slopes.flush();derivativeMs=performance.now()-at;if(effectiveBackend==='cpu')gpu.observeCpu(image,derivativeMs,gpuPolicy);
  }
  if(!cached&&base)base.componentStats=Array.from(componentStats);
  if(p.view==='native'&&p.mode===3&&p.method!=='krawetz'){
   for(let y=0;y<h;y+=rows){await cooperate();const count=Math.min(rows,h-y),bytes=new Uint8Array(w*count*16);if(base&&!base.store)base.read(bytes,y*w*16);else await slopes.readInto(bytes,y*w*16);const field=new Float64Array(bytes.buffer),M=mask(y,count),rgb=new Uint8Array(3);for(let i=0;i<M.length;i++)if(M[i]){componentInto(rgb,0,field[2*i],field[2*i+1],{...p,mode:0},componentStats);const v=Math.hypot(rgb[0],rgb[1]);componentStats[4]=Math.min(componentStats[4],v);componentStats[5]=Math.max(componentStats[5],v);}}
  }
  const at=performance.now();for(let y=0;y<h;y+=rows){await cooperate();checkAbort(signal);const count=Math.min(rows,h-y),top=Math.max(0,y-tensorRadius),bottom=Math.min(h,y+count+tensorRadius),bytes=new Uint8Array(w*(bottom-top)*16);if(base&&!base.store)base.read(bytes,top*w*16);else await slopes.readInto(bytes,top*w*16);const field=new Float64Array(bytes.buffer),M=mask(top,bottom-top),coherence=p.view==='coherence'?coherenceBlock(field,M,w,bottom-top,p):null,rendered=new Uint8Array(w*count*3);
   if(domain){const original=await (presentationSurface??image.surface).readWindow({x:domain.origin[0],y:domain.origin[1]+y,width:w,height:count},{signal});try{rendered.set(original.pixels.data);}finally{await original.release();}}
   const coreMask=mask(y,count);for(let i=0;i<w*count;i++)if(coreMask[i]){const at=((y-top)*w+i);if(coherence)rendered[3*i]=rendered[3*i+1]=rendered[3*i+2]=Math.round(coherence[at]*255);else if(p.view==='native')componentInto(rendered,3*i,field[2*at],field[2*at+1],p,componentStats);else angleInto(rendered,3*i,field[2*at],field[2*at+1],p.invert,componentStats[6]);for(let c=0;c<3;c++)histogram[256*c+rendered[3*i+c]]++;}
   await output.write(rendered,y*w*3);if(scope)await scope.write(coreMask,y*w);onProgress?.(.6+.3*(y+count)/h);
  }renderMs=performance.now()-at;
  if(p.equalize||p.intensity>0){const lut=gradientToneLut(histogram,analysed,p);for(let y=0;y<h;y+=rows){await cooperate();const count=Math.min(rows,h-y),bytes=new Uint8Array(w*count*3),M=mask(y,count);await output.readInto(bytes,y*w*3);for(let i=0;i<M.length;i++)if(M[i])for(let c=0;c<3;c++)bytes[3*i+c]=lut[256*c+bytes[3*i+c]];await output.write(bytes,y*w*3);onProgress?.(.9+.1*(y+count)/h);}}
  await output.flush();await scope?.flush();onProgress?.(1);checkAbort(signal);
  if(!base)await slopes.dispose();slopes=null;await pending?.publish();cacheReady=true;cacheLease?.();cacheLease=null;if(base&&!base.store&&key)budget.put(key,{value:base,byteLength:cacheBytes},[]);
  surface=createRgbSurface(output,{width:w,height:h,budget});if(scope)scopeSurface=createMaskSurface(scope,{width:w,height:h,budget,range:[0,1],semantics:'1=admitted gradient/tensor centre; 0=display-only original background.'});published=true;
  return{surface,...(scopeSurface?{maskRecords:{analysis_scope:{surface:scopeSurface}}}:{}),semantics:gradientFieldSemantics(p),metrics:{...(simd?{gradientSimd:simd.metrics}:{}),backend:effectiveBackend,gradientMethod:p.method,gradientView:p.view,componentStats:Array.from(componentStats).slice(0,4),maximumGradientMagnitude:componentStats[6],gradientField:true,derivativeBackend:effectiveBackend,tensorBackend:'cpu',precision:effectiveBackend==='webgpu'?'float32 derivative kernel; float64 tensor and CPU HSV':'float64',gpuJobs,sourceReads,analysisCacheHit:!!cached,derivativeCacheBytes:base?n*16:0,derivativeCacheStorage:base?.store?'temporary':base?'memory':null,storage:output.storage,rowsPerBlock:rows,halo:radius,selectedPixels:analysed,analysedPixels:analysed,unanalysablePixels:0,derivativeMs,renderMs,totalMs:performance.now()-started}};
 }catch(error){failed=true;primary=normalizeResourceError(error);if(primary!==error&&error?.cleanupOwner)primary=withRetirementOwner(primary,error.cleanupOwner,error);throw primary;}finally{
  try{await retireCompositeOwners([
   ()=>cacheLease?.(),
   ()=>{if(base&&cacheReady&&!base.store&&key&&!budget.get(key))budget.put(key,{value:base,byteLength:cacheBytes},[]);},
   ()=>pending?.cleanup(),
   ()=>slopes&&!base?.store?slopes.dispose():undefined,
   ()=>!published?(surface?.dispose()??output?.dispose()):undefined,
   ()=>!published?(scopeSurface?.dispose()??scope?.dispose()):undefined,
   ()=>simd?.close?.(),
   ()=>staging?.()
  ],failed?{primary,requireAck:true}:{requireAck:true});}
  catch(cleanup){if(!failed&&published)await retireCompositeOwners([()=>surface?.dispose(),()=>scopeSurface?.dispose()],{primary:cleanup,requireAck:true});throw cleanup;}
 }
}
export async function contiguousGradientField(pixels,p,hooks={}){
 const budget=new Budget(Math.max(128*MiB,pixels.width*pixels.height*64+32*MiB)),image={surface:contiguousSurface(pixels,budget)};let result;
 try{result=await gradientFieldSurface(image,p,{budget,signal:hooks.signal,onProgress:hooks.onProgress,backend:'cpu'});const lease=await result.surface.readWindow();try{return{pixels:{...lease.pixels,data:lease.pixels.data.slice()},semantics:result.semantics,engineMetrics:result.metrics};}finally{await lease.release();}}
 finally{await result?.surface.dispose();await image.surface.dispose();}
}
