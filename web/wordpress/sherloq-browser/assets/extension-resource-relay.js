import {createExtensionResourceClient,publicExtensionChunks,relayChunkIndex,readExtensionCache,EXTENSION_CHUNK_CACHE} from './extension-resource-client.js?v=0.33.2';
const TYPE='sherloq-dependency-extension-chunk',installedRelays=new WeakMap();
// Match the old signature exactly, including order, only on reinstall.
function sameRelayChunks(left,right){
 if(left===right)return true;
 const previous=left.entries();
 for(const [hash,size] of right.entries()){
  const entry=previous.next();
  if(entry.done||entry.value[0]!==hash||entry.value[1]!==size)return false;
 }
 return previous.next().done;
}
/** Installed before resource workers connect; an early extension ready event is not required. */
export function installExtensionResourceRelay({window=globalThis.window,serviceWorker=globalThis.navigator?.serviceWorker,manifest,scope,cacheStorage=globalThis.caches,clientFactory=createExtensionResourceClient}={}){
 const scopeURL=new URL(scope,window.location.href),allowed=relayChunkIndex(manifest),previous=installedRelays.get(window);
 if(previous?.scope===scopeURL.href&&sameRelayChunks(previous.allowed,allowed))return previous.api;
 previous?.api.dispose();
 const scopeHref=scopeURL.href,client=clientFactory({window,manifest,scope:scopeURL,cacheStorage});let disposed=false;
 const listener=event=>{const data=event.data,port=event.ports?.[0];if(disposed||data?.type!==TYPE||!port||!allowed.has(data.hash)||data.bytes!==allowed.get(data.hash))return;let workerURL;try{workerURL=new URL(event.source?.scriptURL);}catch{return;}if(workerURL.origin!==window.location.origin||!['dependency-sw.js','offline-browser-sw.js'].includes(workerURL.pathname.split('/').at(-1)))return;void(async()=>{try{const value=await client.relay(data.hash,present=>{
   if(disposed)return false;
   port.postMessage({phase:'probe',present});
   return true;
  });
  if(value&&!disposed)port.postMessage({phase:'ready',...value});}catch{if(!disposed)port.postMessage({phase:'ready',present:false});}finally{port.close();}})();};
 serviceWorker?.addEventListener('message',listener);const api={client,dispose(){if(disposed)return;disposed=true;serviceWorker?.removeEventListener('message',listener);client.dispose();if(installedRelays.get(window)?.api===api)installedRelays.delete(window);}};installedRelays.set(window,{scope:scopeHref,allowed,api});return api;
}

/** Service workers ask a same-origin application window to fill its standard
 * verified cache. Only a short receipt crosses this channel, never model bytes. */
export function createExtensionResourceResolver(manifest,{scope,window=globalThis.window,clients=globalThis.clients,cacheStorage=globalThis.caches,cacheWrites=true,MessageChannel=globalThis.MessageChannel,relayTimeoutMs=500,readTimeoutMs=120000}={}){
 if(!window?.postMessage&&!clients?.matchAll)return async()=>null;const allowed=publicExtensionChunks(manifest),origin=new URL(scope).origin;let client;
 return async hash=>{if(!allowed.has(hash))return null;if(window?.postMessage){client??=createExtensionResourceClient({window,manifest,scope,cacheStorage});return client.readChunk(hash,{readCache:false,cacheWrites});}if(!clients?.matchAll||!MessageChannel||!cacheWrites)return null;
  const windows=(await clients.matchAll({type:'window',includeUncontrolled:true})).filter(value=>{try{return new URL(value.url).origin===origin;}catch{return false;}}).slice(0,8);
  for(const target of windows){const receipt=await new Promise(resolve=>{const channel=new MessageChannel();let done=false;let timer;const finish=value=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value);};timer=setTimeout(()=>finish(null),relayTimeoutMs);channel.port1.onmessage=event=>{if(event.data?.phase==='probe'&&event.data.present===true){clearTimeout(timer);timer=setTimeout(()=>finish(null),readTimeoutMs);return;}finish(event.data);};try{target.postMessage({type:TYPE,hash,bytes:allowed.get(hash)},[channel.port2]);}catch{finish(null);}});if(receipt?.present!==true||receipt.bytes!==allowed.get(hash)||receipt.sha256!==hash)continue;const cache=await cacheStorage?.open(EXTENSION_CHUNK_CACHE).catch(()=>null);if(!cache)continue;const bytes=await readExtensionCache(cache,scope,hash,allowed.get(hash));
   if(bytes)return bytes;
  }
  return null;
 };
}
