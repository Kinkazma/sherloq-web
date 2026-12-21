import "../../runtime-context.js?v=0.33.3";
import {checkAbort} from './errors.js';

// A descriptor occupies 32 RGBA texels. No JS copy of the full bank.
const symbol=Symbol('sift-storage');
// Some implementations allocate one full subresource for the first
// partial write, even for a very small transfer. Use 64-row layers
// above 256 MiB. The ordinary path keeps its original texture and shader.
export function texturePlan(count){
 const rows=Math.ceil(count/128),paged=rows>4096;
 const height=paged?64:rows,layers=paged?Math.ceil(rows/height):1;
 return {height,layers,bytes:height*layers*65536,prefix:paged?'texture-pages-':'texture-'};
}
export function streamedBank(store,count){
 return {[symbol]:true,store,length:count*128,byteLength:count*512};
}
export function isSiftBank(value,n){
 return value?.[symbol]===true&&typeof value.store?.readInto==='function'&&value.store.byteLength===n*512;
}
export function chooseTransport({count,bankBytes,nativeBytes,budget,compact,streamSift,denseForm}){
 if(streamSift===false)return false;
 const free=budget.limit-budget.total();
 // Prefer the existing path on roomy systems. A binding refusal there may
 // still be retried using textures, without rebuilding native descriptors.
 const possible=count<=128*8192;
 // Direct: host + GPU + upload credits coexist with native reverse.
 // On desktops only switch when these reservations alone cannot fit.
 const mobile=denseForm==='tablet'||denseForm==='phone';
 return possible&&(compact||streamSift===true||nativeBytes>=2**31||
    free<bankBytes*3+nativeBytes||(mobile&&count*512>8*1024**2));
}

export async function makeRoom({budget,signal,first,second,active,n,count,iterations,width,height}){
 // Estimate simultaneous reservations before materializing textures.
 // The actual owner still reserves and registers every allocation.
 const blocks=Math.ceil((width+2*height-2)/4),groups=Math.ceil(height/4);
 const layout=texturePlan(count),rows=layout.height*layout.layers;
 const textureBytes=layout.bytes*(first===second?1:2);
 // Bound the actual reservations of the texture path. At most two pool
 // entries per centre. The compact plan can only remove rows and steps.
 const waves=blocks*groups,steps=1+iterations*blocks,axes=(width+height)*4;
 const packed=(n+count*2+(active?count+2*waves:0))*4+axes;
 const payload=packed+steps*256;
 const plan=active?n*24+2*waves+(blocks+1)*8:0;
 // Device field, device readback and host reverse state remain live.
 const common=textureBytes+count*48+plan+steps*1024+iterations*waves*4+
   height*64+groups*16384+axes;
 // The upload scratch is gone before writeBuffer stages the pools.
 // Host copies retire before mapping, returning or publishing a field.
 const transfer=2*payload+Math.max(payload,Math.min(128,rows)*131072);
 const execute=payload+Math.max(count*16,n*8);
 const margin=(first.storage==='memory'&&second.storage==='memory'?4:8)*1024**2;
 const extra=common+Math.max(transfer,execute)+margin;
 const room=()=>budget.limit-budget.total();
 checkAbort(signal);
 // Two field buffers and the live host state must coexist with the
 // textures. Never move a bank to disk for an impossible reservation.
 const minimum=textureBytes+count*48+n*8;
 if(minimum>budget.limit||extra<=room())return {textureBytes,extra};
 if(budget.reclaim)await budget.reclaim(extra,{signal,owner:'patchmatch'});
 // The input remains fully readable even if temporary storage is selected.
 // Only migrate if existing idle owners could not provide enough space.
 for(const store of new Set([first,second])){
  checkAbort(signal);
  if(extra<=room())break;
  if(store.storage==='memory'&&store.spill){
   try{await store.spill({signal});}
   catch(e){if(store.storage!=='memory'||!['STORAGE_UNAVAILABLE','STORAGE_LIMIT','STORAGE_QUOTA','MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(e?.code))throw e;}
  }
 }
 checkAbort(signal);
 return {textureBytes,extra};
}
