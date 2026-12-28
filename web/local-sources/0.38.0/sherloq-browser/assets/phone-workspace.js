import {createOpeningProgress,openingShare,displayedProgress} from './opening-progress.js?v=0.38.0';
import {createProgressDisplay} from './analysis-progress.js?v=0.38.0';
import {createArchiveTicket} from './workspace-archive-ticket.js?v=0.38.0';
import {createWorkspaceResidency} from './workspace-residency.js?v=0.38.0';
import {layoutMenu} from './presentation.mjs?v=0.38.0';
import {applyInterfaceTextSize,DEFAULT_INTERFACE_TEXT_SIZE} from './interface-text-size.js?v=0.38.0';
import {DEPRECATED_TOOLS,deprecatedToolPreferences,deprecatedToolAvailable,deprecatedToolDisabledMessage,mountDeprecatedTools} from './deprecated-tools.js?v=0.38.0';
import {mountSherloqSelectMenus} from './equalization-menu.js?v=0.38.0';
import {createOpeningRegionDraft} from './opening-region-draft.js?v=0.38.0';
import {currentToolId} from './tool-id-migrations.js?v=0.38.0';
import {bindViewportMenu,positionViewportPopup} from './viewport-popup.js?v=0.38.0';
import {AI_DETECTOR_OPERATION,colorDetectorToolbarWarning,isDetectorAlias,detectorAliasForMethod,detectorTask} from './ai-detector-tools.js?v=0.38.0';
import {getAdaptivePreferenceStore,importAdaptiveSettings} from './adaptive-preferences.js?v=0.38.0';
import {createWholeSourceFallbackUI,validateWholeSourceFallbacks} from './whole-source-fallback.js?v=0.38.0';
import {retireCompositeOwners} from './unified-engine/src/composite-owner-release.js';
import {validateOriginalSourceRegionOptions} from './original-source-region-options.js?v=0.38.0';
import {detectWorkspaceFileKind,isBatchDrop,isWorkspaceFileDrag} from './workspace-file-routing.js?v=0.38.0';
import {createOpeningImagePreview} from './opening-image-preview.js?v=0.38.0';
import {createOpeningSourcePreview} from './opening-source-preview.js?v=0.38.0';
import {diagnostic} from './runtime-context.js?v=0.38.0';
import {installHoverSliders} from './phone-sliders.js?v=0.38.0';
import {browserLanguage} from './language.js?v=0.38.0';
import {validateMediaPreferences,loupeKey,loupeSettingsKey,loupeSweepKey,imageAccept,typingEvent} from './media-settings.js?v=0.38.0';
import {mountMediaControls} from './media-controls.js?v=0.38.0';
import {createLoupeStepPlayback} from './loupe-step-playback.js?v=0.38.0';
import {installLoupeStepShortcuts} from './loupe-step-shortcuts.js?v=0.38.0';
import {bindDocumentResize} from './document-resize.js?v=0.38.0';
import {TOOL_ORGANIZATIONS,toolOrganization,mountToolCatalog} from './tool-organization.js?v=0.38.0';
import {toolGroups} from './tool-tree.js?v=0.38.0';
import {isExperimentalTool} from './extension-tools.js?v=0.38.0';
import {createWorkspaceState} from './workspace-state.js?v=0.38.0';
import {createOriginalSourceRegionsState,validateOriginalSourceRegions} from './original-source-regions.js?v=0.38.0';
import {tabExportView,exportTabArchive} from './workspace-tab-exports.js?v=0.38.0';
import {createDownloadShelf} from './download-shelf.js?v=0.38.0';
import {mountSessionControls} from './session-ui.js?v=0.38.0';
import {recoverSettings,settingsFilename} from './settings.js?v=0.38.0';
import {dependencyPreferences,restoreDependencyPreferences} from './dependency-library.js?v=0.38.0';
import {preferenceAccess,recoverWorkspaceSettings,capturePreferenceBackup,downloadPreferenceBackup,mergePreferenceChanges} from './preferences-recovery.js?v=0.38.0';
import {localFeaturePolicy} from './feature-policy.js?v=0.38.0';

// Before init this peer only resolves the normal code. It has no descriptor,
// image, profile, engine, storage session or application message to retire.
function openingWorkerLease(url){
 let peer=new Worker(url,{type:'module',name:'sherloq-opening-original'}),failed=false;
 const invalidate=event=>{failed=true;event.preventDefault?.();};
 function close(){
  if(!peer)return;
  const ack=peer.terminate();
  if(ack===false||ack===0)throw Object.assign(Error('Worker retirement refused'),{code:'OPENING_WORKER_RETIREMENT_NACK'});
  peer=null;
 }
 function take(requested){
  if(!peer)return;
  if(failed||url.href!==requested.href){close();return;}
  const value=peer;
  value.removeEventListener('error',invalidate);
  peer=null;
  return value;
 }
 try{peer.addEventListener('error',invalidate);}catch(error){close();throw error;}
 return {take,close};
}

const courseHeadings=[["Tutoriels","Lire une carte ELA","Éclairage, retouche et grille"],["Tutorials","Read an ELA map","Lighting, retouching, and the grid"]];
function elaCourseLabels(language,key){const row=courseHeadings[language==='en'?1:0];return {launch:row[0],title:row[key==='ela-2'?2:1]};}
export function mountWorkspace(document=globalThis.document,{panelFactory,fetcher=fetch,batchFactory=async options=>(await import('./batch-ui.js?v=0.38.0')).mountBatchUI(options),localManagement,pdfFactory=async options=>(await import('./pdf-reader.js?v=0.38.0')).mountPdfReader(options),originalRegionsFactory,openingPreviewFactory=createOpeningImagePreview}={}) {
const mountStarted=globalThis.performance?.now?.();
const $=id=>document.getElementById(id),state=createWorkspaceState();
let batchUI,batchOpening;
const tutorialProgressKey='sherloq.tutorial.progress';
const completedTutorials=new Set();
const tutorialNarrow=window.matchMedia('(max-width:760px)');
const tutorialActive=()=>state.documents.get(state.active)?.kind==='tutorial';
const tutorialMobile=()=>tutorialActive()&&tutorialNarrow.matches;
let tutorialToolsOpen=false;
const tutorialMenu=document.createElement('details');
tutorialMenu.id='tutorials-menu';
tutorialMenu.className='app-menu';
const tutorialLaunch=document.createElement('summary');
tutorialLaunch.id='open-tutorials';
const tutorialList=document.createElement('div');
const tutorialGroups=[{fr:'ELA / séparation du signal',en:'ELA / signal separation',lessons:['ela','ela-2']}].map(group=>{
 const section=document.createElement('details');
 section.className='tool-group tutorial-menu-group';
 const summary=document.createElement('summary'),items=document.createElement('div');
 items.className='tutorial-menu-lessons';
 const buttons=group.lessons.map(key=>button('',()=>void openElaTutorial(key)));
 items.append(...buttons);section.append(summary,items);tutorialList.append(section);
 return {...group,summary,buttons};
});
const tutorialMediaIncluded=document.querySelector('meta[name="sherloq-tutorial-media"]')?.content==='ela';
const tutorialLessons=tutorialMediaIncluded?tutorialGroups.flatMap(group=>group.lessons):[];
tutorialMenu.append(tutorialLaunch,tutorialList);
if(tutorialMediaIncluded)($('offline-kit-button')||$('settings-menu')).before(tutorialMenu);
function renderTutorialMenu(){
 const progress=preferenceAccess.read(tutorialProgressKey).value;
 tutorialLaunch.textContent=elaCourseLabels(state.language,'ela').launch;
 for(const group of tutorialGroups){
  group.summary.textContent=group[state.language]??group.fr;
  for(const [index,key] of group.lessons.entries()){
   const option=group.buttons[index],name=(index+1)+'. '+elaCourseLabels(state.language,key).title;
   const completed=completedTutorials.has(key)||progress?.[key]===true;
   option.textContent=completed?name+' ✓':name;
   option.setAttribute('aria-label',completed?name+(state.language==='fr'?' — terminé':' — completed'):name);
  }
 }
}
tutorialMenu.addEventListener('toggle',()=>{if(tutorialMenu.open)renderTutorialMenu();});
function dismissTutorialMenu(event){
 if(tutorialMenu.open&&!tutorialMenu.contains(event.target))tutorialMenu.open=false;
}
document.addEventListener('pointerdown',dismissTutorialMenu);
document.addEventListener('focusin',dismissTutorialMenu);

const downloadShelf=createDownloadShelf({document,parent:$('toolbox'),before:$('toolbox').querySelector('.navigation-tools'),language:()=>state.language,onError:error=>notify(error.message)});
mountSessionControls(document,{download});
const tools=toolGroups.flatMap(g=>g.items),known=new Set(tools.map(t=>t.id));
// The empty workspace needs no analysis client, source editor or worker pool.
// Keep the existing synchronous factories once their shared module graph is ready.
let runtimeReady,engineFactory,createBatchScopeEditor;
let engineCreated=false,openingSelector,pickerOpening;
function retirePicker(ticket=pickerOpening){
 if(!ticket||ticket!==pickerOpening)return;
 pickerOpening=null;
 if(ticket.workerLease)releaseOpeningPreview(ticket);
}
function pickerCurrent(ticket){
 return pickerOpening===ticket&&generation===ticket.generation&&!sourceEntry&&!currentFile&&
  !retiringEntries.size&&!retiringOpenings.size;
}
function canPrimeOriginal(){
 return !engineCreated&&!localFeaturePolicy.local&&globalThis.navigator?.onLine!==false&&
  !globalThis.navigator?.connection?.saveData&&typeof Worker==='function';
}
async function prepareOriginalWorker(record,ticket){
 if(ticket.workerLease||!openingSelector||!canPrimeOriginal())return;
 const selector=await openingSelector;
 if(!selector||ticket.workerLease||!canPrimeOriginal()||!(record?currentOpening(record,ticket):pickerCurrent(ticket)))return;
 const url=selector.engineWorkerURL(new URL('./unified-engine/src/',import.meta.url));
 if(url.origin!==location.origin||!/^https?:$/.test(url.protocol))return;
 ticket.workerLease=openingWorkerLease(url);
}
function ensureRuntime(){
 if(runtimeReady)return runtimeReady;
 // The selector is an immutable URL, independent of the client graph.
 // Resolve it now. Only the matching client may claim this code-only peer.
 if(!panelFactory&&canPrimeOriginal())
  openingSelector??=import('./unified-engine/src/engine-worker-entry.js').catch(()=>null);
 const workerClient=import('./unified-engine/src/worker-client.js');
 return runtimeReady??=Promise.all([
 import('./phone-panel.js?v=0.38.0'),
 import('./workspace-engine-pool.js?v=0.38.0'),
 import('./batch-scope-editor.js?v=0.38.0'),
 import('./original-source-regions-controller.js?v=0.38.0'),
 workerClient
]).then(([panel,pool,editor,regions,client])=>{
 panelFactory??=panel.mountAnalysisPanel;originalRegionsFactory??=regions.createOriginalSourceRegionsController;
 createBatchScopeEditor=editor.createBatchScopeEditor;engineFactory=pool.createWorkspaceEnginePool(options=>{
  engineCreated=true;
  const lease=sourceOpening?.workerLease;
  if(lease&&client.acceptsOpeningWorker!==true)lease.close();
  return client.createWorkerEngine(options,client.acceptsOpeningWorker===true?lease?.take:undefined);
 });
});}
const labels={
 fr:{batch:'Traitement par lot',file:'Fichier',open:'Ouvrir une image…',tools:'Outils',tile:'Mosaïque',cascade:'Cascade',tabs:'Onglets',closeAll:'Tout fermer',exportTabs:'Exporter tous les onglets…',settings:'Réglages',quickExport:'Export rapide',exportImage:'Exporter l’image affichée…',exportReport:'Exporter le rapport…',saveSession:'Exporter la session…',restoreSession:'Restaurer une session…',exportSettings:'Exporter les réglages…',importSettings:'Rappeler les réglages…',compute:'Calcul',maximum:'Maximum utile',aggressive:'Agressif',navigation:'Navigation',automatic:'Automatique',mouse:'Souris',highlight:'Signaler les nouveaux outils',allSliders:'Tout en curseurs',experimental:'Activer les outils expérimentaux',experimentalDisabled:'Activez les outils expérimentaux dans les réglages pour utiliser cet outil.',about:'À propos',availability:'Je suis heureux de mettre cette application à la disposition de tous, gratuitement et sans limite de durée d’utilisation.',privacy:'Vos images et résultats restent dans ce navigateur. Aucun envoi d’image ni suivi d’utilisation par cette application.',welcome:'Ouvrez ou glissez une image pour commencer.',fit:'Ajuster',cancel:'Annuler',closeHint:'Fermer toutes les analyses et arrêter leurs calculs ? L’image originale, les réglages et les favoris seront conservés.',closeConfirm:'Fermer les analyses',ready:'Prêt.',loading:'Chargement…',favorites:'Favoris',addFavorite:'Ajouter aux favoris',removeFavorite:'Retirer des favoris',close:'Fermer',background:'calcul(s) dans les autres onglets',busyClose:'Cet onglet calcule encore. Le fermer arrêtera son calcul. Continuer ?',replace:'Ouvrir une nouvelle image fermera les analyses de l’image actuelle. Continuer ?',invalid:'Fichier de réglages invalide.',busySettings:'Les réglages pourront être rappelés après les calculs en cours.',loadedSettings:'Réglages rappelés.',sessionImage:'Ouvrez maintenant l’image originale de cette session.',missingImage:'Cette session appartient à une autre image.'},
 en:{batch:'Batch processing',file:'File',open:'Open image…',tools:'Tools',tile:'Tile',cascade:'Cascade',tabs:'Tabs',closeAll:'Close all',exportTabs:'Export all tabs…',settings:'Settings',quickExport:'Quick export',exportImage:'Export displayed image…',exportReport:'Export report…',saveSession:'Export session…',restoreSession:'Restore session…',exportSettings:'Export settings…',importSettings:'Recall settings…',compute:'Computation',maximum:'Maximum useful',aggressive:'Aggressive',navigation:'Navigation',automatic:'Automatic',mouse:'Mouse',highlight:'Highlight new tools',allSliders:'Sliders everywhere',experimental:'Enable experimental tools',experimentalDisabled:'Enable experimental tools in Settings to use this tool.',about:'About',availability:'I am happy to make this application available to everyone, free of charge and without a usage time limit.',privacy:'Your images and results stay in this browser. This application does not upload images or track usage.',welcome:'Open or drop an image to begin.',fit:'Fit',cancel:'Cancel',closeHint:'Close all analyses and stop their calculations? The original image, settings and favorites will be kept.',closeConfirm:'Close analyses',ready:'Ready.',loading:'Loading…',favorites:'Favorites',addFavorite:'Add to favorites',removeFavorite:'Remove from favorites',close:'Close',background:'calculation(s) in other tabs',busyClose:'This tab is still calculating. Closing it will stop its calculation. Continue?',replace:'Opening a new image will close the current image analyses. Continue?',invalid:'Invalid settings file.',busySettings:'Recall settings after the running calculations finish.',loadedSettings:'Settings restored.',sessionImage:'Now open this session’s original image.',missingImage:'This session belongs to another image.'}
};
const text=key=>labels[state.language][key]||key,title=id=>{
 const record=state.documents.get(id);
 return record?.kind==='tutorial'?elaCourseLabels(state.language,record.lessonKey).title:
  record?.title??tools.find(t=>t.id===id)?.[state.language]??id;
};
let sourceEntry=null,sourceInput=null,currentFile=null,generation=0,framePending=false,theme='dark',savedTools={},pendingSession=null,sessionIntent=null,sourceOpening=null;const retiringEntries=new Map();
const panelAttention=new Map();let attentionSuspended=false;
let scopeFallbacks={};
let deprecatedTools=deprecatedToolPreferences(),deprecatedToolsOffline=deprecatedToolPreferences(null,null),organization=toolOrganization(),computeProfile='maximum',navigationMode='auto',highlight=false,allSliders=true,experimentalTools=false,media=validateMediaPreferences(),unknownFavorites=[],lastPreferences;const toolSignatures=new Map(),dirtyTools=new Set();
const selectMenus=mountSherloqSelectMenus(document);
window.addEventListener('pagehide',event=>{if(!event.persisted)selectMenus.dispose();},{once:true});
const hoverSliders=installHoverSliders({root:document,enabled:false,language:()=>state.language});
const scopeFallbackUI=createWholeSourceFallbackUI({document,language:()=>state.language,getPreferences:()=>scopeFallbacks,setPreferences:value=>{scopeFallbacks=validateWholeSourceFallbacks(value);savePreferences();},toolLabel:id=>tools.find(t=>t.id===id)?.[state.language]??id});
const syncLayout=layoutMenu({doc:document,language:()=>state.language,notice:notify,closeMenus,
 busy:()=>!!(state.documents.size||sourceEntry||sourceOpening||pendingSession||document.querySelector('.batch-dialog[open]'))});
const deprecatedToolsUI=mountDeprecatedTools(document,{
 anchor:$('experimental-tools').closest('label'),closeMenus,language:()=>state.language,
 isSelected:isToolLoaded,canLoad:id=>!localFeaturePolicy.local||truforInstalledOffline(id),
 isOffline:()=>localFeaturePolicy.local,onChange:changeDeprecatedTool,
});
let templateReady;
const template=()=>templateReady??=fetcher(new URL('./panel.html?v=0.38.0',import.meta.url)).then(async r=>{if(!r.ok)throw Error('Panel template unavailable');const page=new DOMParser().parseFromString(await r.text(),'text/html');page.querySelectorAll('script').forEach(s=>s.remove());return [...page.body.children];}).catch(error=>{templateReady=null;throw error;});
const organizationLabel=document.createElement('label');
const organizationCaption=document.createElement('span');
const organizationSelect=document.createElement('select');
organizationSelect.id='tool-organization';
organizationLabel.append(organizationCaption,organizationSelect);
for(const [value,labels] of Object.entries(TOOL_ORGANIZATIONS))
 organizationSelect.append(new Option(labels[state.language],value));
$('navigation-mode').closest('label').after(organizationLabel);
organizationSelect.onchange=()=>{
 organization=toolOrganization(organizationSelect.value);
 renderCatalog();
 $('tool-tree').scrollTop=0;
 savePreferences();
};
const showOriginal=button('',()=>{closeMenus();void openTool('original');});
showOriginal.id='show-original';
$('open-file-menu').after(showOriginal);
function preferences(){return {...state.preferences(),favorites:[...state.favorites,...unknownFavorites],organization,theme,computeProfile,navigationMode,highlight,allSliders,experimentalTools,deprecatedTools,deprecatedToolsOffline,scopeFallbacks:validateWholeSourceFallbacks(scopeFallbacks),...media,dependencies:dependencyPreferences()};}
function setMedia(next){if(!applyingLoupeStep)stepPlayback.reset();media=validateMediaPreferences(next);applyMedia();savePreferences();}
const comparisonKeys=new Set();let comparisonController=null;let pinnedController=null;
let applyingLoupeStep=false,stepOwner=null;
const activeLoupeController=()=>state.documents.get(state.active)?.controller;
function canLoupeStep(){const c=activeLoupeController(),snapshot=c?.snapshot?.();return !!media.loupe.enabled&&!comparisonKeys.size&&!snapshot?.busy&&!snapshot?.previewPending&&!!c?.loupePresentationIdentity?.();}
const stepPlayback=createLoupeStepPlayback({canStep:canLoupeStep,onError:error=>notify(error.message),onChange:()=>mediaUI.sync(),step(direction,request){const c=activeLoupeController();if(!c||c!==request.controller||request.documentId!==state.active)return null;c.stopLoupeSweep?.();applyingLoupeStep=true;try{if(!mediaUI.applyLoupeStep(direction,{target:request.target,step:request.step}))return null;const token=c.loupePresentationIdentity?.();stepOwner={controller:c,owner:token?.owner};return token;}finally{applyingLoupeStep=false;}}});
function loupePresented(record,frame){if(record.id===state.active)stepPlayback.presented({...frame,native:true});}
function loupeEffectsState(record,value){if(record.id!==state.active)return;if(value.error)stepPlayback.reset();mediaUI.effectsState(value);}

function pinLoupe(open){const next=open?state.documents.get(state.active)?.controller:null;if(next!==pinnedController){pinnedController?.pinLoupe?.(false);pinnedController=next;}pinnedController?.pinLoupe?.(!!open);return pinnedController?.loupeAnchor?.();}
function placementScopeEditor(options){return createBatchScopeEditor({...options,placementLoupe:{
 getSettings:()=>media.placementLoupe,onSettings:value=>setMedia({...media,placementLoupe:value}),
 openSettings:context=>mediaUI.openPlacementLoupe(context),closeSettings:parent=>mediaUI.closePlacementLoupe(parent),
 sourceOptions:{computeProfile:typeof options.computeProfile==='function'?options.computeProfile():options.computeProfile??computeProfile,engineFactory,getBorrowedSource:()=>{const record=sourceEntry,input=record?.controller?.input?.();return input?{...input,getClient:()=>record.controller.regionDetectionClient(),isCurrent:()=>sourceEntry===record&&record.controller?.input?.().source===input.source&&record.controller?.input?.().file===input.file}:null;}}
}});}
const mediaUI=mountMediaControls(document,{experimentalTools:()=>experimentalTools,getPreferences:()=>media,setPreferences:setMedia,onLoupePanel:pinLoupe,canLoupeStep,onLoupeStep:(direction,settings)=>stepPlayback.once(direction,{...settings,documentId:state.active,controller:activeLoupeController()}),onLoupeStepReset:()=>stepPlayback.reset(),onSweep:group=>state.documents.get(state.active)?.controller?.toggleLoupeSweep?.(group),stopSweep:()=>state.documents.get(state.active)?.controller?.stopLoupeSweep?.(),sweepState:()=>state.documents.get(state.active)?.controller?.loupeSweepState?.(),getEffectsContext:()=>state.documents.get(state.active)?.controller?.loupeEffectsContext?.(),getEffectSizeOwner:group=>state.documents.get(state.active)?.controller?.loupeEffectSizeOwner?.(group),setEffectsContext:value=>state.documents.get(state.active)?.controller?.setLoupeEffectsContext?.(value),getEnhancementContext:()=>state.documents.get(state.active)?.controller?.loupeEnhancement?.(),setEnhancementContext:value=>state.documents.get(state.active)?.controller?.setLoupeEnhancement?.(value),language:()=>state.language,getMinimumZoom:()=>state.documents.get(state.active)?.controller?.loupeMinimum?.()??2,getImageSize:()=>state.documents.get(state.active)?.controller?.exportSize?.()});
const stepShortcuts=installLoupeStepShortcuts({root:document,language:()=>state.language,canStep:()=>canLoupeStep()&&!document.querySelector('dialog[open]:not(#loupe-dialog)')&&(mediaUI.loupeOpen()||activeLoupeController()?.loupeDiagnostics?.()?.visible),down:(id,direction,details)=>stepPlayback.down(id,direction,{...details,target:media.loupe.stepTarget,step:media.loupe.stepSize,documentId:state.active,controller:activeLoupeController()}),up:id=>stepPlayback.up(id),onPair:pair=>mediaUI.setStepShortcuts(pair)});
$('image-file').accept=imageAccept+',application/pdf,.pdf';
function savePreferences(){const current=preferences();if(JSON.stringify(current)===JSON.stringify(lastPreferences))return true;const latest=preferenceAccess.read('sherloq.workspace.preferences').value||{},value=mergePreferenceChanges(lastPreferences,current,latest),saved=preferenceAccess.write('sherloq.workspace.preferences',value);if(saved)lastPreferences=structuredClone(current);return saved;}
function truforInstalledOffline(id){
 return localFeaturePolicy.list().some(feature=>feature.id===id&&feature.enabled);
}
function isToolLoaded(id){
 if(!localFeaturePolicy.local)return deprecatedToolAvailable(id,deprecatedTools);
 if(Object.hasOwn(DEPRECATED_TOOLS,id))return truforInstalledOffline(id)&&deprecatedToolsOffline[id]!==false;
 if(['m2.trufor-v3','m2.trufor-mini2p','m2.dinolizer','m2.dinolizer-mini'].includes(id))return truforInstalledOffline(id);
 return true;
}
function unavailableToolMessage(id){
 if(localFeaturePolicy.local&&!truforInstalledOffline(id))return state.language==='fr'
  ?'Cette version n’est pas incluse dans cette installation hors ligne.'
  :'This version is unavailable in this offline installation.';
 return deprecatedToolDisabledMessage(state.language);
}
async function unloadDeprecatedTool(id){
 if(!state.documents.has(id))return;
 if(sourceEntry&&!state.documents.has('original')&&![...state.documents.values()].some(record=>record.id!==id&&record.kind!=='pdf'&&record.kind!=='tutorial')){
  await openTool('original');
 }
 await closeDocument(id,{force:true});
}
async function changeDeprecatedTool(id,enabled,{remove}){
 const offline=localFeaturePolicy.local,previous=offline?deprecatedToolsOffline:deprecatedTools;
 if(offline&&!truforInstalledOffline(id))throw Error(unavailableToolMessage(id));
 const next={...previous,[id]:enabled};
 if(offline)deprecatedToolsOffline=next;
 else deprecatedTools=next;
 if(!savePreferences()){
  if(offline)deprecatedToolsOffline=previous;
  else deprecatedTools=previous;
  throw Error(state.language==='fr'?'Les réglages locaux n’ont pas pu être enregistrés.':'The local preferences could not be saved.');
 }
 renderCatalog();
 batchUI?.refreshExperimentalTools?.();
 if(!enabled)await unloadDeprecatedTool(id);
 if(remove&&!offline){
  const {removeDeprecatedToolCache}=await import('./deprecated-tool-cache.js?v=0.38.0');
  await removeDeprecatedToolCache(id);
 }
}
function syncDeprecatedTools(){
 for(const id of Object.keys(DEPRECATED_TOOLS))if(!isToolLoaded(id))void unloadDeprecatedTool(id).catch(error=>notify(error.message));
 deprecatedToolsUI.sync();
}
function saveTools(){for(const record of entries())remember(record);if(!dirtyTools.size)return true;const latest=preferenceAccess.read('sherloq.workspace.tools').value||{},next={...latest};for(const id of dirtyTools)next[id]=savedTools[id];if(!preferenceAccess.write('sherloq.workspace.tools',next))return false;for(const id of dirtyTools)toolSignatures.set(id,JSON.stringify(savedTools[id]));dirtyTools.clear();savedTools=next;return true;}
function notify(message){$('workspace-status').textContent=message;}
function button(label,action,className=''){const b=document.createElement('button');b.type='button';b.textContent=label;b.className=className;b.onclick=action;return b;}
function download(value,name,options){const prepared=value instanceof Blob||value?.blob?value:new Blob([JSON.stringify(value,null,2)],{type:'application/json'});return downloadShelf.download(prepared,name,options).catch(error=>{notify(error.message);throw error;});}
const viewportMenus=[...document.querySelectorAll('.app-menu')].map(menu=>bindViewportMenu(menu));
function closeMenus(){for(const el of document.querySelectorAll('.app-menu'))el.open=false;}
const detectorAvailable=id=>isDetectorAlias(id)?localFeaturePolicy.isTaskAvailable(detectorTask(id)):localFeaturePolicy.isToolAvailable(id);
const updateCatalog=mountToolCatalog({
 tree:$('tool-tree'),state,tools,historical:toolGroups,openTool,savePreferences,text,
 visible:tool=>(experimentalTools||!isExperimentalTool(tool.id))&&isToolLoaded(tool.id)&&detectorAvailable(tool.id),
 markWarning:colorDetectorToolbarWarning,
});
function renderCatalog(){updateCatalog(organization);}
function translate(){
 document.documentElement.lang=state.language;
 const french=state.language==='fr';
 renderTutorialMenu();
 for(const record of entries())record.course?.translate();
 organizationCaption.textContent=french?'Organisation des outils':'Tool organization';
 for(const option of organizationSelect.options)option.textContent=TOOL_ORGANIZATIONS[option.value][state.language];
 showOriginal.textContent=french?'Afficher l’original':'Show original';
 for(const e of document.querySelectorAll('[data-label]'))e.textContent=text(e.dataset.label);
 $('language-toggle').textContent=state.language==='fr'?'EN':'FR';$('language-toggle').setAttribute('aria-label',state.language==='fr'?'Display in English':'Afficher en français');
 for(const entry of entries())entry.controller?.setLanguage(state.language);
 deprecatedToolsUI.sync();
 syncLayout();for(const entry of entries())entry.originalRegions?.refresh();mediaUI.translate();stepShortcuts.refresh();downloadShelf.translate();renderCatalog();renderDocuments();savePreferences();
}
function entries(){return [...new Set([sourceEntry,...state.documents.values()].filter(Boolean))];}
function positionOpeningPreview(record){
 const opening=record.openingPreview;if(!opening)return;
 const target=record.panel?.shadowRoot?.getElementById('viewport')??record.panel;
 if(!target)return;const bounds=target.getBoundingClientRect(),owner=record.element.getBoundingClientRect();
 Object.assign(opening.element.style,{left:(bounds.left-owner.left)+'px',top:(bounds.top-owner.top)+'px',width:bounds.width+'px',height:bounds.height+'px'});
}
function clearOpeningPreview(record){
 const opening=record.openingPreview;if(!opening)return;record.openingPreview=null;
 record.controller?.clearOpeningPresentation?.({draft:false});opening.attachment.dispose();opening.element.remove();opening.ticket.records.delete(record);
}
const retiringOpenings=new Set();
function retireOpening(ticket){
 if(!ticket)return Promise.resolve();if(ticket.retirement)return ticket.retirement;ticket.closed=true;ticket.sourcePreview.fail();ticket.draftControls?.remove();ticket.draftControls=null;ticket.draftRecord?.controller?.clearOpeningPresentation?.();ticket.draftRecord?.controller?.finishOpeningDraft?.();if(ticket.draftRecord?.openingInteractive===ticket)ticket.draftRecord.openingInteractive=null;ticket.draftRecord=null;ticket.regionDraft?.close();ticket.regionDraft=null;
 for(const record of [...ticket.records])clearOpeningPreview(record);
 if(sourceOpening===ticket)sourceOpening=null;
 // Remove the presentation now, but retain its ownership until the native
 // decoder and any shared-source loan have acknowledged disposal.
 return releaseOpeningPreview(ticket);
}
function sourcePreviewSatisfied(record,file){
 const ticket=sourceOpening;
 // Only a completed browser preview makes the shared fallback redundant.
 // Pending, unsupported or failed decodes still get the normal native path.
 return ticket?.file===file&&currentOpening(record,ticket)&&ticket.presentedByBrowser===true;
}
function setSourcePreview(record,preview,identity){
 const ticket=sourceOpening;if(!ticket||ticket.closed||ticket.generation!==generation||record!==sourceEntry||record.closed||currentFile!==ticket.file||identity?.file!==ticket.file)return false;
 return ticket.sourcePreview.publish(preview);
}
function releasePresentedOpening(ticket){if(ticket?.nativeReady&&!ticket.records.size&&!ticket.regionDraft)retireOpening(ticket);}
function traceOpening(record,phase,detail={}){const trace=record?.openingTrace;if(!trace||trace.generation!==generation)return;const event={...detail,phase,operation:record.id,elapsedMs:performance.now()-trace.startedAt};trace.events.push(event);diagnostic({level:'info',kind:'opening.critical-path',generation:trace.generation,...event});}
function syncOpeningControls(ticket=sourceOpening){if(!ticket?.draftControls)return;for(const control of ticket.draftControls.children){control.textContent=state.language==='en'?control.dataset.openingEn:control.dataset.openingFr;if(['acquisition','exclusion'].includes(control.dataset.openingRegion))control.setAttribute('aria-pressed',String(ticket.draftRecord?.controller?.openingRegionTool===control.dataset.openingRegion));}}
function currentOpening(record,ticket){return !ticket.closed&&sourceOpening===ticket&&ticket.generation===generation&&record===sourceEntry&&!record.closed&&currentFile===ticket.file;}
function syncOpeningDraft(record,ticket){
 if(!ticket.regionDraft||!ticket.canonicalRegions)return Promise.resolve();const input=record.controller?.input?.();if(!currentOpening(record,ticket)||!input?.source)return Promise.resolve();
 const snapshot=ticket.regionDraft.validateCanonical({file:input.file,generation:ticket.generation,width:input.source.width,height:input.source.height,sourceSha256:input.hash});
 if(ticket.draftQueuedRevision===snapshot.revision)return ticket.draftSync??Promise.resolve();ticket.draftQueuedRevision=snapshot.revision;
 const work=(ticket.draftSync??Promise.resolve()).catch(()=>{}).then(async()=>{if(!currentOpening(record,ticket)||!ticket.canonicalRegions)return;const state=await createOriginalSourceRegionsState({sourceSha256:input.hash,width:input.source.width,height:input.source.height},{snapshot:ticket.canonicalRegions.serialize()});await state.replaceZones(snapshot.zones,{positiveMode:snapshot.positiveMode,enabled:snapshot.enabled});if(!currentOpening(record,ticket))return;await ticket.canonicalRegions.restore(state.serialize());});ticket.draftSync=work;return work;
}
async function finishOpeningDraft(record,ticket){
 if(!ticket.nativeReady||!ticket.regionDraft||record.controller?.openingInteractionActive)return;await syncOpeningDraft(record,ticket);if(!currentOpening(record,ticket)||record.controller?.openingInteractionActive)return;record.controller?.finishOpeningDraft?.();ticket.regionDraft.close();ticket.regionDraft=null;ticket.draftControls?.remove();ticket.draftControls=null;releasePresentedOpening(ticket);
}
async function activateOpeningPresentation(record,ticket){
 const controller=await record.ready;if(!controller?.showOpeningPresentation||!currentOpening(record,ticket)||ticket.nativeReady||record.openingInteractive===ticket)return;const existingInput=controller.input?.();if(existingInput?.file===ticket.file&&existingInput?.hash)return;
 const frame=ticket.preview.presentation?.();if(!frame)return;
 try{
  ticket.regionDraft??=createOpeningRegionDraft({file:ticket.file,generation:ticket.generation,width:frame.width,height:frame.height,isCurrent:()=>currentOpening(record,ticket),onChange(){controller.refreshOpeningDraft?.();void syncOpeningDraft(record,ticket).catch(error=>{if(currentOpening(record,ticket))notify(error.message);});}});
  if(!controller.showOpeningPresentation(frame,{file:ticket.file,isCurrent:()=>currentOpening(record,ticket),regionDraft:ticket.regionDraft,onInteractionEnd:()=>void finishOpeningDraft(record,ticket).catch(error=>{if(currentOpening(record,ticket))notify(error.message);})}))return;
  record.openingInteractive=ticket;ticket.draftRecord=record;traceOpening(record,'opening-interactive',{width:frame.width,height:frame.height});record.panel.inert=false;if(record.openingPreview?.ticket===ticket)record.openingPreview.element.style.visibility='hidden';record.originalRegionsElement.hidden=false;
  const bar=document.createElement('div');bar.className='panel-actions original-source-region-actions';bar.dataset.openingRegionToolbar='true';ticket.draftControls=bar;
  for(const [kind,fr,en,action]of [['acquisition','Ajouter une acquisition','Add acquisition',()=>controller.beginOpeningRegion('acquisition')],['exclusion','Ajouter une exclusion','Add exclusion',()=>controller.beginOpeningRegion('exclusion')],['undo','Annuler le geste','Undo',()=>ticket.regionDraft?.undo()],['clear','Supprimer les zones','Clear regions',()=>ticket.regionDraft?.clear()]]){const control=document.createElement('button');control.type='button';control.dataset.openingRegion=kind;control.dataset.openingFr=fr;control.dataset.openingEn=en;control.textContent=state.language==='en'?en:fr;control.onclick=()=>{try{action();}catch(error){if(currentOpening(record,ticket))notify(error.message);}};bar.append(control);}
  // Original's task controls are deliberately hidden until its native input.
  // This presentation-only toolbar belongs beside them, outside that hidden
  // task container, while the canonical region owner is still being loaded.
  record.panel.shadowRoot.getElementById('analysis-controls').after(bar);controller.fit();scheduleRender();
 }catch(error){frame.close?.();throw error;}
}
function attachOpeningPreview(record,ticket=sourceOpening){
 if(!ticket||ticket.closed||ticket.generation!==generation||record.openingPreview?.ticket===ticket)return;
 clearOpeningPreview(record);const element=document.createElement('div');element.className='opening-image-preview';element.setAttribute('aria-hidden','true');record.element.append(element);
 const attachment=ticket.preview.attach(element);record.openingPreview={ticket,element,attachment};ticket.records.add(record);positionOpeningPreview(record);
 void ticket.preview.ready.then(available=>{
  if(available&&record.id==='original'&&openingPreviewFactory===createOpeningImagePreview&&
     currentOpening(record,ticket)&&!ticket.sourcePreview.requested)ticket.presentedByBrowser=true;
  if(available)traceOpening(record,'opening-preview-ready',{preview:ticket.preview.snapshot?.()??null});if(!available&&record.openingPreview?.ticket===ticket){clearOpeningPreview(record);releasePresentedOpening(ticket);}else if(available&&record.id==='original')return activateOpeningPresentation(record,ticket);}).catch(error=>{if(currentOpening(record,ticket))notify(error.message);});
}
function sourcePresented(record,presentation){
 if(record.initialPart){
  record.sourcePainted=true;
  if(record.manualOpening)scheduleRender();
 }
 traceOpening(record,'source-frame-drawn',{sourceSha256:presentation.sourceSha256,compositorAcknowledged:false});
 return clearPresentedOpening(record,presentation);
}
function toolPresented(record,presentation){if(presentation.operation!==record.id)return false;return clearPresentedOpening(record,presentation,'prepared-result-presented');}
function clearPresentedOpening(record,presentation,phase){
 const opening=record.openingPreview;if(!opening)return;const ticket=opening.ticket,input=record.controller?.input?.();
 if(ticket.closed||ticket.generation!==generation||record.generation!==generation||record.closed||input?.file!==ticket.file||input?.imageId!==presentation.imageId||input?.hash!==presentation.sourceSha256)return false;
 if(phase)traceOpening(record,phase,{sourceSha256:presentation.sourceSha256,resultId:presentation.resultId,compositorAcknowledged:true});
 clearOpeningPreview(record);releasePresentedOpening(ticket);
 return true;
}
let settingsTimer;
function scheduleRender(){if(framePending)return;framePending=true;requestAnimationFrame(()=>{framePending=false;renderStatus();clearTimeout(settingsTimer);settingsTimer=setTimeout(saveTools,250);});}
const resultResidency=createWorkspaceResidency({entries,profile:()=>computeProfile,diagnose:diagnostic});
function panelIsActive(record){return !attentionSuspended&&document.hidden!==true&&document.visibilityState!=='hidden'&&!record.closed&&state.active===record.id&&state.documents.get(record.id)===record&&!record.element.hidden;}
function preparationBlocked(){return !!$('workspace-app').inert||!!batchOpening||!!batchUI?.busy||retiringEntries.size>0||entries().some(record=>record.loading||record.controller?.busy||record.controller?.importing||record.controller?.previewPreparationBusy===true||record.controller?.previewPreparationRetiring===true);}
function panelPreparationAllowed(record){return panelIsActive(record)&&!preparationBlocked();}
function notifyPanelAttention(){
 const live=new Set(entries()),blocked=preparationBlocked();
 for(const record of new Set([...panelAttention.keys(),...live])){
  const controller=record.controller,active=panelIsActive(record),allowed=active&&!blocked,previous=panelAttention.get(record);
  if(controller&&live.has(record))resultResidency.attention(record,active);
  if(controller&&(previous?.controller!==controller||previous.active!==active||previous.allowed!==allowed)){
   // Store before notifying: attention may schedule another status render.
   panelAttention.set(record,{controller,active,allowed});controller.attentionChanged?.();
  }
  if(!live.has(record))panelAttention.delete(record);
 }
}
function reportTarget(entry=state.documents.get(state.active),view=entry?.controller?.snapshot()){
 if(entry?.controller&&!entry.loading)return view?.hasReport?entry.controller:null;
 return batchUI?.canExport?batchUI:null;
}
const exportTabsButton=button('',()=>void exportTabs());
exportTabsButton.id='export-all-tabs';exportTabsButton.dataset.label='exportTabs';
exportTabsButton.disabled=true;$('export-image').after(exportTabsButton);
let tabExport,tabExportProgress=null;
function exportTabRecords(){return [...state.documents.values()].filter(record=>record.id!=='original');}
async function exportTabs(){
 if(tabExport)return;
 const tabs=exportTabRecords().map(record=>({record,title:title(record.id)}));
 if(!tabs.some(({record})=>tabExportView(record)))return;
 closeMenus();
 const ticket=createArchiveTicket({language:()=>state.language,notify,diagnose:diagnostic});tabExport=ticket;tabExportProgress=null;
 const display=createProgressDisplay({bar:$('workspace-progress'),publish:value=>{tabExportProgress=value;}});
 let archiveMeter;
 exportTabsButton.disabled=true;
 try{
  const archive=await mediaUI.requestExport(settings=>{
   // The dialog has been accepted. Parking previews and opening storage
   // can already take time, before the first encoder reports progress.
   const current=()=>tabExport===ticket&&!ticket.signal.aborted;
   if(current()){
    archiveMeter=display.begin({operation:'tabs.export',units:tabs.length},current);
    renderStatus();
   }
   let lastPart=0,restart;
   return exportTabArchive(tabs,settings,{
   language:state.language,computeProfile,download,signal:ticket.signal,
   reserveArchive:async bytes=>{
    const parent=parentBudgetSource(),client=await parent?.getClient();
    if(!parent?.isCurrent()||!client?.reserveExport)throw Error('Missing Original export owner.');
    return client.reserveExport(bytes);
   },
   reserveIndexedArchive:downloadShelf.manager.reserveIndexedArchive,
   onTargets:ticket.capture,
   onProgress:(value,retry=false)=>{
    if(!current())return;
    if(retry&&restart===undefined){
     restart=lastPart;
     archiveMeter.exclude();
    }
    if(restart===undefined){
     // All input bytes can be read before the central directory and final
     // file are available. Keep room even for a refusal at that point.
     lastPart=Math.max(lastPart,.96*value);
     archiveMeter.part(lastPart);
    }else if(retry)archiveMeter.part(restart+(1-restart)*value,'memory');
   },
   });
  },null);
  if(archive)archiveMeter?.finish();else display.stop();
  tabExport=null;renderStatus();
  if(archive){
   const fr=state.language==='fr';
   const count=archive.exported,skipped=archive.skipped;
   const complete=fr?`${count} ${count===1?'onglet':'onglets'} dans le ZIP`:`${count} ${count===1?'tab':'tabs'} in the ZIP`;
   notify(skipped?complete+(fr?' · Manquants signalés dans le ZIP.':' · Missing tabs listed in the ZIP.'):complete+'.');
  }
 }catch(error){display.stop();tabExport=null;renderStatus();if(!ticket.signal.aborted)notify(error.message);}
}
function renderStatus(){
 syncOpeningControls();mediaUI.refreshLoupeStep();
 if(stepOwner&&(stepOwner.controller!==activeLoupeController()||stepOwner.owner!==activeLoupeController()?.loupePresentationIdentity?.()?.owner)){stepOwner=null;stepPlayback.reset();}
 const entry=state.documents.get(state.active),view=entry?.controller?.snapshot();
 for(const record of state.documents.values()){
  const busy=record.controller?.busy||record.controller?.importing||record.loading;record.element.classList.toggle('busy',!!busy);record.tab?.classList.toggle('busy',!!busy);
 }
 const background=[...state.documents.values()].filter(e=>e.id!==state.active&&e.controller?.busy).length;
 $('background-status').textContent=background?background+' '+text('background'):'';
 if(entry?.error){notify(entry.error.message||String(entry.error));$('workspace-progress').value=0;$('zoom').value='—';}
 else if(entry?.openingMeter&&!tabExport){
  notify(view?.status||text('loading'));$('workspace-progress').value=displayedProgress(entry,entry.openingMeter.value);
  $('zoom').value=view?view.zoom+'%':'—';
 }
 else if(entry?.loading&&!view?.busy&&!view?.importing){notify(text('loading'));$('workspace-progress').value=displayedProgress(entry,0);$('zoom').value='—';}
 else if(view){notify(view.status);if(!tabExport||tabExportProgress===null){if(view.progress===null&&!entry?.initialPart)$('workspace-progress').removeAttribute('value');
   else $('workspace-progress').value=displayedProgress(entry,view.progress??0);}$('zoom').value=view.zoom+'%';}
 else {notify(entry?text('loading'):text('ready'));$('workspace-progress').value=displayedProgress(entry,0);$('zoom').value='—';}
 if(tabExport){
  const message=tabExport.status();
  if(message||tabExportProgress!==null)notify(message||(state.language==='fr'?'Export des onglets…':'Exporting tabs…'));
  if(tabExportProgress!==null)$('workspace-progress').value=tabExportProgress;
 }
 exportTabsButton.disabled=!!tabExport||!exportTabRecords().some(tabExportView);
 $('file-info').textContent=entry?.kind==='pdf'?entry.file.name:entry?.kind==='tutorial'?view?.fileInfo??'':sourceInput?.description||currentFile?.name||'';
 const available=!!entry?.controller&&!entry.loading,navigable=available||entry?.controller?.snapshot?.().openingPresentation===true;
 for(const id of ['fit','zoom-in','zoom-out'])$(id).disabled=!navigable;
 $('save-session').disabled=!available||entry.controller.capabilities?.session===false;
 showOriginal.hidden=!sourceEntry;
 $('export-image').disabled=!available||!!view.busy||!(view.hasResult||entry.id==='original');$('quick-export-image').disabled=$('export-image').disabled;$('export-report').disabled=!reportTarget(entry,view);
 const busy=entries().some(e=>e.controller?.busy||e.loading);$('import-settings').disabled=busy;$('restore-session').disabled=busy;
 notifyPanelAttention();
}
function renderDocuments(){
 syncComparison();mediaUI.sync();if(mediaUI.loupeOpen?.())mediaUI.positionLoupe(pinLoupe(true));
 const tabs=$('workspace-tabs');tabs.replaceChildren();tabs.hidden=state.layout!=='tabs'||!state.documents.size;
 $('workspace-desk').dataset.layout=state.layout;$('welcome').hidden=!!state.documents.size;
 const count=state.documents.size,desk=$('workspace-desk'),columns=Math.max(1,Math.min(count,Math.round(Math.sqrt(count*(desk.clientWidth||800)/(desk.clientHeight||600))))),rows=Math.max(1,Math.ceil(count/columns));
 desk.style.setProperty('--tile-basis',`calc((100% - ${(columns-1)*5}px) / ${columns})`);desk.style.setProperty('--tile-default-height',`max(260px, calc((100% - ${(rows-1)*5}px) / ${rows}))`);
 let index=0;
 for(const record of state.documents.values()){
  const selected=record.id===state.active;record.element.hidden=state.layout==='tabs'&&!selected;record.element.classList.toggle('selected',selected);record.element.style.zIndex=selected?'2':'1';
  record.controller?.visibilityChanged?.();
  record.element.querySelector('.window-name').textContent=title(record.id);record.element.querySelector('.window-resize').setAttribute('aria-label',state.language==='fr'?'Redimensionner la fenêtre':'Resize window');record.element.querySelector('.window-close').setAttribute('aria-label',text('close')+' · '+title(record.id));
  if(!record.position){record.element.style.setProperty('--window-x',(index%8)*24+'px');record.element.style.setProperty('--window-y',(index%8)*25+'px');}index++;
  const tab=document.createElement('div');tab.className='document-tab';tab.classList.toggle('selected',selected);
  const select=button(title(record.id),()=>selectDocument(record.id),'tab-label');select.setAttribute('role','tab');select.setAttribute('aria-selected',String(selected));select.setAttribute('aria-controls',record.element.id);
  const close=button('×',()=>closeDocument(record.id),'tab-close');close.setAttribute('aria-label',text('close')+' · '+title(record.id));tab.append(select,close);tabs.append(tab);record.tab=tab;
  if(record.openingPreview){if(record.element.hidden&&record.openingPreview.ticket.nativeReady){const ticket=record.openingPreview.ticket;clearOpeningPreview(record);releasePresentedOpening(ticket);}else positionOpeningPreview(record);}
  if(!record.element.hidden)requestAnimationFrame(()=>record.controller?.activate());
 }
 for(const mode of ['tabs','tile','cascade'])$('layout-'+mode).setAttribute('aria-pressed',String(state.layout===mode));
 const toolsVisible=tutorialMobile()?tutorialToolsOpen:state.toolsVisible;$('workspace-app').classList.toggle('tools-hidden',!toolsVisible);$('toggle-tools').setAttribute('aria-pressed',String(toolsVisible));
 for(const item of $('tool-tree').querySelectorAll('[data-tool-id]'))item.classList.toggle('active',item.dataset.toolId===state.active);
 renderStatus();
}
function selectDocument(id){if(state.active!==id)state.documents.get(state.active)?.controller?.stopLoupeSweep?.();state.select(id);renderDocuments();}
function scopedDocument(root,host){return {
 getElementById:id=>root.getElementById(id),querySelectorAll:selector=>root.querySelectorAll(selector),createElement:tag=>document.createElement(tag),
 get documentElement(){return host;},fonts:document.fonts,
 addEventListener:(...args)=>root.addEventListener(...args),removeEventListener:(...args)=>root.removeEventListener(...args),
 get hidden(){return document.hidden;},get visibilityState(){return document.visibilityState;},
 get fullscreenElement(){return document.fullscreenElement;},exitFullscreen:()=>document.exitFullscreen()
};}
function parentBudgetSource(){const parent=sourceEntry,input=parent?.controller?.input?.();return input?.source&&input.file?{...input,getClient:()=>parent.controller.regionDetectionClient(),isCurrent:()=>sourceEntry===parent&&!parent.closed&&parent.controller?.input?.().source===input.source&&parent.controller?.input?.().file===input.file}:null;}
async function parentBudgetSourceReady(record){
 const parent=sourceEntry,epoch=generation,signal=parent?.sourceLifetime?.signal,cancelled=()=>Object.assign(Error('The opening Original source changed.'),{code:'CANCELLED'});if(!parent||signal?.aborted)throw cancelled();let abort;
 try{const aborted=new Promise((_,reject)=>{abort=()=>reject(cancelled());signal?.addEventListener('abort',abort,{once:true});});await Promise.race([parent.inputReady??Promise.resolve(),aborted]);}
 finally{signal?.removeEventListener('abort',abort);}
 if(record.closed||record.generation!==epoch||parent!==sourceEntry||parent.closed||generation!==epoch||signal?.aborted)throw cancelled();const value=parentBudgetSource();if(!value||value.isCurrent()!==true)throw cancelled();return value;
}
function createEntry(id,{pdf=false,tutorial=false}={}){
 const record={id,...(tutorial?{kind:'tutorial'}:{}),loading:true,generation,element:document.createElement('section'),regionElement:document.createElement('div'),originalRegionsElement:document.createElement('div'),originalRegions:null,controller:null,position:false};record.regionElement.hidden=true;record.originalRegionsElement.hidden=true;record.originalRegionsElement.className='original-source-controls-owner';
 record.element.id='document-'+crypto.randomUUID();record.element.className='document-window';
 const header=document.createElement('header'),name=document.createElement('span'),panel=document.createElement('div');name.className='window-name';panel.className='panel-host';panel.toggleAttribute('data-large-text',media.textSize>DEFAULT_INTERFACE_TEXT_SIZE);record.panel=panel;
 header.append(name,button('×',()=>closeDocument(id),'window-close'));const resize=button('◢',()=>{},'window-resize');resize.setAttribute('aria-label',state.language==='fr'?'Redimensionner la fenêtre':'Resize window');record.element.append(header,panel,resize);bindDocumentResize(resize,record.element,{layout:()=>state.layout,desk:()=>$('workspace-desk')});$('workspace-desk').append(record.element);
 record.element.addEventListener('pointerdown',()=>{if(state.active!==id)selectDocument(id);},{capture:true});
 let drag=null;header.addEventListener('pointerdown',e=>{if(e.target.closest('button')||e.button!==0||state.layout!=='cascade')return;const bounds=record.element.getBoundingClientRect();drag={x:e.clientX-bounds.left,y:e.clientY-bounds.top};header.setPointerCapture(e.pointerId);});
 header.addEventListener('pointermove',e=>{if(!drag)return;const bounds=$('workspace-desk').getBoundingClientRect(),x=Math.max(0,Math.min(bounds.width-record.element.offsetWidth,e.clientX-bounds.left-drag.x)),y=Math.max(0,Math.min(bounds.height-26,e.clientY-bounds.top-drag.y));record.element.style.setProperty('--window-x',x+'px');record.element.style.setProperty('--window-y',y+'px');record.position=true;});
 const endDrag=()=>drag=null;header.addEventListener('pointerup',endDrag);header.addEventListener('pointercancel',endDrag);
 if(pdf){
  record.ready=Promise.resolve().then(async()=>{
   if(record.closed)return null;
   const controller=await pdfFactory({document,parent:panel,file:record.file,analysisProgress:value=>{
    if(!tabExport&&state.documents.get(state.active)===record&&!record.closed&&!record.error)$('workspace-progress').value=value;
   },language:state.language,theme,computeProfile,navigationMode,loupe:media.loupe,download,requestExport:(task,size)=>mediaUI.requestExport(task,size),onLoupeChange:value=>setMedia({...media,loupe:value}),onEffectsState:value=>loupeEffectsState(record,value),onPresented:value=>loupePresented(record,value),onInspect:file=>openImage(file,{preservePdfs:true}),changed:scheduleRender});
   record.controller=controller;if(record.closed)return controller;record.loading=false;controller.setTheme?.(theme);controller.setNavigation?.(navigationMode);controller.setLoupe?.(media.loupe);scheduleRender();return controller;
  });return record;
 }
 record.ready=Promise.all([template(),ensureRuntime()]).then(([nodes])=>{
  if(record.closed||record.generation!==generation)return null;
  const root=panel.attachShadow({mode:'open'});
  for(const name of ['app.css','tool-workspace.css','panel.css',...(tutorial?['tutorial-ela.css']:[])]){const link=document.createElement('link');link.rel='stylesheet';link.href=new URL(name,import.meta.url).href;link.onload=()=>{record.controller?.fit();positionOpeningPreview(record);};root.append(link);}
  for(const node of nodes)root.append(document.importNode(node,true));
  if(tutorial)for(const id of ['quality','scale','contrast'])root.getElementById(id).type='range';
  record.controller=panelFactory(scopedDocument(root,panel),{managed:true,prepareResultSpace:reason=>resultResidency.prepare(record,reason),reclaimIdleGraphs:bytes=>resultResidency.reclaim(record,bytes),regionParent:record.regionElement,scopeEditorFactory:placementScopeEditor,download,toolId:id,sourceOnly:id==='original',language:state.language,theme,computeProfile,engineFactory,onSourcePresented:value=>sourcePresented(record,value),onToolPresented:value=>toolPresented(record,value),onSourcePreview:(value,identity)=>setSourcePreview(record,value,identity),sourcePreviewSatisfied:file=>sourcePreviewSatisfied(record,file),onOpeningPhase:(phase,detail)=>traceOpening(record,phase,detail),getAllSliders:()=>allSliders,getExperimentalTools:()=>experimentalTools,requestExport:task=>mediaUI.requestExport(task),requestWholeSourceFallback:options=>scopeFallbackUI.request(options),openLoupeSettings:()=>mediaUI.openLoupe(),onLoupeContextChange:()=>{if(!applyingLoupeStep)stepPlayback.reset();mediaUI.sync();},onLoupeSweepChange:()=>mediaUI.sync(),onLoupeEffectsState:value=>loupeEffectsState(record,value),onLoupePresented:value=>loupePresented(record,value),exportOriginalImage:settings=>sourceEntry?.controller?.exportImage(settings),onLoupeChange:value=>setMedia({...media,loupe:value}),getParentBudgetSource:parentBudgetSource,getParentBudgetSourceReady:()=>parentBudgetSourceReady(record),sourceInput:()=>sourceInput,getOriginalSourceRegions:()=>sourceEntry?.originalRegions?.snapshot()??null,getOriginalSourceRegionOptions:()=>sourceEntry?.originalRegions?.serializeOptions?.()??null,getOriginalRegionsHighlight:()=>sourceEntry?.originalRegions?.highlight??null,onOriginalRegionsKeydown:event=>sourceEntry?.originalRegions?.keydown(event)??false,restoreOriginalSourceRegions:value=>restoreOriginalSourceRegions(value),visible:()=>!record.element.hidden&&!record.closed,isActive:()=>panelIsActive(record),previewPreparationAllowed:()=>panelPreparationAllowed(record),changed:scheduleRender,
   openingManual:()=>{
    if(record.initialPart){record.manualOpening=true;scheduleRender();}
   },
   openingCancelled:()=>{
    if(record.initialPart){record.initialPart=0;record.manualOpening=false;scheduleRender();}
   },
   combinedProgress:()=>!!(record.openingPart||record.initialPart),
   analysisProgress:value=>{
    if(value===1||record.manualOpening){record.initialPart=0;record.manualOpening=false;}
    if(!tabExport&&state.documents.get(state.active)===record&&!record.closed&&!record.error)$('workspace-progress').value=displayedProgress(record,value);
   },...(tutorial?{
   toolId:'ela.classic',tutorial:true,getExperimentalTools:()=>false,sourceInput:undefined,
   getParentBudgetSource:undefined,getParentBudgetSourceReady:undefined,getOriginalSourceRegions:undefined,
   getOriginalSourceRegionOptions:undefined,getOriginalRegionsHighlight:undefined,onOriginalRegionsKeydown:undefined,
   onTutorialFrame:()=>record.course?.frame(),previewPreparationAllowed:()=>false,
  }:{})});
  if(id==='original'){let controls=root.getElementById('tool-controls');if(!controls){controls=document.createElement('section');controls.id='tool-controls';root.getElementById('analysis-controls').after(controls);}controls.classList.add('original-source-controls');controls.append(record.originalRegionsElement);controls.hidden=false;}
  if(savedTools[id])record.controller.applySettings(savedTools[id],{adoptSource:false});
  record.controller.setLanguage?.(state.language);
  record.controller.setNavigation(navigationMode);record.controller.setTheme(theme);record.controller.setHighlight?.(highlight);if(!tutorial)record.controller.setLoupe?.(media.loupe);
  record.unregisterSliders=hoverSliders.registerRoot(root);
  positionOpeningPreview(record);
  return record.controller;
 }).catch(error=>{record.loading=false;record.error=error;
  diagnostic({level:'error',kind:'workspace.panel-initialization',context:{toolId:id},error:{name:error?.name,code:error?.code,message:error?.message??String(error),stack:error?.stack}});
  if(!record.closed){const alert=document.createElement('p');alert.className='panel-initialization-error';alert.setAttribute('role','alert');alert.textContent=error.message||String(error);panel.append(alert);panel.inert=false;notify(alert.textContent);scheduleRender();}
  throw error;
 });
 return record;
}
async function openPDF(input){
 const file=/\.pdf$/i.test(input.name)&&input.type==='application/pdf'?input:new File([input],/\.pdf$/i.test(input.name)?input.name:input.name+'.pdf',{type:'application/pdf'});
 const id='pdf:'+crypto.randomUUID(),record=createEntry(id,{pdf:true});record.kind='pdf';record.title=file.name;record.file=file;state.open(id,record);renderDocuments();
 try{await record.ready;record.loading=false;renderDocuments();return record;}catch(error){record.loading=false;record.error=error;notify(error.message);return record;}
}
async function openElaTutorial(lessonKey){
 if(!tutorialLessons.includes(lessonKey))return;
 closeMenus();
 const tutorialId='tutorial.'+lessonKey;
 if(state.documents.has(tutorialId)){selectDocument(tutorialId);return;}
 tutorialToolsOpen=false;
 const record=createEntry(tutorialId,{tutorial:true});
 record.lessonKey=lessonKey;state.open(tutorialId,record);renderDocuments();
 try{
  const controller=await record.ready;
  if(!controller||record.closed)return;
  const {mountElaCourse}=await import('./tutorial-ela.js?v=0.38.0');
  if(record.closed)return;
  record.loading=false;
  const close=()=>void closeDocument(tutorialId,{force:true});
  record.course=mountElaCourse({document,root:record.panel.shadowRoot,controller,lessonKey,language:()=>state.language,
   onClose:close,onComplete:()=>{
    completedTutorials.add(lessonKey);
    const previous=preferenceAccess.read(tutorialProgressKey).value;
    preferenceAccess.write(tutorialProgressKey,{...previous,[lessonKey]:true});
    renderTutorialMenu();close();
   }});
  renderDocuments();
 }catch(error){if(!record.closed){record.loading=false;record.error=error;renderDocuments();}}
}
async function openTool(id,initialSource=null){
 id=currentToolId(id);
 diagnostic({level:'info',kind:'tool.open',operation:id});
 if(!known.has(id))return;
 if(!isToolLoaded(id)){notify(unavailableToolMessage(id));return;}
 if(!experimentalTools&&isExperimentalTool(id)){notify(text('experimentalDisabled'));return;}
 if(!detectorAvailable(id)){notify(state.language==='fr'?'Cette fonction a été désinstallée. Réinstallez-la dans les réglages locaux.':'This feature was uninstalled. Reinstall it in local settings.');return;}
 if(id==='original'&&sourceEntry){if(state.documents.has(id)){selectDocument(id);return;}sourceEntry.closed=false;state.open(id,sourceEntry);$('workspace-desk').append(sourceEntry.element);attachOpeningPreview(sourceEntry);selectDocument(id);return;}
 const reader=state.documents.get(state.active);if(reader?.kind==='pdf'){const epoch=generation,file=await reader.controller?.selectedFile();if(reader.closed||state.documents.get(reader.id)!==reader||state.active!==reader.id||generation!==epoch)return;if(!file){notify(state.language==='fr'?'Attendez la première page.':'Wait for the first page.');return;}const opening=await openImage(file,{preservePdfs:true,confirmReplace:false});
  if(opening?.refused)return opening;
  if(reader.closed||state.documents.get(reader.id)!==reader||currentFile!==file||sourceInput?.file!==file||!sourceInput.source)return;
 }
 if(!isToolLoaded(id))return;
 if(state.documents.has(id)){selectDocument(id);return;}
 if(retiringEntries.size||retiringOpenings.size){
  const before=generation;
  if(!(await retryRetirement())||generation!==before)return;
  if(state.documents.has(id)){selectDocument(id);return;}
 }
 if(!currentFile){pickImage(id);return;}
 if(id==='inspection.magnifier'&&!media.loupe.enabled)setMedia({...media,loupe:{...media.loupe,enabled:true}});
 const sourceRecord=sourceEntry,inputReady=sourceRecord?.inputReady,record=createEntry(id);
 if(initialSource&&initialSource===sourceRecord){
  record.initialPart=initialSource.openingPart;
  initialSource.openingPart=0;
 }
 record.openingTrace=sourceRecord?.openingTrace;traceOpening(record,'tool-selected');void record.ready.then(controller=>controller?.prepareOpeningTool?.()).catch(error=>{if(!record.closed)diagnostic({level:'warning',kind:'opening.tool-preparation',operation:id,error:{code:error.code,message:error.message}});});state.open(id,record);attachOpeningPreview(record);renderDocuments();
 try{const [controller,input]=await Promise.all([record.ready,inputReady]);if(!controller||!input||record.closed||record.generation!==generation||sourceRecord!==sourceEntry)return;traceOpening(record,'tool-adopt-start');controller.adopt({...input,sourceRegions:sourceRecord.originalRegions?.serialize()??null});traceOpening(record,'tool-adopt-end');record.loading=false;renderDocuments();}
 catch(error){if(record.closed||record.generation!==generation)return;record.loading=false;clearOpeningPreview(record);notify(error.message);}
}
function remember(record){if(known.has(record.id)&&record.controller?.settings){const value=record.controller.settings();savedTools[record.id]=value;if(JSON.stringify(value)!==toolSignatures.get(record.id))dirtyTools.add(record.id);}}
function retirementOwner(record){let owner=retiringEntries.get(record);if(!owner){owner={originalDone:false,panelDone:false,pending:null};retiringEntries.set(record,owner);notifyPanelAttention();}return owner;}
function disposeEntry(record){
 record.course?.dispose();record.course=null;
 clearOpeningPreview(record);
 const owner=retirementOwner(record);if(owner.pending)return owner.pending;
 const task=Promise.resolve().then(()=>owner.retry?owner.retry.dispose():retireCompositeOwners([
  async()=>{if(!owner.originalDone){if(await record.originalRegions?.dispose()===false)
    throw Object.assign(Error('Region retirement refused'),{code:'REGION_RETIREMENT_NACK'});
   owner.originalDone=true;}},
  async()=>{if(!owner.panelDone){record.unregisterSliders?.();record.unregisterSliders=null;let controller;try{controller=await record.ready;}catch(error){controller=record.controller;
    // No owner was acquired if template/runtime initialization itself failed.
    const cleanup=error?.cleanupOwner;
    if(!owner.initializerDone&&cleanup&&cleanup!==controller){
     if(await cleanup.dispose()===false)throw Object.assign(Error('Initialization cleanup refused'),{code:'INITIALIZER_RETIREMENT_NACK'});
     owner.initializerDone=true;
    }}if(await controller?.dispose()===false)
    throw Object.assign(Error('Panel retirement refused'),{code:'PANEL_RETIREMENT_NACK'});
   owner.panelDone=true;}}
 ])).then(()=>{retiringEntries.delete(record);scheduleRender();},error=>{
  if(error?.cleanupOwner)owner.retry=error.cleanupOwner;
  throw error;
 });owner.pending=task;void task.finally(()=>{if(owner.pending===task)owner.pending=null;}).catch(()=>{});return task;
}
async function retireEntries(records){
 const all=[...new Set([...retiringEntries.keys(),...records])],originals=all.filter(record=>record.id==='original'&&record.kind!=='pdf');
 if(!originals.length)return Promise.allSettled(all.map(disposeEntry));
 // Image panels may still own credits borrowed from Original. Keep their
 // retirement parallel, but never dispose the parent before its children ACK.
 // Register deferred parents now so a failed child cannot orphan their retry.
 for(const record of originals)retirementOwner(record);
 const outcomes=new Map(),children=all.filter(record=>!originals.includes(record));
 const flights=children.map(record=>Promise.allSettled([disposeEntry(record)]).then(([answer])=>{outcomes.set(record,answer);return answer;}));
 const dependencies=await Promise.all(children.map((record,index)=>record.kind==='pdf'?null:flights[index]));
 const failure=dependencies.find(answer=>answer?.status==='rejected');
 if(failure){for(const record of originals)outcomes.set(record,{status:'rejected',reason:Object.assign(new Error('Original retirement waits for its child owners.'),{code:'BUSY',cause:failure.reason})});}
 else{const answers=await Promise.allSettled(originals.map(disposeEntry));originals.forEach((record,index)=>outcomes.set(record,answers[index]));}
 await Promise.all(flights);return all.map(record=>outcomes.get(record));
}
// Removing a panel is synchronous. Its worker, originals and loans retire
// asynchronously. The outcome refers to the owners, never the OS footprint.
function retirementFailure(){
 return Object.assign(Error(state.language==='fr'?
  'Des ressources restent occupées. Réessayez pour les libérer.':
  'Some resources are still in use. Retry to release them.'),{code:'PANEL_RETIREMENT_PENDING'});
}
function releaseOpeningPreview(ticket){
 const task=Promise.resolve().then(async()=>{
  let failure;
  try{ticket.workerLease?.close();}catch(error){failure=error;}
  if(!ticket.previewRetired){
   if(await ticket.preview.dispose()===false)
    throw Object.assign(Error('Preview retirement refused'),{code:'PREVIEW_RETIREMENT_NACK'});
   ticket.previewRetired=true;
  }
  if(failure)throw failure;
 });
 ticket.retirement=task;
 retiringOpenings.add(task);
 void task.then(()=>{
  retiringOpenings.delete(task);scheduleRender();
 },error=>{
  task.retry=()=>{
   if(retiringOpenings.delete(task))return releaseOpeningPreview(ticket);
   return ticket.retirement;
  };
  diagnostic({level:'error',kind:'opening-preview.retirement',error:{code:error?.code,message:error?.message}});
 });
 return task;
}
async function finishRetirement(records){
 // This includes retries from the next tool or the batch dialog. The preview
 // may still borrow pixels from the original. Join its flight before either
 // caller takes a snapshot of the remaining owners.
 for(const record of records)retirementOwner(record);
 const previews=retiringOpenings.size?
  await Promise.allSettled([...retiringOpenings].map(task=>task.retry?.()??task)):[];
 const blocked=previews.filter(entry=>entry.status==='rejected');
 const outcomes=blocked.length?[]:await retireEntries([]);
 const failed=blocked.length?blocked:outcomes.filter(entry=>entry.status==='rejected');
 const receipt={attempted:outcomes.length+blocked.length,refused:failed.length,pending:retiringEntries.size+blocked.length};
 if(failed.length){
  const code=failed[0].reason?.code;
  receipt.code=typeof code==='string'&&/^[A-Z0-9_]{1,80}$/.test(code)?code:'PANEL_RETIREMENT_FAILED';
  diagnostic({level:'error',kind:'tool.retirement',...receipt});
  notify(retirementFailure().message);
 }
 return receipt;
}
async function retryRetirement(){
 // No new worker when a failed retirement still owns resources.
 // A concurrent close already in progress is joined, never restarted.
 const receipt=await finishRetirement([]);
 return !receipt.refused&&!receipt.pending;
}

async function closeDocument(id,{force=false}={}){
 diagnostic({level:'info',kind:'tool.close',operation:id});
 const record=state.documents.get(id);if(!record)return;
 if(!force&&tabExport){const refusal=tabExport.refuse([record]);if(refusal)return refusal;}
 if(!force&&record.controller?.busy&&!confirm(text('busyClose')))return;
 remember(record);saveTools();state.close(id);record.element.remove();
 if(record===sourceEntry&&[...state.documents.values()].some(value=>value.kind!=='pdf'&&value.kind!=='tutorial')){const ticket=record.openingPreview?.ticket;clearOpeningPreview(record);releasePresentedOpening(ticket);record.element.hidden=true;renderDocuments();return;}
 record.closed=true;const closing=[record];if(record===sourceEntry){record.sourceLifetime?.abort();retireOpening(sourceOpening);sourceEntry=null;sourceInput=null;currentFile=null;}
 if(![...state.documents.values()].some(value=>value.kind!=='pdf'&&value.kind!=='tutorial')){sourceEntry?.sourceLifetime?.abort();retireOpening(sourceOpening);if(sourceEntry&&sourceEntry!==record){sourceEntry.closed=true;sourceEntry.element.remove();closing.push(sourceEntry);}sourceEntry=null;sourceInput=null;currentFile=null;$('image-file').value='';}
 // Remove the view immediately; a queued worker cleanup may wait for another job.
 renderDocuments();return finishRetirement(closing);
}
function refuseArchiveClose(preservePdfs){
 return tabExport?.refuse(entries().filter(record=>!preservePdfs||record.kind!=='pdf'));
}
async function closeAll({preservePdfs=false,preserveOriginal=false,keepPicker}={}){
 if(pickerOpening!==keepPicker)retirePicker();
 const refusal=refuseArchiveClose(preservePdfs);if(refusal)return refusal;
 sourceEntry?.sourceLifetime?.abort();retireOpening(sourceOpening);
 generation++;const original=preserveOriginal&&sourceEntry&&!sourceEntry.closed?sourceEntry:null,kept=entries().filter(record=>(preservePdfs&&record.kind==='pdf')||record===original),previous=entries().filter(record=>!kept.includes(record));state.clear();for(const record of kept){record.generation=generation;state.open(record.id,record);}sourceEntry=original;sourceInput=null;currentFile=null;pendingSession=null;sessionIntent=null;$('image-file').value='';
 for(const record of previous){remember(record);record.closed=true;record.element.remove();}
 saveTools();
 renderDocuments();return finishRetirement(previous);
}
async function closeAnalyses({preservePdfs=true}={}){
 const refusal=refuseArchiveClose(preservePdfs);if(refusal)return refusal;
 const original=sourceEntry;if(!original)return closeAll({preservePdfs});
 const closing=entries().filter(record=>record!==original&&(!preservePdfs||record.kind!=='pdf'));
 for(const record of closing){remember(record);record.closed=true;state.close(record.id);record.element.remove();}
 // The source may have been hidden by its own close button while analyses kept
 // it alive. Put that same owner back; never decode or load the image again.
 state.open('original',original);if(!original.element.isConnected)$('workspace-desk').append(original.element);
 original.element.hidden=false;saveTools();renderDocuments();
 return finishRetirement(closing);
}
async function openImage(file,{preservePdfs=true,confirmReplace=true,requestedTool=null,picker}={}){
 if(!file)return;const openingStartedAt=performance.now();const epoch=generation,kind=await detectWorkspaceFileKind(file);if(epoch!==generation)return;if(kind==='pdf')return openPDF(file);const refusal=refuseArchiveClose(preservePdfs);if(refusal)return refusal;if(confirmReplace&&currentFile&&!confirm(text('replace')))return;
 const keepPicker=picker&&pickerCurrent(picker)&&canPrimeOriginal()&&picker.workerLease?picker:null;
 const session=pendingSession,closing=closeAll({preservePdfs,preserveOriginal:true,keepPicker}),replacementGeneration=generation;pendingSession??=session;currentFile=file;
 const record=sourceEntry??createEntry('original');record.sourceLifetime=new AbortController();record.openingTrace={generation:replacementGeneration,startedAt:openingStartedAt,events:[]};traceOpening(record,'file-entry');record.loading=true;record.panel.inert=true;for(const child of record.originalRegionsElement.children)child.hidden=true;sourceEntry=record;state.open('original',record);
 record.openingMeter?.stop();
 const selected=requestedTool&&currentToolId(requestedTool);
 record.openingPart=selected&&!pendingSession&&selected!=='original'&&known.has(selected)&&isToolLoaded(selected)
   ?openingShare(file,!record.controller,selected):0;
 const currentFileEntry=()=>!record.closed&&replacementGeneration===generation&&currentFile===file;
 const activeFileEntry=()=>state.documents.get(state.active)===record&&!tabExport;
 const meter=createOpeningProgress(file,{
  cold:!record.controller,valid:currentFileEntry,visible:activeFileEntry,
  publish:value=>{if(activeFileEntry()&&currentFileEntry())$('workspace-progress').value=displayedProgress(record,value);},
  release:()=>{if(record.openingMeter===meter)record.openingMeter=null;}
 });
 record.openingMeter=meter;
 const opening={generation:replacementGeneration,file,records:new Set(),nativeReady:false,closed:false,preview:null,sourcePreview:null};
 if(keepPicker&&pickerOpening===keepPicker){
  opening.workerLease=keepPicker.workerLease;pickerOpening=null;
 }
 sourceOpening=opening;const openingCurrent=()=>sourceOpening===opening&&!opening.closed&&generation===replacementGeneration&&currentFile===file;opening.sourcePreview=createOpeningSourcePreview({file,isCurrent:openingCurrent});opening.preview=openingPreviewFactory({file,document,isCurrent:openingCurrent,decodePreview:opening.sourcePreview.decodePreview});attachOpeningPreview(record,opening);renderDocuments();
 record.inputReady=Promise.resolve(closing).then(async receipt=>{
  if(receipt?.refused||receipt?.pending)throw retirementFailure();
  if(record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration)return null;
  if(!engineCreated)void prepareOriginalWorker(record,opening).catch(()=>{});
  const controller=await record.ready;
  if(!controller||record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration)return null;traceOpening(record,'panel-runtime-ready');if(await record.originalRegions?.dispose()===false)throw retirementFailure();if(record.closed||generation!==replacementGeneration)return null;record.originalRegions=null;await controller.load(file,meter);traceOpening(record,'controller-load-settled');
  if(record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration)return null;
  opening.draftControls?.remove();opening.draftControls=null;const originalRegions=originalRegionsFactory({scopeEditorFactory:placementScopeEditor,document,parent:record.originalRegionsElement,presentation:'toolbar',source:()=>{const input=record.controller?.input();return input?.file&&input.source?{blob:input.file,name:input.file.name,id:input.imageId,width:input.source.width,height:input.source.height,sourceSha256:input.hash}:null;},language:()=>state.language,computeProfile:()=>computeProfile,navigationMode:()=>navigationMode,getClient:()=>record.controller.regionDetectionClient(),onHighlight:()=>record.controller?.refreshOriginalRegions?.(),onError:error=>{if(!record.closed&&record.generation===replacementGeneration&&generation===replacementGeneration)notify(error.message);},onOpenBatch:snapshot=>openOriginalInBatch(record,snapshot),onChange:snapshot=>{if(record.closed||record!==sourceEntry||record.loading||record.generation!==replacementGeneration||generation!==replacementGeneration)return;sourceInput={...sourceInput,sourceRegions:snapshot};record.controller?.refreshOriginalRegions?.();for(const entry of entries())if(entry!==record&&entry.kind!=='pdf')entry.controller?.markSourceRegionsStale?.(snapshot);scheduleRender();}});record.originalRegions=originalRegions;
  await originalRegions.ready;traceOpening(record,'canonical-region-state-ready');opening.canonicalRegions=originalRegions;await syncOpeningDraft(record,opening);if(record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration){await originalRegions.dispose();return null;}sourceInput={...controller.input(),sourceRegions:originalRegions.serialize()};record.loading=false;record.panel.inert=false;record.controller?.refreshOriginalRegions?.();opening.nativeReady=true;traceOpening(record,'original-input-ready');meter.loaded();void finishOpeningDraft(record,opening).catch(error=>{if(currentOpening(record,opening))notify(error.message);});renderDocuments();releasePresentedOpening(opening);return sourceInput;
 });
 try{const input=await record.inputReady;if(!input||record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration)return;if(pendingSession)await applySession(pendingSession);
  else if(requestedTool&&input.source&&state.active===record.id&&sourceEntry===record){
   await openTool(requestedTool,record).catch(error=>{
    if(generation===replacementGeneration)notify(error.message);
   });
  }
 }
 catch(error){meter.stop();if(record.closed||record.generation!==replacementGeneration||generation!==replacementGeneration)return;record.loading=false;record.panel.inert=false;record.sourceLifetime?.abort();retireOpening(opening);notify(error.message);}
 finally{
  if(currentFileEntry()&&record.openingPart){
   record.openingPart=0;
   scheduleRender();
  }
 }
}
function warmImagePanel(){void Promise.all([template(),ensureRuntime()]).catch(()=>{});}
// Called only after the window is bound to the active delivery and visible.
// Import UI code, with no worker, image bytes, pixel store or model attached.
function prepareImagePanel(){
 if(runtimeReady||panelFactory||!canPrimeOriginal())return;
 // If this empty workspace already needed six 60 Hz frames of synchronous
 // work, keep the full panel graph off the way to the first gesture. The
 // verified decoder hint is independent. A real request never waits here.
 if(!slowMount){warmImagePanel();return;}
 openingSelector??=import('./unified-engine/src/engine-worker-entry.js').catch(()=>null);
 void template().catch(()=>{});
 void import('./unified-engine/src/worker-client.js').catch(()=>{});
}
let toolForImagePicker=null;
function pickImage(tool=null){
 retirePicker();toolForImagePicker=tool;closeMenus();warmImagePanel();
 const input=$('image-file');
 // Selection is user initiated. Resolve code only, with no image, options,
 // engine instance or budget until the normal client claims this peer.
 if(openingSelector&&canPrimeOriginal()&&!sourceEntry&&!currentFile&&
    !retiringEntries.size&&!retiringOpenings.size&&globalThis.navigator?.userActivation?.isActive!==false&&'oncancel' in input){
  const picker=pickerOpening={generation,previewRetired:true};
  void prepareOriginalWorker(null,picker).catch(()=>retirePicker(picker));
 }
 try{input.value='';input.click();}catch(error){retirePicker();toolForImagePicker=null;throw error;}
}
async function ensureBatch(){
 if((retiringEntries.size||retiringOpenings.size)&&!(await retryRetirement()))throw retirementFailure();
 if(!batchUI){batchOpening??=ensureRuntime().then(()=>batchFactory({scopeEditorFactory:placementScopeEditor,document,download,language:()=>state.language,computeProfile:()=>computeProfile,getNavigationMode:()=>navigationMode,experimentalTools:()=>experimentalTools,toolEnabled:isToolLoaded,onInspect:openImage,onChange:scheduleRender})).then(ui=>batchUI=ui).finally(()=>{batchOpening=null;scheduleRender();});scheduleRender();await batchOpening;}return batchUI;}
async function openOriginalInBatch(record,snapshot){await record.originalRegions.ready;if(record.closed||record!==sourceEntry)throw Error('The original source is no longer open.');const input=record.controller.input(),verified=await validateOriginalSourceRegions(snapshot,{sourceSha256:input.hash,width:input.source.width,height:input.source.height}),batch=await ensureBatch();if(typeof batch.importSource!=='function')throw Object.assign(Error(state.language==='fr'?'Le transfert des zones vers le lot n’est pas encore disponible.':'Source-region batch transfer is not available yet.'),{code:'BATCH_SOURCE_REGIONS_NOT_READY'});await batch.importSource({file:input.file,sourceRegions:verified});batch.open();}
if($('batch-open'))$('batch-open').onclick=async()=>{closeMenus();try{(await ensureBatch()).open();}catch(error){notify(error.message);}};

for(const id of ['open-image','open-file-menu','welcome-open'])$(id).onclick=()=>pickImage();
$('image-file').addEventListener('cancel',()=>{toolForImagePicker=null;retirePicker();});
$('image-file').onchange=e=>{
 const requestedTool=toolForImagePicker,picker=pickerOpening;toolForImagePicker=null;
 void openImage(e.target.files[0],{requestedTool,picker}).finally(()=>{if(picker)retirePicker(picker);});
};
tutorialNarrow.addEventListener('change',()=>{if(tutorialActive())renderDocuments();});
$('toggle-tools').onclick=()=>{if(tutorialMobile()){tutorialToolsOpen=!tutorialToolsOpen;renderDocuments();return;}state.toggleTools();renderDocuments();savePreferences();};
for(const mode of ['tabs','tile','cascade'])$('layout-'+mode).onclick=()=>{state.setLayout(mode);renderDocuments();savePreferences();};
$('language-toggle').onclick=()=>{state.setLanguage(state.language==='fr'?'en':'fr');translate();};
$('theme-toggle').onclick=()=>{theme=theme==='light'?'dark':'light';document.documentElement.dataset.theme=theme;for(const record of entries())record.controller?.setTheme(theme);savePreferences();};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch(e){notify(e.message);}};
const closeButton=$('close-all'),closeDialog=$('close-dialog');
const closeWindow=document.defaultView??globalThis,closeViewport=closeWindow.visualViewport;
let closeMode,closePositionObserver;
function positionCloseDialog(){
 if(closeDialog.open)positionViewportPopup(closeButton,closeDialog,{align:'end',flip:true});
}
function followCloseButton(follow){
 const listen=follow?'addEventListener':'removeEventListener';
 closeWindow[listen]('resize',positionCloseDialog);
 document[listen]('scroll',positionCloseDialog,true);
 closeViewport?.[listen]('resize',positionCloseDialog);
 closeViewport?.[listen]('scroll',positionCloseDialog);
 closePositionObserver?.disconnect();closePositionObserver=null;
 if(!follow)return;
 positionCloseDialog();
 if(closeWindow.ResizeObserver){
  closePositionObserver=new closeWindow.ResizeObserver(positionCloseDialog);
  closePositionObserver.observe(closeDialog);
  closePositionObserver.observe(closeButton);
  closePositionObserver.observe(closeButton.closest('.app-toolbar')??closeButton);
 }
}
closeDialog.addEventListener('close',()=>{if(!closeDialog.open)followCloseButton(false);});
function workspaceCloseMode(){
 if(!state.documents.size)return null;
 if(!sourceEntry)return 'all';
 return [...state.documents.values()].some(record=>record!==sourceEntry)?'others':'original';
}
function describeWorkspaceClose(mode){
 closeMode=mode;
 const fr=state.language==='fr';
 const labels={
  others:fr?['Fermer les autres onglets en gardant l’image originale ouverte ?','Fermer les autres onglets']:['Close the other tabs and keep the original image open?','Close other tabs'],
  original:fr?['Fermer l’image originale ?','Fermer l’image']:['Close the original image?','Close image'],
  all:fr?['Fermer tous les onglets ouverts ?','Tout fermer']:['Close all open tabs?','Close all'],
 };
 const [description,action]=labels[mode];
 const busy=entries().some(record=>(mode!=='others'||record!==sourceEntry)&&(record.loading||record.controller?.busy||record.controller?.importing));
 const hint=closeDialog.querySelector('[data-label="closeHint"]');
 if(hint)hint.textContent=description+(busy?(fr?' Les opérations en cours dans les onglets fermés seront interrompues.':' Work in progress in the closing tabs will be interrupted.'):'');
 $('confirm-close').textContent=action;
}
closeButton.onclick=()=>{
 const mode=workspaceCloseMode();
 if(!mode||closeDialog.open)return;
 describeWorkspaceClose(mode);
 closeDialog.showModal();
 followCloseButton(true);
};
$('cancel-close').onclick=()=>closeDialog.close();
$('confirm-close').onclick=()=>{
 const mode=workspaceCloseMode();
 if(mode&&mode!==closeMode){describeWorkspaceClose(mode);return;}
 closeDialog.close();
 if(!mode||refuseArchiveClose(false))return;
 if(mode==='others'){
  pendingSession=null;
  sessionIntent=null;
 }
 void (mode==='others'?closeAnalyses({preservePdfs:false}):closeAll()).catch(error=>notify(error.message));
};
const active=()=>state.documents.get(state.active)?.controller;
$('fit').onclick=()=>{active()?.fit();scheduleRender();};$('zoom-in').onclick=()=>{active()?.zoomBy(1.25);scheduleRender();};$('zoom-out').onclick=()=>{active()?.zoomBy(.8);scheduleRender();};
$('quick-export-image').onclick=()=>{closeMenus();void active()?.exportImage({...media.quickExport});};
$('export-image').onclick=()=>{closeMenus();void active()?.exportImage();};$('export-report').onclick=()=>{closeMenus();return reportTarget()?.exportReport();};$('save-session').onclick=()=>{closeMenus();active()?.saveSession?.();};
$('background-status').onclick=()=>{const next=[...state.documents.values()].find(e=>e.id!==state.active&&e.controller?.busy);if(next)selectDocument(next.id);};
$('compute-profile').onchange=()=>{computeProfile=$('compute-profile').value;for(const record of entries())record.controller?.setComputeProfile(computeProfile);savePreferences();};
$('navigation-mode').onchange=()=>{navigationMode=$('navigation-mode').value;for(const record of entries())record.controller?.setNavigation(navigationMode);savePreferences();};
$('all-sliders').onchange=()=>{allSliders=$('all-sliders').checked;hoverSliders.setEnabled(allSliders);savePreferences();};
$('highlight-tools').onchange=()=>{highlight=$('highlight-tools').checked;$('workspace-app').classList.toggle('highlight-new-features',highlight);for(const entry of entries())entry.controller?.setHighlight?.(highlight);savePreferences();};
$('experimental-tools').onchange=()=>{experimentalTools=$('experimental-tools').checked;syncExperimentalTools();renderCatalog();savePreferences();};
$('export-settings').onclick=()=>{saveTools();download({schema:'sherloq.workspace/1',preferences:preferences(),tools:savedTools,adaptiveRuntime:getAdaptivePreferenceStore().exportSettings()},settingsFilename());closeMenus();};
$('import-settings').onclick=()=>{closeMenus();$('settings-file').value='';$('settings-file').click();};
$('settings-file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{
  if(entries().some(e=>e.controller?.busy))throw Error(text('busySettings'));if(file.size>2*1024**2)throw Error(text('invalid'));
  const value=JSON.parse(await file.text());let nextTools,nextPreferences,recovery;
  if(value.schema==='sherloq.settings/1'){recovery=recoverSettings(value);nextTools={...savedTools,[state.active||'ela.classic']:recovery.value};nextPreferences={...preferences(),...recovery.value.preferences};}
  else{recovery=recoverWorkspaceSettings(value,{fallback:{schema:'sherloq.workspace/1',preferences:preferences(),tools:savedTools}});nextTools=recovery.value.tools;nextPreferences=recovery.value.preferences;}
  const candidate=createWorkspaceState();candidate.restore(nextPreferences,[...known]);const nextMedia=validateMediaPreferences(nextPreferences);
  saveTools();const rescue=await capturePreferenceBackup();rescue.importedSource=value;rescue.importedReport=recovery.issues;downloadPreferenceBackup(document,rescue);
  unknownFavorites=(nextPreferences.favorites||[]).map(currentToolId).filter(id=>!known.has(id));
  organization=toolOrganization(nextPreferences.organization);scopeFallbacks=validateWholeSourceFallbacks(nextPreferences.scopeFallbacks);media=nextMedia;savedTools=nextTools;for(const id of Object.keys(nextTools))dirtyTools.add(id);state.restore(candidate.preferences(),[...known]);theme=['light','dark'].includes(nextPreferences.theme)?nextPreferences.theme:theme;computeProfile=['maximum','aggressive'].includes(nextPreferences.computeProfile)?nextPreferences.computeProfile:computeProfile;navigationMode=['auto','mouse','trackpad'].includes(nextPreferences.navigationMode)?nextPreferences.navigationMode:navigationMode;highlight=nextPreferences.highlight===true;allSliders=nextPreferences.allSliders!==false;experimentalTools=nextPreferences.experimentalTools===true;deprecatedTools=deprecatedToolPreferences(nextPreferences.deprecatedTools);deprecatedToolsOffline=deprecatedToolPreferences(nextPreferences.deprecatedToolsOffline,null);
  importAdaptiveSettings(recovery.value);
  for(const record of entries())if(savedTools[record.id])record.controller?.applySettings?.(savedTools[record.id]);
  restoreDependencyPreferences(nextPreferences.dependencies);applyPreferences();translate();saveTools();notify(text('loadedSettings')+(recovery.issues.length?' · '+recovery.issues.length+(state.language==='fr'?' entrée(s) conservée(s) dans la sauvegarde de secours.':' entry/entries retained in the recovery backup.'):''));
 }catch(error){notify(error.message);}
};
function sessionSourceCurrent(record,ticket,intent){if(!record||record!==sourceEntry||record.closed||ticket!==generation||intent!==undefined&&intent!==sessionIntent)throw Object.assign(Error('Session source is no longer current.'),{code:'CANCELLED'});}
async function restoreOriginalSourceRegions(value,{record=sourceEntry,ticket=generation,intent}={}){if(!value)return;const owner=record?.originalRegions;if(!owner)throw Error(text('sessionImage'));sessionSourceCurrent(record,ticket,intent);await owner.ready;sessionSourceCurrent(record,ticket,intent);const input=record.controller.input(),verified=await validateOriginalSourceRegions(value,{sourceSha256:input.hash,width:input.source.width,height:input.source.height});sessionSourceCurrent(record,ticket,intent);await owner.restore(verified);sessionSourceCurrent(record,ticket,intent);}
async function applySession(value){
 if(value.operation===AI_DETECTOR_OPERATION){const prior=value.individual?.[AI_DETECTOR_OPERATION]??value.params,alias=detectorAliasForMethod(prior?.method);if(alias)value={...value,operation:alias,individual:{...value.individual,[alias]:detectorTask(alias,prior).params}};}
 const originalOptions=validateOriginalSourceRegionOptions(value.originalSourceRegionOptions);
 const id=currentToolId(value.operation==='ela.energy'?'ela.classic':value.operation);if(!known.has(id))throw Error(text('invalid'));
 if(!isToolLoaded(id))throw Error(unavailableToolMessage(id));
 if(!experimentalTools&&isExperimentalTool(id))throw Error(text('experimentalDisabled'));
 if(!sourceInput){pendingSession=value;sessionIntent=value;notify(text('sessionImage'));pickImage();return;}
 const originalRecord=sourceEntry,ticket=generation;sessionSourceCurrent(originalRecord,ticket);
 if(value.sha256&&value.sha256!==sourceInput.hash)throw Error(text('missingImage'));
 if(tabExport){
  const affected=value.originalSourceRegions||originalOptions||state.documents.get(state.active)?.kind==='pdf'
   ?entries():[state.documents.get(id)].filter(Boolean);
  const refusal=tabExport.refuse(affected);if(refusal)return refusal;
 }
 sessionIntent=value;pendingSession=null;
 if(value.originalSourceRegions)await restoreOriginalSourceRegions(value.originalSourceRegions,{record:originalRecord,ticket,intent:value});
 sessionSourceCurrent(originalRecord,ticket,value);if(originalOptions)originalRecord.originalRegions.restoreOptions(originalOptions);
 const launch=await openTool(id);if(launch?.refused)return launch;
 sessionSourceCurrent(originalRecord,ticket,value);const record=state.documents.get(id);if(!record)return;const controller=await record.ready;sessionSourceCurrent(originalRecord,ticket,value);
 if(record.closed)return;if(id==='original'){if(pendingSession===value)pendingSession=null;renderDocuments();return;}await controller.restoreSession(new Blob([JSON.stringify(value)],{type:'application/json'}));sessionSourceCurrent(originalRecord,ticket,value);if(record.closed||state.documents.get(id)!==record)return;controller.adopt({...sourceInput,sourceRegions:value.sourceRegions??originalRecord.originalRegions?.serialize()??null});record.loading=false;if(pendingSession===value)pendingSession=null;renderDocuments();
}
$('restore-session').onclick=()=>{closeMenus();$('session-file').value='';$('session-file').click();};$('session-file').onchange=async e=>{try{const file=e.target.files[0];if(!file)return;if(file.size>1024**2)throw Error(text('invalid'));const value=JSON.parse(await file.text());if(value.schema!=='sherloq.session/1')throw Error(text('invalid'));await applySession(value);}catch(e){notify(e.message);}};
const isFileDrag=isWorkspaceFileDrag;
const batchOwnsDrop=e=>isBatchDrop(e)||batchUI?.dialog?.open;
document.addEventListener('dragover',e=>{if(!isFileDrag(e))return;if(batchOwnsDrop(e)){e.preventDefault();return;}e.preventDefault();$('workspace-desk').classList.add('file-drag');});
document.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('workspace-desk').classList.remove('file-drag');});
document.addEventListener('drop',e=>{if(!isFileDrag(e))return;$('workspace-desk').classList.remove('file-drag');if(e.defaultPrevented)return;if(batchOwnsDrop(e)){e.preventDefault();if(batchUI?.dialog?.open)void batchUI.importFiles([...e.dataTransfer.files]);return;}e.preventDefault();void openImage(e.dataTransfer.files[0]);});

function syncComparison(){
 const record=state.documents.get(state.active);
 const owner=comparisonKeys.has('o')?(record?.course??record?.controller):record?.controller;
 const next=comparisonKeys.size?owner:null;
 if(next===comparisonController)return;
 comparisonController?.setCompareOriginal?.(false);comparisonController=next;
 comparisonController?.setCompareOriginal?.(true);
}
function clearComparison(){comparisonKeys.clear();syncComparison();}
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||document.querySelector('dialog[open]:not(#loupe-dialog)'))return;
 if(tutorialMenu.open){
  if(e.key==='Escape'){
   e.preventDefault();
   const group=e.target.closest?.('.tutorial-menu-group[open]');
   if(group&&tutorialMenu.contains(group)){group.open=false;group.querySelector('summary').focus();}
   else{tutorialMenu.open=false;tutorialLaunch.focus();}
   return;
  }
  if(e.key==='ArrowLeft'||e.key==='ArrowRight')return;
 }
 if(state.documents.get(state.active)?.course?.keydown(e))return;
 if(state.active==='original'&&sourceEntry?.originalRegions?.keydown(e))return;
 if(loupeSweepKey(e)){e.preventDefault();const c=state.documents.get(state.active)?.controller,chosen=mediaUI.activeEffect();c?.toggleLoupeSweep?.((c?.loupeEffectsContext?.()??media.loupe.effects)[chosen]?.enabled?chosen:undefined);return;}
 if(loupeSettingsKey(e)){e.preventDefault();mediaUI.toggleLoupe();return;}
 if(e.key==='Escape'&&mediaUI.loupeOpen()){e.preventDefault();mediaUI.closeLoupe();return;}
 if(loupeKey(e)){e.preventDefault();setMedia({...media,loupe:{...media.loupe,enabled:!media.loupe.enabled}});return;}
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();pickImage();return;}
 if(!e.ctrlKey&&!e.metaKey&&!e.isComposing&&!typingEvent(e)&&(e.key==='Alt'||e.key.toLowerCase()==='o')){e.preventDefault();comparisonKeys.add(e.key==='Alt'?'Alt':'o');syncComparison();return;}
 if(!typingEvent(e))state.documents.get(state.active)?.controller?.loupeKeydown?.(e);
});
document.addEventListener('keyup',e=>{if(e.key==='Alt'||e.key.toLowerCase()==='o'){comparisonKeys.delete(e.key==='Alt'?'Alt':'o');syncComparison();}});
window.addEventListener('blur',()=>{stepPlayback.reset();clearComparison();});document.addEventListener('visibilitychange',()=>{if(document.hidden){stepPlayback.reset();clearComparison();}notifyPanelAttention();});
window.addEventListener('pageshow',()=>{attentionSuspended=false;notifyPanelAttention();});

function applyMedia(){
 const textChanged=applyInterfaceTextSize(document,media.textSize);
 if(textChanged){
  for(const record of entries()){
   record.panel?.toggleAttribute('data-large-text',media.textSize>DEFAULT_INTERFACE_TEXT_SIZE);
   record.controller?.refreshInterfaceText?.();
   record.course?.frame();
  }
  for(const menu of viewportMenus)menu.update?.();
 }
 document.documentElement.style.setProperty('--ui-font',media.font==='montserrat'?'"Montserrat", Arial, sans-serif':'"iowan-old-style-bt", "Iowan Old Style", Georgia, serif');mediaUI.sync();for(const record of entries())if(record.kind!=='tutorial')record.controller?.setLoupe?.(media.loupe);}
function syncExperimentalTools(){
 $('experimental-tools').checked=experimentalTools;mediaUI.sync();batchUI?.refreshExperimentalTools?.();
 for(const record of entries())if(record.kind!=='tutorial')record.controller?.setExperimentalTools?.(experimentalTools);
 if(!experimentalTools)for(const record of [...state.documents.values()])if(isExperimentalTool(record.id))void closeDocument(record.id,{force:true});
}
function applyPreferences(){
 syncDeprecatedTools();
 organizationSelect.value=organization;syncExperimentalTools();$('all-sliders').checked=allSliders;hoverSliders.setEnabled(allSliders);document.documentElement.dataset.theme=theme;applyMedia();$('compute-profile').value=computeProfile;$('navigation-mode').value=navigationMode;$('highlight-tools').checked=highlight;$('workspace-app').classList.toggle('highlight-new-features',highlight);for(const record of entries()){record.controller?.setTheme(theme);record.controller?.setHighlight?.(highlight);record.controller?.setNavigation(navigationMode);record.controller?.setComputeProfile(computeProfile);}}
state.setLanguage(browserLanguage(document.defaultView?.navigator??globalThis.navigator));
const storedPreferences=preferenceAccess.read('sherloq.workspace.preferences'),saved=storedPreferences.value;
if(saved){organization=toolOrganization(saved.organization);scopeFallbacks=validateWholeSourceFallbacks(saved.scopeFallbacks);media=validateMediaPreferences(saved);unknownFavorites=(saved.favorites||[]).map(currentToolId).filter(id=>!known.has(id));state.restore(saved,[...known]);theme=['light','dark'].includes(saved.theme)?saved.theme:theme;computeProfile=['maximum','aggressive'].includes(saved.computeProfile)?saved.computeProfile:computeProfile;navigationMode=['auto','mouse','trackpad'].includes(saved.navigationMode)?saved.navigationMode:navigationMode;highlight=saved.highlight===true;allSliders=saved.allSliders!==false;experimentalTools=saved.experimentalTools===true;deprecatedTools=deprecatedToolPreferences(saved.deprecatedTools);deprecatedToolsOffline=deprecatedToolPreferences(saved.deprecatedToolsOffline,null);restoreDependencyPreferences(saved.dependencies);}
savedTools=preferenceAccess.read('sherloq.workspace.tools').value||{};
for(const [id,value]of Object.entries(savedTools))toolSignatures.set(id,JSON.stringify(value));lastPreferences=preferences();
const query=new URLSearchParams(location.hash.slice(1));if(['fr','en'].includes(query.get('lang')))state.setLanguage(query.get('lang'));
try{const home=new URL(query.get('home')||'../../../../',location.href);if(home.origin===location.origin)$('home').href=home.href;}catch{}
applyPreferences();translate();renderDocuments();
if(tutorialLessons.includes(query.get('tutorial')))void openElaTutorial(query.get('tutorial'));
if(storedPreferences.issues.length)notify(state.language==='fr'?'Réglages récupérés partiellement. L’original reste conservé ; exportez la sauvegarde de secours dans les réglages locaux.':'Settings partially recovered. The original is retained; export a recovery backup from local settings.');
window.addEventListener('local-feature-change',()=>{syncDeprecatedTools();renderCatalog();batchUI?.refreshExperimentalTools?.();});
window.addEventListener('pagehide',()=>{retirePicker();tabExport?.abort();attentionSuspended=true;notifyPanelAttention();hoverSliders.dispose();for(const menu of viewportMenus)menu.dispose();stepShortcuts.dispose();stepPlayback.dispose();clearTimeout(settingsTimer);saveTools();savePreferences();});
localManagement?.mount(document,{isBusy:()=>entries().some(entry=>entry.loading||entry.controller?.busy)||!!batchUI?.busy,onBeforeBackup:()=>{saveTools();savePreferences();},onFreeze:value=>{if(value){saveTools();savePreferences();}$('workspace-app').inert=value;notifyPanelAttention();},onPolicyChange:renderCatalog});

// Measure synchronous UI work, independently of server or picker latency.
const slowMount=Number.isFinite(mountStarted)&&performance.now()-mountStarted>=100;
return {state,prepareImagePanel,openImage,openPDF,openTool,closeAll,closeAnalyses,selectDocument,closeDocument,savePreferences,saveTools,restoreOriginalSourceRegions};
}
