import "../../runtime-context.js?v=0.33.3";
import {checkAbort} from './errors.js';

// Only link the actual backing data. Never traverse metadata, sources or an
// arbitrary analysis graph. The public descriptor remains serializable.
const owners=new WeakMap();
function collect(value,banks){
 if(!value)return;
 if(Array.isArray(value)){for(const entry of value)collect(entry,banks);return;}
 const linked=owners.get(value)??owners.get(value.descriptor);
 if(linked){for(const store of linked)banks.add(store);}
 else if(typeof value.spill==='function'&&typeof value.readInto==='function')banks.add(value);
}

export function linkResultStores(value,...stores){
 if(value&&typeof value==='object'){
  const banks=owners.get(value)??new Set();
  for(const entry of stores)collect(entry,banks);
  if(banks.size){
   owners.set(value,banks);
   // Region wrappers sometimes keep the immutable descriptor and replace
   // dispose(). Only object identity in this realm can recover such a link.
   const descriptor=value.descriptor;
   if(descriptor&&typeof descriptor==='object'&&Object.isFrozen(descriptor))owners.set(descriptor,banks);
  }
 }
 return value;
}

// A session-wide refusal should not trigger another attempt for each bank.
// A single failed write in an otherwise usable session stays local to the file.
export function storageBlocked(error){
 const code=typeof error?.code==='string'?error.code:error?.name;
 if(code==='STORAGE_IO')return !!(error?.details?.previousFailure||
   ['opfs','indexeddb'].every(backend=>error?.causes?.some?.(c=>c.backend===backend)));
 return ['STORAGE_BUSY','STORAGE_UNAVAILABLE','STORAGE_QUOTA','QuotaExceededError','NotAllowedError','SecurityError'].includes(code);
}

// Only report the measured change in the charged cache, never the file
// length. A reader may already have yielded all of its pages to pressure.
export function releaseResultPages(bank,stats){
 if(!bank?.hasReadCache)return;
 stats.hasReadCache=true;
 const bytes=bank.releaseReadCache?.();
 if(Number.isSafeInteger(bytes)&&bytes>0)
  stats.pageCacheReleasedBytes=(stats.pageCacheReleasedBytes??0)+bytes;
}

export async function pageResultStores(values,{signal,targetBytes=Infinity}={}){
 const banks=new Set(),stats={releasedBytes:0,writtenBytes:0,moved:0,busy:0,unavailable:0,already:0,failures:[]};
 checkAbort(signal);collect(values,banks);
 // A single migration at a time shares the funded staging window. A published
 // handle continues to use the same object and revision after the commit.
 const size=bank=>bank.allocatedBackingBytes??bank.byteLength??0;
 const ordered=[];
 for(const bank of banks){
  if(bank.storage==='temporary'){stats.already++;releaseResultPages(bank,stats);}
  else ordered.push({bank,bytes:size(bank)});
 }
 ordered.sort((a,b)=>b.bytes-a.bytes);
 for(const {bank} of ordered){
  checkAbort(signal);
  if(stats.releasedBytes>=targetBytes)break;
  if(bank.storage==='temporary'){stats.already++;releaseResultPages(bank,stats);continue;}
  if(bank.storage!=='memory'||bank.canSpill===false){stats.unavailable++;continue;}
  const bytes=size(bank);
  try{
   if(await bank.spill({signal})&&bank.storage==='temporary'){
    stats.moved++;stats.releasedBytes+=bytes;stats.writtenBytes+=bytes;
   }else if(bank.storage==='temporary')stats.already++;
   else stats.busy++;
   if(bank.storage==='temporary')releaseResultPages(bank,stats);
  }catch(error){
   checkAbort(signal);
   if(error?.code==='BUSY')stats.busy++;
   else if(error?.code==='STORAGE_UNAVAILABLE'){stats.unavailable++;stats.storageBlocked=true;break;}
   else{
    const code=typeof error?.code==='string'?error.code:error?.name||'STORAGE_ERROR';
    stats.failures.push(code);
    if(storageBlocked(error)){stats.storageBlocked=true;break;}
   }
  }
 }
 return stats;
}
