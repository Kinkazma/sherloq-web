import "../../runtime-context.js?v=0.33.3";
import {nativeGpuAdmission,resolveNativeGpuBackend} from './gpu-native-boundary.js';
import {retireCompositeOwners} from './composite-owner-release.js';
import {createNeuralTensor} from './neural-tensor-store.js';
import {requireValue,checkAbort} from './errors.js';
import {executionSummary} from './neural-execution-summary.js';
const MiB=1024**2,tensor=(data,dims)=>({data,dims});
// Le nombre de cœurs CPU n'indique pas le nombre de GPU. Conserver la
// règle historique lorsque la sonde d'adaptateur a choisi le processeur.
const unit=1024**2;
function noiseGrid(width,height,free,lanes,gpu){
 const original=Math.max(1,Math.min(lanes,Math.floor(free/(256*unit))));
 // Une carte de 512² × 64 canaux float32 pèse 64 Mio. Conserver la
 // réserve historique des deux domaines et les 34 pixels de chaque halo.
 const area=512**2,base=160*unit,perPixel=9000;
 if(gpu&&Math.max(width,height)<=1024&&width*height<=area&&
    base+width*height*perPixel<=free)return {workers:1,step:Math.max(width,height)};
 const workers=gpu?Math.max(1,Math.min(original,Math.floor(free/(base+area*perPixel)))):original;
 const pixels=Math.max(32**2,(free/workers-base)/perPixel);
 const step=Math.max(32,Math.min(gpu?512-68:1024,Math.floor(Math.sqrt(pixels))-68));
 return {workers,step};
}
function gpuNoise(pool,backend,quality){
 return (backend==='webgpu'||backend==='auto'&&nativeGpuAdmission().adapter===true)&&
   !pool.cpuOnly&&!pool.cpuGraphs?.has(String(quality));
}
// Dans un contexte isolé, une seule session ORT WebAssembly demande déjà
// tous les threads disponibles au courtier. Garder la grille numérique
// calculée avant ce choix. En mode non isolé les workers restent parallèles.
function noiseWorkers(pool,gpu,lanes,isolated){
 return !gpu&&pool.runtimes?.wasm?.ortUrl&&isolated===true?1:lanes;
}
function relaxed(budget){
 return !budget.recovering&&!['wasm','array-buffer','gpu'].some(k=>budget.isBackingUnderPressure?.(k));
}
export function retainPreparation(gray,model,{statistics,pool,budget,backend}){
 if(!statistics.worker||statistics.busy||!gpuNoise(pool,backend,model)||!relaxed(budget))return false;
 const {width:w,height:h}=gray,available=budget.limit-budget.total()-4*w*h;
 const grid=credit=>noiseGrid(w,h,credit,pool.profile.maxWorkers,true);
 const warm=grid(available),cold=grid(available+statistics.resident);
 return available>=256*unit&&warm.workers===cold.workers&&warm.step===cold.step;
}
// Le premier tas peut également servir au calcul de la qualité et de la
// base PCA. NativeStatistics comptabilise et plafonne cette capacité avant
// la création du worker. Un tas inactif reste récupérable par le budget.
function firstWorkspace(pixels,n,quality,stage,budget,statistics){
 const required=32*pixels,inputOutput=7*pixels+8192;
 const basis=stage==='map'?64*unit+512*512*8+512*32*8+4104:0;
 const curve=quality===0?n*9+32*unit+8192:0;
 const target=Math.max(required+inputOutput,basis,curve);
 const anticipated=Math.ceil((256*unit+target)/(16*unit))*16*unit;
 const resident=anticipated+statistics.runtime.downloadBytes*2+8*unit;
 return anticipated<=2*1024**3&&relaxed(budget)&&budget.limit-budget.total()>=2*(resident+inputOutput)?
  target-inputOutput:required;
}
export function displayWorkspace(pixels,stage,budget,statistics){
 const current=24*pixels;
 if(stage!=='map'||!relaxed(budget))return current;
 // Les deux tableaux de la base PCA et son espace de travail sont
 // obligatoires pour la carte, une fois le résidu obtenu.
 const basis=64*unit+512*512*8+512*32*8+4104;
 const cap=Math.ceil((256*unit+basis)/(16*unit))*16*unit;
 const extra=Math.max(0,cap+statistics.runtime.downloadBytes*2+8*unit-statistics.resident);
 return budget.total()+extra+10*pixels+16+basis<=budget.limit?
  Math.max(current,basis-7*pixels-16):current;
}

export async function compositeSourceGray(surface,{budget,statistics,getTemporarySession,signal,onProgress,storage='auto',quality=0,stage}={}){
 const {width,height}=surface.descriptor,n=width*height,gray=await createNeuralTensor(1,height,width,{budget,signal,storage:storage==='auto'?(n*4>budget.limit/12?'temporary':'memory'):storage,getTemporarySession});let curve,model=quality;
 try{
  const step=Math.max(1,Math.min(128,Math.floor(16*MiB/(width*32))));
  for(let top=0;top<height;top+=step){const rows=Math.min(step,height-top),part=await surface.readWindow({x:0,y:top,width,height:rows},{signal});let result,failed=false,primary;
   try{result=await statistics.run('prepare',{rgb:tensor(part.pixels.data,[rows,width,3])},{signal,onProgress,workspaceBytes:firstWorkspace(rows*width,n,quality,stage,budget,statistics),outputBytes:4*rows*width+8192});await gray.writeRows(top,rows,result.result.gray.data,{signal});}catch(error){failed=true;primary=error;throw error;}finally{await retireCompositeOwners([()=>result?.release(),()=>part.release()],failed?{primary}:{});}onProgress?.({phase:'composite-gray',completed:top+rows,total:height});
  }
  if(quality===0){
   const release=budget.reserve(n);let result,failed=false,primary;try{const bytes=new Uint8Array(n);for(let top=0;top<height;top+=step){const rows=Math.min(step,height-top),part=await gray.readRows(top,rows,{signal});try{for(let i=0;i<part.data.length;i++)bytes[top*width+i]=Math.round(part.data[i]*255);}finally{await part.release();}}
    result=await statistics.run('bank:quality',{gray:tensor(bytes,[height,width])},{signal,onProgress,workspaceBytes:n*8+32*MiB,outputBytes:8192});model=result.result.model.data[0];curve=result.result.curve.data;
   }catch(error){failed=true;primary=error;throw error;}finally{await retireCompositeOwners([()=>result?.release(),release],failed?{primary}:{});}
  }
  checkAbort(signal);return {gray,model,curve};
 }catch(e){await retireCompositeOwners([()=>gray.dispose()],{primary:e});throw e;}
}
// En Wasm isolé, le courtier affecte les cœurs à une seule session ORT.
// Enlever tous les halos seulement si le domaine entier tient à crédit libre,
// sans évincer de session, même avec la reprise sur tas doublé du pool.
function wholeNoiseWasm(pool,quality,w,h,step,free){
 const n=w*h,span=Math.max(w,h);
 if(span<=step||span>1024||n>512**2||160*MiB+9000*n>free||
    pool.slots?.length!==0||pool.modelCacheBytes||!pool.budget||!relaxed(pool.budget))return false;
 const asset=pool.assets?.[String(quality)],bytes=asset?.bytes;
 if(!Number.isSafeInteger(bytes)||bytes<=0||asset.graphTransform!==undefined)return false;
 const page=16*MiB,heap=Math.ceil(2*(64*MiB+2*bytes+4096*n)/page)*page;
 // Tas, modèle hôte, frais fixes, piles, entrée et cœur, transport du travail.
 const threads=(pool.profile.maxWorkers-1)*2*MiB;
 return heap<=Math.min(4*1024**3,asset.wasmMaximumBytes??4*1024**3)&&
    heap+2*bytes+4*MiB+threads+20*n<=free;
}
export async function noiseprintSurface(gray,quality,{budget,pool,getTemporarySession,signal,onProgress,backend='auto',storage='auto'}={}){
 const {width,height}=gray;requireValue(Number.isInteger(quality)&&quality>=51&&quality<=101,'Noiseprint quality must be 51–101.');
 backend=await resolveNativeGpuBackend(backend,signal);
 const noise=await createNeuralTensor(1,height,width,{budget,signal,storage:storage==='auto'?(width*height*4>budget.limit/12?'temporary':'memory'):storage,getTemporarySession}),executions=executionSummary();let completed=0,subdivisions=0;
 const gpu=gpuNoise(pool,backend,quality);
 const free=budget.limit-budget.total();
 const {workers:lanes,step:initial}=noiseGrid(width,height,free,pool.profile.maxWorkers,gpu);
 const workers=noiseWorkers(pool,gpu,lanes,globalThis.crossOriginIsolated);
 const step=!gpu&&backend!=='webgpu'&&workers<lanes&&wholeNoiseWasm(pool,quality,width,height,initial,free)?
    Math.max(width,height):initial;
// Une seule grille. Les halos lus peuvent se croiser, les noyaux écrits
// restent disjoints. Un refus ne rejoue jamais les noyaux déjà écrits.
function dimensions([x,y,w,h]){
 const x0=Math.max(0,x-34),y0=Math.max(0,y-34);
 const tw=Math.min(width,x+w+34)-x0,th=Math.min(height,y+h+34)-y0;
 return {x0,y0,tw,th,area:tw*th};
}
function smaller(rect,area){
 const [x,y,w,h]=rect;
 for(const horizontal of [w>=h,w<h]){
  const n=horizontal?w:h;
  if(n<=32)continue;
  const a=Math.floor(n/2);
  const parts=horizontal?[[x,y,a,h],[x+a,y,w-a,h]]:[[x,y,w,a],[x,y+a,w,h-a]];
  if(parts.every(r=>dimensions(r).area<area))return parts;
 }
 return null;
}
const recovery={refusals:0,plannedSplits:0};
let refused=Infinity;
const later=[];
async function split(parts){
 subdivisions++;
 // Le worker taillé pour une moitié serait à recréer à la prochaine
 // tuile entière. Garder les parties disjointes pour la passe suivante.
 if(gpu){later.push(...parts);return;}
 for(const part of parts)await tile(...part);
}
async function tile(x,y,w,h){
 checkAbort(signal);
 const rect=[x,y,w,h],{x0,y0,tw,th,area}=dimensions(rect);
 const parts=smaller(rect,area);
 if(gpu&&parts&&area>=refused){
  recovery.plannedSplits++;
  return split(parts);
 }
 let release,output,failed=false,primary,poolCalled=false;
 try{
  release=budget.reserve((area+w*h)*4);
  const input=new Float32Array(area);
  for(let row=0;row<th;row++)await gray.readInto(input.subarray(row*tw,(row+1)*tw),(y0+row)*width+x0,{signal});
  poolCalled=true;
  output=await pool.run(String(quality),{gray:tensor(input,[1,1,th,tw])},{
   signal,onProgress,backend,subdivideGpu:gpu&&!!parts,workspaceBytes:area*4096,outputBytes:area*4});
  executions.add(String(quality),output.metrics);
  if(output.metrics.provider==='wasm'&&Number.isInteger(output.metrics.threads)){
   const threads=output.metrics.threads;
   recovery.minThreads=Math.min(recovery.minThreads??threads,threads);
   recovery.maxThreads=Math.max(recovery.maxThreads??threads,threads);
   recovery.threadChanges=(recovery.threadChanges??0)+Number(output.metrics.threadReconfigured===true);
  }
  const values=output.result.noise.data,core=new Float32Array(w*h);
  requireValue(values.length===area,'Invalid Noiseprint output geometry.');
  for(let row=0;row<h;row++){
   const source=(y-y0+row)*tw+x-x0;core.set(values.subarray(source,source+w),row*w);
  }
  for(const v of core)requireValue(Number.isFinite(v),'Nonfinite Noiseprint output.');
  await noise.writeWindow({x,y,width:w,height:h},core,{signal});
  completed+=w*h;onProgress?.({phase:'noiseprint',completed,total:width*height});
  return;
 }catch(e){
  const oom=gpu&&e.code==='GPU_OUT_OF_MEMORY';
  if(!parts||output||signal?.aborted||e.details?.deviceLost||e.details?.deviceDestroyed||
     !(oom||e.code==='MEMORY_LIMIT'||e.code==='MEMORY_ALLOCATION')){
   failed=true;primary=e;throw e;
  }
  if(oom)refused=Math.min(refused,area);
  recovery.refusals++;
  recovery.first??={code:e.code,width:tw,height:th,poolCalled,completed};
  onProgress?.({phase:'noiseprint-subdivision',code:e.code,width:tw,height:th,completed,total:width*height});
 }finally{await retireCompositeOwners([()=>output?.release(),()=>release?.()],failed?{primary}:{});}
 return split(parts);
}
 try{
  const jobs=[];for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step)jobs.push([x,y,Math.min(step,width-x),Math.min(step,height-y)]);
  while(jobs.length){
  if(jobs.length>1)jobs.sort((a,b)=>dimensions(b).area-dimensions(a).area);
  let at=0,failure;
  await Promise.all(Array.from({length:Math.min(workers,jobs.length)},async()=>{while(at<jobs.length&&!failure){const j=jobs[at++];try{await tile(...j);}catch(e){failure=e;}}}));if(failure)throw failure;
  checkAbort(signal);
  if(!later.length)break;
  jobs.length=0;
  for(const part of later)jobs.push(part);
  later.length=0;
  }
  requireValue(completed===width*height,'Incomplete Noiseprint tiles.');
  return {noise,executions:executions.values(),subdivisions,step,workers,recovery};
 }catch(e){await retireCompositeOwners([()=>noise.dispose()],{primary:e});throw e;}
}
