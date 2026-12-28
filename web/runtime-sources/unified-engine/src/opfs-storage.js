import "../../runtime-context.js?v=0.33.3";
import {byteRange,byteLength as rangeLength,byteView} from './memory-range.js';
// Job-scoped origin-private storage. Requires a dedicated worker for sync I/O.
// No user-visible file picker, persistence request, remote endpoint or native mmap.
import {EngineError,requireValue,checkAbort} from './errors.js';
// Keep physical files below browser sync-handle signed-size limits. Logical
// arrays and callers retain safe-integer offsets across these exact byte shards.
const FILE_BYTES=1024**3;
const ROOT_NAME='sherloq-temporary-v1',validId=id=>/^job-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);
function storageError(error){if(error instanceof EngineError)return error;return new EngineError(error?.name==='QuotaExceededError'?'STORAGE_QUOTA':error?.name==='NotSupportedError'?'STORAGE_UNAVAILABLE':'STORAGE_IO','Temporary browser storage failed ('+(error?.name??'unknown')+').',{cause:error});}
export async function temporaryStorageCapabilities(){
 const storage=globalThis.navigator?.storage;if(!storage?.getDirectory)return {available:false,reason:'Origin-private file storage unavailable',quotaBytes:null,usageBytes:null};
 let estimate={};try{estimate=await storage.estimate();}catch{}
 return {available:typeof FileSystemFileHandle!=='undefined'&&typeof FileSystemFileHandle.prototype.createSyncAccessHandle==='function',requiresDedicatedWorker:true,quotaBytes:Number.isFinite(estimate.quota)?estimate.quota:null,usageBytes:Number.isFinite(estimate.usage)?estimate.usage:null,estimateIsReservation:false};
}
export async function createTemporarySession({signal,maximumBytes=Infinity,id:requestedId}={}){
 checkAbort(signal);requireValue(maximumBytes===Infinity||Number.isSafeInteger(maximumBytes)&&maximumBytes>=0,'Invalid storage allowance.');
 const capability=await temporaryStorageCapabilities();if(!capability.available)throw new EngineError('STORAGE_UNAVAILABLE','Origin-private synchronous file access is unavailable in this context.');
 let parent,directory;const id=requestedId??'job-'+crypto.randomUUID();requireValue(validId(id),'Invalid owned temporary session ID.');
 try{const root=await navigator.storage.getDirectory();parent=await root.getDirectoryHandle(ROOT_NAME,{create:true});try{await parent.getDirectoryHandle(id);throw new EngineError('STORAGE_BUSY','Temporary session ID already exists.');}catch(e){if(e.name!=='NotFoundError')throw e;}directory=await parent.getDirectoryHandle(id,{create:true});checkAbort(signal);}catch(error){if(directory)try{await parent.removeEntry(id,{recursive:true});}catch{}throw storageError(error);}
 // Usage estimates may remain high after deleted jobs; free-space estimates are
 // advisory, including quota (Chromium can report usage +10GiB for privacy).
 // Only an explicit caller allowance bounds logical arrays;
 // real I/O quota failures remain authoritative and are never hidden.
 const estimatedAvailable=capability.quotaBytes===null||capability.usageBytes===null?Infinity:Math.max(0,capability.quotaBytes-capability.usageBytes),limit=maximumBytes,files=new Map(),pending=new Set();let reserved=0,peak=0,serial=0,disposed=false,disposing;
 function alive(){if(disposed)throw new EngineError('DISPOSED','Temporary session disposed.');}
 function close(record){let failed=false,first;for(const part of record.parts)if(!part.closed)try{if(part.handle){const answer=part.handle.close();if(answer===0||answer===false)throw answer;}part.closed=true;}catch(error){if(!failed){failed=true;first=error;}}if(failed)throw first;record.closed=true;}
 function remove(record){if(record.removing)return record.removing;if(!files.has(record.id))return Promise.resolve();const task=(async()=>{try{close(record);for(const part of record.parts)if(!part.removed){await directory.removeEntry(part.name);part.removed=true;}files.delete(record.id);reserved-=record.byteLength;}catch(error){if(error===0||error===false)throw error;throw storageError(error);}})();record.removing=task;void task.catch(()=>{if(record.removing===task)record.removing=null;});return task;}
 return {
  id,capability,
  snapshot:()=>({reservedBytes:reserved,peakReservedBytes:peak,estimatedAvailableBytes:Number.isFinite(estimatedAvailable)?estimatedAvailable:null,estimateIsAdmissionLimit:false,logicalLimitBytes:Number.isFinite(limit)?limit:null,openFiles:files.size,physicalFiles:[...files.values()].reduce((n,r)=>n+r.parts.filter(p=>!p.closed).length,0),maximumPhysicalFileBytes:FILE_BYTES}),
  async create(byteLength,{signal}={}){
   alive();checkAbort(signal);requireValue(Number.isSafeInteger(byteLength)&&byteLength>=0,'Invalid temporary array length.');if(byteLength>limit-reserved)throw new EngineError('STORAGE_QUOTA','Planned temporary arrays exceed the explicit storage allowance.',{details:{opfsAllocation:{byteLength,reason:'allowance',retired:true}}});
   reserved+=byteLength;peak=Math.max(peak,reserved);const name='array-'+(++serial);
   const operation=(async()=>{let emptyAllocation=false;const parts=[],record={id:name,parts,byteLength,closed:false,sealed:false};files.set(name,record);
   try{
    for(let index=0;index<Math.max(1,Math.ceil(byteLength/FILE_BYTES));index++){
     alive();checkAbort(signal);const part={name:index?name+'-'+index:name,handle:null,closed:false};
     const file=await directory.getFileHandle(part.name,{create:true});parts.push(part);
     part.handle=await file.createSyncAccessHandle();alive();checkAbort(signal);
     const length=Math.min(FILE_BYTES,byteLength-index*FILE_BYTES);part.handle.truncate(length);
     const actual=part.handle.getSize();if(actual!==length){emptyAllocation=actual===0&&length>0;throw new EngineError('STORAGE_IO','Temporary file size differs after allocation: requested '+length+', actual '+actual+', logical array '+byteLength+', reserved '+reserved+'.');}
    }
     let opening,invalid=false;
     function usable(){
      alive();if(record.closed||record.removing)throw new EngineError('DISPOSED','Temporary array closed.');
      if(invalid)throw new EngineError('STORAGE_IO','Incomplete temporary array reduction.');
     }
     function shardLength(length,index){return Math.max(0,Math.min(FILE_BYTES,length-index*FILE_BYTES));}
     function verifyWritable(expected){
      usable();
      if(record.sealed||opening)throw new EngineError('BUSY','Published temporary array cannot be reduced.');
      try{
       if(expected!==byteLength||parts.some((part,index)=>part.closed||part.handle.getSize()!==shardLength(byteLength,index)))throw new EngineError('STORAGE_IO','Unexpected temporary array size before reduction.');
       return true;
      }catch(error){throw storageError(error);}
     }
     // Exclusive owner only. Empty trailing shards stay tracked until disposal.
     // A partial reduction invalidates the array but retains its entire debit.
     function shrinkToPrefix(length){
      requireValue(Number.isSafeInteger(length)&&length>=0&&length<byteLength,'Invalid temporary prefix.');
      verifyWritable(byteLength);
      try{
       for(let i=0;i<parts.length;i++){
        const handle=parts[i].handle,wanted=shardLength(length,i);
        if(wanted!==shardLength(byteLength,i)){handle.truncate(wanted);handle.flush();}
        if(handle.getSize()!==wanted)throw new EngineError('STORAGE_IO','Unexpected temporary array size after reduction.');
       }
      }catch(error){invalid=true;throw storageError(error);}
      reserved-=byteLength-length;record.byteLength=byteLength=length;return length;
     }
     async function seal(){
      usable();
      if(opening)return opening;if(record.sealed)return;
      opening=(async()=>{for(const part of parts){part.handle.flush();part.handle.close();part.closed=true;}for(const part of parts){const file=await directory.getFileHandle(part.name);part.file=file;try{part.handle=await file.createSyncAccessHandle({mode:'read-only'});}catch(error){if(!['TypeError','NotSupportedError'].includes(error.name))throw error;part.handle=await file.createSyncAccessHandle();}part.closed=false;}record.sealed=true;})().finally(()=>{opening=null;});return opening;
     }
    function transfer(bytes,offset,writing){
     usable();
     const original=bytes;bytes=byteRange(bytes);const total=rangeLength(bytes);requireValue(Number.isSafeInteger(offset)&&offset>=0&&offset<=byteLength-total,'Invalid temporary byte range.');
     try{let done=0;while(done<total){const at=offset+done,index=Math.floor(at/FILE_BYTES),within=at%FILE_BYTES,length=Math.min(total-done,FILE_BYTES-within),part=byteView(bytes,done,length),handle=parts[index].handle;
      const count=writing?handle.write(part,{at:within}):handle.read(part,{at:within});
      if(!Number.isSafeInteger(count)||count<=0||count>length)throw new EngineError('STORAGE_IO',writing?'Incomplete temporary array write.':'Unexpected end of temporary array.');
      done+=count;
     }return writing?undefined:original;}catch(error){throw storageError(error);}
    }
     return {get byteLength(){return byteLength;},verifyWritable,shrinkToPrefix,readInto:(target,offset)=>{if(opening){const bytes=byteRange(target);return opening.then(()=>{transfer(bytes,offset,false);return target;});}return transfer(target,offset,false);},write:(source,offset)=>{if(record.sealed||opening)throw new EngineError('BUSY','A published immutable temporary array cannot be modified.');return transfer(source,offset,true);},
     async exportReadOnly(){await seal();if(!parts.every(part=>part.handle.mode==='read-only'))return null;return {kind:'opfs-readonly',byteLength,fileBytes:FILE_BYTES,files:parts.map(part=>part.file),sessionId:id,arrayId:name};},
     flush(){usable();if(record.sealed)return;try{for(const part of parts)part.handle.flush();}catch(error){throw storageError(error);}},
     dispose:()=>remove(record)};
   }catch(error){const primary=error===0||error===false?error:storageError(error);try{
    await remove(record);
    // A caller may reuse existing space only after the refused request has
    // actually retired. Never infer a capacity failure from arbitrary I/O.
    if(emptyAllocation||primary?.code==='STORAGE_QUOTA')primary.details={...primary.details,opfsAllocation:{byteLength,reason:emptyAllocation?'empty':'quota',retired:true}};
   }catch(cleanup){if(primary&&typeof primary==='object')primary.details={...primary.details,temporaryArrayRetirementPending:true};}throw primary;}})();pending.add(operation);operation.then(()=>pending.delete(operation),()=>pending.delete(operation));return operation;
  },
  dispose(){if(disposing)return disposing;disposed=true;const task=(async()=>{await Promise.allSettled([...pending]);await Promise.allSettled([...files.values()].map(r=>r.removing).filter(Boolean));let failed=false,first;for(const r of files.values())if(!r.closed)try{close(r);}catch(e){if(!failed){failed=true;first=e;}}if(failed){if(first===0||first===false)throw first;throw storageError(first);}try{await parent.removeEntry(id,{recursive:true});}catch(error){if(error===0||error===false)throw error;throw storageError(error);}files.clear();reserved=0;})();disposing=task;void task.catch(()=>{if(disposing===task)disposing=null;});return task;}
 };
}
export async function removeTerminatedTemporarySession(id){
 requireValue(typeof id==='string'&&validId(id),'Invalid owned temporary session ID.');
 const root=await navigator.storage.getDirectory();let parent;try{parent=await root.getDirectoryHandle(ROOT_NAME);}catch(e){if(e.name==='NotFoundError')return;throw storageError(e);}
 // A terminated worker may release its file lock asynchronously. Never remove
 // the entire namespace or another session as a cleanup shortcut.
 for(let attempt=0;attempt<9;attempt++)try{await parent.removeEntry(id,{recursive:true});return;}catch(e){if(e.name==='NotFoundError')return;if(attempt===8||!['NoModificationAllowedError','InvalidStateError'].includes(e.name))throw storageError(e);await new Promise(resolve=>setTimeout(resolve,Math.min(250,10*2**attempt)));}
}
