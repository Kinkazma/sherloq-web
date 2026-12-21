import "../../runtime-context.js?v=0.33.3";
// The atlas requires linear descriptor order, though workers complete square
// tiles out of order. Publish one full horizontal band per group of workers.
import {allocateOwnedTypedArray} from './allocation.js';
import {checkAbort,createCooperator,requireValue} from './errors.js';
import {createSegmentedBytes} from './segmented-bytes.js';

const storageFault=e=>['STORAGE_UNAVAILABLE','STORAGE_IO','STORAGE_LIMIT','STORAGE_QUOTA'].includes(e?.code);
const cleanupPending=e=>e?.details?.temporaryArrayRetirementPending||
  e?.details?.cleanupErrors?.length||e?.cleanupErrors?.length;

export async function planDescriptorBands({tile,tiled,fragments,recipe,shape,original,workingBytes},
                                          {budget,signal,enabled}){
  if(!enabled||!tile||tiled.size!==1||fragments.length!==1||recipe.method!==0||
     recipe.reflection||recipe.patch!==recipe.targetPatch||shape.dimensions!==12)return null;
  const {width,height}=shape,r=fragments[0];
  if(!tiled.has(r)||r.x!==0||r.y!==0||width!==r.width||height!==r.height)return null;
  const row=width*shape.dimensions*4,size=row*height,n=width*height;
  const bytes=row*Math.min(tile.side,height),available=budget.limit-budget.total();
  // Forecast the dense case only. Tiny masks can still use the same store.
  // Never trade desktop RAM for disk when the two banks can coexist.
  if(size*2<=budget.limit||size+11*n>available||bytes+workingBytes+2*n>available)return null;
  checkAbort(signal);
  let frame;
  try{
    const session=original?.session??await original?.ensureTemporarySession?.({signal});
    checkAbort(signal);
    if(session?.backend!=='opfs')return null;
    frame=allocateOwnedTypedArray(Uint8Array,bytes,
      {budget,owner:'patchmatch',label:'dense-descriptor-band'});
    const store=await createSegmentedBytes(size,{budget,signal,temporarySession:session,
      storage:'temporary',shared:true,owner:'patchmatch',label:'strict-native-descriptor-bank'});
    return {frame,store,row,height,across:Math.ceil(width/tile.side),side:tile.side,
      stats:{frameBytes:bytes,bytes:0,writes:0,bands:0,backing:store.storage}};
  }catch(error){
    frame?.release();
    if(cleanupPending(error))throw error;
    checkAbort(signal);
    if(storageFault(error)||
        ['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code))return null;
    throw error;
  }
}

async function commit(band,offset,length,{budget,signal}){
  const {frame,store,stats}=band;
  const cooperate=createCooperator(signal);
  for(let at=0;at<length;at+=store.chunkBytes){
    await cooperate();
    const bytes=frame.data.subarray(at,Math.min(length,at+store.chunkBytes));
    try{await store.write(bytes,offset+at);}
    catch(error){
      if(cleanupPending(error)||!storageFault(error)||store.storage!=='temporary')throw error;
      checkAbort(signal);
      // The completed prefix is still authoritative. Only retry the unpublished
      // block. migrate() commits after reading every byte or keeps the old file.
      if(budget.total()+store.byteLength>budget.limit)
        await budget.reclaim?.(store.byteLength,{signal,owner:'patchmatch'});
      if(budget.total()+store.byteLength>budget.limit)throw error;
      await store.migrate('memory',{signal});
      checkAbort(signal);
      await store.write(bytes,offset+at);
      stats.recovery=error.code;stats.backing=store.storage;
    }
    stats.writes++;stats.bytes+=bytes.byteLength;
  }
  stats.bands++;
}

export async function runDescriptorTiles(pool,count,band,hooks){
  if(!band)return pool.run(count,hooks);
  const {across,row,side,height,frame}=band;
  requireValue(count===across*Math.ceil(height/side),'Invalid descriptor grid');
  for(let start=0,y=0;start<count;start+=across,y+=side){
    const offset=y*row,length=Math.min(side,height-y)*row;
    let copied=0,last;
    const write=(bytes,to)=>{
      const local=to-offset;
      requireValue(local>=0&&local+bytes.length<=length,'Descriptor outside its active band');
      frame.data.set(bytes,local);copied+=bytes.length;
    };
    await pool.run(across,{signal:hooks.signal,phase:hooks.phase,
      prepare:(i,ctx)=>hooks.prepare(start+i,ctx),
      consume:(i,output,ctx)=>hooks.consume(start+i,output,ctx,write),
      onProgress:event=>{
        const progress={...event,completed:start+event.completed,total:count};
        if(event.completed===across)last=progress;else hooks.onProgress?.(progress);
      }});
    checkAbort(hooks.signal);
    requireValue(copied===length&&last,'Incomplete descriptor band');
    await commit(band,offset,length,{budget:pool.budget,signal:hooks.signal});
    checkAbort(hooks.signal);
    hooks.onProgress?.({...last,descriptorBands:{...band.stats}});
  }
}
