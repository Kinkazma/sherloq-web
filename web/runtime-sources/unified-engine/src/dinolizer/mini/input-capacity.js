// Only grow input storage between completed runs. The graph, weights and all
// neural kernels remain resident. A failed growth retires the normal GPU transaction.
import {cacheInput,inputPlan} from './atlas-fp8-cache.js';
export async function makeInputStore({owner,rec,make,dev,input,slotSize,batch,limits,norms}){
  let current,free,capacity;
  const buffers=new Set(),release=rec.workspace;
  rec.workspace=()=>{free?.();release();};
  async function ensure(next){
    if(capacity&&next.pixels<=capacity.pixels&&next.tiles<=capacity.tiles)return;
    const target={pixels:Math.max(capacity?.pixels??0,next.pixels),tiles:Math.max(capacity?.tiles??0,next.tiles)};
    const bytes=inputPlan(target,batch);
    if(bytes.source>dev.limits.maxStorageBufferBindingSize||bytes.source>dev.limits.maxBufferSize)
      throw Error('Image trop grande pour le tampon WebGPU disponible.');
    if(current){
      await dev.queue.onSubmittedWorkDone();
      for(const b of buffers){b.destroy();rec.buffers.delete(b);}
      buffers.clear();
      current=null;
      free();
    }
    free=owner.budget.reserve(bytes.total);
    current=await cacheInput(dev,(...args)=>{
      const buffer=make(...args);
      buffers.add(buffer);
      return buffer;
    },input,slotSize,batch,target,norms);
    capacity=target;
  }
  await ensure(limits);
  return {ensure,upload:data=>current.upload(data),gather:(pass,count)=>current.gather(pass,count)};
}
