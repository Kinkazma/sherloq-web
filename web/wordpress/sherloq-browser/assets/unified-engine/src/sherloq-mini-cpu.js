import "../../runtime-context.js?v=0.33.3";
import {checkAbort,EngineError,createCooperator} from './errors.js';
import {allocateWasmMemory,allocateBuffer} from './allocation.js';

const page=65536,coeffBytes=1048576;
async function load(url){
 if(url.protocol==='file:'&&globalThis.process?.versions?.node){
  const {readFile}=await import('node:fs/promises');
  return WebAssembly.compile(await readFile(url));
 }
 const r=await fetch(url);
 if(!r.ok)throw new EngineError('WORKER_RESOURCE','Missing Sherloq-Mini kernel');
 return WebAssembly.compile(await r.arrayBuffer());
}
function arena(budget,pages,label,remote=false){
 const free=budget.reserve(pages*page);
 try{
  const memory=remote?null:allocateWasmMemory({initial:pages,maximum:pages},{label});
  const retire=budget.registerBacking('wasm',pages*page,{owner:'sherloq-mini',label,identity:memory??{}});
  return {memory,pages,release(){retire();free();}};
 }catch(error){free();throw error;}
}
const pagesFor=(w,rows)=>Math.ceil((page+coeffBytes+112*(w*rows+4)+20*(w+12))/page);

export function cpuRunner(budget){
 let repairModule,solverModule,projection,simd=true;
 const pool=[];
 function stop(){for(const slot of pool){slot.worker?.terminate();slot.transfer?.release();slot.bank.release();}pool.length=0;}
 function clear(){stop();projection?.release();projection=null;}
 async function preload(){
  repairModule??=await load(new URL('./sherloq-mini-repair.wasm',import.meta.url));
 }
 async function repair(level,z,full,w,lo,hi,stats){
  const n=z.length,pages=Math.ceil((5*page+28*n+4)/page);
  if(!projection||projection.pages<pages){
   projection?.release();projection=null;
   await preload();
   if(pages*page>budget.limit-budget.total())stop();
   projection=arena(budget,pages,'order envelopes');
   stats.repairCreated=pages*page;
   try{projection.fn=(await WebAssembly.instantiate(repairModule,{env:{memory:projection.memory}})).exports.repair;}
   catch(e){projection.release();projection=null;throw e;}
  }else stats.repairReused=projection.pages*page;
  const {buffer}=projection.memory;
  const reuse=projection.input?.deref()===level;
  stats.orderHit=reuse;
  if(!reuse)new Uint32Array(buffer,page,n).set(level);
  const a=new Float32Array(buffer,page+4*n,n);a.set(z);
  const b=new Float32Array(buffer,page+8*n,n);b.set(full);
  projection.fn(w,n,lo,hi,reuse?1:0);
  if(!reuse&&typeof WeakRef==='function')projection.input=new WeakRef(level);
  z.set(a);full.set(b);
 }
 async function band(slot,level,lut,params,low,out,stats){
  const [w,h,,,,,first,end]=params;
  if(!slot.worker){
   const {buffer}=slot.bank.memory;
   new Float32Array(buffer,page,lut.length).set(lut);
   new Uint32Array(buffer,page+coeffBytes,w*h).set(level);
   slot.fn(...params);
   out.set(new Float32Array(buffer,page+coeffBytes+4*first*w,(end-first)*w),low*w);
   return;
  }
  // The transferred ArrayBuffer comes back with the computed core rows.
  // Reserve one mailbox per worker and reuse it across both targets.
  const bytes=level.byteLength+lut.byteLength;
  if(!slot.transfer||slot.transfer.size<bytes){
   slot.transfer?.release();slot.transfer=null;
   const free=budget.reserve(bytes);
   try{
    const buffer=allocateBuffer(bytes);
    const retire=budget.registerBacking('array-buffer',bytes,{owner:'sherloq-mini',label:'worker transfer',identity:{}});
    slot.transfer={buffer,size:bytes,release(){retire();free();}};
    stats.transferCreated=(stats.transferCreated||0)+bytes;
   }catch(e){free();throw e;}
  }else stats.transferReused=(stats.transferReused||0)+1;
  try{
   const {buffer}=slot.transfer,offset=lut.byteLength;
   new Float32Array(buffer,0,lut.length).set(lut);new Uint32Array(buffer,offset).set(level);
   const result=await new Promise((resolve,reject)=>{
    const failed=msg=>reject(new EngineError('WORKER_RESOURCE',msg));
    slot.reject=reject;
    slot.worker.onmessage=({data})=>data.error?failed(data.error):resolve(data.buffer);
    slot.worker.onerror=e=>failed(e.message);
    slot.worker.onmessageerror=()=>failed('Mini worker result unavailable');
    slot.worker.postMessage({module:slot.ready?null:solverModule,pages:slot.bank.pages,buffer,params,offset},[buffer]);
   });
   slot.ready=true;slot.transfer.buffer=result;
   out.set(new Float32Array(result,offset+4*first*w,(end-first)*w),low*w);
   stats.transferBytes=(stats.transferBytes||0)+slot.transfer.size;
  }finally{slot.reject=null;}
 }
 async function run(level,lut,w,sigma,steps,out,signal,stats){
  if(!solverModule){
   try{solverModule=await load(new URL('./sherloq-mini-solve.wasm',import.meta.url));}
   catch(e){if(!(e instanceof WebAssembly.CompileError))throw e;simd=false;solverModule=await load(new URL('./sherloq-mini-scalar.wasm',import.meta.url));}
  }
  const height=level.length/w,pause=createCooperator(signal);
  let workers=typeof Worker==='function'&&level.length>=32768?
   Math.min(height,6,globalThis.navigator?.hardwareConcurrency||2,Math.max(2,Math.ceil(height/150))):1;
  for(;;){
   checkAbort(signal);
   const available=budget.limit-budget.total()+pool.reduce((a,s)=>a+s.bank.pages*page+(s.transfer?.size||0),0);
   // Wide images spend more time on overlapping halos than useful rows
   // when the per-worker band is tiny. Share the same capacity over fewer
   // cores. Fit complete waves and account for the shrinking halo per step.
   const bandCost=(h,count)=>pagesFor(w,h)*page+(count>1?lut.byteLength+4*w*h:0);
   const capacity=Math.min(available,Math.max(768*1024**2,bandCost(Math.min(height,2*steps+1),1)),
    Math.max(128*1024**2,bandCost(Math.min(height,2*steps+64),workers))*workers);
   let best=0,rows=1,limit=0;
   for(let count=workers;count>=1;count--){
    const share=Math.floor(capacity/count);
    let lo=0,hi=Math.min(Math.ceil(height/count),Math.max(1,Math.floor(1536000/w)));
    while(lo<hi){
     const m=Math.ceil((lo+hi)/2);
     if(bandCost(Math.min(height,m+2*steps),count)<=share)lo=m;
     else hi=m-1;
    }
    if(!lo)continue;
    const waves=Math.ceil(height/(count*lo));
    const span=Math.ceil(height/(count*waves));
    const score=1/(waves*(span+Math.min(height-span,steps)));
    if(score>best){best=score;workers=count;rows=span;limit=share;}
   }
   const size=()=>Math.min(height,rows+2*steps);
   const needed=()=>bandCost(size(),workers);
   if(needed()>limit&&workers>1){workers--;continue;}
   if(needed()>limit&&projection){projection.release();projection=null;continue;}
   if(needed()>limit)throw new EngineError('MEMORY_LIMIT','Insufficient space for a Sherloq-Mini band.');
   const pages=pagesFor(w,size());
   const abort=()=>{for(const s of pool){s.worker?.terminate();s.reject?.(new EngineError('CANCELLED','Mini cancelled'));}};
   try{
    if(pool.length!==workers||pool[0].bank.pages<pages||pool.some(s=>s.bank.pages*page+(workers>1?Math.max(s.transfer?.size||0,lut.byteLength+4*w*size()):0)>limit)){
     stop();
     for(let i=0;i<workers;i++){
      const slot={bank:arena(budget,pages,'primal-dual',workers>1)};pool.push(slot);
      if(workers>1)slot.worker=new Worker(new URL('./sherloq-mini-worker.js',import.meta.url),{type:'module'});
      else slot.fn=(await WebAssembly.instantiate(solverModule,{env:{memory:slot.bank.memory}})).exports.solve;
     }
     stats.cpuCreated=workers*pages*page;
    }else stats.cpuReused=workers*pool[0].bank.pages*page;
    Object.assign(stats,{workers,simd,bandRows:rows});
    signal?.addEventListener('abort',abort,{once:true});
    for(let y=0;y<height;y+=rows*workers){
     checkAbort(signal);
     const jobs=[];
     for(let j=0;j<workers&&y+j*rows<height;j++){
      // One iteration crosses at most one row. The full halo makes each
      // output independent of scheduling, worker count and band boundaries.
      const low=y+j*rows,high=Math.min(height,low+rows),a=Math.max(0,low-steps),b=Math.min(height,high+steps);
      jobs.push(band(pool[j],level.subarray(a*w,b*w),lut,[w,b-a,steps,sigma,stats.lo,stats.hi,low-a,high-a,stats.seed],low,out,stats));
     }
     const failed=(await Promise.allSettled(jobs)).find(r=>r.status==='rejected');
     if(failed)throw failed.reason;
     await pause();
    }
    return;
   }catch(error){
    stop();checkAbort(signal);
    const recoverable=['WORKER_RESOURCE','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error.code)||error.name==='SecurityError';
    if(workers===1||!recoverable)throw error;
    stats.workerFallback=error.message;workers=1;
   }finally{signal?.removeEventListener('abort',abort);}
  }
 }
 return {run,repair,preload,clear,stop};
}
