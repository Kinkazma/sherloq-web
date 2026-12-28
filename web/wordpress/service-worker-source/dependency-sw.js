import {readPinnedDependencyResponse} from './extension-resource-client.js';
import {validateManifest,remoteBase,sha256,byteRange,dependencyResponse,localOnlyDependencyResponse,publicDependencyEntries} from './dependency-core.js';
import {createChunkLoader,primeImageDecoders} from './dependency-store.js';
import {resourceTarStream,indexResourceTar,archiveChunkReader} from './dependency-tar.js';
import {readOfflineShell,offlineShellParts} from './offline-kit-core.js';
import {createManifestLoader,isDependencyBootstrap} from './dependency-manifest.js';
import {createDependencyClientRouting} from './dependency-client-routing.js';
const scope=new URL('./',self.location.href);
const manifestHash=new URL(self.location.href).searchParams.get('manifest');
const routing=createDependencyClientRouting({scope,manifest:manifestHash,clients:self.clients}),deliveries=new Map();
// WordPress embeds app.php inside a page which has no resource relay.
// Only application clients can reply. Filter before the resolver's peer
// limit so unrelated tabs neither delay nor displace a mounted workspace.
const relayClients={async matchAll(options){
 const windows=await self.clients.matchAll(options);
 return windows.filter(client=>{
  try{
   const url=new URL(client.url);
   return url.origin===scope.origin&&(url.href.startsWith(scope.href)||
    /\/app\.(php|html)$/.test(url.pathname)||/^[a-f0-9-]{36}$/.test(url.searchParams.get('sherloqSession')||''));
  }catch{return false;}
 });
}};
function ready(hash=manifestHash){
 if(!/^[a-f0-9]{64}$/.test(hash||''))return Promise.reject(Error('Dependency manifest identity missing'));
 if(!deliveries.has(hash))deliveries.set(hash,(async()=>{
  const manifest=await createManifestLoader(new URL('dependency-manifest-'+hash+'.json',scope),hash)(),base=remoteBase(manifest.remoteBase,{allowLocal:['127.0.0.1','localhost'].includes(scope.hostname)});
  return {manifest,load:createChunkLoader(manifest,{base,scope,relayClients})};
 })().catch(error=>{deliveries.delete(hash);throw error;}));return deliveries.get(hash);
}
// The new worker may claim mounted windows only after their exact resource
// owners have been persisted. No migration lease or chunk deletion is involved.
self.addEventListener('install',event=>event.waitUntil(ready()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('message',event=>{if(event.data?.type==='dependency-identity')event.waitUntil((async()=>{const hash=(await routing.lookup(event.source))?.manifest||manifestHash;await ready(hash);event.ports[0]?.postMessage({manifest:hash});})());});
// Hosts may ignore .htaccess for static assets. Workers must still receive
// the same embedder policy as the PHP-served application document.
// Final online UI bytes only. No permission survives a service worker restart.
// Delivery substitutes this record after stamping all transitive imports.
const onlineRelease=/*@online-ui:start*/null/*@online-ui:end*/;
const onlineControllerRelease=new URL(self.location.href).searchParams.get('release');
const onlineDocuments=new WeakMap();
function approveOnlineDocument(event,previous,owner){
 const {data,source}=event;
 if(!onlineRelease||!onlineControllerRelease||source?.type!=='window'||!source.id||
    onlineDocuments.get(previous)!==source.id||data.workerVersion!==onlineControllerRelease||
    data.uiIdentity!==onlineRelease.token||owner.manifest!==manifestHash||data.manifest!==manifestHash||
    !owner.session||owner.session!==data.session)return;
 onlineDocuments.set(owner,source.id);
}
async function verifiedOnlineResponse(request,response,pin){
 request.signal.throwIfAborted?.();
 if(!response.ok)return response;
 const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
 if(response.status!==200||response.redirected||response.type!=='basic'||response.url!==request.url||
    (request.destination==='style'?mime!=='text/css':!['application/javascript','text/javascript'].includes(mime))){
  void response.body?.cancel().catch(()=>{});
  throw Error('Application response does not match the online inventory.');
 }
 const bytes=await readPinnedDependencyResponse(response,pin[1],pin[0]);
 request.signal.throwIfAborted?.();
 const headers=new Headers(response.headers);
 headers.delete('content-encoding');headers.set('content-length',String(bytes.length));
 return new Response(bytes,{headers});
}
async function onlineDocumentResponse(event,path,url){
 const request=event.request;
 if(!onlineRelease)return localResponse(request);
 if(request.mode==='navigate'){
  const response=await localResponse(request);
  // A first installation can claim a document it did not serve. Its imports
  // stay on the normal network path, with no second read of those bodies.
  // The standalone launcher serves the whole application with no-store.
  const standalone=path==='app.html'&&/(?:^|,)\s*no-store\s*(?:$|,)/i.test(response.headers.get('cache-control')||'');
  if(!standalone&&(path==='app.php'||path==='app.html')&&event.resultingClientId&&response.status===200&&
     response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()==='text/html'){
   const current=await routing.lookup({id:event.resultingClientId});
   if(current?.manifest===manifestHash&&!current.session)onlineDocuments.set(current,event.resultingClientId);
  }
  return response;
 }
 const owner=routing.ownerForRequest(event),key=path+url.search;
 if(!owner||!event.clientId||onlineDocuments.get(owner)!==event.clientId||!owner.session||event.resultingClientId||
    request.method!=='GET'||!['script','style'].includes(request.destination)||request.cache!=='default'||
    request.integrity||!Object.hasOwn(onlineRelease.table,key)||request.destination!==(path.endsWith('.css')?'style':'script')||
    ['range','if-range','authorization','cache-control','pragma','if-none-match','if-modified-since'].some(name=>request.headers.has(name)))
  return localResponse(request);
 return localResponse(request,async()=>{
  const pin=onlineRelease.table[key],first=await fetch(request,{cache:'force-cache'});
  try{return await verifiedOnlineResponse(request,first,pin);}
  catch(error){
   if(request.signal.aborted)throw error;
   void notifyDependency(event,{level:'warning',kind:'dependency.ui-reload',file:path,code:error?.code||'UI_FETCH'},owner.manifest);
   return verifiedOnlineResponse(request,await fetch(request,{cache:'reload'}),pin);
  }
 });
}
async function localResponse(request,obtain=fetch){
 const response=await obtain(request);
 if(!response.ok||response.type==='opaque')return response;
 const headers=new Headers(response.headers);
 headers.set('Cross-Origin-Embedder-Policy','require-corp');
 headers.set('Cross-Origin-Opener-Policy','same-origin');
 headers.set('Cross-Origin-Resource-Policy','same-origin');
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
let activationCheck;
async function activateWhenReady(){
 const clients=(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(client=>client.url.startsWith(scope.href));
 if(!clients.length)return;
 const safe=await Promise.all(clients.map(client=>new Promise(resolve=>{
  const channel=new MessageChannel();let done=false;
  const finish=value=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value);};
  const timer=setTimeout(()=>finish(false),1000);
  channel.port1.onmessage=event=>finish(event.data?.ready===true);
  try{client.postMessage({type:'dependency-bootstrap-ready'},[channel.port2]);}catch{finish(false);}
 })));
 if(safe.every(Boolean))await self.skipWaiting();
}
function bootstrapReady(client){return new Promise(resolve=>{
 const channel=new MessageChannel();let done=false;const finish=value=>{if(done)return;done=true;clearTimeout(timer);channel.port1.close();resolve(value);},timer=setTimeout(()=>finish(false),1000);
 channel.port1.onmessage=event=>finish(event.data?.ready===true);try{client.postMessage({type:'dependency-bootstrap-ready'},[channel.port2]);}catch{finish(false);}
});}
self.addEventListener('message',event=>{
 if(event.data?.type==='dependency-activate-coexist'&&event.source?.url?.startsWith(scope.href)){
  activationCheck??=(async()=>{await routing.prepareCoexistence(event.source,event.data.previousManifest??null,{verify:ready,confirm:bootstrapReady});await self.skipWaiting();})().catch(error=>{event.source.postMessage({type:'dependency-activation-error',error:error.message});}).finally(()=>{activationCheck=null;});event.waitUntil(activationCheck);
 }else if(event.data?.type==='dependency-activate-when-ready'&&event.source?.url?.startsWith(scope.href)){
  // Compatibility with an older boot graph: retain its original all-bootstrap
  // activation condition, rather than guessing versions it never declared.
  activationCheck??=activateWhenReady().finally(()=>{activationCheck=null;});event.waitUntil(activationCheck);
 }
});
const pendingDownloads=new Map(),clientSessions=new Map();
const offlineExports=new Map();
self.addEventListener('message',event=>{
 if(event.data?.type!=='offline-kit-prepare'||!event.source?.url?.startsWith(scope.href))return;
 event.waitUntil((async()=>{try{
  const {id,archive}=event.data;if(!/^[a-f0-9-]{36}$/.test(id)||archive&&!(archive instanceof Blob))throw Error('Invalid offline archive request');
  // Retain only this client's pending export; never persist the private path.
  for(const [key,value]of offlineExports)if(value.client===event.source.id)offlineExports.delete(key);
  offlineExports.set(id,{client:event.source.id,archive});setTimeout(()=>offlineExports.delete(id),600000);
  event.ports[0]?.postMessage({ok:true});
 }catch(error){event.ports[0]?.postMessage({error:error.message});}})());
});
const sessionFor=client=>client&&(clientSessions.get(client.id)||new URL(client.url).searchParams.get('sherloqSession'));
self.addEventListener('message',event=>{if(event.data?.type==='dependency-session'&&event.source?.url?.startsWith(scope.href)&&/^[a-f0-9-]{36}$/.test(event.data.session))event.waitUntil((async()=>{
 const current=await routing.lookup(event.source),hash=event.data.manifest||current?.manifest||manifestHash;await ready(hash);const record=await routing.pin(event.source,hash,{sessionId:event.data.session});approveOnlineDocument(event,current,record);clientSessions.set(event.source.id,event.data.session);event.ports[0]?.postMessage({ready:true,manifest:hash});
})().catch(error=>event.ports[0]?.postMessage({error:error.message})));});
// Warm only public, immutable decoders of the current delivery. Older
// mounted documents still use their own verified loader on demand.
async function prepareImageCode(event){
 const source=event.source,data=event.data;
 if(!source?.url?.startsWith(scope.href)||source.type!=='window'||
    source.visibilityState!=='visible'||sessionFor(source)!==data.session)return;
 const owner=await routing.lookup(source);
 if(!owner?.session||owner.session!==data.session||owner.manifest!==data.manifest||owner.manifest!==manifestHash)return;
 const {manifest,load}=await ready(owner.manifest);
 return primeImageDecoders(manifest,load,{onlyLocal:data.localOnly===true,notify:details=>{
  try{source.postMessage({type:'dependency-diagnostic',session:owner.session,event:{
   level:'info',kind:'dependency.decoder-preparation',source:'service-worker',
   manifest:owner.manifest,...details}});}
  catch{/* A closed window no longer has a journal. */}
 }});
}
self.addEventListener('message',event=>{
 if(event.data?.type==='dependency-image-open')event.waitUntil(prepareImageCode(event).catch(()=>{}));
});
self.addEventListener('message',event=>{
 if(event.data?.type!=='dependency-retry'||!event.source?.url?.startsWith(scope.href))return;
 const session=sessionFor(event.source);
 const id=session+'|'+event.data.key;
 const waiters=pendingDownloads.get(id);pendingDownloads.delete(id);for(const resume of waiters||[])resume();
});
// The SIMD decoder is a one-chunk acceleration of the canonical scalar
// decoder. Missing optional bytes must never subscribe a job to manual
// recovery. Keep identity failure distinct from unavailable transport.
async function optionalJpeg(event,path,file,manifest,load,identity){
 const request=event.request;
 if(request.method!=='GET'||!byteRange(request.headers.get('range'),file.size))
  return dependencyResponse(file,manifest,load,request);
 const hash=file.chunks[0];
 try{
  const verified=await load(hash,entry=>void notifyDependency(event,{...entry,file:path},identity));
  return dependencyResponse(file,manifest,()=>verified,request);
 }catch(error){
  const refused=['DEPENDENCY_INTEGRITY','MODEL_LOCAL_REQUIRED'].includes(error?.code)||
   error?.code==='DEPENDENCY_BODY'&&error.details?.interrupted!==true;
  void notifyDependency(event,{level:'warning',kind:'dependency.optional-failure',
   file:path,error:{name:error?.name,code:error?.code,message:error?.message}},identity);
  return new Response(null,{status:refused?502:503,headers:{
   'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin',
   ...(refused?{'X-Sherloq-Dependency-Error':'integrity/1'}:{})
  }});
 }
}
async function recoverChunk(event,path,load,hash,identity){
 const key=event.request.url,owner=routing.ownerForRequest(event);
 const session=owner?.session;
 for(;;){let cause;
  for(let attempt=1;attempt<=3;attempt++)try{
   const bytes=await load(hash,entry=>void notifyDependency(event,{...entry,file:path},identity));
   void notifyDependency(event,{level:'info',kind:'dependency.ready',key,file:path},identity);return bytes;
  }catch(error){cause=error;await notifyDependency(event,{level:'warning',kind:'dependency.transport-error',attempt,file:path,error:{name:error.name,code:error.code,message:error.message,details:error.details,cause:error.cause?.message}},identity);if(error.code==='MODEL_LOCAL_REQUIRED')throw error;if(attempt<3)await new Promise(r=>setTimeout(r,250*attempt));}
  if(!session)throw cause;
  // Keep the original module import or file stream pending: retrying a failed
  // ES module import after rejection would otherwise reuse its cached failure.
  await new Promise(resolve=>{
   const id=session+'|'+key,list=pendingDownloads.get(id)||[];list.push(resolve);pendingDownloads.set(id,list);
   void notifyDependency(event,{level:'error',kind:'dependency.wait',key,file:path,error:{name:cause.name,code:cause.code,message:cause.message,details:cause.details,cause:cause.cause?.message}},identity);
  });
 }
}
// A single fetch emits several diagnostics. Coalesce only outstanding
// enumerations for this event. Retry prompts always need a fresh lookup.
const reportingClients=new WeakMap();
function diagnosticWindows(event,level){
 const list=()=>self.clients.matchAll({type:'window'});
 if(level!=='info')return list();
 let pending=reportingClients.get(event);
 if(!pending){
  pending=list().finally(()=>reportingClients.delete(event));
  reportingClients.set(event,pending);
 }
 return pending;
}
async function notifyDependency(event,entry,identity=manifestHash){
 try{const owner=routing.ownerForRequest(event),session=owner?.session;if(!session)return;
 const message={type:'dependency-diagnostic',session,event:{...entry,source:'service-worker',manifest:identity}};
 for(const window of await diagnosticWindows(event,entry.level))if(sessionFor(window)===session)window.postMessage(message);
 }catch{}
}
self.addEventListener('fetch',event=>{
 const u=new URL(event.request.url);if(u.origin!==scope.origin||!u.pathname.startsWith(scope.pathname)||!['GET','HEAD'].includes(event.request.method))return;
 const path=u.pathname.slice(scope.pathname.length);
 if(isDependencyBootstrap(event.request,path)){event.respondWith((async()=>{await routing.forRequest(event);return onlineDocumentResponse(event,path,u);})().catch(error=>new Response(error.message,{status:503})));return;}
 if(path==='__dependency_download__/resources.tar'||path==='__dependency_download__/kit.tar'){
  let finish;event.waitUntil(new Promise(resolve=>{finish=resolve;}));
  const id=u.searchParams.get('id');
  const notify=data=>self.clients.matchAll().then(clients=>clients.forEach(c=>c.postMessage({type:'dependency-download-progress',id,...data})));
  event.respondWith(routing.forRequest(event).then(ready).then(async({manifest,load})=>{
   const kit=path.endsWith('/kit.tar');let extras;
   if(kit){const requested=offlineExports.get(id);offlineExports.delete(id);if(!requested)throw Error('Start archive creation from the offline dialog');
    const shell=await readOfflineShell(scope);if(shell.manifest!==(await routing.forRequest(event)))throw Error('Offline application version mismatch');
    extras=offlineShellParts(shell,scope);
    if(requested.archive){const index=await indexResourceTar(requested.archive);load=createChunkLoader(manifest,{base:remoteBase(manifest.remoteBase,{allowLocal:['localhost','127.0.0.1'].includes(scope.hostname)}),scope,archive:archiveChunkReader(index,manifest)});}
   }
   const selected=u.searchParams.get('file');if(selected&&!manifest.files[selected]){finish();return new Response('Unknown library file',{status:404});}
   const chosen=selected?{...manifest,files:{[selected]:manifest.files[selected]}}:manifest;
   const total=selected?1:publicDependencyEntries(chosen).length;
   const stream=resourceTarStream(chosen,selected?load:load.beginArchive(),{extras,includeLocalOnly:!!selected,progress:value=>void notify({value,total}),finished:error=>{void notify({done:true,error:error?.message});finish();}});
   return new Response(stream,{headers:{'Content-Type':'application/x-tar','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Resource-Policy':'same-origin','Content-Disposition':'attachment; filename="'+(kit?'SHERLOQ-complet.tar':'SHERLOQ-resources.tar')+'"','Cache-Control':'no-store'}});
  }).catch(e=>{void notify({done:true,error:e.message});finish();return new Response(e.message,{status:503});}));return;
 }
 event.respondWith((async()=>{
  const identity=await routing.forRequest(event),{manifest,load}=await ready(identity),file=manifest.files[path];
  // Bundled runtime modules are also served through their pinned descriptor.
  // The loader verifies local bytes, then uses the original SHA chunk when a
  // directory replacement has supplied a different version of that module.
  if(file?.localOnly===true&&file.chunks.length===1)return localOnlyDependencyResponse(file,manifest,load,event.request,{path,identity,observe:entry=>void notifyDependency(event,{...entry,file:path},identity)});
  if(path==='unified-engine/vendor/libjpeg/jpeg-simd.wasm'&&file?.localOnly!==true&&file?.chunks?.length===1)
   return optionalJpeg(event,path,file,manifest,load,identity);
  if(file)return dependencyResponse(file,manifest,h=>recoverChunk(event,path,load,h,identity),event.request);
  if(manifest.slots.some(s=>path.startsWith(s+'/')))return new Response('Dependency absent from the locked delivery',{status:404});
  return localResponse(event.request);
 })());
});
