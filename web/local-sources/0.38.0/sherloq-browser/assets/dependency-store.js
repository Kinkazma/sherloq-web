import {createExtensionResourceResolver} from './extension-resource-relay.js?v=0.38.0';
import {readPinnedDependencyResponse} from './extension-resource-client.js?v=0.38.0';
import {sha256} from './dependency-core.js?v=0.38.0';
const DB='sherloq-dependency-library-v1';
function openLibrary(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open(DB,1);
  request.onupgradeneeded=()=>request.result.createObjectStore('settings');
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 });
}
function libraryTransaction(db,key,write=false,value){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('settings',write?'readwrite':'readonly'),store=tx.objectStore('settings');
  const request=write?store.put(value,key):store.get(key);
  let result;request.onsuccess=()=>{result=request.result;};
  tx.oncomplete=()=>resolve(result);tx.onabort=tx.onerror=()=>reject(tx.error||request.error);
 });
}
export async function libraryValue(key,value){
 const db=await openLibrary();
 try{return await libraryTransaction(db,key,arguments.length>1,value);}
 finally{db.close();}
}
// One speculative network attempt per decoder identity, even when two
// windows start together or the browser quits during the transfer. Only a
// boolean is stored. Normal reads never consult this marker.
async function claimDecoderTransfer(hash){
 let db;
 try{
  db=await openLibrary();
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction('settings','readwrite'),store=tx.objectStore('settings');
   const key='image-start/'+hash,request=store.get(key);
   let first=false;
   request.onsuccess=()=>{
    if(request.result===undefined){
     store.put(true,key);
     first=true;
    }
   };
   tx.oncomplete=()=>resolve(first);
   tx.onabort=tx.onerror=()=>reject(tx.error);
  });
 }catch{return false;}
 finally{db?.close();}
}
// A worker reads hundreds of modules on startup. Reuse its settings
// connection, never the folder choice. Every read gets a new transaction.
function serviceLibraryFolder(){
 let opening;
 function connect(){
  const pending=openLibrary().then(db=>{
   const retire=()=>{if(opening===pending)opening=undefined;};
   db.onversionchange=()=>{retire();db.close();};
   db.onclose=retire;
   return db;
  },error=>{if(opening===pending)opening=undefined;throw error;});
  return pending;
 }
 return async()=>{
  const current=opening??=connect(),db=await current;
  try{return await libraryTransaction(db,'folder');}
  catch(error){
   if(error.name!=='InvalidStateError')throw error;
   if(opening===current)opening=undefined;
   db.close();return libraryValue('folder');
  }
 };
}
export async function libraryFile(folder,path,create=false){
 const names=path.split('/');if(names.some(n=>!n||n==='.'||n==='..'))throw Error('Invalid library file path');
 for(const name of names.slice(0,-1))folder=await folder.getDirectoryHandle(name,{create});
 return folder.getFileHandle(names.at(-1),{create});
}
export async function saveLibraryFile(folder,path,file,load,{signal}={}){
 const handle=await libraryFile(folder,path,true),writer=await handle.createWritable();
 try{for(const hash of file.chunks){signal?.throwIfAborted();await writer.write(await load(hash));}await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
}
// Both service workers accept only these immutable, single-chunk files.
// Visible windows can ask for a hint, never supply a decoder URL or hash.
const imageStarts=new WeakMap();
export function primeImageDecoders(manifest,load,{onlyLocal=true,selected,notify}={}){
 if(imageStarts.has(load))return imageStarts.get(load);
 const task=Promise.all(['libjpeg/jpeg-simd.wasm','media/magick/x86/magick.wasm','media/magick/index.js'].map(async name=>{
  const path='unified-engine/vendor/'+name,file=manifest.files[path];
  if(!file||(selected&&!selected.has(path))||file.localOnly||file.chunks.length!==1||file.chunks[0]!==file.sha256)return;
  let state,kind;
  // Only the two binaries may use the network on an eligible first visit.
  // Never fetch their JS bridge merely because a window opened.
  const localOnly=onlyLocal||name.endsWith('.js');
  try{state=await load.prepare(file.sha256,entry=>{if(!kind||entry.kind!=='dependency.verified')kind=entry.kind;},{retain:true,localOnly});}
  catch(error){state='unavailable';kind=error.code||error.name;}
  notify?.({file:path,state,detail:kind,expectedBytes:file.size});
 })).finally(()=>imageStarts.delete(load));
 imageStarts.set(load,task);return task;
}

// Build an ordered index once per restore or update. A key, including an
// alias left by another installation, never proves its bytes are intact.
export function indexLibraryChunks(entries,manifest){
 const byHash=new Map();
 for(const entry of entries){
  const url=typeof entry==='string'?entry:entry.url;
  const h=/\/__dependency_chunks__\/([a-f0-9]{64})$/.exec(url)?.[1];
  if(!h||!Object.hasOwn(manifest.chunks,h))continue;
  if(!byHash.has(h))byHash.set(h,[]);
  byHash.get(h).push(entry);
 }
 return byHash;
}

// The importer has already verified the incoming chunk against the
// manifest. Compare the previous body in pieces, without keeping a second
// full model or trusting its cache key, length or response headers.
async function sameLibraryBytes(response,bytes,signal){
 if(!response)return false;
 const reader=response.body?.getReader?.();
 if(!reader){
  const prior=new Uint8Array(await response.arrayBuffer());
  return prior.length===bytes.length&&prior.every((b,i)=>b===bytes[i]);
 }
 let at=0,done=false;
 try{
  for(;;){
   signal?.throwIfAborted();
   const part=await reader.read();
   if(part.done){done=true;return at===bytes.length;}
   const b=part.value;
   if(at+b.length>bytes.length)return false;
   for(let i=0;i<b.length;i++)if(b[i]!==bytes[at+i])return false;
   at+=b.length;
  }
 }finally{
  if(!done)void reader.cancel().catch(()=>{});
  reader.releaseLock();
 }
}

// Serial, one import only. An existing alias is a reusable copy, never
// a new object owned by the importing window. Report only newly added
// keys, after the write succeeds.
export function libraryChunkWriter(cache,scope,manifest,signal){
 const complete=new Set();
 let known;
 return async(hash,bytes)=>{
  signal?.throwIfAborted();
  if(complete.has(hash))return false;
  const target=new URL('./__dependency_chunks__/'+hash,scope).href;
  const previous=await cache.match?.(target);
  let reused=await sameLibraryBytes(previous,bytes,signal);
  if(!reused&&!known)known=indexLibraryChunks(await cache.keys?.()??[],manifest);
  if(!reused)for(const key of known.get(hash)||[]){
   const source=key.url??key;
   if(source!==target&&await sameLibraryBytes(await cache.match(source),bytes,signal)){
    reused=true;break;
   }
  }
  signal?.throwIfAborted();
  if(!reused)await cache.put(target,new Response(bytes));
  complete.add(hash);
  return !reused&&!previous;
 };
}

export function createChunkLoader(manifest,{base,scope,fetcher=fetch,folder,archive,cacheStorage=globalThis.caches,concurrency=2,cacheWrites=true,extensionResource,relayClients,destination,bulk=false}={}){
 if(folder===undefined)folder=relayClients?serviceLibraryFolder():()=>libraryValue('folder');
 const extension=extensionResource??createExtensionResourceResolver(manifest,{scope,cacheStorage,cacheWrites,clients:relayClients});
 const active=new Map(),waiters=[];let running=0,reserved=0,cachePromise,cacheKeysPromise;
 const localFiles=new Set(manifest.localFiles??[]);
 const locations=new Map();for(const [path,file] of Object.entries(manifest.files)){let offset=0;for(const h of file.chunks){if(!locations.has(h))locations.set(h,[]);locations.get(h).push({path,offset});offset+=manifest.chunks[h];}}
 const byteBudget=128*1024*1024;
 // One slow dependency should not serialize the tiny modules that ship with it.
 // Only single-chunk bundled reads can use the additional lanes. All reads
 // share the same reservation limit. Exclusive borrowers keep their slots.
 const sideLimit=relayClients&&concurrency===2?4:0;
 let nearby=0;
 // Only explicit decoder hints can occupy this space. There is one pool per
 // active delivery, shared across its windows. First use hands the bytes over.
 // The life of a calculation never depends on the idle expiry.
 const idle=new Map(),warming=new Set(),localReads=new Set();
 const idleLimit=16*1024*1024;
 let idleBytes=0;
 function forget(h){
  const item=idle.get(h);
  if(!item)return;
  idle.delete(h);clearTimeout(item.timer);
  idleBytes-=item.data.byteLength;reserved-=item.data.byteLength;
  return item.data;
 }
 function keep(h,data){
  if(!data||!warming.delete(h)||data.byteLength!==data.buffer?.byteLength||
     data.byteLength+idleBytes>idleLimit||data.byteLength+reserved>byteBudget||
     waiters.some(w=>reserved+data.byteLength+w.bytes>byteBudget))return;
  const timer=setTimeout(()=>{forget(h);pump();},30000);
  timer.unref?.();
  idle.set(h,{data,timer});
  idleBytes+=data.byteLength;reserved+=data.byteLength;
 }
 function pump(){
  // Give active requests precedence even if a large read arrives before
  // the user has chosen the first image.
  if(idle.size&&waiters.some(w=>reserved+w.bytes>byteBudget))
   for(const h of idle.keys())forget(h);
  for(let i=0;i<waiters.length&&running<concurrency+sideLimit;){
   const w=waiters[i],extra=!!w.small&&nearby<sideLimit;
   if((!extra&&running-nearby>=concurrency)||reserved+w.bytes>byteBudget){i++;continue;}
   waiters.splice(i,1);running++;if(extra)nearby++;reserved+=w.bytes;w.resolve(extra);
  }
 }
 const cacheName='sherloq-dependency-chunks-v1';
 function cache(){
  if(!cacheStorage)return null;
  if(!cachePromise){
   const opening=Promise.resolve().then(()=>cacheStorage.open(cacheName)).catch(()=>{
    if(cachePromise===opening)cachePromise=undefined;
    return null;
   });
   cachePromise=opening;
  }
  return cachePromise;
 }
 const key=h=>new URL('./__dependency_chunks__/'+h,scope).href;
 // Index the same snapshot as before, preserving alias order for a hash.
 // The current scope always gets a fresh direct match ahead of this index.
 async function aliases(c){
  const entries=typeof c.keys==='function'?await c.keys().catch(()=>null):[];
  if(!entries)return null;
  return indexLibraryChunks(entries,manifest);
 }
 const verify=async(h,b)=>{if(b.byteLength!==manifest.chunks[h]||await sha256(b)!==h)throw Error('Dependency integrity failure: '+h);return b;};
 async function read(h,observe=()=>{},optimistic=false,promote,stream){
  const report=value=>{try{observe({chunk:h,expectedBytes:manifest.chunks[h],...value});}catch{}};
  if(!Object.hasOwn(manifest.chunks,h))throw Error('Unknown dependency chunk');
  const inherited=cacheKeysPromise,url=key(h);
  let c=await cache(),localCause;const localFailures=[];
  const localFailure=(source,error)=>{localCause=error;localFailures.push({source,name:error.name,code:error.code,message:error.message});};
  async function stored(target,reusedScope=false){
   const response=await c?.match(target).catch(error=>{localFailure('cache-read',error);return null;});
   if(!response)return null;
   try{
    const bytes=await readPinnedDependencyResponse(response,h,manifest.chunks[h]);
    report({level:'info',kind:'dependency.cache-hit',...(reusedScope?{reusedScope}:{})});
    return bytes;
   }catch(error){
    localFailure('cache',error);
    report({level:'warning',kind:'dependency.cache-invalid',error:{message:error.message}});
    await c.delete(target).catch(()=>{});return null;
   }
  }
  async function lookup(){
   if(!c)return null;
   const hit=await stored(url);
   if(hit)return hit;
   const snapshot=cacheKeysPromise??=aliases(c),index=await snapshot;
   if(!index){
    if(cacheKeysPromise===snapshot)cacheKeysPromise=undefined;
    localFailure('cache-index',Error('Local library index unavailable'));
    return null;
   }
   for(const other of index.get(h)||[]){
    if((other.url??other)===url)continue;
    const value=await stored(other,true);
    if(value)return value;
   }
   return null;
  }
  const cached=await lookup();if(cached)return cached;
  let bytes,localSource=false;if(archive)try{const value=await archive(h,locations.get(h));if(value){bytes=await verify(h,value);localSource=true;report({level:'info',kind:'dependency.archive-hit'});}}catch(error){localFailure('archive',error);report({level:'warning',kind:'dependency.archive-invalid',error:{message:error.message}});}
  const local=bytes?null:await folder().catch(error=>{localFailure('folder-access',error);return null;});
  // A resumed directory export can read a finished file from its destination.
  // Keep the connected source available if that file is missing or incomplete.
  for(const directory of [destination,local])if(directory&&!bytes)
  for(const {path,offset} of locations.get(h)||[])try{const file=await(await libraryFile(directory,path)).getFile();if(file.size!==manifest.files[path].size)throw Error('Local library file length differs: '+path);bytes=await verify(h,new Uint8Array(await file.slice(offset,offset+manifest.chunks[h]).arrayBuffer()));localSource=true;report({level:'info',kind:'dependency.folder-hit',file:path});break;}catch(error){localFailure('folder',error);report({level:'warning',kind:'dependency.folder-invalid',file:path,error:{message:error.message}});}
  // An inaccessible folder is not proof that the user lacks this decoder.
  // Only an actual request may decide to fall back after a failed local read.
  if(!bytes&&optimistic&&localFailures.length)return null;
  // Small modules physically bundled in WordPress also belong to the complete
  // standard library export. Do not fetch a second copy from GitHub for them.
  if(!bytes&&optimistic!=='local')for(const {path,offset} of locations.get(h)||[])if(localFiles.has(path))try{
   const response=await fetcher(new URL(path,scope),{credentials:'omit',referrerPolicy:'no-referrer'});
   if(response.ok){const data=new Uint8Array(await response.arrayBuffer());bytes=await verify(h,data.subarray(offset,offset+manifest.chunks[h]));report({level:'info',kind:'dependency.bundled-hit',file:path});break;}
  }catch(error){localFailure('bundled',error);}
  // The earlier index may predate a restore in a different scope or the
  // replacement of the cache itself. Share a fresh index across concurrent
  // misses, before asking for anything outside the application.
  // A bulk export has a private alias snapshot for the duration of one job.
  // Re-enumerating the entire library for every missing entry is quadratic.
  if(!bytes&&cacheStorage&&(!c||inherited&&!stream)){
   if(!c||inherited===cacheKeysPromise){
    cachePromise=undefined;cacheKeysPromise=undefined;
   }
   c=await cache();
   const late=await lookup();if(late)return late;
  }
  if(!bytes&&optimistic&&(optimistic==='local'||localFailures.length||!c))return null;
  // A failed tiny bundled read must relinquish its extra local slot
  // before competing for an extension or a remote transfer.
  if(!bytes&&promote)await promote();
  if(!bytes&&extension)try{const value=await extension(h);if(value){bytes=await verify(h,value);localSource=true;report({level:'info',kind:'dependency.extension-hit'});}}catch(error){localFailure('extension',error);report({level:'warning',kind:'dependency.extension-unavailable',error:{message:error.message,code:error.code}});}
  // A foreground restore may have completed while the relay was consulted.
  if(!bytes&&c){
   const restored=await stored(url);
   if(restored)return restored;
  }
  if(!bytes&&optimistic&&localFailures.some(f=>f.source==='cache-read'))return null;
  if(!bytes){
   const files=(locations.get(h)||[]).map(({path})=>path);
   if(files.length&&files.every(path=>manifest.files[path].localOnly===true)){
    const error=Object.assign(new Error('This model requires its original local files. Connect a library folder or import its verified archive.',localCause?{cause:localCause}:undefined),{code:'MODEL_LOCAL_REQUIRED',details:{files,expectedSha256:h,expectedBytes:manifest.chunks[h],localFailures}});
    report({level:'error',kind:'dependency.local-required',error:{code:error.code,message:error.message,details:error.details,cause:localCause&&{message:localCause.message}}});throw error;
   }
   if(!base)throw Error('DEPENDENCY_OFFLINE_MISSING: '+h);
   if(optimistic&&relayClients&&!await claimDecoderTransfer(h)){
    report({level:'info',kind:'dependency.prefetch-deferred'});
    return null;
   }
   const requestedURL=new URL('chunks/'+h+'.bin',base).href;let response;try{response=await fetcher(requestedURL,{mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',...(optimistic?{priority:'low'}:{})});}catch(cause){const error=Object.assign(new Error('Dependency network request failed.',{cause}),{code:'DEPENDENCY_NETWORK',details:{requestedURL,expectedSha256:h}});report({level:'warning',kind:'dependency.remote-failed',error:{code:error.code,message:error.message,details:error.details,cause:{message:cause.message}}});throw error;}
   report({level:'info',kind:'dependency.remote-response',requestedURL,finalURL:response.url,status:response.status,contentType:response.headers.get('content-type')});
   if(!response.ok||response.type==='opaque')throw Object.assign(Error('DEPENDENCY_DOWNLOAD_FAILED: '+response.status+' '+h),{code:'DEPENDENCY_HTTP',details:{requestedURL,finalURL:response.url,status:response.status,contentType:response.headers.get('content-type'),expectedSha256:h}});
   // Reject oversized responses before collecting the body. Even a bad server
   // cannot turn a bounded request into a multi-GiB allocation.
   const reader=response.body.getReader();bytes=new Uint8Array(manifest.chunks[h]);let size=0;
   // A rejected read interrupts a transfer. A fulfilled but short or
   // oversized stream is a different condition and must fail its size check.
   let interrupted=false;
   try{
    for(;;){
     let part;
     try{part=await reader.read();}catch(cause){interrupted=true;throw cause;}
     if(part.done)break;
     if(size+part.value.byteLength>bytes.length)throw Error('Dependency chunk too large');
     bytes.set(part.value,size);size+=part.value.byteLength;
    }
    if(size!==bytes.length)throw Error('Dependency chunk truncated');
   }catch(cause){
    await reader.cancel().catch(()=>{});
    throw Object.assign(new Error('Dependency body could not complete.',{cause}),{
     code:'DEPENDENCY_BODY',details:{requestedURL,finalURL:response.url,status:response.status,
      expectedSha256:h,expectedBytes:bytes.length,receivedBytes:size,...(interrupted?{interrupted:true}:{})}
    });
   }finally{reader.releaseLock?.();}
   try{await verify(h,bytes);}catch(cause){throw Object.assign(new Error('Dependency integrity verification failed.',{cause}),{code:'DEPENDENCY_INTEGRITY',details:{requestedURL,finalURL:response.url,status:response.status,expectedSha256:h,expectedBytes:bytes.length,receivedBytes:size}});}
  }
  // A full disk must not prevent an otherwise valid online calculation.
  if(c&&!localSource&&cacheWrites&&!destination)await c.put(url,new Response(bytes)).catch(()=>{});
  report({level:'info',kind:'dependency.verified',receivedBytes:bytes.length,receivedSha256:h});return bytes;
 }
 function load(h,observe,optimistic=false,stream=bulk){
  if(!optimistic){
   warming.delete(h);
   const idleData=forget(h);
   if(idleData){
    pump();
    try{observe?.({chunk:h,level:'info',kind:'dependency.decoder-reuse',expectedBytes:idleData.byteLength});}catch{}
    return Promise.resolve(idleData);
   }
  }
  if(active.has(h)){
   const pending=active.get(h);
   if(!optimistic&&localReads.has(h))return pending.then(value=>value??load(h,observe,false,stream));
   return pending;
  }
  if(!Object.hasOwn(manifest.chunks,h))return Promise.reject(Error('Unknown dependency chunk'));
  if(optimistic)localReads.add(h);
  const job=(async()=>{const bytes=manifest.chunks[h];
   const small=sideLimit>0&&bytes<=128*1024&&locations.get(h)?.some(({path})=>localFiles.has(path)&&manifest.files[path].chunks.length===1);
   let extra=await new Promise(resolve=>{waiters.push({bytes,resolve,small});pump();});
   const promote=extra?()=>new Promise(resolve=>{
    // Keep the existing memory credit, only change which slot owns it.
    nearby--;running--;extra=false;
    waiters.unshift({bytes:0,resolve});pump();
   }):null;
   try{return await read(h,observe,optimistic,promote,stream);}finally{running--;if(extra)nearby--;reserved-=bytes;pump();}
  })().finally(()=>{localReads.delete(h);active.delete(h);});active.set(h,job);return job;
 }
 // A cache hint is never evidence of integrity. Read through the normal
 // verifier and retain only an unclaimed, single-use result. Cache-only
 // probes cannot turn an ordinary foreground request into a false miss.
 load.prepare=async(h,observe,{retain=false,localOnly=false}={})=>{
  if(!cacheWrites||!Object.hasOwn(manifest.chunks,h)||active.has(h))return 'skipped';
  if(idle.has(h))return 'held';
  // A local handoff checks the actual bytes below. It needs no separate
  // presence query and can use a directory even if CacheStorage is down.
  let stored=false;
  if(!localOnly||!retain){
   const c=await cache();
   if(!c||typeof c.keys!=='function')return 'unavailable';
   stored=(await c.keys(key(h))).length>0;
   if(stored&&!retain)return 'stored';
   if(active.has(h)||idle.has(h))return 'joined';
  }
  if(retain)warming.add(h);
  try{
   const data=await load(h,observe,localOnly||stored?'local':true);
   if(retain)keep(h,data);
   return !data?'absent':idle.has(h)?'prepared':'read';
  }finally{warming.delete(h);}
 };
 // Inspect other scopes just once for a multi-file export. Normal reads
 // still refresh on misses and can share work with this stream.
 load.beginArchive=()=>{
  cachePromise=undefined;cacheKeysPromise=undefined;
  return h=>load(h,undefined,false,true);
 };
 // A pre-response chunk has a real borrower, unlike legacy load() results.
 // Shared bytes and each response's metadata stay inside the same128MiB cap.
 const preloads=new Map(),cancelled=()=>new DOMException('Dependency preload cancelled','AbortError');
 function admission(bytes,readSlot){
  let queued,admitted=false,freed=false,rejectAdmission;
  const task=bytes?new Promise((resolve,reject)=>{rejectAdmission=reject;queued={bytes,resolve:()=>{queued=null;admitted=true;if(!readSlot)running--;resolve();}};waiters.push(queued);}):Promise.resolve();task.catch(()=>{});
  return{task,cancel(){if(queued){const index=waiters.indexOf(queued);if(index>=0)waiters.splice(index,1);queued=null;rejectAdmission(cancelled());}},release(){if(admitted&&!freed){freed=true;reserved-=bytes;pump();}}};
 }
 load.acquire=function(h,observe,{metadataBytes=0}={}){
  if(!Object.hasOwn(manifest.chunks,h)||!Number.isSafeInteger(metadataBytes)||metadataBytes<0||metadataBytes>16384)throw TypeError('Invalid owned dependency chunk admission');
  let record=preloads.get(h);
  if(!record){
   const credit=admission(manifest.chunks[h],true);record={refs:0,data:null,credit};preloads.set(h,record);
   record.task=(async()=>{await credit.task;try{if(!record.refs)throw cancelled();record.data=await read(h,observe);}finally{running--;pump();}})();record.task.catch(()=>{});
  }
  const metadata=admission(metadataBytes,false);record.refs++;pump();let released=false,retirement;
  const owner={ready:async()=>{await metadata.task;await record.task;if(released)throw cancelled();return owner;},get bytes(){if(released||!record.data)throw Error('Owned dependency chunk is not readable');return record.data;},release(){
   if(retirement)return retirement;released=true;metadata.cancel();record.refs--;const last=!record.refs;
   if(last){if(preloads.get(h)===record)preloads.delete(h);record.credit.cancel();}
   return retirement=(async()=>{await Promise.allSettled([metadata.task]);metadata.release();if(last){await Promise.allSettled([record.task]);record.data=null;record.credit.release();}})();
  }};return owner;
 };
 load.ownershipSnapshot=()=>({reservedBytes:reserved,running,queued:waiters.length,ownedChunks:preloads.size,owners:[...preloads.values()].reduce((n,value)=>n+value.refs,0),byteBudget});
 return load;
}
