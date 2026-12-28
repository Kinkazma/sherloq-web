import {createNeuralTensor} from '../../unified-engine/src/neural-tensor-store.js';
import {createTemporarySession} from '../../unified-engine/src/temporary-storage.js';
import {migrationWorkspaceBytes,missingMigrationWorkspaceBytes} from '../../unified-engine/src/migration-workspace.js';
import {checkAbort, EngineError} from '../../unified-engine/src/errors.js';

// The inner dimension is contiguous NHWC. A complete strip needs one I/O,
// irrespective of the number of channels. Single-channel banks are also
// directly readable by the product's segmented display and export routines.
export function banks({budget,signal,workspace,storage}){
  const live=new Set(),spilled=new WeakSet();
  let session,opening,closed;
  const free=()=>Math.max(0,budget.limit-budget.total());
  const stats={banks:0,temporaryBanks:0,migrations:0,readBytes:0,writtenBytes:0};
  function observe(data,initial=false){
    if(data.storage!=='temporary'||spilled.has(data))return;
    spilled.add(data);
    stats.temporaryBanks++;
    if(!initial)stats.migrations++;
  }
  // Only called between strips. A migration is committed by the segmented
  // store after the last write and flush, never during an active read.
  async function room(bytes){
    checkAbort(signal);
    if(storage==='memory'||free()>=bytes)return;
    const candidates=[...live].filter(t=>t.storage==='memory');
    candidates.sort((a,b)=>b.byteLength-a.byteLength);
    for(const t of candidates){
      if(free()>=bytes)break;
      await t.spill({signal});
      observe(t);
    }
  }
  async function park(data){
    if(storage==='memory'||data.storage!=='memory'||!live.has(data))return;
    await data.spill({signal});
    observe(data);
    stats.parkedBytes=(stats.parkedBytes??0)+data.byteLength;
  }
  function temporary({signal:caller=signal}={}){
    // Published banks can outlive inference. Share a successful opening or
    // an in-flight one, never a refusal from an earlier paging request.
    opening??=createTemporarySession({budget,signal:caller}).then(s=>session=s,error=>{
      opening=null;
      throw error;
    });
    return opening;
  }
  async function create(h,w,c=1,{cold=false}={}){
    checkAbort(signal);
    const bytes=h*w*c*4;
    const migration=missingMigrationWorkspaceBytes(budget,migrationWorkspaceBytes(bytes));
    const fit=free()>=workspace+bytes+migration&&!budget.isBackingUnderPressure?.('array-buffer');
    const mode=storage&&storage!=='auto'?storage:fit&&!cold?'auto':'temporary';
    const data=await createNeuralTensor(1,h,w*c,{budget,signal,storage:mode,cooperation:'bounded',
      owner:'trufor-v3',label:'v3-feature',getTemporarySession:temporary});
    live.add(data);
    stats.banks++;
    observe(data,true);
    const stride=w*c;
    return {h,w,c,stride,data,
      async read(top,target,offset=0){
        await data.readInto(target,top*stride+offset,{signal});
        if(data.storage==='temporary')stats.readBytes+=target.byteLength;
      },
      async borrow(top,count,pool){
        const staged=pool?.host('attention',count*stride);
        if(staged){
          try{await this.read(top,staged.data);return staged;}
          catch(e){staged.release();throw e;}
        }
        const row=await data.readRows(top,count,{signal});
        if(data.storage==='temporary')stats.readBytes+=row.data.byteLength;
        return row;
      },
      async write(top,src){
        if(!src.length||src.length%stride)throw RangeError('Partial V3 row');
        await data.writeRows(top,src.length/stride,src,{signal});
        observe(data);
        if(data.storage==='temporary')stats.writtenBytes+=src.byteLength;
      },
      upload(gpu,top,rows,flat=false,slot=0){
        return gpu.upload(flat?[1,rows*w,c]:[1,rows,w,c],a=>this.read(top,a),slot);
      },
      async release(){
        if(!live.has(data))return;
        await data.dispose();
        live.delete(data);
      }
    };
  }
  async function close(){
    const outcomes=await Promise.allSettled(Array.from(live,x=>x.dispose()));
    live.clear();
    await session?.dispose();
    for(const status of outcomes)if(status.status==='rejected')throw status.reason;
  }
  // A unit of work may allocate unpublished outputs before losing its GPU.
  // Discard only these outputs. Committed banks and the storage job survive.
  function checkpoint(){
    const before=new Set(live);
    return async()=>{
      for(const t of live)if(!before.has(t)){
        await t.dispose();
        live.delete(t);
      }
    };
  }
  return {create,free,room,park,checkpoint,temporary,dispose:()=>closed??=close(),
    resident:()=>Array.from(live).reduce((n,t)=>n+(t.storage==='memory'?t.byteLength:0),0),
    stats:()=>({...stats,backend:session?.backend??'memory',
      peakTemporaryBytes:session?.snapshot().peakReservedBytes??0,live:live.size})};
}

// Largest complete K/V pair plus the native provider's copy and projection.
// Rows, not photos, shrink to use the remaining workspace.
export function scratchFor(stages){
  return Math.max(...stages.map(s=>8*s.keys*s.heads*(s.stage===1?48:64)*4));
}

export function rowsFor(free,capacity,stride,{copies,halo=0,alignment=1,maxRows=Infinity}){
  const bytes=4*stride;
  const raw=Math.min(maxRows,Math.floor(free/(copies*bytes))-halo,Math.floor(capacity/(4*bytes))-halo);
  const rows=Math.floor(raw/alignment)*alignment;
  if(rows<alignment){
    const requestedBytes=(alignment+halo)*bytes*copies;
    throw new EngineError('MEMORY_LIMIT','Insufficient space for one aligned V3 strip.',{
      details:{stage:'trufor-strip',requestedBytes,availableBytes:free,
        shortfallBytes:Math.max(0,requestedBytes-free),maxBindingBytes:capacity}});
  }
  return rows;
}

// Stay on the same dense attention kernel when the full sequence uses it.
// The native EP switches to split-reduce on a tail shorter than 32 queries.
export function queryCount(remaining,limit){
  if(remaining<=limit)return remaining;
  if(limit>=64&&remaining-limit<32)return remaining-32;
  return limit;
}
