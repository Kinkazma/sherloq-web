import {startupPhase} from './startup-diagnostics.js?v=0.33.2';
import {readBootstrapBytes} from './bootstrap-metadata.js?v=0.33.2';
import {installExtensionResourceRelay} from './extension-resource-relay.js?v=0.33.2';
import {runtimeContext,diagnostic} from './runtime-context.js?v=0.33.2';
import {connectDependencyWorker} from './dependency-lifecycle.js?v=0.33.2';
import {mountDependencyControls,readDependencyManifest} from './dependency-library.js?v=0.33.2';
import {mountOfflineControls} from './offline-kit-ui.js?v=0.33.2';
export async function prepareDependencies({onStatus}={}){
 const config=await startupPhase('dependency-config',async()=>{
  const bytes=await readBootstrapBytes(new URL('./dependency-config.json?v=0.33.2',import.meta.url));
  return JSON.parse(new TextDecoder().decode(bytes));
 });
 let verifiedManifest;
 if(/^[a-f0-9]{64}$/.test(config.manifest??''))try{verifiedManifest=await startupPhase('dependency-relay-manifest',()=>readDependencyManifest(config,{windowSnapshot:config.enabled===true}),{failureLevel:'warning'});installExtensionResourceRelay({manifest:verifiedManifest,scope:new URL('./',import.meta.url)});}catch(error){diagnostic({level:'warning',kind:'dependency.extension-relay-unavailable',message:error.message});}if(!config.enabled){if(config.offline){mountOfflineControls(document,config);mountDependencyControls(document,config,{manifest:verifiedManifest});}return config;}
 if(!navigator.serviceWorker)throw Error('Le chargement des ressources nécessite HTTPS et les Service Workers.');
 const expected=new URL('./dependency-sw.js?manifest='+config.manifest,import.meta.url);
 if(config.workerVersion)expected.searchParams.set('release',config.workerVersion);
 await startupPhase('dependency-worker',()=>connectDependencyWorker(navigator.serviceWorker,expected,{workerType:config.workerType||'module',onStatus,onDiagnostic:event=>diagnostic({level:'info',kind:'startup.worker',...event})}));
 if(runtimeContext.session)await startupPhase('dependency-session',()=>new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>{channel.port1.close();reject(Error('Dependency session handshake timed out'));},5000);channel.port1.onmessage=event=>{clearTimeout(timer);channel.port1.close();if(event.data?.error||event.data?.manifest&&event.data.manifest!==config.manifest)reject(Error(event.data.error||'Dependency session resource version differs'));else resolve();};navigator.serviceWorker.controller.postMessage({type:'dependency-session',session:runtimeContext.session,manifest:config.manifest,workerVersion:config.workerVersion,uiIdentity:config.uiIdentity},[channel.port2]);}));
 mountDependencyControls(document,config,{manifest:verifiedManifest});
 mountOfflineControls(document,config);
 return config;
}

// The workspace is already interactive. Only the first visible visit may
// start a transfer. A later hint can only use verified local resources.
export function prepareImageResources(config,workspace){
 if(!config?.offline&&(!config?.enabled||!runtimeContext.session))return;
 let started=false,refresh=false,revisit=0;
 const hint=()=>{
  try{
   if(document.visibilityState!=='visible'||!navigator.serviceWorker?.controller)return;
   // While the one-use reserve can still be live, avoid probing absent
   // codecs again on every focus change. A new import is always relevant.
   const now=performance.now();
   if(!refresh&&started&&now<revisit)return;
   const network=navigator.connection;
   const localOnly=started||refresh||!!config.offline||!navigator.onLine||
    network?.saveData===true||network?.type==='cellular'||
    ['slow-2g','2g','3g'].includes(network?.effectiveType);
   navigator.serviceWorker.controller.postMessage({type:'dependency-image-open',localOnly,
    session:runtimeContext.session,manifest:config.manifest});
   started=true;refresh=false;revisit=now+30000;
   if(!localOnly)workspace?.prepareImagePanel?.();
  }catch{/* Opening an image on demand stays independent of this hint. */}
 };
 const installed=()=>{refresh=true;hint();};
 // Do not keep reading the large decoder when switching tabs after work
 // has started. A long-idle chooser before the first file can use it again.
 const input=document.getElementById?.('image-file');
 const selected=()=>{
  if(!input?.files?.length)return;
  input.removeEventListener('click',hint);
  input.removeEventListener('change',selected);
  document.removeEventListener('visibilitychange',hint);
 };
 document.addEventListener?.('sherloq-library-ready',installed);
 document.addEventListener?.('visibilitychange',hint);
 input?.addEventListener('click',hint);
 input?.addEventListener('change',selected);
 hint();
}
