// The index retains handles and sizes, never the whole lot's result Blobs.
// Files belong to this open batch only and are removed by reset/dispose.
const ROOT='sherloq-batch-temporary-v1';
const storageError=error=>Object.assign(Error(error?.name==='QuotaExceededError'?'Stockage temporaire plein : les sorties précédentes restent disponibles.':'Stockage temporaire du lot indisponible : '+(error?.message??String(error))),{code:error?.name==='QuotaExceededError'?'STORAGE_QUOTA':'STORAGE_IO',cause:error});
export async function createBatchTemporaryDirectory({rootFactory=()=>navigator.storage.getDirectory(),locks=globalThis.navigator?.locks}={}){
 let parent,directory;const id='batch-'+crypto.randomUUID();
 let unlock,lease;const key=name=>ROOT+':'+name;
 try{
  if(locks){const ready=new Promise(resolve=>{lease=locks.request(key(id),async()=>{const held=new Promise(done=>unlock=done);resolve();await held;});});await Promise.race([ready,lease]);}
  parent=await (await rootFactory()).getDirectoryHandle(ROOT,{create:true});directory=await parent.getDirectoryHandle(id,{create:true});
  // A dead tab releases its Web Lock. Never reclaim another live batch's
  // directory; older sessions are removed only when their lock is available.
  if(locks&&typeof parent.entries==='function')for await(const [name]of parent.entries())if(name!==id&&/^batch-[a-f0-9-]{36}$/.test(name))await locks.request(key(name),{ifAvailable:true},async lock=>{if(lock)try{await parent.removeEntry(name,{recursive:true});}catch(error){if(!['NotFoundError','NoModificationAllowedError','InvalidStateError'].includes(error.name))throw error;}});
 }catch(error){if(directory)await parent.removeEntry(id,{recursive:true}).catch(()=>{});unlock?.();await lease?.catch(()=>{});throw storageError(error);}
 // The owner has stopped using the directory. Even if removal fails,
 // release its lock so a later tab can reclaim an abandoned directory.
 let retirement;
 return {directory,cleanup(){
  return retirement??=Promise.resolve().then(async()=>{
   try{await parent.removeEntry(id,{recursive:true});}
   catch(error){if(error?.name!=='NotFoundError')throw error;}
   finally{const released=lease;unlock?.();unlock=lease=null;await released;}
  }).catch(error=>{retirement=null;throw error;});
 }};
}
// The store owns a private destination before a producer can write to it.
// No index entry exists until the producer has returned its loans, the file
// is closed and its actual size agrees with the archive descriptor.
function scientificWriter(storage,stage){
 return async function writeScientific(path,produce,{signal,type='application/zip'}={}){
  const trace={storage,route:'stream',phase:'create',requestedBytes:null,writtenBytes:0,closedBytes:null,committed:false,cleanup:'not-created'};
  const check=()=>{if(signal?.aborted)throw Object.assign(Error('Export cancelled.'),{code:'CANCELLED'});};
  try{
   check();
   await stage(path,type,async({batchFile,write})=>{
    check();trace.phase='produce';let described=false;
    const receipt=await produce({
     batchFile,
     acceptArchive(descriptor){
      const size=descriptor.byteLength;
      if(described||trace.writtenBytes||!Number.isSafeInteger(size)||size<=0)throw storageError(Error('Invalid archive descriptor.'));
      described=true;trace.requestedBytes=size;
      if(descriptor.metrics?.storage!=='batch-opfs')return false;
      const receipt=descriptor.metrics.scientificExport;
      if(!batchFile||receipt?.route!=='direct'||receipt.phase!=='closed'||receipt.requestedBytes!==size||
         receipt.writtenBytes!==size||receipt.closedBytes!==size)throw storageError(Error('Incomplete direct archive.'));
      Object.assign(trace,receipt,{phase:'release'});return true;
     },
     async write(bytes){
      check();
      if(trace.route==='direct'||!(bytes instanceof Uint8Array)||!Number.isSafeInteger(trace.writtenBytes+bytes.byteLength)||
         trace.requestedBytes!==null&&trace.writtenBytes+bytes.byteLength>trace.requestedBytes)throw storageError(Error('Invalid archive page.'));
      if(!bytes.byteLength)return;
      trace.phase='write';await write(bytes);trace.writtenBytes+=bytes.byteLength;
      trace.phase='produce';check();
     }
    });
    check();
    if(!described&&receipt?.expectedBytes!==undefined)trace.requestedBytes=receipt.expectedBytes;
    if(!trace.writtenBytes||trace.requestedBytes!==null&&trace.writtenBytes!==trace.requestedBytes)throw storageError(Error('Incomplete scientific archive.'));
   },trace,check);
   return {...trace,phase:'committed',committed:true,cleanup:'batch-owned'};
  }catch(primary){
   const code=primary?.name==='QuotaExceededError'?'STORAGE_QUOTA':typeof primary?.code==='string'?primary.code:trace.phase==='produce'?'BATCH_EXPORT_ERROR':'STORAGE_IO';
   const details={...primary?.details,scientificExport:{...trace,...primary?.details?.scientificExport}};
   const error=Object.assign(Error(primary?.message??String(primary),{cause:primary}),{code,details});
   throw error;
  }
 };
}
async function createOpfsBatchArtifactStore(options={}){
 const temporary=await createBatchTemporaryDirectory(options),{directory}=temporary,records=new Map(),pending=new Set();let serial=0,disposed=false,disposing,clearing;
 const alive=()=>{if(disposed)throw Object.assign(Error('Stockage du lot fermé.'),{code:'DISPOSED'});};
 const remove=async record=>{try{await directory.removeEntry(record.name);}catch(error){if(error?.name!=='NotFoundError')throw storageError(error);}};
 const lanes=new Map(),unretired=new Set();
 async function mutate(path,action){
  while(clearing)await clearing;
  alive();
  const task=(lanes.get(path)??Promise.resolve()).catch(()=>{}).then(()=>{alive();return action();});
  lanes.set(path,task);pending.add(task);
  try{return await task;}finally{pending.delete(task);if(lanes.get(path)===task)lanes.delete(path);}
 }
 async function drainFailed(){for(const retire of unretired)await retire();}
 function stage(path,type,produce,trace,check){
  return mutate(path,async()=>{
   check();const name='output-'+(++serial);
   let handle,writer;
   async function retire(){
    if(writer){await writer.abort();writer=null;}
    await remove({name});unretired.delete(retire);
   }
   try{
    handle=await directory.getFileHandle(name,{create:true});
    trace.cleanup='pending';alive();
    await produce({batchFile:handle,async write(bytes){
     alive();writer??=await handle.createWritable();await writer.write(bytes);
    }});
    if(writer){trace.phase='close';await writer.close();writer=null;}
    trace.phase='verify';trace.closedBytes=(await handle.getFile()).size;
    if(trace.closedBytes!==trace.writtenBytes)throw storageError(Error('Stored archive length differs after close.'));
    alive();check();trace.phase='commit';
    const previous=records.get(path);if(previous)await remove(previous);
    records.set(path,{name,handle,size:trace.closedBytes,type});
   }catch(error){
    if(handle){
     unretired.add(retire);
     try{await retire();trace.cleanup='removed';}
     catch(cleanup){if(error&&typeof error==='object'&&Object.isExtensible(error))error.cleanupError??=cleanup;}
    }
    throw error;
   }
  });
 }
 return {
  writeScientific:scientificWriter('opfs',stage),
  get size(){return records.size;},has:path=>records.has(path),keys:()=>records.keys(),
  snapshot:()=>({kind:'origin-private-files',backend:'opfs',files:records.size,bytes:[...records.values()].reduce((n,r)=>n+r.size,0),retainedResultBlobBytes:0}),
  async get(path){alive();const record=records.get(path);if(!record)return;try{const file=await record.handle.getFile();return file.slice(0,file.size,record.type);}catch(error){throw storageError(error);}},
  set(path,blob){return mutate(path,async()=>{const name='output-'+(++serial);let handle,writer;
   try{handle=await directory.getFileHandle(name,{create:true});writer=await handle.createWritable();await writer.write(blob);await writer.close();writer=null;alive();
    const previous=records.get(path);if(previous)await remove(previous);records.set(path,{name,handle,size:blob.size,type:blob.type});return this;
   }catch(error){await writer?.abort().catch(()=>{});await directory.removeEntry(name).catch(()=>{});throw storageError(error);}
   });
  },
  delete(path){return mutate(path,async()=>{const record=records.get(path);if(!record)return false;await remove(record);if(records.get(path)===record)records.delete(path);return true;});},
  clear(){
   if(clearing)return clearing;
   return clearing=(async()=>{
    alive();
    if(pending.size)await Promise.allSettled([...pending]);
    await drainFailed();
    // Keep every unacknowledged entry available for a second clear.
    for(const [path,record]of records){
     await remove(record);
     if(records.get(path)===record)records.delete(path);
    }
   })().finally(()=>{clearing=null;});
  },
  dispose(){
   if(disposing)return disposing;
   disposed=true;
   return disposing=(async()=>{
    await Promise.allSettled(clearing?[...pending,clearing]:[...pending]);
    await drainFailed();await temporary.cleanup();
    records.clear();
   })().catch(error=>{disposing=null;throw error;});
  }
 };
}

// Retry only setup: an open OPFS store never migrates after a write failure.
export async function createBatchArtifactStore(options={}){
 try{return await createOpfsBatchArtifactStore(options);}
 catch(error){if(error.code!=='STORAGE_IO'||!(options.indexedDB??globalThis.indexedDB))throw error;const{createIndexedDbBatchArtifactStore}=await import('./batch-artifacts-idb.js?v=0.33.2');return createIndexedDbBatchArtifactStore({...options,scientificWriter,fallback:{from:'opfs',code:error.code,message:error.message}});}
}
