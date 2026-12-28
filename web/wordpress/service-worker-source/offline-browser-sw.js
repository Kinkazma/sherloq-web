import {sha256,dependencyResponse,publicDependencyEntries,remoteBase,validateManifest} from './dependency-core.js';
import {createChunkLoader,primeImageDecoders} from './dependency-store.js';
import {resourceTarStream,indexResourceTar,archiveChunkReader} from './dependency-tar.js';
import {selectActiveFiles,normalizeFeatureState} from './feature-catalog.js';
import {browserUpdateStore,activateCandidate,rollbackReference,pruneUpdateCaches,journal} from './local-update-store.js';
import {offlineHeaders,offlineMissing,readOfflineInstallation} from './offline-browser-store.js';
const offlineBase=new URL(self.registration.scope),sourceBase=new URL('./',self.location.href),identity=new URL(self.location.href).searchParams.get('shell');
if(!/^[a-f0-9]{64}$/.test(identity))throw Error('Offline identity required');
const installed=readOfflineInstallation(offlineBase,identity);
function installationPolicy(state){
 return normalizeFeatureState(state.bootstrapCandidate?.policy??state.active?.policy);
}
self.addEventListener('install',event=>event.waitUntil(installed));
// A new release waits for old local windows to close. Running calculations keep
// their exact shell and model inventory; never force a worker update under them.
self.addEventListener('activate',event=>event.waitUntil((async()=>{const state=await updates.read();if(state.bootstrapCandidate?.identity===identity){const candidate=state.bootstrapCandidate,current=await readOfflineInstallation(offlineBase,identity),policy=installationPolicy(state);if(current.catalog)await current.cache.put(new URL('__feature-policy.json',offlineBase),new Response(JSON.stringify(policy),{headers:offlineHeaders('application/json')}));if(!current.receipt?.complete||current.receipt.transport!=='local-server'&&(await offlineMissing({manifest:current.manifest,sourceBase:new URL(current.receipt.sourceBase),appBase:offlineBase,catalog:current.catalog,featurePolicy:policy})).length)throw Error('Installation choices changed; prepare the local version again');await updates.change(s=>{if(s.active?.identity!==candidate.expectedActive)throw Error('Another local version activated; prepare again');return {...s,previous:s.active,active:{...candidate,status:'active',policy},bootstrapCandidate:null,journal:journal(s,'installation-activated',{identity})};});installations.clear();loads.delete(identity);}await self.clients.claim();})()));
const localExports=new Map(),clientVersions=new Map(),installations=new Map([[identity,installed]]),loads=new Map(),networkSessions=new Map(),updates=browserUpdateStore({base:offlineBase});
let activationLock,lockTimer;
const helperControlPaths=new Set(['__launcher','__stop'].map(path=>new URL(path,offlineBase).pathname));
const scopedClients=async()=> (await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(c=>c.url.startsWith(offlineBase.href)&&!helperControlPaths.has(new URL(c.url).pathname));
const serverPermission=async()=>{const state=await updates.read().catch(()=>null),record=state?.active,receipt=record?.receipt;return {local:record?.transport==='local-server'||receipt?.transport==='local-server',managed:record?.managedStorage===true||receipt?.managedStorage===true};};
const installerURL=new URL('offline-setup.html',sourceBase);
const fromInstaller=source=>{try{const u=new URL(source?.url);return u.origin===installerURL.origin&&u.pathname===installerURL.pathname;}catch{return false;}};
const bridgeToken=offlineBase.pathname.match(/^\/([a-f0-9]{32})\/$/)?.[1];
const fromArchiveBridge=source=>{try{const u=new URL(source?.url);return !!bridgeToken&&u.origin===offlineBase.origin&&u.pathname==='/__sherloq_bridge/'+bridgeToken+'/offline-bridge.html';}catch{return false;}};
const installationClients=async owner=>(await scopedClients()).filter(client=>client.id!==owner.id||!(fromInstaller(owner)||fromArchiveBridge(owner)));
const notify=async type=>{for(const c of await scopedClients())c.postMessage({type});};
async function syncFeaturePolicy(client,policy){return new Promise(resolve=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(false);},7000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.ready===true);};client.postMessage({type:'local-feature-policy',policy},[channel.port2]);});}
async function probeClient(client){return new Promise(resolve=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();resolve(false);},7000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.ready===true);};client.postMessage({type:'local-update-probe'},[channel.port2]);});}
async function helperFetchPinned(event){const state=await updates.read().catch(()=>null),id=event.request.mode==='navigate'?(state?.active?.identity||identity):(clientVersions.get(event.clientId)||state?.clientVersions?.[event.clientId]||state?.active?.identity||identity),headers=new Headers(event.request.headers);headers.set('X-Sherloq-Release',id);const response=await fetch(new Request(event.request.url,{method:event.request.method,headers,credentials:'omit',referrerPolicy:'no-referrer',mode:'same-origin',cache:'no-store'}));if(response.ok&&response.headers.get('X-Sherloq-Release')!==id)return new Response('The local helper does not contain this exact SHERLOQ release. Restore the matching updated archive and launcher; your saved preferences remain local.',{status:409,headers:offlineHeaders('text/plain')});return response;}
// The read/write update transaction is still required for a navigation,
// a new client or a restored service worker. Never use an in-memory
// release pin to answer questions about current local server permissions.
async function installationFor(event){
 let id, state;
 if(event.request.mode!=='navigate'&&event.clientId&&!event.resultingClientId)
  id=clientVersions.get(event.clientId);
 if(!id){
  state=await updates.read().catch(()=>null);
  id=event.request.mode==='navigate'?(state?.active?.identity||identity):
   (clientVersions.get(event.clientId)||state?.clientVersions?.[event.clientId]||state?.active?.identity||identity);
 }
 if(event.clientId&&!clientVersions.has(event.clientId))clientVersions.set(event.clientId,id);
 if(event.resultingClientId){
  clientVersions.set(event.resultingClientId,id);
  if(state?.clientVersions)void updates.change(s=>({...s,clientVersions:{...s.clientVersions,[event.resultingClientId]:id}}));
 }
 let pending=installations.get(id);
 if(!pending){
  pending=readOfflineInstallation(offlineBase,id);
  installations.set(id,pending);
 }
 try{return {id,...await pending};}
 catch(error){
  // A transient read cannot invalidate the next attempt, or discard a
  // newer snapshot installed while the old request was still pending.
  if(installations.get(id)===pending)installations.delete(id);
  throw error;
 }
}

// Both objects belong to an immutable installation snapshot, not merely
// a manifest hash. A policy change replaces the snapshot, even at the
// same release. An older pinned window can keep its own selection.
const offlineSelections=new WeakMap();
function activeOfflineFiles({catalog,featurePolicy}){
 if(!catalog)return null;
 let entry=offlineSelections.get(catalog);
 if(!entry||entry.policy!==featurePolicy){
  entry={policy:featurePolicy,paths:selectActiveFiles(catalog,featurePolicy||{})};
  offlineSelections.set(catalog,entry);
 }
 return entry.paths;
}

// The loader already indexes each hash by path and offset. A directory
// archive need not rescan all model files for every script it serves.
function offlineLoader({id,receipt,manifest}){
 if(loads.has(id))return loads.get(id);
 const scope=new URL(receipt?.sourceBase||sourceBase);
 const archive=receipt?.transport==='local-server'?async(hash,locations)=>{
  const size=manifest.chunks[hash];
  try{
   const response=await fetch(new URL('__managed/chunks/'+hash,offlineBase));
   if(response.ok&&response.headers.get('content-length')===String(size)){
    const bytes=new Uint8Array(size),reader=response.body.getReader();
    let at=0;
    for(;;){
     const {done,value}=await reader.read();
     if(done)break;
     if(at+value.length>size){await reader.cancel();throw Error('Local dependency chunk too large');}
     bytes.set(value,at);at+=value.length;
    }
    if(at===size)return bytes;
   }
  }catch{}
  for(const {path,offset} of locations||[]){
   const response=await fetch(new URL(path,offlineBase),{headers:{Range:'bytes='+offset+'-'+(offset+size-1)}});
   if(response.status===206&&response.headers.get('content-length')===String(size))
    return new Uint8Array(await response.arrayBuffer());
  }
  return null;
 }:null;
 const load=createChunkLoader(manifest,{base:null,scope,fetcher:noNetwork,folder:async()=>null,archive});
 loads.set(id,load);
 return load;
}
self.addEventListener('message',event=>{if(!(event.source?.url?.startsWith(offlineBase.href)||(fromInstaller(event.source)||fromArchiveBridge(event.source))&&event.data?.type==='local-install-adopt')||!event.data?.type?.startsWith('local-update-')&&!event.data?.type?.startsWith('local-feature-')&&event.data?.type!=='local-install-adopt')return;event.waitUntil((async()=>{const data=event.data;
 if(data.type==='local-install-adopt'){if(activationLock)throw Error('Another local change is being activated');const state=await updates.read(),candidate=state.bootstrapCandidate;if(!candidate||candidate.identity!==data.identity||candidate.status!=='ready')throw Error('Prepared installation reference missing');const current=await readOfflineInstallation(offlineBase,candidate.identity),policy=installationPolicy(state);if(current.catalog)await current.cache.put(new URL('__feature-policy.json',offlineBase),new Response(JSON.stringify(policy),{headers:offlineHeaders('application/json')}));if(!current.receipt?.complete||current.receipt.transport!=='local-server'&&(await offlineMissing({manifest:current.manifest,sourceBase:new URL(current.receipt.sourceBase),catalog:current.catalog,featurePolicy:policy})).length)throw Error('Prepared installation resources missing; choices changed, prepare again');const windows=await installationClients(event.source);activationLock={kind:'install',identity:candidate.identity,owner:event.source.id,clients:windows.map(c=>c.id)};clearTimeout(lockTimer);lockTimer=setTimeout(()=>{activationLock=null;void notify('local-update-cancel');},30000);try{if(state.active&&!(await Promise.all(windows.map(probeClient))).every(Boolean))throw Error('Close older local windows after their calculations before activating this installation');const now=await installationClients(event.source);if(now.some(client=>!activationLock?.clients.includes(client.id)))throw Error('A new local window opened; activate this installation again');await updates.change(s=>{if(s.active?.identity!==candidate.expectedActive||s.bootstrapCandidate?.identity!==candidate.identity||JSON.stringify(installationPolicy(s))!==JSON.stringify(policy))throw Error('Another local version or feature choice changed; prepare again');return {...s,previous:s.active?.identity===candidate.identity?s.previous:s.active,active:{...(s.active?.identity===candidate.identity?s.active:{}),...candidate,status:'active',policy},bootstrapCandidate:null,journal:journal(s,'installation-activated',{identity:candidate.identity})};});installations.clear();loads.delete(candidate.identity);activationLock=null;clearTimeout(lockTimer);await notify('local-update-activated');return {ok:true};}catch(error){activationLock=null;clearTimeout(lockTimer);await notify('local-update-cancel');throw error;}}
 if(data.type==='local-update-network-open'){networkSessions.set(event.source.id,Date.now()+30*60*1000);return {ok:true};}
 if(data.type==='local-update-network-close'){networkSessions.delete(event.source.id);return {ok:true};}
 if(data.type==='local-update-policy'){installations.clear();const state=await updates.read();if(state.active){const current=await readOfflineInstallation(offlineBase,state.active.identity),windows=await scopedClients();if(!(await Promise.all(windows.map(client=>syncFeaturePolicy(client,current.featurePolicy||{})))).every(Boolean))throw Error('A local window did not apply the feature choices; reload that window before continuing');}return {ok:true};}
 if(data.type==='local-feature-lock'){if(activationLock)throw Error('Another local change is being activated');const windows=await scopedClients();if(!(await Promise.all(windows.map(probeClient))).every(Boolean)){await notify('local-update-cancel');throw Error('A local window is busy or did not confirm readiness');}activationLock={kind:'feature',owner:event.source.id,clients:windows.map(c=>c.id)};clearTimeout(lockTimer);lockTimer=setTimeout(()=>{activationLock=null;void notify('local-update-cancel');},30000);return {ok:true};}
 if(data.type==='local-feature-validate'||data.type==='local-feature-renew'){if(activationLock?.kind!=='feature'||activationLock.owner!==event.source.id)throw Error('Feature mutation lock missing');if((await scopedClients()).some(c=>!activationLock.clients.includes(c.id)))throw Error('A new local window opened; retry the feature change');clearTimeout(lockTimer);lockTimer=setTimeout(()=>{activationLock=null;void notify('local-update-cancel');},30000);return {ok:true};}
 if(data.type==='local-feature-unlock'){if(activationLock?.kind==='feature'&&activationLock.owner===event.source.id){activationLock=null;clearTimeout(lockTimer);await notify('local-update-cancel');}return {ok:true};}
 if(data.type==='local-update-lock'){if(activationLock)throw Error('Another local update is being activated');if(!/^[a-f0-9]{64}$/.test(data.identity))throw Error('Invalid candidate identity');const state=await updates.read();if(![state.candidate?.identity,state.previous?.identity].includes(data.identity))throw Error('Candidate is not recorded');await readOfflineInstallation(offlineBase,data.identity);const windows=await scopedClients();if(!(await Promise.all(windows.map(probeClient))).every(Boolean)){await notify('local-update-cancel');throw Error('A local window is busy or did not confirm readiness');}activationLock={identity:data.identity,owner:event.source.id,clients:windows.map(c=>c.id)};await updates.change(s=>({...s,clientVersions:Object.fromEntries(windows.map(c=>[c.id,clientVersions.get(c.id)||s.active?.identity||identity]))}));clearTimeout(lockTimer);lockTimer=setTimeout(()=>{activationLock=null;void notify('local-update-cancel');},30000);return {ok:true};}
 if(data.type==='local-update-cancel'){if(activationLock?.owner===event.source.id){activationLock=null;clearTimeout(lockTimer);await notify('local-update-cancel');}return {ok:true};}
 if(data.type==='local-update-commit'){if(activationLock?.owner!==event.source.id||activationLock.identity!==data.identity)throw Error('Activation lock missing');const current=await scopedClients();if(current.some(c=>!activationLock.clients.includes(c.id))){activationLock=null;clearTimeout(lockTimer);await notify('local-update-cancel');throw Error('A new local window opened; activation must be retried');}const state=await updates.read();if(state.active?.identity!==data.expectedActive)throw Error('Active reference changed');if(data.rollback)await rollbackReference(updates);else await activateCandidate(updates,data.identity,data.expectedActive);activationLock=null;clearTimeout(lockTimer);await notify('local-update-activated');try{const remaining=await pruneUpdateCaches(await updates.read(),offlineBase,{bridgeIdentity:identity});if(remaining)await updates.change(s=>({...s,managedChunks:remaining}));}catch{}return {ok:true};}
 throw Error('Unknown local update command');})().then(value=>event.ports[0]?.postMessage(value),error=>event.ports[0]?.postMessage({ok:false,error:error.message})));});
self.addEventListener('message',event=>{
 if(event.data?.type!=='offline-kit-prepare'||!(event.source?.url?.startsWith(offlineBase.href)||fromInstaller(event.source)))return;
 try{const {id,archive,identity:exportIdentity,allowPublicNetwork=false}=event.data;if(!/^[a-f0-9-]{36}$/.test(id)||archive&&!(archive instanceof Blob)||exportIdentity&&!/^[a-f0-9]{64}$/.test(exportIdentity)||allowPublicNetwork&&!fromInstaller(event.source))throw Error('Invalid archive request');
  for(const [key,value]of localExports)if(value.client===event.source.id)localExports.delete(key);
  localExports.set(id,{client:event.source.id,archive,identity:exportIdentity,allowPublicNetwork});setTimeout(()=>localExports.delete(id),600000);event.ports[0]?.postMessage({ok:true});
 }catch(error){event.ports[0]?.postMessage({ok:false,error:error.message});}
});
const noNetwork=async()=>{throw Error('Offline dependency missing. Restore your archive.');};

// Only a visible, already-bound client can prepare installed components.
// This path is independent of the optional public update session.
self.addEventListener('message',event=>{
 const {data,source}=event;
 if(data?.type!=='dependency-image-open'||data.localOnly!==true||
    source?.type!=='window'||source.visibilityState!=='visible'||
    !source.url?.startsWith(offlineBase.href)||!source.id||activationLock)return;
 const id=clientVersions.get(source.id),snapshot=id&&installations.get(id);
 if(!snapshot)return;
 event.waitUntil((async()=>{
  const entry=await snapshot;
  if(!entry.receipt?.complete||entry.shell.manifest!==data.manifest||
     activationLock||installations.get(id)!==snapshot||clientVersions.get(source.id)!==id)return;
  await primeImageDecoders(entry.manifest,offlineLoader({id,...entry}),{
   onlyLocal:true,selected:activeOfflineFiles(entry)
  });
 })().catch(()=>{}));
});

self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 let finishArchive=()=>{};
 if(event.request.method==='GET'&&url.origin===offlineBase.origin&&url.pathname===new URL('__dependency_download__/kit.tar',offlineBase).pathname)event.waitUntil(new Promise(resolve=>{finishArchive=resolve;}));
 event.respondWith((async()=>{
  if(url.origin!==offlineBase.origin){const publicUpdate=url.protocol==='https:'&&url.hostname==='raw.githubusercontent.com'&&!url.search&&!url.hash&&!url.username&&!url.password&&(/^\/Kinkazma\/sherloq-web\/[a-f0-9]{40}\//.test(url.pathname)||url.href==='https://raw.githubusercontent.com/Kinkazma/sherloq-web/main/releases/stable.json');if(event.request.method==='GET'&&publicUpdate&&(networkSessions.get(event.clientId)||0)>Date.now())return fetch(new Request(event.request,{credentials:'omit',referrerPolicy:'no-referrer',mode:'cors'}));return new Response('Remote access is disabled outside an explicit local update',{status:503});}if(!url.pathname.startsWith(offlineBase.pathname))return new Response('Outside local scope',{status:503});
  const requestedName=url.pathname.slice(offlineBase.pathname.length);if((requestedName==='__launcher'&&['GET','HEAD'].includes(event.request.method)||requestedName==='__stop'&&event.request.method==='POST')&&(await serverPermission()).local)return fetch(event.request);if(requestedName.startsWith('__managed/')){const permission=await serverPermission();if(permission.managed||['GET','HEAD'].includes(event.request.method)&&permission.local&&(requestedName.startsWith('__managed/chunks/')||requestedName==='__managed/inventory'))return fetch(event.request);}
  if(!['GET','HEAD'].includes(event.request.method))return new Response('Read only',{status:405});
  if(event.request.mode==='navigate'&&['feature','install'].includes(activationLock?.kind))return new Response('Local feature management is in progress in another window. Reload after it completes.',{status:503,headers:offlineHeaders('text/plain')});
  const name=requestedName;let installation;try{const exporting=name==='__dependency_download__/kit.tar'&&localExports.get(url.searchParams.get('id'));installation=exporting?.identity?{id:exporting.identity,...await readOfflineInstallation(offlineBase,exporting.identity)}:await installationFor(event);}catch(error){if((await serverPermission()).local)return helperFetchPinned(event);throw error;}const {id,cache,shell,manifest,receipt,catalog,featurePolicy}=installation;
  const chunkScope=new URL(receipt?.sourceBase||sourceBase),plan={manifest,sourceBase:chunkScope,appBase:offlineBase,catalog,featurePolicy};
  if(name==='dependency-config.json')return new Response(JSON.stringify({schema:'sherloq.dependency-config/1',enabled:false,offline:true,offlineMode:receipt?.transport==='local-server'?'archive':'browser',workerType:shell.workerType||'module',manifest:shell.manifest,version:shell.version,sourceBase:chunkScope.href,managedStorage:receipt?.managedStorage===true,updaterChannel:'https://raw.githubusercontent.com/Kinkazma/sherloq-web/main/releases/stable.json'}),{headers:offlineHeaders('application/json')});
  if(name==='__offline-status.json'){const missing=await offlineMissing(plan);return new Response(JSON.stringify({complete:!!receipt?.complete&&(!missing.length||receipt.transport==='local-server'),missing:missing.length,storage:receipt?.transport==='local-server'?'archive':'browser',version:shell.version}),{headers:offlineHeaders('application/json')});}
  if(name.startsWith('__managed/')&&(receipt?.managedStorage===true||receipt?.transport==='local-server'&&(name.startsWith('__managed/chunks/')||name==='__managed/inventory')))return fetch(event.request);
  const offlineLoad=offlineLoader(installation);
  if(name==='__dependency_download__/kit.tar'){
   const headers={...offlineHeaders('application/x-tar'),'Content-Disposition':'attachment; filename="SHERLOQ-complet.tar"'};
   if(event.request.method==='HEAD')return new Response(null,{headers});
   const id=url.searchParams.get('id'),requested=localExports.get(id);localExports.delete(id);if(!requested)throw Error('Start archive creation from the offline setup');
   let archiveReader;if(requested.archive){const index=await indexResourceTar(requested.archive),member=index.files.get('manifest.json');let previousManifest=manifest;if(member&&member.size<=8_000_000)previousManifest=validateManifest(JSON.parse(await index.blob.slice(member.offset,member.offset+member.size).text()));archiveReader=archiveChunkReader(index,previousManifest);}const publicBase=requested.allowPublicNetwork?remoteBase(manifest.remoteBase):null;if(publicBase&&!publicBase.startsWith('https://raw.githubusercontent.com/Kinkazma/sherloq-web/'))throw Error('Unexpected public archive source');const exportLoad=requested.allowPublicNetwork||archiveReader?createChunkLoader(manifest,{base:publicBase,scope:chunkScope,fetcher:requested.allowPublicNetwork?fetch:noNetwork,archive:archiveReader}):offlineLoad;
   const selectedPaths=activeOfflineFiles(installation)??undefined;
   const extras=(async function*(){for(const [route,path]of [['__features.json','feature-catalog.json'],['__feature-policy.json','feature-policy.json'],['__release.json','local-release.json']]){const r=await cache.match(new URL(route,offlineBase));if(r)yield [path,new Uint8Array(await r.arrayBuffer())];}const metadata=await cache.match(new URL('__shell.json',offlineBase));yield ['offline-kit.json',new Uint8Array(await metadata.arrayBuffer())];for(const [path,meta]of Object.entries(shell.files)){const r=await cache.match(new URL(path,offlineBase));if(!r)throw Error('Offline application file missing');const bytes=new Uint8Array(await r.arrayBuffer());if(bytes.length!==meta.size||await sha256(bytes)!==meta.sha256)throw Error('Offline application integrity failure');yield ['app/'+path,bytes];}})();
   const notify=data=>self.clients.matchAll({type:'window',includeUncontrolled:true}).then(clients=>clients.filter(c=>c.url.startsWith(offlineBase.href)||fromInstaller(c)).forEach(c=>c.postMessage({type:'dependency-download-progress',id,...data})));
   const stream=resourceTarStream(manifest,exportLoad,{extras,selectedPaths,manifestBytes:new Uint8Array(await(await cache.match(new URL('__manifest.json',offlineBase))).arrayBuffer()),progress:value=>void notify({value,total:publicDependencyEntries(manifest).filter(([path])=>!selectedPaths||selectedPaths.has(path)).length}),finished:error=>{void notify({done:true,error:error?.message}).finally(finishArchive);}});
   return new Response(stream,{headers});
  }
  if(manifest.files[name]){if(catalog&&!activeOfflineFiles(installation).has(name))return new Response('FEATURE_UNINSTALLED: This local function was voluntarily removed',{status:410,headers:offlineHeaders('text/plain')});return dependencyResponse(manifest.files[name],manifest,offlineLoad,event.request);}
  if(name==='app.html'){
   if(!receipt?.complete||(receipt.transport!=='local-server'&&(await offlineMissing(plan)).length))return Response.redirect(new URL('offline-setup.html',offlineBase),302);
  }
  const cachePath=name==='__shell-file/dependency-config.json'?'dependency-config.json':name;
  const response=await cache.match(new URL(cachePath,offlineBase));
  if(!response)return new Response('Offline file missing: '+name,{status:404,headers:offlineHeaders('text/plain')});
  // Strip only query parameters for lookups. No online fetch fallback exists.
  return event.request.method==='HEAD'?new Response(null,{headers:response.headers}):response;
 })().catch(error=>{finishArchive();return new Response(error.message,{status:503,headers:offlineHeaders('text/plain')});}));
});
