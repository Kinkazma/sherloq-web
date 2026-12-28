import {sha256,validateManifest,requiredDependencyChunks,snapshotChunkIndex} from './dependency-core.js?v=0.33.2';
export const EXTENSION_CHUNK_CACHE='sherloq-dependency-chunks-v1';
export const EXTENSION_READ_LIMIT=1024*1024;
const hashPattern=/^[a-f0-9]{64}$/,failure=(code,message)=>Object.assign(Error(message),{code});
export function relayChunkIndex(manifest){return snapshotChunkIndex(manifest)??publicExtensionChunks(manifest);}
export function publicExtensionChunks(manifest){validateManifest(manifest);return new Map(requiredDependencyChunks(manifest));}

/** Cache entries are untrusted too. Never collect a body beyond its pinned size. */
export async function readPinnedDependencyResponse(response,hash,expected){
 if(!hashPattern.test(hash??'')||!Number.isSafeInteger(expected)||expected<1||expected>100_000_000)throw failure('EXTENSION_RESOURCE_SIZE','Invalid pinned dependency size.');
 const reader=response?.body?.getReader();if(!reader)throw failure('EXTENSION_RESOURCE_SIZE','The cached dependency body is unavailable.');
 const bytes=new Uint8Array(expected);let offset=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;if(!(value instanceof Uint8Array)||offset+value.byteLength>expected)throw failure('EXTENSION_RESOURCE_SIZE','The cached dependency exceeds its pinned length.');bytes.set(value,offset);offset+=value.byteLength;}
  if(offset!==expected)throw failure('EXTENSION_RESOURCE_SIZE','The cached dependency length differs from the public manifest.');
  if(await sha256(bytes)!==hash)throw failure('EXTENSION_RESOURCE_INTEGRITY','The cached dependency SHA-256 differs from the public manifest.');return bytes;
 }catch(error){void reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
}

// Prefer a verified direct hit, both in the supplying window and after
// its receipt reaches the worker. Only enumerate aliases on a miss.
export async function readExtensionCache(cache,scope,hash,expected){
 const key=new URL('./__dependency_chunks__/'+hash,scope);
 const check=async request=>{
  let response;
  try{response=await cache.match(request);}catch{return null;}
  if(!response)return null;
  try{return await readPinnedDependencyResponse(response,hash,expected);}
  catch{await cache.delete(request).catch(()=>{});return null;}
 };
 const direct=await check(key.href);
 if(direct||typeof cache.keys!=='function')return direct;
 for(const entry of await cache.keys().catch(()=>[])){
  const url=entry.url??entry;
  try{
   if(url===key.href||new URL(url).origin!==key.origin||!url.endsWith('/__dependency_chunks__/'+hash))continue;
  }catch{continue;}
  const bytes=await check(entry);
  if(bytes)return bytes;
 }
 return null;
}

/** Window-only, public content-addressed reads. No file/image inputs and no downloads. */
export function createExtensionResourceClient({window=globalThis.window,manifest,scope,cacheStorage=globalThis.caches,probeTimeoutMs=150,readTimeoutMs=5000,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 const allowed=relayChunkIndex(manifest),origin=window?.location?.origin;
 if(!window?.postMessage||!window.addEventListener||!origin||!['http:','https:'].includes(new URL(origin).protocol))throw failure('EXTENSION_BRIDGE_CONTEXT','An HTTP(S) application window is required.');
 const scopeURL=new URL(scope??'./',window.location.href);if(scopeURL.origin!==origin)throw failure('EXTENSION_BRIDGE_CONTEXT','The resource cache must belong to the application origin.');
 const pending=new Map(),active=new Map();let disposed=false,availability='unknown';
 const key=hash=>new URL('./__dependency_chunks__/'+hash,scopeURL).href;
 const sizes=hash=>{if(!hashPattern.test(hash??'')||!allowed.has(hash))throw failure('EXTENSION_RESOURCE_NOT_PUBLIC','Only public manifest-pinned dependency chunks may use the extension bridge.');return allowed.get(hash);};
 const check=signal=>{signal?.throwIfAborted();if(disposed)throw failure('EXTENSION_BRIDGE_DISPOSED','The extension resource bridge is closed.');};
 function listen(event){if(event.source!==window||event.origin!==origin)return;const data=event.data;if(data?.type==='sherloq-extension-resource-ready'){availability='unknown';return;}if(data?.type!=='sherloq-extension-resource-result'||typeof data.id!=='string')return;const request=pending.get(data.id);if(!request)return;if(data.error!==undefined)request.finish(failure('EXTENSION_RESOURCE_READ',String(data.error).slice(0,2048)));else request.finish(null,data.value);}
 window.addEventListener('message',listen);
 function request(action,hash,options={},signal){check(signal);return new Promise((resolve,reject)=>{const id='sherloq-web-resource-'+crypto.randomUUID();let timer,ended=false;const abort=()=>finish(signal.reason??new DOMException('Aborted','AbortError')),finish=(error,value)=>{if(ended)return;ended=true;pending.delete(id);clearTimer(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve(value);};pending.set(id,{finish});signal?.addEventListener('abort',abort,{once:true});timer=setTimer(()=>finish(failure('EXTENSION_RESOURCE_TIMEOUT','The extension resource bridge did not answer.')),action==='probe'?probeTimeoutMs:readTimeoutMs);try{window.postMessage({type:'sherloq-extension-resource',id,action,hash,...options},origin);}catch(error){finish(error);}});}
 async function probe(hash,{signal}={}){const expected=sizes(hash);check(signal);if(availability==='unavailable')return false;try{const value=await request('probe',hash,{},signal);if(!value||typeof value.present!=='boolean'||value.present&&value.bytes!==expected)throw failure('EXTENSION_RESOURCE_SIZE','The extension chunk length differs from the public manifest.');availability='available';return value.present;}catch(error){if(signal?.aborted||disposed)throw error;if(error.code==='EXTENSION_RESOURCE_TIMEOUT')availability='unavailable';throw error;}}
 async function cached(hash,expected){
  let cache;
  try{cache=await cacheStorage?.open(EXTENSION_CHUNK_CACHE);}catch{return null;}
  return cache?readExtensionCache(cache,scopeURL,hash,expected):null;
 }
 async function pull(hash,{signal,cacheWrites=true,readCache=true}={},probed=false){const expected=sizes(hash);check(signal);if(readCache){const prior=await cached(hash,expected);if(prior)return prior;}if(!probed&&!await probe(hash,{signal}))return null;check(signal);const bytes=new Uint8Array(expected);for(let offset=0;offset<expected;offset+=EXTENSION_READ_LIMIT){check(signal);const count=Math.min(EXTENSION_READ_LIMIT,expected-offset),value=await request('read',hash,{offset,count},signal);if(!(value?.bytes instanceof ArrayBuffer)||value.bytes.byteLength!==count)throw failure('EXTENSION_RESOURCE_SIZE','The extension returned an invalid dependency fragment.');bytes.set(new Uint8Array(value.bytes),offset);}check(signal);if(await sha256(bytes)!==hash)throw failure('EXTENSION_RESOURCE_INTEGRITY','The extension dependency SHA-256 differs from the public manifest.');check(signal);if(cacheWrites){let cache;try{cache=await cacheStorage?.open(EXTENSION_CHUNK_CACHE);await cache?.put(key(hash),new Response(bytes));}catch{/* Full or unavailable storage must not invalidate verified bytes. */}}return bytes;}
 async function ensure(hash,options,probed){
  if(active.has(hash))return active.get(hash);
  const task=pull(hash,options,probed)
   .then(bytes=>bytes?{present:true,bytes:bytes.length,sha256:hash}:{present:false})
   .finally(()=>active.delete(hash));
  active.set(hash,task);
  return task;
 }
 return{probe,readChunk:(hash,options)=>pull(hash,options,false),
  ensureCached:(hash,options)=>ensure(hash,options,false),
  async relay(hash,notify){
   const present=await probe(hash);
   if(!notify(present)||!present)return null;
   // The window has just confirmed this exact public chunk. Still
   // validate each returned fragment, its combined length and digest.
   return ensure(hash,{},true);
  },
  get availability(){return availability;},dispose(){if(disposed)return;disposed=true;window.removeEventListener('message',listen);for(const request of [...pending.values()])request.finish(failure('EXTENSION_BRIDGE_DISPOSED','The extension resource bridge is closed.'));}};
}
