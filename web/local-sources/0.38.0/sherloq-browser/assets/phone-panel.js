import {createOpeningProgress} from './opening-progress.js?v=0.38.0';
import {histogramReport} from './export-recipe.js?v=0.38.0';
import {timingOperation} from './progress-costs.js?v=0.38.0';
import {createProgressDisplay} from './analysis-progress.js?v=0.38.0';
import {rememberProcessing,rememberDisplay,analysisExport,processingReportName,writeProcessed} from './export-processing.js?v=0.38.0';
import {createMobileElaOwner} from './ela-residency.js?v=0.38.0';
import {createPanelResidency} from './panel-residency.js?v=0.38.0';
import {postPhonePanel,postPhonePreview,settlePhonePanel,terminatePanel} from './unified-engine/src/phone-page.js';
import {elabitrateParams,elabitrateNormalize} from './unified-engine/src/elabitrate.js';
import {positionViewportPopup as positionRadicalPopup} from './viewport-popup.js?v=0.38.0';
import {resolveComputeProfile as resolveWorkerProfile} from './unified-engine/src/profiles.js';
import {nativePreviewAnswerOwned,acceptNativePreviewForUI,showNativePreviewForUI,retireNativePreviewClient,createElaSourceLoans,comparisonPresentationGeometry,sourceRegionPresentationGeometry,elaParentBudgetPlan,elaParentBudgetCovers,createElaParentBudgetOwner,disposeElaWorker,createFirstSourceFrameGate,createVisiblePreviewPreparation,visiblePreviewRPC,createElaSynthesisState,mountElaSynthesisControls,validElaSynthesisSession,createDepthBitIntent,createRetainedDisplayReadOwner,createAutomaticElaContextControl,createCompositeRegionalPresentation,createCompositeResultRetirement,canPersistSettingsDraft,nativeSupportNotice,isCloneWindowOperation,automaticSourceContext,captureAutomaticSourceContext,automaticSourceContextMatches,prepareParameterScientificTask,jpegDctAutomaticPreflight,jpegDctFormatNotice,checkOriginalJpeg,hasProgressCounts,progressText,renderProgress,nativeContextEvaluationNotice,sourceRegionApplicability,createOcrTextLayer,bindInteractiveControl,createAutomaticD2PreviewSession,createParameterPreviewSession,createPreviewContinuity,createGenericHeldPreviewOwner,createLocalHeldPreviewOwners,analysisReportFilename,analysisImageFilename,createPointerLoupe,mapLoupePresentation,localizeStatus,errorText,createToolWorkspace,createIndividualRegionController,createAutomaticProgress,automaticSelection,automaticReport,automaticAnalysisIncomplete,automaticNativeGroupNotice,createEnergyUI,createEnergyHistogramUI,createRawDevelopmentHistogramSource,createLocalChannelHistogram,createHistogramChannelImage,createHistogramImageRenderer,createNativeColorClient,createHistogramImageExportSurface,histogramImageExportSize,bindElaPreviewGesture,createWindowLayout,exportRGBPNG} from './opening-panel-8f7cb99f15d947b0c6df.mjs?v=0.38.0';
import {native16CapabilityParametersAdmitted} from './unified-engine/src/native16-parameter-contract.js';
import {sourceDefaultWorkingDepth} from './unified-engine/src/source-precision.js';
import {operationWorkingDepth,MANUAL_WORKING_DEPTH_OPERATION} from './unified-engine/src/processing-depth-policy.js';
import {sourceRegionDomainShape} from './unified-engine/src/source-region-capabilities.js';

import {createSourceOpeningPreviewRelay} from './opening-source-preview.js?v=0.38.0';
import {currentToolId} from './tool-id-migrations.js?v=0.38.0';

import {isDetectorAlias,detectorTask,colorDetectorToolbarWarning} from './ai-detector-tools.js?v=0.38.0';

import {fillRecompressionChoices,recompressionChoice,recompressionFromChoice,recompressionUsesQuality,elaRecompressionSettings,recompressionQualityControl,elaSourceCompressionSupported,recompressionMenuValue} from './recompression-controls.js?v=0.38.0';




import {mountEqualizationMenu,mountSherloqSelectMenus,equalizationState,equalizationMethods} from './equalization-menu.js?v=0.38.0';
import {requestedBackend} from './backend-mode-preferences.js?v=0.38.0';
import {stagedCoreOperation} from './core-result-contract.js?v=0.38.0';

import {getAdaptivePreferenceStore,importAdaptiveSettings} from './adaptive-preferences.js?v=0.38.0';





import {nativeParameterContexts} from './native-context-constraints.js?v=0.38.0';
import {certifyEfficientLoFtrRoleGeometry} from './unified-engine/src/efficient-loftr-role-geometry.js';







import {scientificScopeRgbExclusions} from './scientific-scope-rgb-selection.js?v=0.38.0';
import {watchCanvas2D} from './canvas-context-recovery.js?v=0.38.0';


import {ocrPresentationSnapshot} from './ocr-presentation.js?v=0.38.0';


import {installHoverSliders} from './hover-sliders.js?v=0.38.0';
import {createAdaptivePreview,reportAdaptivePreviewPresented,reportAdaptivePreviewComputed,ADAPTIVE_PREVIEW_MAX_SIDE,ADAPTIVE_PREVIEW_MAX_PIXELS} from './adaptive-preview.js?v=0.38.0';
import {parameterPreviewPolicy} from './parameter-preview-policy.js?v=0.38.0';


import {isFrequencyPreviewToken} from './frequency-preview-sizing.js?v=0.38.0';


import {retainedNativeBasisStatus} from './parameter-preview-policy.js?v=0.38.0';
import {localFeaturePolicy} from './feature-policy.js?v=0.38.0';
import {preferenceAccess,capturePreferenceBackup,downloadPreferenceBackup} from './preferences-recovery.js?v=0.38.0';
import {downloadSession} from './session-ui.js?v=0.38.0';
import {createDownloadShelf} from './download-shelf.js?v=0.38.0';

import {diagnostic} from './runtime-context.js?v=0.38.0';
import {rasterOptions,exportPresentationRaster} from './raster-export-client.js?v=0.38.0';
import {exportDefaults,linkedExportSize} from './media-settings.js?v=0.38.0';
import {hasLoupeEffects,validateLoupeEffects} from './loupe-effects-settings.js?v=0.38.0';

import {bindSliderReset} from './slider-reset.js?v=0.38.0';
import {loupeDefaults,loupeKey,validateLoupeSettings,imageAccept,loupeScale,loupeMinimumZoom} from './media-settings.js?v=0.38.0';
import {isExtensionTool,isExperimentalTool,extensionProgressText} from './extension-tools.js?v=0.38.0';
import {toolCatalog,toolTitle} from './tool-catalog.js?v=0.38.0';
import {createTruForWorkspaceClient} from './trufor-webgpu.js?v=0.38.0';
import {supportsParameterPreviewPreparation} from './tool-parameter-preview.js?v=0.38.0';
import {createErrorJournal,errorEvidence,showErrorJournal} from './error-journal.js?v=0.38.0';

import {detectIndividualSubimages,individualSubimageProvenance} from './individual-subimages.js?v=0.38.0';
import {isForgeryscope,neuralDrawingScope} from './neural-clone-ui.js?v=0.38.0';



import {resolveComputeProfile} from './resource-policy.js?v=0.38.0';
import {createRemoteSurface,createPreviewSurface,previewSurfaceIsCurrent,displayViewport} from './remote-surface.js?v=0.38.0';
import {createExportSink} from './export-sink.js?v=0.38.0';
import {createExportSinkScope,exportSinkScopeFor} from './export-sink-owner.js?v=0.38.0';
import {withDownloadCleanupFailure} from './download-manager.js?v=0.38.0';
import {removeTerminatedTemporarySession} from './unified-engine/src/temporary-storage.js';
import {EngineError,serializeEngineError,deserializeEngineError} from './unified-engine/src/errors.js';
import {installWorkerMessageProtocol,workerMessageFailure} from './unified-engine/src/worker-message-protocol.js';








import { bindViewerNavigation, doubleClickCamera,viewerCameraIsFitted } from './viewer-input.js?v=0.38.0';
import { strings } from './i18n.js?v=0.38.0';
import { toolGroups } from './tool-tree.js?v=0.38.0';
import { defaults, validParams, validEnergySettings, validElaMode, validCompositeSettings, validAutomaticSettings, validateSettings, recoverSettings, settingsFilename } from './settings.js?v=0.38.0';

import { TileCache } from './tiled-surface.js?v=0.38.0';

import {originalBatchScientificScope} from './original-source-regions-batch.js?v=0.38.0';
import {createOriginalSourceRegionsState} from './original-source-regions.js?v=0.38.0';
import {compileOriginalSourceRegions,validateOriginalSourceRegions} from './original-source-regions.js?v=0.38.0';
export function mountAnalysisPanel(document=globalThis.document,host={}) {
 let elaEqualizationMenu,synthesisControls;const synthesisState=createElaSynthesisState();
 const exportOwners=createExportSinkScope(),elaSourceLoans=createElaSourceLoans();let retiringExportWorker,exportWorkerRetirement,panelDisposal,elaBudgetOwner,elaBudgetTransition;const retiredPanelClients=new Map();
 async function retireExportWorker(){if(!retiringExportWorker)return;if(exportWorkerRetirement)return exportWorkerRetirement;const owner=retiringExportWorker;return exportWorkerRetirement=(async()=>{await exportOwners.drainActive();const retire=async()=>{if((owner.forceCoreAck||owner.budgetOwner?.financed||elaSourceLoans.has(owner.worker))&&!owner.coreRetired){await disposeElaWorker(owner.worker,{id:++seq,options:owner.budgetOwner?.grant?{parentBudgetGrant:owner.budgetOwner.grant}:undefined});owner.coreRetired=true;}await elaSourceLoans.retire(owner.worker,{childRetired:owner.coreRetired===true});if(!owner.workerRetired){terminatePanel(owner.worker);owner.workerRetired=true;}while(owner.sessions.length){const session=owner.sessions[0];await removeTerminatedTemporarySession(session.id,session.backend);owner.sessions.shift();}};if(owner.budgetOwner)await owner.budgetOwner.retire(retire);else await retire();if(owner.waitingBudgetOwner)await owner.waitingBudgetOwner.retire();diagnostic({level:'info',kind:'ela.parent-budget.retired',parentBudgetGrant:owner.grant??null,coreDisposed:owner.coreRetired===true,creditReturned:true});if(retiringExportWorker===owner)retiringExportWorker=null;})().finally(()=>{exportWorkerRetirement=null;});}
 function retainPendingElaBudgetRetirement(){if(retiringExportWorker&&elaBudgetOwner&&retiringExportWorker.budgetOwner!==elaBudgetOwner)retiringExportWorker.waitingBudgetOwner??=elaBudgetOwner;}
 function retirePanelClient(kind,client){
  let entry=retiredPanelClients.get(kind);if(entry&&entry.client!==client)throw Object.assign(Error('Wait for the previous client cleanup acknowledgement.'),{code:'EXPORT_CLEANUP_PENDING'});
  if(!entry){entry={client,task:null};retiredPanelClients.set(kind,entry);}if(entry.task)return entry.task;
  return entry.task=Promise.resolve().then(async()=>{if(kind==='individual')await localChannelHistogram?.drainDepthResults();if(client.hasNativeParameterPresentations===true)await retireNativePreviewClient(client,parameterSession);if(await client.dispose()===false)
    throw Object.assign(Error('Panel client retirement refused'),{code:'CLIENT_RETIREMENT_NACK'});
  }).then(()=>{retiredPanelClients.delete(kind);if(kind==='individual')individualDisposing=false;else automaticDisposing=false;},error=>{entry.task=null;entry.failure=error;throw error;});
 }
 async function drainRetiredPanelClients(kind){for(const [key,entry]of retiredPanelClients)if(kind===undefined||kind===key)await retirePanelClient(key,entry.client);}

const $=id=>document.getElementById(id);
const progressDisplay=createProgressDisplay({
 bar:$('progress'),publish:value=>host.analysisProgress?.(value),visible:()=>host.visible?.()!==false
});
let autoEstimate=null;
function consumeCalibration(){
 const same=autoEstimate?.settings&&autoEstimate.settings===activeElaAutomatic();
 const start=same?autoEstimate.until:0;
 autoEstimate=null;
 return start;
}
function startProgress(rev,operation,cold,variant='',units=1,route='',from=0,to=1){
 operation=timingOperation(operation,activeAnalysis);
 // Only fixed algorithm choices separate histories, never free text or image IDs.
 const sherloq=operation==='ela.classic'&&!energyMode&&!synthesisState.enabled&&params.equalization?.method==='sherloq7c'
  ?params.equalization.sherloq7c:individualUI&&individualMode()&&operation===activeAnalysis?individualUI.sherloqSettings:undefined;
 if(operation?.startsWith('tampering.copyMove.'))variant+='|'+($('tool-param-algorithm')?.value??'')+'|'+($('tool-param-profile')?.value??'');
 return progressDisplay.begin({operation,cold,variant,sherloq,units,from,to,width:source?.width,height:source?.height,
  backend:route+'|'+$('compute-profile')?.value},()=>!destroyed&&rev===revision);
}
const pendingElaFrames=new WeakMap();
function awaitResultFrame(meter){
 if(resultMeta?.status==='error'||destroyed){meter.stop();return;}
 if(resultMeta?.status&&resultMeta.status!=='ok')meter.exclude();
 // No canvas handoff is pending for a report or an intentionally hidden layer.
 const frame=result&&$('layer').value!=='source'&&!comparingOriginal?result:null;
 meter.ready(frame,presentedSurface);
 if(frame&&frame!==presentedSurface&&resultMeta?.operation==='ela.classic'&&
    meter===progressDisplay.current)pendingElaFrames.set(frame,meter);
}

let experimentalToolsEnabled=host.getExperimentalTools?.()===true;
const experimentalRecompressionEnabled=()=>experimentalToolsEnabled;
function normalElaParams(){return saveRadical(synthesisState.normalParams(params));}
function effectiveElaParams(){const value={...params};if(value.equalization)value.equalization=equalizationState(value.equalization);if(!experimentalRecompressionEnabled())delete value.recompression;return value;}
const selectMenus=host.managed?null:mountSherloqSelectMenus(document);
const hoverSliders=host.managed?null:installHoverSliders({root:document,enabled:true,language:()=>lang});
let histogramImage=null,histogramImageInput=null,histogramImageRenderer=null,histogramImageExtent=null;const histogramImageRetiring=new Set();
let chartMeter=null;
function syncChannelHistogram(enabled){
 if(!localChannelHistogram)return;
 if(!enabled){
  chartMeter?.stop();chartMeter=null;
 }else if(source&&!destroyed&&!exportController&&!progressDisplay.current&&
    !localChannelHistogram.canExport&&!localChannelHistogram.canExportRetained){
  chartMeter=startProgress(revision,'inspection.histogram',!localChannelHistogram.handlesAnalysis);
  chartMeter.compute();
 }
 localChannelHistogram.sync(enabled);
}
let localChannelHistogram=null,rawDevelopmentHistogram=null;const rawDevelopmentHistogramOwners=new Set();
let nativeSourceSurface=null,nativeSourceClient=null,sourcePrecisionCapabilities=null,workingDepth=8,workingDepthExplicit=false,pendingWorkingDepth=null,workingDepthControl=null,workingDepthTransition=false;
const depthBitIntent=createDepthBitIntent();
let nativeMagnifierPublication=null,nativeMagnifierEffect=null,nativeMagnifierVisual=null,nativeMagnifierPresentationSerial=0;
const finalDepthResultOperations=new Set(['detail.echo','inspection.magnifier','inspection.adjust','inspection.histogram','colors.stats','noise.planes','noise.minmax','detail.gradient','noise.separation','noise.blocking','pixels.defects','colors.space','detail.frequency','detail.wavelets','colors.pca']);
function finalDepthResultEnabled(){return (individualUI?.operation?.()==='colors.pca'?!!source:!!nativeSourceSurface)&&finalDepthResultOperations.has(individualUI?.operation?.())&&(individualUI.operation()!=='inspection.magnifier'||nativeMagnifierCoreEnabled());}
function revokeFinalDepthResults(reason){
 if((reason==='parameter-edit'||reason==='settings-edit')&&sherloqCurrent?.continuity&&sherloqPresentationCurrent(sherloqCurrent))return;
 individualClient?.invalidateFinalDepthResults?.(reason);
}
function rememberHumanDepthSettings(){if(activeAnalysis==='noise.planes')depthBitIntent.edit(nativeSourceSurface,Number(individualUI?.parameterState?.().bit));}
const native16Operations=new Set(['inspection.histogram','colors.stats','noise.planes','noise.minmax','inspection.sherloq7c']);
function currentWorkingDepth(operation=activeAnalysis){return operationWorkingDepth(operation,{nativeSurface:nativeSourceSurface,precisionCapabilities:sourcePrecisionCapabilities},operation===MANUAL_WORKING_DEPTH_OPERATION&&workingDepthExplicit?workingDepth:undefined);}
function native16ScopeStateRequired(operation=activeAnalysis,parameters){if(!nativeSourceSurface||operation==='inspection.histogram')return false;const declared=sourcePrecisionCapabilities?.operations?.find(item=>item.operation===operation);if(!declared?.shapes?.includes('identity'))return false;let p=parameters;if(p===undefined&&operation===activeAnalysis)try{p=individualUI?.parameterState?.();if(p&&!experimentalRecompressionEnabled())delete p.recompression;}catch{}if(!native16CapabilityParametersAdmitted(declared,p??{},'identity'))return false;const snapshot=sourceRegionsSnapshot();return operation==='noise.separation'&&currentWorkingDepth()===16||!!snapshot&&snapshot.enabled!==false||sourceRegionsLocalOverride&&!!regionController?.scope;}
function native16Supported(operation=activeAnalysis,parameters,domain){if(operation==='inspection.magnifier'&&nativeMagnifierSdrExtras())return false;const capabilities=sourcePrecisionCapabilities?.operations,declared=Array.isArray(capabilities)?capabilities.find(item=>item.operation===operation):null;if(!declared)return native16Operations.has(operation);let p=parameters;if(p===undefined&&operation===activeAnalysis)try{p=individualUI?.parameterState?.();if(p&&!experimentalRecompressionEnabled())delete p.recompression;}catch{}let shape='identity';if(domain!==undefined)shape=domain?sourceRegionDomainShape(domain):'identity';else if(native16ScopeStateRequired(operation,p)){if(nativeControlConstraints?.key!==nativeControlConstraintsKey())return false;shape=nativeControlConstraints.shape;}return native16CapabilityParametersAdmitted(declared,p??{},shape);}
function currentOperationWorkingDepth(operation=activeAnalysis,parameters,domain){return native16Supported(operation,parameters,domain)?currentWorkingDepth(operation):8;}
function workingDepthDisplayInfo(fr){const p=sourcePrecisionCapabilities?.sourcePrecision,native=p?.coded?.sampleType==='unsigned-integer'&&p.coded.depth>8&&p.decoded?.role==='decoded';let detail='';if(p?.coded&&p?.decoded){const bits=p.coded.depth==null?(fr?'profondeur non renseignée':'depth not reported'):p.coded.depth+(fr?' bits':'-bit'),type=p.coded.sampleType==='unsigned-integer'?(fr?'entier':'integer'):p.coded.sampleType?.startsWith('float')?p.coded.sampleType:(fr?'type non établi':'type unreported'),role=({developed:fr?'RVB développé':'developed RGB','color-converted':fr?'RVB converti':'converted RGB',decoded:fr?'RVB décodé':'decoded RGB',presentation:fr?'rendu SDR':'SDR rendering'})[p.decoded?.role]??(fr?'vue décodée':'decoded view');detail=(fr?' Fichier source : ':' Source file: ')+bits+' ('+type+'). '+(fr?'Image utilisée : ':'Image used: ')+role+', '+p.decoded.containerBits+(fr?' bits par canal.':' bits per channel.');}const color=nativeSourceSurface?.color;if(color?.sourceIccProfile)detail+=fr?' Profil ICC source conservé.':' Source ICC profile retained.';else if(color?.iccProfile)detail+=fr?' Profil ICC de la vue.':' View ICC profile.';else if(color?.primaries&&color.primaries!=='source')detail+=(fr?' Primaires : ':' Primaries: ')+color.primaries+'.';return{label:fr?(native?'16 bits · natifs':'16 bits · calcul'):(native?'16-bit · native':'16-bit · processing'),detail};}
function adoptSourcePrecision(input,{reset=false}={}){
 const next=input?.nativeSurface,grid=input?.surface??input?.source;
 const admitted=next?.format==='rgb16'&&next.depth===16&&next.width===grid?.width&&next.height===grid?.height?next:null;nativeSourceSurface=admitted&&nativeSourceSurface?.id===admitted.id&&nativeSourceSurface?.revision===admitted.revision?nativeSourceSurface:admitted;
 nativeSourceClient=admitted?[individualClient,automaticClient,compositeClient].find(client=>client?.source?.nativeSurface?.id===admitted.id&&client.source.nativeSurface.revision===admitted.revision)??null:null;
 sourcePrecisionCapabilities=nativeSourceSurface?input.precisionCapabilities??null:null;
 if(reset||!workingDepthExplicit){const explicit=pendingWorkingDepth!==null||input?.workingDepthExplicit===true,requested=pendingWorkingDepth??(input?.workingDepthExplicit===true?input.workingDepth:sourceDefaultWorkingDepth(input));workingDepth=nativeSourceSurface&&requested===16?16:8;workingDepthExplicit=explicit;pendingWorkingDepth=null;}
 if(!nativeSourceSurface)workingDepth=8;
 syncWorkingDepthControl();
}
function syncWorkingDepthControl(){
 if(workingDepthControl){const fr=lang==='fr',native=!!nativeSourceSurface,supported=native16Supported(),info=workingDepthDisplayInfo(fr);workingDepthControl.label.hidden=activeAnalysis!==MANUAL_WORKING_DEPTH_OPERATION||!native||localChannelHistogram?.rawSensorMode===true;workingDepthControl.caption.textContent=fr?'Profondeur':'Depth';workingDepthControl.select.options[0].textContent=fr?'8 bits · rendu SDR':'8-bit · SDR rendering';workingDepthControl.select.options[1].textContent=info.label;workingDepthControl.select.options[1].disabled=!supported;workingDepthControl.select.value=String(currentOperationWorkingDepth());workingDepthControl.select.disabled=workingDepthTransition||!supported||busy||energyViewBusy||!!exportController;workingDepthControl.select.title=(!supported?(fr?'Le calcul utilise le rendu SDR à 8 bits par canal.':'Calculation uses the SDR rendering at 8 bits per channel.'):(fr?'Nombre de bits par canal utilisés pour le calcul.':'Number of bits per channel used for calculation.'))+info.detail;}
 if(activeAnalysis==='noise.planes'){const bit=$('tool-param-bit');if(bit){const depth=currentOperationWorkingDepth('noise.planes'),choice=depthBitIntent.adapt(nativeSourceSurface,Number(bit.value),depth);bit.max=String(depth===16?15:7);if(choice&&Number(bit.value)!==choice.bit)individualUI?.updateParams?.({bit:choice.bit},{notify:false});}}
}
function mountWorkingDepthControl(parent){
 if(!parent||workingDepthControl)return;const label=document.createElement('label'),caption=document.createElement('span'),select=document.createElement('select');label.className='working-depth-control';select.id='working-depth';for(const value of [8,16]){const option=document.createElement('option');option.value=String(value);select.append(option);}label.append(caption,select);parent.append(label);workingDepthControl={label,caption,select};select.onchange=()=>{void changeWorkingDepth(Number(select.value));};syncWorkingDepthControl();
}
async function changeWorkingDepth(next){
 if(activeAnalysis!==MANUAL_WORKING_DEPTH_OPERATION||workingDepthTransition||!nativeSourceSurface||![8,16].includes(next)||next===currentWorkingDepth())return;
 const owner={file:fileInput,source,hash,imageId,operation:activeAnalysis,revision},before=currentOperationWorkingDepth();let changed=false;
 workingDepthTransition=true;controls();
 try{
  if(localChannelHistogram?.handlesAnalysis)await localChannelHistogram.parkDepthResult();
  if(destroyed||fileInput!==owner.file||source!==owner.source||hash!==owner.hash||imageId!==owner.imageId||activeAnalysis!==owner.operation||revision!==owner.revision)return;
  workingDepth=next;workingDepthExplicit=true;syncWorkingDepthControl();
  // An SDR-only method has not changed its scientific input. Keep its worker,
  // final result and presentation rather than manufacturing another run.
  if(before===currentOperationWorkingDepth())return;
  stop({keepIndividual:true});invalidate({preserve:true});syncWorkingDepthControl();
  syncChannelHistogram(activeAnalysis==='inspection.histogram');individualUI?.refreshSourceConstraints?.();
  changed=true;
 }catch(error){diagnostic({level:'warning',kind:'depth-change.failed',code:error.code,message:error.message});status(t('error')+' · '+errorText(error,lang));}
 finally{workingDepthTransition=false;controls();}
 if(changed)queueAnalysis({restoreDepthResult:true});
}
function rawSensorHistogramOriginal(){
 const display=source?.display;
 if(display?.colorMetadata?.rawSensorAvailableFromOriginal!==true)return null;
 const parent=host.getParentBudgetSource?.();
 if(parent){
  if(parent.imageId!==imageId||parent.hash!==hash||parent.source?.display?.id!==display.id
   ||parent.source?.display?.revision!==display.revision||parent.isCurrent?.()!==true)return null;
  return parent;
 }
 if(host.managed||!individualClient?.source)return null;
 const client=individualClient,captured=source;
 return{source:captured,imageId,hash,getClient:()=>client,isCurrent:()=>source===captured&&individualClient===client&&!destroyed};
}
async function readOriginalRawSensorHistogram({signal}={}){
 const original=rawSensorHistogramOriginal();
 if(!original)throw new EngineError('SOURCE_SAMPLES_UNAVAILABLE','This Original has no qualified raw sensor reader.');
 const client=await original.getClient();
 if(signal?.aborted||original.isCurrent?.()!==true)throw new EngineError('CANCELLED','The raw sensor Original changed.');
 if(typeof client.readRawSensorHistogram!=='function')throw new EngineError('SOURCE_SAMPLES_UNAVAILABLE','This Original has no qualified raw sensor reader.');
 const {id:surfaceId,revision}=original.source.display;
 return client.readRawSensorHistogram({imageId:original.imageId,sourceSha256:original.hash,surfaceId,revision,byFilter:true},{signal});
}
function retireHistogramImage(){
 const prior=histogramImage;histogramImage=null;histogramImageInput=null;
 if(prior?.histogramChannel!==undefined){const task=Promise.resolve(prior.close());histogramImageRetiring.add(task);void task.then(()=>histogramImageRetiring.delete(task),error=>{histogramImageRetiring.delete(task);if(error.code!=='CANCELLED')status(t('error')+' · '+error.message);});}
}
function presentHistogramImage(value){
 if(!value||activeAnalysis!=='inspection.histogram'){retireHistogramImage();return;}
 const {source:base,reader,curve,sensor,range,requiresNative}=value,prior=histogramImageInput;
 if(prior?.source===base&&prior.reader===reader&&prior.curve===curve&&prior.sensor===sensor&&prior.requiresNative===requiresNative&&prior.range?.join(':')===range?.join(':'))return;
 const previous=histogramImage;retireHistogramImage();histogramImageInput=value;
 // Composite native color is shown through the existing calibrated SDR pair;
 // native single-channel views do not isolate a channel from that SDR image.
 if(requiresNative&&!reader)histogramImage={width:base.width,height:base.height,prepare:()=>true,draw(){}};
 else if(!sensor&&(curve==='render-rgb'||curve==='rgb'&&reader?.capability.space!=='GRAY'))histogramImage=base;
 if(histogramImage===base)view.dataset.histogramImage=JSON.stringify({curve,sourceProxy:true,nativeHistogram:!!reader});
 if(!histogramImage){
  histogramImageRenderer??=createHistogramImageRenderer({document});
  histogramImage=createHistogramChannelImage({source:base,reader:curve==='gray'&&reader?.capability.space!=='GRAY'?null:reader,curve,sensor,range,cache:tileCache,renderer:histogramImageRenderer,document,changed:scheduleDraw,isCurrent:()=>histogramImageInput===value&&(!reader||reader.current!==false),onRead:info=>{view.dataset.histogramImage=JSON.stringify(info);},onError:error=>{if(error.code!=='CANCELLED')status(t('error')+' · '+error.message);}});
 }
 view.dataset.histogramImageCurve=curve;view.dataset.histogramImageSpace=sensor?'SENSOR':reader?.capability.space??'sRGB';
 const frame=histogramImage,extent=histogramImageExtent;histogramImageExtent={width:frame.width,height:frame.height};if(extent&&(extent.width!==frame.width||extent.height!==frame.height))requestAnimationFrame(()=>{if(histogramImage===frame)fit();});else scheduleDraw();
}
function histogramDevelopment(){return rawDevelopmentHistogram?.originalCurrent?rawDevelopmentHistogram:null;}
async function closeHistogramDevelopment(){const current=rawDevelopmentHistogram;if(current){await current.dispose();if(rawDevelopmentHistogram===current)rawDevelopmentHistogram=null;}for(const owner of [...rawDevelopmentHistogramOwners]){await owner.dispose();rawDevelopmentHistogramOwners.delete(owner);}}
async function selectHistogramDevelopment(method,event={}){
 if(event.selected){controls();draw();return true;}
 const quality={bilinear:0,ahd:3,dcb:4}[method];if(method!=='raw'&&quality===undefined)throw new EngineError('INVALID_INPUT','Invalid RAW development method.');
 await closeHistogramDevelopment();if(method==='raw')return true;
 const original=rawSensorHistogramOriginal();if(!original)throw new EngineError('SOURCE_SAMPLES_UNAVAILABLE','The canonical RAW Original is unavailable.');
 const captured={file:fileInput,source,hash,imageId,revision},isCurrent=()=>!destroyed&&captured.file===fileInput&&captured.source===source&&captured.hash===hash&&captured.imageId===imageId&&!event.signal?.aborted&&original.isCurrent?.()===true;
 let context;context=await createRawDevelopmentHistogramSource({quality,nativeOptions:{blob:fileInput,sourceSha256:hash,width:source.width,height:source.height,parentBudgetSource:host.getParentBudgetSource?.()??{...original,file:fileInput},signal:event.signal},isCurrent,onOwner:owner=>rawDevelopmentHistogramOwners.add(owner),
  createDisplaySurface(display,reads){const rendered=createRemoteSurface(display,tileCache,(action,payload)=>action==='read-display'?reads.readDisplay(payload.tile):action==='read-window'?reads.readPixels(payload.rect):Promise.reject(new EngineError('INVALID_INPUT','Unknown histogram display read.')),scheduleDraw,error=>{if(error.code!=='CANCELLED')status(t('error')+' · '+error.message);});rendered.parameterPreviewCurrent=reads.isCurrent;return rendered;},
  onInvalidate:event=>localChannelHistogram?.invalidateRenderedSource(context?.surface,event)??true,beforeRetire:()=>localChannelHistogram?.drainRenderedSource(context?.surface)??true});
 if(!isCurrent()){await context.dispose();rawDevelopmentHistogramOwners.delete(context);throw new EngineError('SOURCE_CHANGED','The RAW Original changed while developing its histogram view.');}rawDevelopmentHistogram=context;return true;
}
function channelHistogramRetentionIdentity(){
 if(!source)return null;
 const d=source.display,n=nativeSourceSurface,snapshot=sourceRegionsSnapshot(),scope=regionController?.scope;
 const developed=histogramDevelopment();return JSON.stringify([hash,imageId,d?.id,d?.revision,n?.id,n?.revision,snapshot?.fingerprint??null,sourceRegionsLocalOverride,sourceRegionsLocalOverride?scope?.fingerprint??null:null,developed?.quality??null,developed?.surface?.display?.id??null,developed?.surface?.display?.revision??null]);
}
async function reserveRetainedHistogram(bytes,{sourceIdentity,onOwner,onPeerUnavailable}={}){
 if(!source||sourceIdentity!==channelHistogramRetentionIdentity())throw new EngineError('SOURCE_CHANGED','Histogram source changed before retention admission.');
 const parent=host.getParentBudgetSource?.();
 if(parent&&(parent.imageId!==imageId||parent.hash!==hash||parent.isCurrent?.()===false))throw new EngineError('SOURCE_CHANGED','The histogram Original owner changed.');
 const client=await (parent?.getClient?.()??ensureIndividualClient());
 if(!source||sourceIdentity!==channelHistogramRetentionIdentity()||parent?.isCurrent?.()===false)throw new EngineError('SOURCE_CHANGED','Histogram source changed before retention admission.');
 // Ownership is adopted before POST, including a reservation that finishes
 // after its Source is invalidated. Retirement targets that captured peer.
 return client.reserveRetainedHistogram(bytes,{onOwner,onPeerUnavailable});
}
async function getLoupeWorkspace(bytes,{onOwner,onPeerUnavailable}={}){
 const captured={file:fileInput,imageId,hash},parent=host.getParentBudgetSource?.();
 const current=()=>!destroyed&&!!source&&captured.file===fileInput&&captured.imageId===imageId&&captured.hash===hash&&(!parent||parent.imageId===imageId&&parent.hash===hash&&parent.isCurrent?.()!==false);
 if(!current())throw new EngineError('SOURCE_CHANGED','The loupe Original changed before workspace admission.');
 const client=await(parent?.getClient?.()??ensureIndividualClient());
 if(!current())throw new EngineError('SOURCE_CHANGED','The loupe Original changed during workspace admission.');
 // The captured Original owns this credit before POST. Its child must retire
 // before the cache returns the reservation, including a late source change.
 return client.reserveRetainedHistogram(bytes,{onOwner,onPeerUnavailable});
}
function channelHistogramSource(){
 if(!source)return null;
 const original=rawSensorHistogramOriginal(),display=original?.source?.display;
 const developed=histogramDevelopment(),frame=developed?.surface??source,sensor=!!original&&!developed;return{surface:frame,coordinateSource:original?.source??source,identity:[hash,imageId,sensor?'sensor':currentWorkingDepth(),developed?.quality??'',frame.display?.id,frame.display?.revision].join(':'),retentionIdentity:channelHistogramRetentionIdentity(),workingDepth:sensor?null:currentWorkingDepth(),
  rawSensorIdentity:display?[original.hash,original.imageId,display.id,display.revision].join(':'):null,rawDemosaic:display?.colorMetadata?.rawDemosaic??null};
}
async function nativeHistogramSource({sensor=false,signal,onInvalidate,beforeRetire}){
 const developed=histogramDevelopment();if(!sensor&&developed){if(currentWorkingDepth()!==16)return null;return developed.openSession({signal,onInvalidate,beforeRetire});}
 if(sensor){
  const original=rawSensorHistogramOriginal();if(!original)return null;
  const parentBudgetSource=host.getParentBudgetSource?.()??{...original,file:fileInput},owner={file:fileInput,source,hash,imageId,revision};
  const reader=await createNativeColorClient({blob:fileInput,sourceSha256:hash,width:source.width,height:source.height,parentBudgetSource,rawSensor:true,signal,onInvalidate,beforeRetire});
  if(signal.aborted||fileInput!==owner.file||source!==owner.source||hash!==owner.hash||imageId!==owner.imageId||revision!==owner.revision){await reader.dispose();throw new EngineError('CANCELLED','The sensor Original changed.');}
  return{...reader,width:reader.capability.width,height:reader.capability.height,developmentGeometry:original.source.display?.colorMetadata?.developmentGeometry};
 }
 const metadata=source?.display?.colorMetadata,format=sourceEncodingFormat,native=nativeSourceSurface,originalModel=sourcePrecisionCapabilities?.sourcePrecision?.decoded?.sourceModel??metadata?.sourceColorSpace,nativeCmyk=['jpeg','tiff'].includes(format)&&(originalModel==='CMYK'||metadata?.sourceChannels===4||/CMYK|YCCK/i.test(metadata?.sourceColorSpace??'')),nativeGray=originalModel==='GRAY'||metadata?.sourceChannels===1;
 if(native&&currentWorkingDepth()!==16)return null;
 if(native&&!nativeCmyk&&!nativeGray){
  const owner={surface:native,file:fileInput,hash,imageId,revision,readerClient:nativeSourceClient},parent=host.getParentBudgetSource?.(),client=nativeSourceClient??await(parent?.getClient?.()??ensureIndividualClient());
  let closed=false;const reads=new Set(),current=()=>!closed&&!signal.aborted&&!destroyed&&fileInput===owner.file&&hash===owner.hash&&imageId===owner.imageId&&nativeSourceSurface===owner.surface&&revision===owner.revision&&nativeSourceClient===owner.readerClient&&(owner.readerClient?[individualClient,automaticClient,compositeClient].includes(owner.readerClient):!parent?.isCurrent||parent.isCurrent()===true)&&currentWorkingDepth()===16;
  const check=()=>{if(!current())throw Object.assign(Error('Native histogram source changed.'),{code:'CANCELLED'});};check();
  if(typeof client.readNativePixels!=='function')throw Object.assign(Error('The Original client cannot read its native16 surface.'),{code:'UNSUPPORTED_FORMAT'});
  return{width:native.width,height:native.height,capability:{space:'RGB',depth:16,channels:['R','G','B'],width:native.width,height:native.height,sourceSha256:owner.hash,sampleRole:sourcePrecisionCapabilities?.sourcePrecision?.decoded?.role??'unknown',codedDepth:sourcePrecisionCapabilities?.sourcePrecision?.coded?.depth??null,codedSampleType:sourcePrecisionCapabilities?.sourcePrecision?.coded?.sampleType??'unknown'},
   readPixels(rect){const task=(async()=>{check();const answer=await client.readNativePixels(native,rect,{signal});check();const pixels=answer?.pixels??answer;if(pixels?.format!=='rgb16'||!(pixels.data instanceof Uint16Array)||pixels.width!==rect.width||pixels.height!==rect.height||pixels.data.length!==rect.width*rect.height*3)throw Object.assign(Error('Native histogram window differs from Original.'),{code:'INVALID_INPUT'});return{...pixels,space:'RGB',channels:3,depth:16};})();reads.add(task);void task.then(()=>reads.delete(task),()=>reads.delete(task));return task;},
   readSampledPixels(tile){const task=(async()=>{check();const p=await client.readNativeSampledPixels(native,tile,{signal});check();return{...p,space:'RGB',channels:3,depth:16};})();reads.add(task);void task.then(()=>reads.delete(task),()=>reads.delete(task));return task;},
   async dispose(){closed=true;await Promise.allSettled([...reads]);}
  };
 }
 if(!source||!['jpeg','tiff'].includes(format)||!(nativeCmyk||nativeGray||Number(metadata?.sourceDepth??metadata?.depth)>8))return null;
 const original=rawSensorHistogramOriginal(),parentBudgetSource=host.getParentBudgetSource?.()??(original?{...original,file:fileInput}:null);
 const owner={blob:fileInput,sourceSha256:hash,width:source.width,height:source.height,parentBudgetSource},reader=await createNativeColorClient({...owner,signal,originalChannels:format==='tiff',onInvalidate,beforeRetire});
 if(signal.aborted||fileInput!==owner.blob||hash!==owner.sourceSha256||source?.width!==owner.width||source?.height!==owner.height){await reader.dispose();throw Object.assign(Error('Native colour source changed.'),{code:'CANCELLED'});}return{...reader,width:owner.width,height:owner.height};
}

let activeAnalysis='ela.classic',compositeClient=null,compositeResult=null,compositeAbort=null,compositeCleanup=Promise.resolve(),compositeDisposing=false;
const compositeRetirement=createCompositeResultRetirement();let compositeSourcePresentation=null;
const compositeMode=()=>activeAnalysis==='composite';
const individualMode=()=>!!toolCatalog[activeAnalysis];
// Exports and display reads share this client; live work owns the task status.
let parameterSession=null,parameterCommitting=false,zeroViewPresentation=null;
// ZERO view changes retain native analysis but still await a real viewport.
// This UI ticket never owns pixels, scientific caches or a worker operation.
function zeroViewCurrent(ticket=zeroViewPresentation){return !!ticket&&ticket===zeroViewPresentation&&!destroyed&&ticket.revision===revision&&ticket.imageId===imageId&&ticket.hash===hash&&activeAnalysis==='jpeg.zero'&&sourceRegionTaskIsCurrent(ticket.owner);}
// A hidden, already-produced viewport does not own global calculation activity.
// Queued native work and actual RGB reads remain busy; exports still use the ticket.
function zeroViewTaskBusy(){return !!zeroViewPresentation&&(!zeroViewPresentation.surface||zeroViewPresentation.reads>0||!host.visible||host.visible());}
function beginZeroViewPresentation(view){const ticket={revision,imageId,hash,owner:sourceRegionTaskIdentity(),view,surface:null,outputId:null,reads:0};zeroViewPresentation=ticket;$('progress').removeAttribute('value');status(autoText('Mise à jour de la vue ZERO…','Updating ZERO view…'));controls();return ticket;}
function clearZeroViewPresentation({restore=false}={}){if(!zeroViewPresentation)return false;zeroViewPresentation=null;if(restore){retireResult();presentedSurface=null;resultMeta=null;$('layer').value=previousPresentation?'result':'source';$('export-png').disabled=true;$('export-report').disabled=true;}return true;}
function finishZeroViewPresentation(surface){const ticket=zeroViewPresentation;if(!zeroViewCurrent(ticket)||ticket.surface!==surface)return;zeroViewPresentation=null;if(!progressDisplay.current&&$('progress').value!==1)$('progress').value=1;status(ticket.wholeFallback?t('done')+' · '+autoText('Analyse effectuée sur l’image originale entière ; vos zones sont conservées.','Analysis used the complete original image; your regions are kept.'):t('done'));controls();$('export-png').disabled=!result||!!result.previewOnly||parameterProvisional();$('export-report').disabled=!resultMeta||parameterProvisional();}
function zeroViewRendering(){return previousPresentation?autoText('Rendu de la vue ZERO… — vue précédente conservée','Rendering ZERO view… — previous view retained'):autoText('Rendu de la vue ZERO…','Rendering ZERO view…');}
const wholeSourceFallbackTasks=new WeakMap();
let ocrTextLayer=null,inheritedSourceRegions=null,inheritedSourceRegionsCaptured=false,pendingSourceRegions=undefined,sourceRegionsStale=false,sourceRegionsLocalOverride=false,pendingSourceRegionsLocalOverride=null,inheritedScopeFingerprint=null;
// Plot scale bounds follow the current compiled input, never a prior result crop.
let plotSourceConstraints=null,plotSourceConstraintsPending=null,plotSourceConstraintsErrorKey=null;
function plotSourceConstraintsKey(){const snapshot=sourceRegionsSnapshot(),scope=regionController?.scope;return JSON.stringify([revision,imageId,hash,source?.width,source?.height,snapshot?.fingerprint??snapshot?.revision??null,sourceRegionsLocalOverride,sourceRegionsLocalOverride?(scope?.fingerprint??null):null]);}
let nativeControlConstraints=null,nativeControlConstraintsPending=null,nativeControlConstraintsErrorKey=null;
function native16ConditionalScopeRequired(){try{return native16ScopeStateRequired();}catch{return false;}}
const nativeControlOperation=()=>['detail.wavelets','noise.blocking'].includes(activeAnalysis)||native16ConditionalScopeRequired();
function nativeControlConstraintsKey(){const snapshot=sourceRegionsSnapshot(),scope=regionController?.scope;return JSON.stringify([imageId,hash,source?.width,source?.height,activeAnalysis,snapshot?.fingerprint??snapshot?.revision??null,sourceRegionsLocalOverride,sourceRegionsLocalOverride?(scope?.fingerprint??null):null]);}
function individualSourceContext(){const full={width:source?.width,height:source?.height,byteLength:fileInput?.size,sourceFormat:sourceEncodingFormat,workingDepth:currentOperationWorkingDepth(),nativeDepth:nativeSourceSurface?16:8,nativeSurface:nativeSourceSurface,precisionCapabilities:sourcePrecisionCapabilities};if(nativeControlOperation()&&nativeControlConstraints?.key===nativeControlConstraintsKey())return{...full,nativeContexts:nativeControlConstraints.contexts};return activeAnalysis==='colors.plots'&&plotSourceConstraints?.key===plotSourceConstraintsKey()?{...full,...plotSourceConstraints.dimensions}:full;}
function adoptNativeControlConstraints(contexts,key=nativeControlConstraintsKey(),shape='identity'){if(!nativeControlOperation()||key!==nativeControlConstraintsKey())return false;nativeControlConstraintsErrorKey=null;nativeControlConstraints={key,contexts,shape};individualUI?.refreshSourceConstraints?.();return true;}
function refreshNativeControlConstraints({retry=false}={}){if(!nativeControlOperation()||!source)return Promise.resolve(false);const key=nativeControlConstraintsKey();if(nativeControlConstraints?.key===key)return Promise.resolve(true);if(nativeControlConstraintsErrorKey===key&&!retry)return Promise.resolve(false);if(nativeControlConstraintsPending?.key===key)return nativeControlConstraintsPending.promise;const owner=sourceRegionTaskIdentity(),pending={key,promise:null};pending.promise=(async()=>{try{const domain=await analysisSourceDomain(),contexts=await nativeParameterContexts({width:source.width,height:source.height,sourceSha256:hash,sourceRegionDomain:domain});if(!sourceRegionTaskIsCurrent(owner)||key!==nativeControlConstraintsKey())return false;return adoptNativeControlConstraints(contexts,key,domain?sourceRegionDomainShape(domain):'identity');}catch(error){if(sourceRegionTaskIsCurrent(owner)&&key===nativeControlConstraintsKey()){nativeControlConstraintsErrorKey=key;diagnostic({level:'warning',kind:'native.parameter.constraints.unavailable',code:error.code,message:error.message});status(t('error')+' · '+errorText(error,lang));}return false;}finally{if(nativeControlConstraintsPending===pending){nativeControlConstraintsPending=null;if(!destroyed)controls();}}})();nativeControlConstraintsPending=pending;return pending.promise;}

function adoptPlotSourceConstraints(domain,key=plotSourceConstraintsKey()){if(activeAnalysis!=='colors.plots'||!source||key!==plotSourceConstraintsKey())return false;plotSourceConstraintsErrorKey=null;plotSourceConstraints={key,dimensions:{width:domain?.width??source.width,height:domain?.height??source.height}};individualUI?.refreshSourceConstraints?.();return true;}
function refreshPlotSourceConstraints(){if(activeAnalysis!=='colors.plots'||!source||!individualUI)return Promise.resolve(false);const key=plotSourceConstraintsKey();if(plotSourceConstraints?.key===key)return Promise.resolve(true);if(plotSourceConstraintsErrorKey===key)return Promise.resolve(false);if(plotSourceConstraintsPending?.key===key)return plotSourceConstraintsPending.promise;const owner=sourceRegionTaskIdentity(),pending={key,promise:null};pending.promise=(async()=>{try{const domain=await analysisSourceDomain();if(!sourceRegionTaskIsCurrent(owner)||key!==plotSourceConstraintsKey())return false;return adoptPlotSourceConstraints(domain,key);}catch(error){if(sourceRegionTaskIsCurrent(owner)&&key===plotSourceConstraintsKey()){plotSourceConstraintsErrorKey=key;diagnostic({level:'warning',kind:'plot.constraints.unavailable',code:error.code,message:error.message});}return false;}finally{if(plotSourceConstraintsPending===pending){plotSourceConstraintsPending=null;if(!destroyed)controls();}}})();plotSourceConstraintsPending=pending;return pending.promise;}
function sourceRegionsSnapshot(){return host.sourceOnly?host.getOriginalSourceRegions?.()??null:inheritedSourceRegions;}
// Each tool owns the Original selection captured when its source is adopted.
// A captured null is deliberately whole-image, not an invitation to read a
// later Original selection when preferences are reapplied to the same source.
function captureInheritedSourceRegions(input,{sourceChanged=false}={}){if(pendingSourceRegions!==undefined||sourceChanged||!inheritedSourceRegionsCaptured){inheritedSourceRegions=structuredClone(pendingSourceRegions!==undefined?pendingSourceRegions:input.sourceRegions??null);inheritedSourceRegionsCaptured=true;inheritedScopeFingerprint=null;}pendingSourceRegions=undefined;}
async function localSourceRegionsSnapshot(){if(!sourceRegionsLocalOverride||!regionController?.scope)return sourceRegionsSnapshot();const scope=regionController.scope,{excluded}=scientificScopeRgbExclusions(scope,{nativeTextCandidates:regionController?.scientificActive?.()??true}),state=await createOriginalSourceRegionsState({sourceSha256:hash,width:source.width,height:source.height}),zone=(polygon,id,kind)=>({id,kind,enabled:true,x0:Math.min(...polygon.map(p=>p[0])),y0:Math.min(...polygon.map(p=>p[1])),x1:Math.max(...polygon.map(p=>p[0])),y1:Math.max(...polygon.map(p=>p[1])),polygon});return state.replaceZones([...(scope.regions??[]).map((r,i)=>zone(r.polygon??[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]],'local-positive-'+i,'acquisition')),...excluded.map((polygon,i)=>zone(polygon,'local-negative-'+i,'exclusion'))],{positiveMode:'selected',enabled:true});}
async function analysisSourceDomain(){const inherited=sourceRegionsSnapshot(),local=!host.sourceOnly&&sourceRegionsLocalOverride?await localSourceRegionsSnapshot():inherited;if(!local)return null;const verified=await validateOriginalSourceRegions(local,{sourceSha256:hash,width:source.width,height:source.height});return(await compileOriginalSourceRegions(verified,{ceiling:!host.sourceOnly&&sourceRegionsLocalOverride&&inherited?inherited:null})).descriptor;}
async function syncInheritedSourceRegions(){const inherited=sourceRegionsSnapshot();if(host.sourceOnly||sourceRegionsLocalOverride||!inherited||!regionController?.active()||inheritedScopeFingerprint===inherited.fingerprint)return;const owner=sourceRegionTaskIdentity(),scope=await originalBatchScientificScope({originalSourceRegions:inherited,sourceSha256:hash,width:source.width,height:source.height});if(!sourceRegionTaskIsCurrent(owner)||sourceRegionsSnapshot()!==inherited||sourceRegionsLocalOverride)throw Object.assign(Error('The tool source regions changed before adoption.'),{code:'CANCELLED'});await regionController.restore({schema:'sherloq.individual-regions/1',sourceSha256:hash,scope,excludeTexts:regionController.serialize?.().excludeTexts??false});if(!sourceRegionTaskIsCurrent(owner))throw Object.assign(Error('The tool source changed during region adoption.'),{code:'CANCELLED'});inheritedScopeFingerprint=inherited.fingerprint;regions=regionController.rectangles();renderRegions();}
// Bind each calculation to the tool-owned selection. Local edits may change
// its next task; later Original edits belong only to subsequently opened tools.
function currentCloneWindowMode(){return automaticMode()?($('automatic-clone-window-global').checked?'global':'independent'):(individualUI?.taskOptions?.().cloneWindowMode??'independent');}
async function bindSourceRegionTask(task){task={...task,workingDepth:currentOperationWorkingDepth(task.operation,task.params)};if(task.operation==='tampering.copyMove.sparse'&&task.params?.algorithm==='EfficientLoFTR'&&!task.efficientLoFtrComparison){const choice=individualUI?.taskOptions?.().efficientLoFtrComparison;if(choice)task={...task,efficientLoFtrComparison:await certifyEfficientLoFtrRoleGeometry({roles:choice.roles,sourceSha256:hash,sourceGrid:[source.width,source.height]})};}if(isCloneWindowOperation(task.operation)&&(individualMode()||automaticMode()))task={cloneWindowMode:currentCloneWindowMode(),...task};const applicability=sourceRegionApplicability(task);if(!applicability.applicable){const{sourceRegionDomain,...originalTask}=task;return{...originalTask,sourceRegionApplicability:{...applicability,originalSourceSha256:hash}};}const domain=await analysisSourceDomain();return domain?{...task,workingDepth:currentOperationWorkingDepth(task.operation,task.params,domain),sourceRegionDomain:domain}:{...task,workingDepth:currentOperationWorkingDepth(task.operation,task.params,null)};}
async function sourceDomainRestricted(){const descriptor=await analysisSourceDomain();if(!descriptor)return false;const domain=await compileOriginalSourceRegions(descriptor);return domain.countIncluded!==domain.sourceWidth*domain.sourceHeight;}
function sourceRegionSupportNotice(output){const native=nativeContextEvaluationNotice(output,lang);if(native)return native.text;const count=output?.metrics?.unanalysablePixels;if(!Number.isSafeInteger(count)||count<=0)return'';return lang==='en'?count.toLocaleString('en')+' selected pixels lack the neighbourhood needed for calculation and were not analysed.':count.toLocaleString('fr')+' pixels sélectionnés n’ont pas le voisinage nécessaire au calcul et n’ont pas été analysés.';}
function sourceRegionCompletedStatus(output){const notice=sourceRegionSupportNotice(output);return t('done')+(notice?' · '+notice:'');}
function sourceRegionTaskIdentity(){return{revision,sourceSha256:hash,imageId,file:fileInput,operation:activeAnalysis,cloneWindowMode:currentCloneWindowMode(),efficientLoFtrComparisonKey:JSON.stringify(individualUI?.taskOptions?.().efficientLoFtrComparison??null)};}
function sourceRegionTaskIsCurrent(owner){return !destroyed&&owner?.revision===revision&&owner.sourceSha256===hash&&owner.imageId===imageId&&owner.file===fileInput&&owner.operation===activeAnalysis&&(owner.cloneWindowMode??'independent')===currentCloneWindowMode()&&owner.efficientLoFtrComparisonKey===JSON.stringify(individualUI?.taskOptions?.().efficientLoFtrComparison??null);}
async function acknowledgeSourceRegionTask(task,owner=sourceRegionTaskIdentity()){if(!sourceRegionTaskIsCurrent(owner)||task?.imageId!==undefined&&task.imageId!==owner.imageId||task?.sourceRegionDomain?.snapshot?.sourceSha256&&task.sourceRegionDomain.snapshot.sourceSha256!==owner.sourceSha256)return false;if(!sourceRegionApplicability(task).applicable){sourceRegionsStale=false;return true;}let current;try{current=await analysisSourceDomain();}catch(error){if(!sourceRegionTaskIsCurrent(owner))return false;throw error;}if(!sourceRegionTaskIsCurrent(owner))return false;const fallback=wholeSourceFallbackTasks.get(task);sourceRegionsStale=fallback?fallback.sourceSha256!==hash||fallback.requestedFingerprint!==(current?.fingerprint??null):(task?.sourceRegionDomain?.fingerprint??null)!==(current?.fingerprint??null);return !sourceRegionsStale;}
function markSourceRegionsStale(){/* Already-open tools retain their captured Original selection. */}
let individualUI=null,individualClient=null,individualOpening=null,individualOpeningEpoch=-1,individualCleanup=Promise.resolve(),individualEpoch=0,individualDisposing=false,individualCancelled=false,pendingMagnifier=false,individualComputing=null;
let sherloqGeneration=0,sherloqPending=null,sherloqCurrent=null,sherloqPumping=null;const sherloqSchedule={requested:0,admitted:0,cancelled:0,published:0,discarded:0,maxActive:0,maxPending:0,events:[]};
function miniEqualization(eq){return eq?.method==='sherloq7c'&&eq.sherloq7c?.computationMode==='mini';}
function miniElaPreview(){return activeAnalysis==='ela.classic'&&!energyMode&&!synthesisState.enabled&&miniEqualization(params.equalization);}
function miniToolPreview(event){return event.field!=='equalization'&&event.policy?.kind==='pixel-proxy'&&miniEqualization(event.params?.equalization);}
function sherloqDynamic(){return activeAnalysis==='inspection.sherloq7c'||(individualMode()?individualUI?.sherloqDynamic===true:!energyMode&&!synthesisState.enabled&&params.equalization?.method==='sherloq7c');}
function sherloqEvent(kind,token,extra={}){const event={kind,generation:token?.generation,operation:activeAnalysis,at:performance.now(),requestedSnapshot:token?.requestedSnapshot,...extra};sherloqSchedule.events.push(event);if(sherloqSchedule.events.length>512)sherloqSchedule.events.shift();diagnostic({level:'info',...event,kind:'sherloq.latest.'+kind});}
function sherloqRequestState(){
 const individual=individualMode(),bundle=individual?individualUI?.serialize():null,value=structuredClone(individual?bundle?.[activeAnalysis]:params),familyValue=structuredClone(value);
 const index=equalizationMethods.findIndex(method=>method.id==='sherloq7c'),direct=activeAnalysis==='inspection.sherloq7c',equalized=value?.equalization?.method==='sherloq7c'&&index>=0;
 const revelation=direct?value?.revelation:equalized?value.equalization.values?.[index]:undefined,continuity=(direct||equalized)&&Number.isFinite(revelation);
 if(continuity){if(direct)delete familyValue.revelation;else familyValue.equalization.values[index]=null;}
 const scientific=direct?value:value?.equalization?.sherloq7c,sourceRegions=sourceRegionsSnapshot();
 // These tools can materialize an inherited selection during their first run.
 // Its source fingerprint is stable across that preparation. Local edits and
 // tools that consume a scientific scope still use the exact prepared geometry.
 const inheritedSelection=individual&&sourceRegions&&!sourceRegionsLocalOverride&&!regionController?.scientificActive();
 const context=[activeAnalysis,imageId,hash,currentWorkingDepth(),individual?individualUI?.backend?.():null,bundle?.uiOptions??null,inheritedSelection?null:regions,inheritedSelection?null:regionController?.scope?.fingerprint??null,sourceRegions?.fingerprint??null,sourceRegionsLocalOverride];
 return{signature:JSON.stringify([...context,value]),family:JSON.stringify([...context,familyValue]),continuity,requestedSnapshot:{revelation,micro:scientific?.micro,precision:scientific?.precision,maxSide:scientific?.maxSide,computationMode:scientific?.computationMode,backend:scientific?.backend}};
}
function sherloqPresentationCurrent(token){
 if(!token||token.cancelled||destroyed||!sourceRegionTaskIsCurrent(token.owner))return false;
 const current=sherloqRequestState();return token.family===current.family&&(token.generation===sherloqGeneration||token.continuity&&current.continuity);
}
function bindSherloqTask(task,owner){
 const token=sherloqCurrent;if(!token||token.cancelled||!task?.id||!sourceRegionTaskIsCurrent(owner)||token.family!==sherloqRequestState().family)return false;
 // runNow's own invalidate advances revision. Rebind only at its guarded
 // submitted-task snapshot; every other Original/operation guard stays exact.
 if(!sourceRegionTaskIsCurrent({...token.owner,revision:owner.revision}))return false;
 token.owner=owner;token.taskId=task.id;return true;
}
function settleSherloqPaint(token,presented,reason){
 if(!token||token.paintSettled)return;token.paintSettled=true;token.paintPresented=presented;clearTimeout(token.paintTimer);token.paintTimer=null;const resolve=token.resolvePaint;token.resolvePaint=null;resolve?.(presented);if(reason)sherloqEvent('presentation-skipped',token,{reason});
}
function cancelSherloqPresentation(token){if(!token)return;token.cancelled=true;settleSherloqPaint(token,false,'cancelled');}
function acknowledgeSherloqPaint(surface){
 const token=surface?.sherloqToken;if(token!==sherloqCurrent||!sherloqPresentationCurrent(token)||surface!==result||surface!==presentedSurface)return;
 settleSherloqPaint(token,true);sherloqEvent('presentation-ack',token,{resultId:resultMeta?.id,finalCurrent:token.generation===sherloqGeneration&&!sherloqPending});
}
function waitSherloqPaint(token){
 if(token.paintSettled)return Promise.resolve(token.paintPresented);
 return new Promise(resolve=>{token.resolvePaint=resolve;const check=()=>{if(token.paintSettled)return;if(!sherloqPresentationCurrent(token)){settleSherloqPaint(token,false,'revoked');return;}if(document.hidden===true||host.visible&&!host.visible()){settleSherloqPaint(token,false,'hidden');return;}if(selectedSurface()!==result){settleSherloqPaint(token,false,'not-selected');return;}token.paintTimer=setTimeout(check,50);};check();});
}
function requestSherloq(options={}){
 if(destroyed||!fileInput)return Promise.resolve();const state=sherloqRequestState();if(options.elaRevelationPreview)state.signature+='/proxy';
 if(sherloqPending?.signature===state.signature&&sherloqPending.file===fileInput)return sherloqPumping??Promise.resolve();
 if(!sherloqPending&&sherloqCurrent?.signature===state.signature&&!sherloqCurrent.cancelled&&sherloqCurrent.file===fileInput){
  if(!miniElaPreview()||!elaParameterDraft||!elaPreviewCommit)return sherloqPumping??Promise.resolve();
  // A second gesture can return to the exact settings already in flight.
  // Only release its committed draft while that same job can still deliver.
  // A retired result awaiting paint needs a fresh submission instead.
  if(busy&&!result&&!resultMeta&&(!sherloqCurrent.taskId||sourceRegionTaskIsCurrent(sherloqCurrent.owner))){
   elaParameterDraft=false;elaPreviewCommit=false;elaParameterKind=null;controls();
   return sherloqPumping??Promise.resolve();
  }
 }
 const generation=++sherloqGeneration,compatible=sherloqCurrent&&!sherloqCurrent.cancelled&&sherloqCurrent.continuity&&state.continuity&&sherloqCurrent.family===state.family&&sourceRegionTaskIsCurrent(sherloqCurrent.owner);
 if(sherloqCurrent&&!sherloqCurrent.cancelled&&!compatible){cancelSherloqPresentation(sherloqCurrent);sherloqSchedule.cancelled++;revision++;individualCancelled=true;individualClient?.cancel();if(worker)worker.postMessage({action:'cancel'});sherloqEvent('cancel',sherloqCurrent,{replacement:generation});}
 const token={generation,...state,options,file:fileInput,owner:sourceRegionTaskIdentity(),requestedAt:performance.now()};sherloqPending=token;sherloqSchedule.requested++;sherloqSchedule.maxPending=Math.max(sherloqSchedule.maxPending,1);sherloqEvent('requested',token);
 if(!sherloqPumping){sherloqPumping=(async()=>{try{while(sherloqPending&&!destroyed){while((busy||energyViewBusy||elaPreviewBusy)&&!destroyed)await new Promise(resolve=>setTimeout(resolve,8));if(destroyed)break;const job=sherloqPending;if(!job)break;sherloqPending=null;sherloqCurrent=job;sherloqSchedule.admitted++;sherloqSchedule.maxActive=Math.max(sherloqSchedule.maxActive,1);sherloqEvent('admitted',job);try{await runNow(job.options);const current=sherloqPresentationCurrent(job);if(current&&job.taskId&&resultMeta?.id===job.taskId&&resultMeta?.status!=='error'&&resultMeta?.status!=='cancelled'&&result){sherloqSchedule.published++;sherloqSchedule.lastLatencyMs=performance.now()-job.requestedAt;sherloqEvent('published',job,{latencyMs:sherloqSchedule.lastLatencyMs,resultId:resultMeta.id,finalCurrent:job.generation===sherloqGeneration&&!sherloqPending});await waitSherloqPaint(job);}else{sherloqSchedule.discarded++;sherloqEvent('discarded',job);}}finally{settleSherloqPaint(job,false);if(job.file===fileInput)busy=false;if(sherloqCurrent===job)sherloqCurrent=null;controls();}}}finally{sherloqPumping=null;}})();}return sherloqPumping;
}

function stopIndividual({keepClient=false}={}){clearZeroViewPresentation();ocrTextLayer?.clear();parameterSession?.reset('tool-change',{restoreResult:false});regionController?.cancel();individualComputing=null;pointerLoupe?.cancelImage();if(keepClient&&individualClient&&!individualDisposing){individualClient.cancel();individualUI?.invalidateResult();return;}individualEpoch++;const client=individualClient;if(client){individualDisposing=true;individualCleanup=retirePanelClient('individual',client);void individualCleanup.catch(error=>console.warn('Tool cleanup:',error));}individualClient=null;individualUI?.invalidateResult();}
const automaticMode=()=>['analysis.complete','analysis.clones'].includes(activeAnalysis);
let automaticOpening=null,automaticOpeningEpoch=-1,automaticEpoch=0,automaticDisposing=false,automaticPauseRequested=false,automaticPresentationDraft=false,automaticGesture=null,automaticGestureVersion=0,automaticD2Gesture=null,automaticD2Preview=null;
let automaticSubmittedContext=null;
function automaticCurrentSourceContext(){if(!automaticMode()||!fileInput||!source)return null;return automaticSourceContext({operation:activeAnalysis,cloneWindowMode:currentCloneWindowMode(),imageId,sourceSha256:hash,revision,width:source.width,height:source.height,ceilingFingerprint:sourceRegionsSnapshot()?.fingerprint??null,scopeFingerprint:regionController?.active()?regionController.scope?.fingerprint??null:null,selection:automaticSelection(source.width,source.height,regions.filter(r=>r.kind!=='exclusion'),$('automatic-scope').value)});}
let automaticElaContextControl;
let automaticClient=null,automaticCleanup=Promise.resolve(),automaticProgress=null,automaticSnapshot=null,automaticStarted=0,automaticClock=null,automaticDisplayRevision=0;
function stopAutomatic(keepClient=false){
 const reuse=keepClient&&!busy&&!destroyed&&!automaticOpening&&!automaticDisposing&&!exportController&&
  !exportOwners.pending&&automaticClient?.canReuseForSource?.($('compute-profile').value);
 revokeAutomaticOpacityPreview();automaticSubmittedContext=null;automaticD2Gesture?.reset('cancel');automaticD2Preview?.reset('cancel');automaticGesture?.reset('cancel');automaticPauseRequested=false;automaticProgress=automaticSnapshot=null;automaticStarted=0;automaticPresentationDraft=false;automaticGestureVersion++;
 clearInterval(automaticClock);automaticClock=null;
 if(reuse)return;
 automaticEpoch++;
 const client=automaticClient;if(client){automaticDisposing=true;automaticCleanup=retirePanelClient('automatic',client);void automaticCleanup.catch(error=>console.warn('Automatic cleanup:',error));}automaticClient=null;}

function scheduleCompositeRetirement(){compositeCleanup=compositeRetirement.drain();void compositeCleanup.catch(error=>console.warn('Composite cleanup:',error));return compositeCleanup;}
function releaseCompositeResult(){if(compositeResult&&compositeClient){compositeRetirement.retainResult(compositeClient,compositeResult,compositeSourcePresentation);compositeResult=null;compositeSourcePresentation=null;scheduleCompositeRetirement();}}
function stopComposite(){compositeAbort?.abort();compositeAbort=null;releaseCompositeResult();const client=compositeClient;compositeClient=null;compositeRetirement.retainClient(client);compositeDisposing=true;const cleanup=scheduleCompositeRetirement();void cleanup.then(()=>{compositeDisposing=false;},()=>{});} 
let energyUI=null,energyHistogramUI=null,energyHistogramJob=null,energyHistogramQueued=null,energyHistogramVersion=0,energyHistogramKey='',elaMode='classic',energyMode=false,energyViewRevision=0,energyViewBusy=false,energyViewQueued=false,energyViewPreview=null,energyPreviewed=false,autoRunTimer=null;
let lastScientificEnergy=null,lastScientificClassic=null,elaParameterDraft=false,elaPreviewBusy=false,elaPreviewQueued=null,elaPreviewVersion=0,elaPreviewEpoch=0,elaPreviewCommit=false,elaParameterKind=null;
const classicGestures=[];
const displayAdaptive=createAdaptivePreview();let elaAdaptiveFeedback=null;
const localPreviewContinuity=createPreviewContinuity();let localPreviewFlight=null;
function observePreviewPresentation(surface,metrics){if(surface&&metrics?.adaptivePreview)surface.adaptiveMetrics=metrics;}
// Local publication proof only. Past feedback alone cannot prove that a proxy
// still owns the actual visible surface or that its report-rAF has completed.
function captureFrequencyPreviewPublication(event,{signal,sessionEpoch,client,taskOwner,rev,nativeSource,intention}={}){
 const surface=result,metrics=surface?.adaptiveMetrics,feedback=elaAdaptiveFeedback,original=nativeSource,field=intention?.field,toolId=intention?.toolId,gestureEpoch=intention?.gestureEpoch,controlRequestId=intention?.controlRequestId;
 const current=()=>{
  try{return event.operation==='detail.frequency'&&event.field===field&&event.toolId===toolId&&event.gestureEpoch===gestureEpoch&&event.controlRequestId===controlRequestId&&event.continuous===true&&!destroyed&&!busy&&!!fileInput&&!sourceRegionsStale&&!signal?.aborted&&parameterSession?.active===true&&parameterSession.pending===true&&parameterSession.epoch===sessionEpoch&&event.toolId===activeAnalysis&&revision===rev&&individualClient===client&&client?.source===original&&!!original&&taskOwner?.isCurrent()===true&&event.completedPreviewCurrent?.()===true&&result===surface&&presentedSurface===surface&&!!surface&&surface.adaptiveMetrics===metrics&&surface.adaptiveReportPending!==true&&surface.adaptiveReported===metrics&&(!surface.parameterPreviewCurrent||surface.parameterPreviewCurrent()===true)&&elaAdaptiveFeedback===feedback;}catch{return false;}
 };
 if(!current()||metrics?.operation!=='detail.frequency'||feedback?.schema!=='frequency-preview-feedback/3')return null;
 const adaptive=metrics.adaptivePreview,token=adaptive?.token,geometry=feedback.paintedGeometry;
 if(!isFrequencyPreviewToken(token)||feedback.scope!==token.scope||feedback.key!==token.key||feedback.environment!==token.environment||feedback.calibration?.lastPaintedId!==token.id||geometry?.sourceId!==metrics.derivedSourceId||typeof geometry.ownerKey!=='string'||!geometry.ownerKey||geometry.ownerKey.length>160||typeof geometry.sourceId!=='string'||!geometry.sourceId||geometry.sourceId.length>160||!Array.isArray(metrics.inputDimensions)||metrics.inputDimensions[0]!==geometry.width||metrics.inputDimensions[1]!==geometry.height)return null;
 const domain=taskOwner.task?.sourceRegionDomain,identity=domain?[original.sha256??original.id,domain.fingerprint]:original.sha256??original.id;
 if(JSON.stringify(metrics.sourceIdentity)!==JSON.stringify(identity))return null;
 return{schema:'frequency-publication-owner/1',operation:event.operation,field:event.field,gestureEpoch:event.gestureEpoch,controlRequestId:event.controlRequestId,sourceIdentity:structuredClone(identity),sourceId:geometry.sourceId,ownerKey:geometry.ownerKey,width:geometry.width,height:geometry.height,scope:token.scope,environment:token.environment,paintId:token.id,pendingPublication:false,isCurrent:current};
}
const nativeParameterPresentations=new WeakMap();let nativeParameterPresentationId=0;
// Exact native previews have no adaptive token. This record only identifies
// a local draw/rAF receipt; it never owns pixels, a lane or resource credits.
function captureNativeParameterPresentation(answer,event,{signal,isCurrent,calculatedEpoch}={}){
 try{
  const metrics=answer?.metrics,session=parameterSession,epoch=calculatedEpoch,currentEpoch=session?.epoch;
  if(!answer?.pixels||answer.exact!==true||event.policy?.kind!=='retained'||event.policy?.strategy!=='clones'||!['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(event.operation)||answer.operation!==event.operation||metrics?.nativePresentation!==true||metrics.retainedNativeTables!==true||metrics.nativeAnalysisCalls!==0||metrics.inferenceCalls!==0||!Number.isFinite(metrics.totalMs)||metrics.totalMs<0||!Number.isSafeInteger(metrics.maximumFramePixels)||metrics.maximumFramePixels<1||!signal||signal.aborted||!Number.isSafeInteger(epoch)||!Number.isSafeInteger(currentEpoch)||typeof isCurrent!=='function'||isCurrent()!==true)return null;
  const owner=sourceRegionTaskIdentity(),sourceOwner=source,client=individualClient,basis=client?.result;
  if(!sourceOwner||!client||!basis)return null;
  const identity=parameterGestureIdentity(event),input=identity.lastAdmittedInput;
  return {id:++nativeParameterPresentationId,epoch,currentEpoch:()=>session.epoch,operation:event.operation,field:event.field,identity,source:{sourceSha256:owner.sourceSha256,imageId:owner.imageId,revision:owner.revision,cloneWindowMode:owner.cloneWindowMode,domainFingerprint:answer.sourceRegionDomain?.fingerprint??null},dimensions:[answer.pixels.width,answer.pixels.height],frameReadyAt:performance.now(),inputAt:input?.clock==='performance.now'&&Number.isFinite(input.observedAt)?input.observedAt:null,metrics:Object.freeze({nativeAnalysisCalls:metrics.nativeAnalysisCalls,inferenceCalls:metrics.inferenceCalls,retainedNativeTables:metrics.retainedNativeTables,nativePresentation:metrics.nativePresentation,totalMs:metrics.totalMs,maximumFramePixels:metrics.maximumFramePixels}),current:()=>!signal.aborted&&!destroyed&&!sourceRegionsStale&&source===sourceOwner&&individualClient===client&&client.result===basis&&parameterSession===session&&isCurrent()===true&&sourceRegionTaskIsCurrent(owner),pending:false,reported:false};
 }catch{return null;}
}
function reportNativeParameterPresentation(surface){
 const record=nativeParameterPresentations.get(surface);if(!record||record.pending||record.reported)return;
 try{
  if(!record.current()||surface!==result||surface!==presentedSurface)return;
  record.pending=true;const drawReturnedAt=performance.now();
  requestAnimationFrame(()=>{record.pending=false;try{
   if(nativeParameterPresentations.get(surface)!==record||record.reported||!record.current()||surface!==result||surface!==presentedSurface)return;
   record.reported=true;const observedAt=performance.now();
   diagnostic({level:'info',kind:'parameter-preview.native-presented',receipt:'guarded-draw-raf/1',presentationId:record.id,previewEpoch:record.epoch,calculatedPreviewEpoch:record.epoch,currentPreviewEpoch:record.currentEpoch(),operation:record.operation,field:record.field,exact:true,metrics:record.metrics,...record.identity,source:record.source,dimensions:record.dimensions,frameReadyAt:record.frameReadyAt,drawReturnedAt,observedAt,observedWallTime:Date.now(),clock:'performance.now',inputToReceiptMs:record.inputAt!==null&&record.inputAt<=observedAt?observedAt-record.inputAt:null,drawToReceiptMs:Math.max(0,observedAt-drawReturnedAt),resourceAcknowledged:false,compositorAcknowledged:false});
  }catch{}});
 }catch{record.pending=false;}
}
// Local presentation acknowledgement only, not a compositor/resource ACK.
// One waiter belongs to this frame and existing preview signal. It cannot
// retain a lane indefinitely when hidden, revoked, replaced or never painted.
function waitForParameterPreviewPaint(surface,{signal,isCurrent=()=>true}={}){
 if(!signal||signal.aborted)return Promise.resolve({presented:false,reason:'revoked'});
 return new Promise(resolve=>{let settled=false,timer;const finish=answer=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);if(surface.parameterPreviewPainted===finish)delete surface.parameterPreviewPainted;let current=false;try{current=!signal.aborted&&isCurrent()===true&&surface===result&&surface===presentedSurface;}catch{}resolve(current&&answer?.presented===true?answer:{presented:false,reason:answer?.reason??'not-current'});},abort=()=>finish({presented:false,reason:'revoked'});
  surface.parameterPreviewPainted=finish;signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>finish({presented:false,reason:'paint-not-received-within-fallback-window'}),200);
 });
}
function reportPresentedPreview(surface){
 reportNativeParameterPresentation(surface);
 if(!surface?.adaptiveMetrics||surface.adaptiveReportPending||surface.adaptiveReported===surface.adaptiveMetrics)return;
 const metrics=surface.adaptiveMetrics;surface.adaptiveReportPending=true;
 requestAnimationFrame(()=>{surface.adaptiveReportPending=false;if(destroyed||surface!==result||surface!==presentedSurface||surface.adaptiveMetrics!==metrics||surface.parameterPreviewCurrent&&surface.parameterPreviewCurrent()!==true){surface.parameterPreviewPainted?.({presented:false,reason:'surface-changed-before-paint-report'});return;}surface.adaptiveReported=metrics;const feedback=reportAdaptivePreviewPresented(metrics,{presentedAt:Date.now()});if(feedback){elaAdaptiveFeedback=feedback;diagnostic({level:'info',kind:'parameter-preview.adaptive',metrics:feedback});}surface.parameterPreviewPainted?.({presented:true,feedback});});
}

const parameterProvisional=()=>!!zeroViewPresentation||!!parameterSession?.pending||!!individualUI?.interactivePending||automaticPresentationDraft||!!automaticD2Preview?.pending;
const elaProvisional=()=>!!bitDrag||!!result?.display?.elaRevelationPreview||elaParameterDraft||elaPreviewBusy||elaPreviewCommit||energyViewBusy||energyPreviewed;
function individualComparisonRectangles(){
 const local=regions.filter(r=>r.kind!=='exclusion');
 if(activeAnalysis!=='tampering.copyMove.sparse'||$('tool-param-algorithm')?.value!==JSON.stringify('EfficientLoFTR'))return local;
 const snapshot=sourceRegionsSnapshot(),inherited=!sourceRegionsLocalOverride&&snapshot?.enabled&&snapshot.positiveMode==='selected';
 const current=inherited&&source&&snapshot.sourceSha256===hash&&snapshot.width===source.width&&snapshot.height===source.height;
 const choices=inherited?(current?snapshot.zones.filter(r=>r.enabled&&r.kind==='acquisition'):[]):local;
 return choices.map(r=>{const geometry=r.originalGeometry,id=r.id??geometry?.id??geometry?.zoneId;return{...r,...(typeof id==='string'&&id?{id}:{}),...(inherited&&!geometry?{originalGeometry:{x0:r.x0,y0:r.y0,x1:r.x1,y1:r.y1,polygon:r.polygon}}:{})};});
}
function comparisonRunNotice(){return individualMode()?individualUI?.comparisonRunNotice?.(individualComparisonRectangles())??'':'';}
// Start the initial calculation as soon as the first frame allows it.
// An intervening parameter edit keeps the ordinary settling delay.
let initialAnalysisPending=false;
function settleOpeningChoice(){
 // A tool that waits for explicit settings or regions starts an independent
 // command when the user eventually presses Calculate.
 if(!initialAnalysisPending&&autoRunTimer==null&&!progressDisplay.current&&!busy)host.openingManual?.();
}
function queueAnalysis({completedNativePreview=false,restoreDepthResult=false,delayMs=250,initialInput=false}={}){
 if(localChannelHistogram?.handlesAnalysis){localChannelHistogram.refresh();return;}
 clearTimeout(autoRunTimer);autoRunTimer=null;
 if(!fileInput||host.sourceOnly||host.tutorial||$('app').classList.contains('original-mode')||parameterSession?.pending&&!parameterCommitting)return;
 if(restoreDepthResult&&individualMode()&&finalDepthResultEnabled()&&!busy&&!energyViewBusy&&!elaPreviewBusy){
  const owner=sourceRegionTaskIdentity();
  // Lookup is immediate and may only re-adopt an already completed final.
  // A miss returns to the existing automatic/explicit Calculate policy.
  void runIndividual({restoreDepthResult:true,restoreDepthOnly:true}).then(answer=>{
   if(answer?.depthRestorationMiss&&sourceRegionTaskIsCurrent(owner))queueAnalysis();
  }).catch(error=>{if(!sourceRegionTaskIsCurrent(owner))return;diagnostic({level:'warning',kind:'depth-restoration.failed',code:error.code,message:error.message});status(t('error')+' · '+errorText(error,lang));});return;
 }
 if(firstSourceFrame.requestAnalysis(source)){initialAnalysisPending=initialInput;return;}
 if(localMagnifier()&&!nativeMagnifierCoreEnabled()){pendingMagnifier=false;refreshLocalMagnifier();return;}
 if(localMagnifier()&&nativeMagnifierCoreEnabled()){pointerLoupe?.set(effectiveLoupe());individualUI?.setOriginal(true);$('layer').value='source';}
 if(busy||energyViewBusy||elaPreviewBusy){if(activeAnalysis==='inspection.magnifier')pendingMagnifier=true;return;}
 pendingMagnifier=false;
 const comparisonNotice=comparisonRunNotice();if(comparisonNotice){status(comparisonNotice);return;}
 // Clone and region workflows keep their explicit Calculate action.
 if(activeAnalysis==='ai.clones.d2prl'||!['colors.pca','inspection.magnifier'].includes(activeAnalysis)&&(regionController?.scientificActive?.()??regionController?.active())){status(autoText('Choisissez les réglages et les zones, puis cliquez sur Calculer.','Choose the settings and regions, then click Calculate.'));return;}
 if(individualMode()&&!individualUI?.canRun(individualComparisonRectangles()))return;
 const queuedTool=activeAnalysis,queuedOperation=individualMode()?individualUI?.operation():activeAnalysis;
 autoRunTimer=setTimeout(async()=>{
  autoRunTimer=null;
  if(queuedTool!==activeAnalysis||queuedOperation!==(individualMode()?individualUI?.operation():activeAnalysis)||parameterSession?.pending||!fileInput||busy||energyViewBusy||elaPreviewBusy||drawing)return;
  if(queuedOperation==='inspection.magnifier'){
   const owner=sourceRegionTaskIdentity(),scope=regionController?.scope,inherited=sourceRegionsSnapshot(),local=sourceRegionsLocalOverride,effects=JSON.stringify(loupeEffectsContext());let restricted;
   try{restricted=magnifierBoundsRestricted(individualUI.params(regions.filter(r=>r.kind!=='exclusion')))||await sourceDomainRestricted();}catch(error){if(sourceRegionTaskIsCurrent(owner))status(t('error')+' · '+errorText(error,lang));return;}
   if(!sourceRegionTaskIsCurrent(owner)||scope!==regionController?.scope||inherited!==sourceRegionsSnapshot()||local!==sourceRegionsLocalOverride||effects!==JSON.stringify(loupeEffectsContext())||parameterSession?.pending||busy||energyViewBusy||elaPreviewBusy||drawing)return;
   if(restricted){status(autoText('Choisissez les réglages et les zones, puis cliquez sur Calculer.','Choose the settings and regions, then click Calculate.'));return;}
  }
  if(queuedOperation!=='jpeg.multiple'){void run({restoreDepthResult});return;}
  const file=fileInput,sourceIdentity=source,sourceRevision=revision,contextKey=plotSourceConstraintsKey();
  const current=()=>!destroyed&&queuedTool===activeAnalysis&&queuedOperation===(individualMode()?individualUI?.operation():activeAnalysis)&&file===fileInput&&sourceIdentity===source&&sourceRevision===revision&&contextKey===plotSourceConstraintsKey()&&!parameterSession?.pending&&!busy&&!energyViewBusy&&!elaPreviewBusy&&!drawing;
  if(!file||!current())return;
  if(queuedOperation==='jpeg.multiple'){
   let eligibility;try{eligibility=await jpegDctAutomaticPreflight({operation:queuedOperation,file,isRestricted:sourceDomainRestricted,isCurrent:current});}catch{if(current())host.openingCancelled?.();if(current())status(autoText('Impossible de vérifier le fichier JPEG original pour le calcul automatique.','The original JPEG file could not be checked for automatic calculation.'));return;}
   if(!current()||eligibility.obsolete)return;
   if(!eligibility.allowed){host.openingCancelled?.();status(eligibility.reason==='whole-original-required'?autoText('Cliquez sur Calculer pour analyser les blocs DCT entièrement admis dans les zones sélectionnées du JPEG original.','Click Calculate to analyse fully admitted DCT blocks in the selected regions of the original JPEG.'):autoText('Les coefficients DCT nécessitent un JPEG original. Choisissez la courbe de recompression pour cette image.','DCT coefficients require an original JPEG. Choose the recompression curve for this image.'));return;}
  }
  if(current())void run({restoreDepthResult});
 },completedNativePreview?0:delayMs);
 host.changed?.();
}

let layouts=null,profiles=[],pendingSettings=null,settingsReady=false;
let lang=new URLSearchParams(location.hash.slice(1)).get('lang')==='en'?'en':'fr';
let sourceEncodingFormat=null;
let source=null,result=null,fileInput=null,imageId='',hash='',expectedHash='',regions=[],revision=0,worker=null,loaded=false,busy=false,pending=new Map(),seq=0;
let openingDisplay=null,openingInteraction=null,firstToolFrameReported=false;
let previousPresentation=null,presentedSurface=null,comparingOriginal=false,comparisonSource=null,comparisonBase=null,sourceRegionComparison=null,sourceRegionDisplayDomain=null;
let loupeComparisonFrame=null,loupeComparisonCurrent=null,loupeComparisonCamera=null;
let individualPresentationSizing=null;
function currentIndividualSizing(){return individualPresentationSizing?.sourceSha256===hash&&individualPresentationSizing.operation===activeAnalysis?individualPresentationSizing:null;}
const retainedDisplayReads=createRetainedDisplayReadOwner({capture:()=>({surface:result,revision,current:captureIndividualHeldPreviewOwner()}),isCurrent:owner=>!destroyed&&result===owner.surface&&revision===owner.revision&&owner.current()});
const sourceRegionPresentationSpaces=new WeakMap();
let panelResidency;
let destroyed=false;let regionController=null,regionParent=null,pendingScientificRegions=null;
const firstSourceFrame=createFirstSourceFrameGate({isCurrent:owner=>!destroyed&&source===owner.source&&fileInput===owner.file&&imageId===owner.imageId&&hash===owner.hash,onReady:owner=>{
 const immediate=initialAnalysisPending;
 initialAnalysisPending=false;
 controls();
 if(owner.analysisRequested)queueAnalysis(immediate?{delayMs:0}:undefined);
 if(immediate)settleOpeningChoice();
},onPresented:owner=>{
 sourceMeter?.painted();sourceMeter=null;
 host.onSourcePresented?.({imageId:owner.imageId,sourceSha256:owner.hash});
}});
function sourceFrameVisibilityChanged(){progressDisplay.refresh();if(host.visible?.())panelResidency?.visible();else panelResidency?.hidden();syncChannelHistogram(activeAnalysis==='inspection.histogram'&&!document.hidden&&(!host.visible||host.visible()));if(host.visible&&!host.visible())firstSourceFrame.background(source);visiblePreviewPreparation?.update();}
let preparedMagnifierPaintTicket=null;const acknowledgedToolFrames=new WeakSet();
function reportPreparedMagnifierPainted(surface){
 const input=source,id=imageId,sha=hash,operation=activeAnalysis,owner=presentedFrameOwners.get(surface),current=()=>source===input&&imageId===id&&hash===sha&&activeAnalysis===operation&&surface===result&&surface===presentedSurface&&!surface?.previewOnly&&!surface?.openingPresentation&&owner?.()===true,releaseFirst=()=>operation==='inspection.magnifier'&&(resultMeta?.ui?.presentation==='shared prepared loupe image'||nativeMagnifierPublished())&&firstSourceFrame.pending(input);
 if(!current()||acknowledgedToolFrames.has(surface)&&!releaseFirst())return;
 if(preparedMagnifierPaintTicket?.surface===surface&&preparedMagnifierPaintTicket.source===input)return;
 const previous=preparedMagnifierPaintTicket;if(previous?.frame!==undefined)cancelAnimationFrame(previous.frame);if(previous?.task!==undefined)clearTimeout(previous.task);
 const ticket={source:input,surface};preparedMagnifierPaintTicket=ticket;
 ticket.frame=requestAnimationFrame(()=>{ticket.frame=undefined;if(preparedMagnifierPaintTicket!==ticket)return;if(!current()){preparedMagnifierPaintTicket=null;return;}ticket.task=setTimeout(()=>{ticket.task=undefined;if(preparedMagnifierPaintTicket!==ticket)return;preparedMagnifierPaintTicket=null;if(!current())return;if(!acknowledgedToolFrames.has(surface)){acknowledgedToolFrames.add(surface);host.onToolPresented?.({imageId:id,sourceSha256:sha,operation,resultId:surface.id??resultMeta?.id});}if(surface?.sherloqToken)acknowledgeSherloqPaint(surface);if(current()&&releaseFirst())firstSourceFrame.background(input);},0);});
}
function presentedLoupeSource(view){
 if(!view||view!==comparisonSource||!localMagnifier()||!source||!fileInput||!hash||!imageId)return false;
 const shared=host.sourceInput?.();
 return !!shared&&shared.source===comparisonBase&&shared.file===fileInput&&
  shared.imageId===imageId&&shared.hash===hash;
}
function beginSourceFrame(){if(!host.managed){firstSourceFrame.clear();return;}firstSourceFrame.begin({source,file:fileInput,imageId,hash});sourceFrameVisibilityChanged();}
let pointerLoupe=null,loupeSettings={...loupeDefaults};
let zoom=1,offset={x:0,y:0},fittedCamera=null,drawing=false,draft=null,pointers=new Map(),gesture=null;
const phonePanel=resolveWorkerProfile('maximum').workingSet?.form==='phone';
const uiRGBBudget=Math.floor(resolveComputeProfile('aggressive').memoryBudgetBytes/3);
const tileCache=new TileCache(Math.min((navigator.deviceMemory&&navigator.deviceMemory<=4?32:128)*1024**2,Math.max(16*1024**2,Math.floor(uiRGBBudget/4))),scheduleDraw);
let exportController=null,storageEstimate=null,parameterWorkerPreparation=null,parameterWorkerBase=null,visiblePreviewPreparation=null,previewInputActive=false;
function preparePaintedParameterWorker(surface){
 const ticket=parameterWorkerPreparation;if(!ticket||ticket.surface!==surface||busy||exportController)return;
 if(!ticket.isCurrent()){parameterWorkerPreparation=null;return;}if(parameterSession?.pending||individualUI?.interactiveActive||individualUI?.interactivePending||drawing)return;parameterWorkerPreparation=null;
 visiblePreviewPreparation?.update();
}
function warmAdoptedParameterWorker(client,task,output,{owner,revision:rev}={}){
 if(!supportsParameterPreviewPreparation(task?.operation))return;
 const nativeSource=client.source,panelSource=source,file=fileInput,current=()=>!destroyed&&!panelDisposal&&!individualCancelled&&!sourceRegionsStale&&client===individualClient&&client.source===nativeSource&&client.result===output&&source===panelSource&&fileInput===file&&revision===rev&&activeAnalysis===task.operation&&sourceRegionTaskIsCurrent(owner);
 if(!current())return;
 parameterWorkerBase={client,task,output,source:nativeSource,panelSource,file,isCurrent:current};visiblePreviewPreparation?.update();
}
function rearmParameterWorkerAfterExport({client,source:clientSource,result:output}={}){
 const ticket=parameterWorkerBase;if(!ticket||ticket.client!==client||ticket.source!==clientSource||ticket.output!==output)return;
 parameterWorkerPreparation=ticket;visiblePreviewPreparation?.invalidate();scheduleDraw();
}
const temporarySessions=new Map();
const errorJournal=createErrorJournal();let lastIndividualProgress=null;
// Display only. Never pass the optional profile field into the scientific solver.
let radicalOn=false,radicalBits=elabitrateParams().removed,radicalUI,bitDrag=null;
function radicalActive(){return radicalOn&&experimentalRecompressionEnabled()&&!energyMode;}
function saveRadical(p){return radicalOn?{...p,radicalisation:{removed:radicalBits}}:p;}
function loadRadical(p){
 const {radicalisation,...base}=p;
 radicalOn=!!radicalisation;
 radicalBits=elabitrateParams(radicalisation).removed;
 syncRadicalisation();
 return base;
}
function elaView(display,options){
 const d=radicalDisplay(display);
 if(!options.elaRevelationPreview)return d;
 // Resample the prepared SHERLOQ surface only. Do not change solver geometry.
 return {...d,elaRevelationPreview:true,maximumDisplayPixels:Math.min(d.maximumDisplayPixels??Infinity,512*512)};
}
function radicalDisplay(display){
 return radicalActive()?{...display,radicalisation:{removed:radicalBits}}:display;
}
function radicalReport(){
 if(!resultMeta?.ui||resultMeta.operation!=='ela.classic')return;
 if(radicalActive())resultMeta.ui.postProcessing={operation:'ela.bitrate',params:{removed:radicalBits},input:'ela.classic.rgb8'};
 else delete resultMeta.ui.postProcessing;
}
function syncRadicalisation(){
 if(!radicalUI)return;
 const {button,tip,bar,text,slider,value}=radicalUI;
 const available=experimentalRecompressionEnabled()&&!host.tutorial;
 button.hidden=!available;
 bar.hidden=!available||!radicalOn;
 button.disabled=busy||!!result?.display?.elaRevelationPreview||elaParameterDraft||!!exportController||elaPreviewCommit;
 slider.disabled=button.disabled;
 button.textContent=autoText('Radicalisation','Radicalization');
 button.setAttribute('aria-pressed',String(radicalOn));
 button.style.background=radicalOn?'#ffd18a':'';
 button.style.color=radicalOn?'#271704':'';
 tip.textContent=autoText('L’analyse du dernier bit s’applique à la sortie de l’ELA, après l’égalisation éventuelle. Le curseur règle le nombre de bits retirés.', 'Last Bit Analysis runs on the ELA output after any equalization. The slider sets the number of bits removed.');
 text.textContent=autoText('Bits retirés','Bits removed');
 if(!available)radicalUI.hide();
 if(Number(slider.value)!==radicalBits)slider.value=radicalBits;
 value.textContent=radicalBits.toFixed(1).replace('.',lang==='fr'?',':'.');
 slider.setAttribute('aria-valuetext',value.textContent);
}
function radicalDraft(pixels,hist){
 const bytes=pixels.data;
 if(!hist){
  hist=new Float64Array(256);
  for(let i=0;i<bytes.length;i++)hist[bytes[i]]++;
 }
 const {lut}=elabitrateNormalize(hist,{removed:radicalBits}),data=new Uint8Array(bytes.length);
 for(let i=0;i<data.length;i++)data[i]=lut[bytes[i]];
 return {...pixels,data};
}
function radicalBase(){
 if(!result?.display||result.previewOnly||resultMeta?.operation!=='ela.classic')return null;
 const {radicalisation,...base}=result.display;
 return {base,token:result.sherloqToken,current:captureElaHeldOwner(),meter:pendingElaFrames.get(result)};
}
function showRadical(ticket){
 if(!ticket?.current())return;
 const next=remoteSurface(radicalDisplay(ticket.base));
 if(ticket.token)next.sherloqToken=ticket.token;
 retireResult();result=next;radicalReport();
 $('provenance').textContent=JSON.stringify(resultMeta,null,2);
 draw();
 if(ticket.meter&&ticket.meter===progressDisplay.current&&result===next)awaitResultFrame(ticket.meter);
 controls();host.changed?.();
}
function forgetBits(){if(bitDrag?.frame)cancelAnimationFrame(bitDrag.frame);bitDrag=null;}
function finishBits(){
 const ticket=bitDrag;forgetBits();
 if(ticket)showRadical(ticket);
 persistSettings();
}
// Read one bounded, unfiltered frame from the retained ELA. Dragging only
// remaps its 256 codes. Release restores the exact surface without another run.
function paintBits(ticket){
 if(bitDrag!==ticket||!ticket.current()||ticket.frame||!ticket.sample)return;
 ticket.frame=requestAnimationFrame(()=>{
  ticket.frame=0;
  if(bitDrag!==ticket||!ticket.current()||!radicalActive())return;
  const next=createPreviewSurface(radicalDraft(ticket.sample,ticket.histogram),{document});
  next.previewOnly=true;
  next.parameterPreviewCurrent=()=>bitDrag===ticket&&ticket.current();
  retireResult();result=next;draw();
 });
}
async function previewBits(){
 if(bitDrag){paintBits(bitDrag);return;}
 const ticket=radicalBase();
 if(!ticket)return;
 bitDrag=ticket;controls();
 const {width:w,height:h}=ticket.base;
 const side=Math.max(1,Math.min(1024,ADAPTIVE_PREVIEW_MAX_SIDE,Math.floor(Math.sqrt(uiRGBBudget/16))));
 const step=Math.max(1,Math.ceil(Math.max(w,h)/side));
 try{
  const {pixels,histogram}=await request('radical-frame',{display:ticket.base,tile:{x:0,y:0,w,h,step}});
  if(bitDrag!==ticket||!ticket.current())return;
  ticket.histogram=histogram;
  ticket.sample={...pixels,logicalWidth:w,logicalHeight:h,preview:true};
  paintBits(ticket);
 }catch(e){if(bitDrag===ticket){finishBits();if(e.code!=='CANCELLED')status(t('error')+' · '+e.message);}}
}
function addRadicalButton(){
 const node=tag=>document.createElement(tag),button=node('button'),tip=node('div'),bar=node('label'),text=node('span'),slider=node('input'),value=node('output');
 button.id='ela-radicalisation';button.type='button';
 tip.id='ela-radical-info';tip.setAttribute('role','tooltip');tip.setAttribute('popover','manual');tip.hidden=true;
 tip.style.cssText='position:fixed;inset:auto;margin:0;padding:9px 12px;border:1px solid var(--line,#777);border-radius:7px;background:var(--panel,#20242b);color:var(--text,#fff);font:inherit;line-height:1.4;z-index:10000;box-shadow:0 6px 16px #0004';
 button.setAttribute('aria-describedby',tip.id);
 slider.id='ela-removed';slider.type='range';slider.min='0';slider.max='2';slider.step='0.1';
 slider.style.cssText='width:8em;min-width:5em;max-width:100%;accent-color:#e4a344';
 bar.htmlFor=slider.id;bar.style.cssText='align-items:center;gap:6px;max-width:100%';
 value.htmlFor.add(slider.id);value.style.cssText='min-width:2.4em;font-variant-numeric:tabular-nums';
 bar.append(text,slider,value);$('ela-synthesis').after(button,bar,tip);
 let timer;
 function hide(){clearTimeout(timer);if(!tip.hidden)tip.hidePopover?.();tip.hidden=true;}
 function show(){
  clearTimeout(timer);if(button.hidden||!button.isConnected)return;
  tip.hidden=false;if(tip.showPopover&&!tip.matches(':popover-open'))tip.showPopover();
  const r=button.getBoundingClientRect();
  positionRadicalPopup(button,tip,{width:285});
  const height=tip.getBoundingClientRect().height;
  if(r.top>=height+12)tip.style.top=(r.top-height-6)+'px';
 }
 function leave(){clearTimeout(timer);timer=setTimeout(hide,160);}
 button.addEventListener('mouseenter',show);button.addEventListener('mouseleave',leave);
 button.addEventListener('focus',show);button.addEventListener('blur',hide);
 button.addEventListener('keydown',e=>{if(e.key==='Escape')hide();});
 tip.addEventListener('mouseenter',()=>clearTimeout(timer));tip.addEventListener('mouseleave',leave);
 button.onclick=()=>{
  hide();if(!experimentalRecompressionEnabled()||energyMode||button.disabled)return;
  const ticket=bitDrag??radicalBase();forgetBits();
  radicalOn=!radicalOn;$('preset').value='manual';syncRadicalisation();persistSettings();showRadical(ticket);
 };
 function input(){
  if(!radicalActive()||slider.disabled)return;
  radicalBits=elabitrateParams({removed:Number(slider.value)}).removed;
  $('preset').value='manual';syncRadicalisation();void previewBits();
 }
 slider.addEventListener('input',input);
 slider.addEventListener('change',()=>{if(Number(slider.value)!==radicalBits)input();finishBits();});
 for(const type of ['blur','pointercancel','lostpointercapture'])slider.addEventListener(type,()=>{if(bitDrag)finishBits();});
 slider.addEventListener('dblclick',()=>{slider.value=elabitrateParams().removed;input();finishBits();});
 radicalUI={button,tip,bar,text,slider,value,hide};syncRadicalisation();
}

// One active preview and one replaceable request. A frame calculated while the
// slider moved stays eligible if only the held value changed.
let equalizationEpoch=0,equalizationRequest=0;
function changeElaEqualization(state,phase){
 const revelation=phase==='input'&&state.method==='sherloq7c'&&params.equalization?.sherloq7c?.micro===state.sherloq7c.micro;
 params=validParams({...params,equalization:state});$('preset').value='manual';persistSettings();
 if(sherloqDynamic()){
  // The SHERLOQ adapter owns the retained endpoints and its output geometry.
  // Never run the spatial solver on a resized JPEG to fake a revelation.
  if(elaParameterDraft)invalidate();
  void requestSherloq({elaRevelationPreview:revelation});return;
 }
 if(phase==='input'&&!energyMode&&loaded&&worker&&!busy){
  const first=!elaParameterDraft||elaPreviewCommit;
  if(first)equalizationEpoch++;
  takeManualControl({newIntent:first});
  queueElaParameterPreview({field:'equalization',kind:'drag',continuous:true,
   generation:equalizationEpoch,gestureEpoch:equalizationEpoch,controlRequestId:++equalizationRequest});
 }else if(phase==='change'&&elaParameterDraft){
  commitElaParameters();
 }else if(phase!=='input'){
  invalidate();status(t('changed'));queueAnalysis();
 }
}

let resultMeta=null,params={...defaults},engineCapabilities=null,elaAutomatic=null;
const browserCapabilities={secureContext:isSecureContext,worker:typeof Worker!=='undefined',wasm:typeof WebAssembly!=='undefined',webgpuAPI:!!navigator.gpu,cpuThreadsHint:navigator.hardwareConcurrency||null};
const canvas=$('canvas'),ctx=canvas.getContext('2d'),view=$('viewport');
// The panel styles load asynchronously. Its display backing must never set
// the viewport's intrinsic height before those styles arrive.
if(view.style)view.style.position='relative';
if(canvas.style)Object.assign(canvas.style,{position:'absolute',inset:'0',width:'100%',height:'100%'});
const mainGraphics=watchCanvas2D(canvas,{onLost:()=>diagnostic({level:'warning',kind:'image-view.graphics-lost',metrics:{width:canvas.width,height:canvas.height}}),onRestored:()=>{diagnostic({level:'info',kind:'image-view.graphics-restored',metrics:{width:canvas.width,height:canvas.height}});scheduleDraw();}});
ocrTextLayer=createOcrTextLayer({document,parent:view,language:()=>lang});
const t=key=>strings[lang][key]||key;
function openingPhase(phase,detail={}){diagnostic({level:'info',kind:'opening.timeline',operation:host.sourceOnly?'original':activeAnalysis,phase,...detail});host.onOpeningPhase?.(phase,detail);}
// Worker progress counters still reach the journal and the progress bar. Only
// a repeated label from the same pending call, phase and language is redundant.
let statusSerial=0;
function status(message){
 statusSerial++;
 diagnostic({level:'info',kind:'operation.status',operation:activeAnalysis,message});
 $('status').textContent=localizeStatus(message,lang);
 host.changed?.();
}
function workerProgressStatus(call,phase,message){
 const prior=call.lastProgressLabel;
 if(prior&&prior.serial===statusSerial&&prior.phase===phase&&prior.message===message&&
    prior.operation===activeAnalysis&&prior.language===lang&&$('status').textContent===prior.text){
  host.changed?.();
  return;
 }
 status(message);
 call.lastProgressLabel={serial:statusSerial,phase,message,operation:activeAnalysis,language:lang,text:$('status').textContent};
}
function localGet(key){if(host.managed)return null;return preferenceAccess.read('sherloq.'+key,key==='settings'?{recover:recoverSettings}:{}).value??null;}
function localSet(key,value){if(host.managed)return true;return preferenceAccess.write('sherloq.'+key,value);}
function translate(){syncRadicalisation();
syncWorkingDepthControl();$('automatic-clone-window-label').textContent=lang==='fr'?'Analyser les zones ensemble':'Analyze regions together';for(const node of document.querySelectorAll('[data-all-sliders-label]'))node.textContent=lang==='fr'?'Tout en curseurs':'Sliders everywhere';const previous=$('status').textContent;for(const key of Object.keys(strings.fr)){if(previous===strings.fr[key]||previous===strings.en[key]){$('status').textContent=t(key);break;}}document.documentElement.lang=lang;$('language').value=lang;document.querySelectorAll('[data-i18n]').forEach(e=>e.textContent=t(e.dataset.i18n));renderCapabilities();renderRegions();renderToolTree();renderProfiles();energyUI?.translate();energyHistogramUI?.translate();syncRecompressionControls();syncElaAutomatic();synthesisControls?.sync();syncAnalysisControls();individualUI?.translate?.();translateTaskActions();updateChrome();draw();}
function serialize(){const originalOptions=host.getOriginalSourceRegionOptions?.();return {schema:'sherloq.session/1',workingDepth:currentWorkingDepth(),individual:individualUI?.serialize(),operation:host.sourceOnly?'original':individualMode()?activeAnalysis:automaticMode()?activeAnalysis:compositeMode()?'composite':energyMode?'ela.energy':'ela.classic',automatic:automaticSettings(),composite:compositeSettings(),energy:energyUI.bundle(),elaMode,params:normalElaParams(),elaSynthesis:synthesisState.session(params),regions:structuredClone(regions),...(regionController?.active()?{scientificRegions:regionController.serialize()}:{}),regionMode:$('zone-mode').value,sha256:hash||expectedHash,language:lang,sourceRegionsLocalOverride,...(originalOptions?{originalSourceRegionOptions:originalOptions}:{}),...(sourceRegionsSnapshot()?{sourceRegions:structuredClone(sourceRegionsSnapshot())}:{}),...(sourceRegionsSnapshot()?{originalSourceRegions:structuredClone(sourceRegionsSnapshot())}:{})};}
function activeElaAutomatic(){return elaAutomatic?.sourceSha256===hash&&Object.keys(defaults).every(key=>elaAutomatic.parameters[key]===params[key])?elaAutomatic:null;}
function syncElaAutomatic(){const active=activeElaAutomatic(),e=active?.estimate?.evidence;let detail='';if(active&&e?.kind==='selected-codec-native-residual'){const estimate=active.estimate,colors=estimate.selectedPaletteColors,q=estimate.selectedProbeQuality;detail=e.levelSelection?.status==='probe-level-selected'?autoText('Sonde automatique','Automatic probe')+' · '+String(e.codec??'').toUpperCase()+' · '+(Number.isInteger(colors)?autoText('palette ','palette ')+colors+autoText(' couleurs',' colors'):autoText('qualité ','quality ')+q):autoText('Niveau de sonde indéterminé','Probe level not identifiable');if(active.calibration?.status==='visibility-calibrated')detail+=' · '+t('elaAutoVisibility');}else if(active){const key=e?.status==='exact-IJG-table'?'elaAutoTables':e?.status==='IJG-compatible-statistical-trace'?'elaAutoPixels':e?.kind==='current-file-tables'?'elaAutoEquivalent':'elaAutoUncertain';detail=t(key)+(active.estimate.quality!==null||e?.kind==='current-file-tables'?' · '+active.parameters.quality:'');if(active.calibration?.status==='visibility-calibrated')detail+=' · '+t('elaAutoVisibility');}for(const id of ['ela-auto-detail','energy-ela-auto-detail'])if($(id))$(id).textContent=detail;}
function syncParams(){syncRadicalisation();elaEqualizationMenu?.sync();synthesisControls?.sync();for(const key of Object.keys(defaults))for(const id of [key,'energy-ela-'+key])if($(id))$(id)[typeof defaults[key]==='boolean'?'checked':'value']=params[key];syncElaAutomatic();syncRecompressionControls();}
function paletteSourceFormat(){return ['png','bmp'].includes(sourceEncodingFormat)?sourceEncodingFormat:null;}
function syncRecompressionControls(locked=false){
 const enabled=experimentalRecompressionEnabled(),select=$('recompression');if(!select)return;
 if(sourceEncodingFormat&&fileInput&&params.recompression?.codec==='source'&&!paletteSourceFormat()&&params.recompression.paletteColors!==undefined){params.recompression={...params.recompression};delete params.recompression.paletteColors;}
 const normalized=elaRecompressionSettings(params.recompression);if(normalized)params.recompression=normalized;else delete params.recompression;const value=recompressionChoice(params.recompression),menuContext=JSON.stringify([lang,sourceEncodingFormat]);
 for(const menu of [select,$('energy-recompression')].filter(Boolean)){
  if(menu.dataset.recompressionContext!==menuContext){fillRecompressionChoices(menu,{language:lang,purpose:'ela',value,sourceFormat:sourceEncodingFormat});menu.dataset.recompressionContext=menuContext;}else menu.value=recompressionMenuValue(value,sourceEncodingFormat);
  const sourceOption=[...menu.options].find(option=>option.value==='source');if(sourceOption){sourceOption.disabled=!!sourceEncodingFormat&&!elaSourceCompressionSupported(sourceEncodingFormat);sourceOption.title=sourceOption.disabled?(lang==='fr'?'Aucun mode avec perte disponible pour ce format source.':'No lossy mode available for this source format.'):'';}menu.disabled=locked||!enabled;
 }
 select.closest('label').hidden=!enabled;if($('energy-recompression-controls'))$('energy-recompression-controls').hidden=!enabled;if($('recompression-label'))$('recompression-label').textContent='Compression';
 const sourceFormat=paletteSourceFormat(),qualityControl=recompressionQualityControl(value,params.quality,{language:lang,sourceFormat}),palette=enabled&&qualityControl.palette,colors=params.recompression?.paletteColors??qualityControl.colors;
 $('quality').disabled=locked||enabled&&!recompressionUsesQuality(value,{sourceFormat:sourceEncodingFormat});$('quality').closest('label').hidden=palette;const qualityLabel=$('quality').closest('label').querySelector('span');qualityLabel.textContent=enabled?qualityControl.label:(lang==='fr'?'Qualité':'Quality');$('quality').title=enabled?qualityControl.title:'';
 for(const field of ['energy-quality','energy-ela-quality'])if($(field)){$(field).closest('label').hidden=palette;$(field).disabled=locked||palette;}
 for(const prefix of ['', 'energy-']){
  const control=$(prefix+'palette-colors');if(!control)continue;$(prefix+'palette-control').hidden=!palette;control.disabled=locked||!palette;control.value=colors;$(prefix+'palette-count').textContent=String(colors);const caption=lang==='fr'?(prefix?'Nombre de couleurs (référence)':'Nombre de couleurs'):(prefix?'Number of colors (reference)':'Number of colors');$(prefix+'palette-label').textContent=caption;control.setAttribute('aria-label',caption);
 }
 syncSynthesisControls();
}

const presentedFrameOwners=new WeakMap();
function presentedFrameSourceCurrent(){
 const method=()=>individualMode()?individualUI?.presentationMethodIdentity?.()??null:automaticMode()?$('automatic-view').value:elaMode,methodOwner=method();
 const sourceOwner=source,file=fileInput,id=imageId,sha=hash,operation=activeAnalysis,mode=elaMode,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride;
 return()=>method()===methodOwner&&!destroyed&&!sourceRegionsStale&&source===sourceOwner&&fileInput===file&&imageId===id&&hash===sha&&activeAnalysis===operation&&elaMode===mode&&regionController===controller&&controller?.scope===scope&&scope?.fingerprint===fingerprint&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local;
}
function retireResult(preserve=true){
 clearNativeMagnifierEffect();
 retainedDisplayReads.discard();
 parameterWorkerBase=parameterWorkerPreparation=null;
 ocrTextLayer?.clear();
 const displayCurrent=(elaPreviewCommit||result?.previewOnly===true)&&result&&presentedFrameOwners.get(result),snapshot=preserve&&result===presentedSurface&&(displayCurrent?displayCurrent():previewSurfaceIsCurrent(result))?result?.freeze?.(displayCurrent?{displayCurrent}:undefined):null;
 if(snapshot){if(displayCurrent)presentedFrameOwners.set(snapshot,displayCurrent);rememberSourceRegionPresentationSpace(snapshot,sourceRegionPresentationSpaces.get(result));previousPresentation?.close?.();previousPresentation=snapshot;}
 if(!preserve){previousPresentation?.close?.();previousPresentation=null;comparisonSource?.close?.();comparisonSource=null;comparisonBase=null;sourceRegionComparison?.close?.();sourceRegionComparison=null;sourceRegionDisplayDomain=null;}
 result?.close?.();result=null;
}
const localMagnifier=()=>activeAnalysis==='inspection.magnifier'&&loupeSettings.enabled;
function navigationSource(){return openingDisplay&&(!source||openingInteraction?.file!==fileInput)?openingDisplay:source;}
function clearOpeningPresentation({draft:clearDraft=true}={}){const value=openingDisplay;openingDisplay=null;value?.close?.();if(presentedSurface===value)presentedSurface=null;if(value&&!destroyed)pointerLoupe?.releaseSource?.();if(clearDraft){openingInteraction=null;if(drawing){drawing=false;draft=null;pointers.clear();gesture=null;}}draw();host.changed?.();}
function showOpeningPresentation(surface,{file,isCurrent=()=>true,regionDraft,onInteractionEnd=()=>{}}={}){
 if(!host.sourceOnly||destroyed||!surface?.openingPresentation||!isCurrent()){surface?.close?.();return false;}
 openingDisplay?.close?.();openingDisplay=surface;openingInteraction={file,isCurrent,regionDraft,onInteractionEnd,tool:null};$('empty').hidden=true;fit();draw();host.changed?.();return true;
}
function beginOpeningRegion(kind){if(!openingInteraction?.isCurrent()||!['acquisition','exclusion'].includes(kind))return false;openingInteraction.tool=kind;setDrawing(true);return true;}
function finishOpeningDraft(){if(!openingInteraction)return;openingInteraction.regionDraft=null;openingInteraction.tool=null;if(drawing){drawing=false;draft=null;pointers.clear();gesture=null;view.classList.remove('drawing');$('draw').setAttribute('aria-pressed','false');}draw();}
const processedSurface=()=>result??previousPresentation;
function adoptSourceRegionPresentation(output,task,owner){if(owner&&!sourceRegionTaskIsCurrent(owner))return false;const display=output?.sourceRegionSourceSurface;if(!display){if(wholeSourceFallbackTasks.has(task)){sourceRegionComparison?.close?.();sourceRegionComparison=null;sourceRegionDisplayDomain=null;}return;}if(sourceRegionComparison?.display?.id!==display.id){sourceRegionComparison?.close?.();sourceRegionComparison=remoteSurface(display);}sourceRegionDisplayDomain=structuredClone(output.sourceRegionDomain??task?.sourceRegionDomain??null);}
function comparisonSurface(){if(!host.sourceOnly&&sourceRegionComparison)return sourceRegionComparison;const shared=host.sourceInput?.()?.source;if(shared&&shared!==comparisonBase){comparisonSource?.close?.();comparisonBase=shared;comparisonSource=shared.fork?.(scheduleDraw);}return comparisonSource??source;}
function magnifierEffectsDisabled(){const effects=individualUI?.extras?.magnifierEffects;return activeAnalysis==='inspection.magnifier'&&effects?.enhanceEnabled===false&&!effects.adjust?.enabled&&!effects.sweep?.enabled;}
const selectedSurface=()=>comparingOriginal||localMagnifier()||magnifierEffectsDisabled()?comparisonSurface():activeAnalysis==='inspection.histogram'&&(histogramImage??histogramDevelopment()?.surface)?histogramImage??histogramDevelopment().surface:$('layer').value==='result'&&processedSurface()?processedSurface():(host.sourceOnly?navigationSource():sourceRegionComparison??source);
// O keeps the Original native and aligns only its viewport to the displayed
// SHERLOQ raster. This must never become an export or scientific surface.
function comparisonReference(frame){
 if(!comparingOriginal||host.sourceOnly||localMagnifier()||!frame)return null;
 const processed=processedSurface(),sizing=currentIndividualSizing(),reference=processed??(sizing?.sherloq?sizing:presentedSurface),context=sourceRegionPresentationSpaces.get(reference);
 if(!processed&&reference!==sizing&&context?.sherloqSourceSha256!==hash)return null;
 const sherloq=context?.sherloqOutput||sizing?.sherloq||activeAnalysis==='inspection.magnifier'&&reference?.preparedLoupe||activeAnalysis==='inspection.sherloq7c'||resultMeta?.metrics?.equalization?.sherloq7c||sherloqDynamic();
 return sherloq&&reference&&reference!==frame&&(reference.width!==frame.width||reference.height!==frame.height)?reference:null;
}
function cameraFrame(){const frame=selectedSurface()??source;return comparisonReference(frame)??frame;}
function invalidate({preserve=true}={}){progressDisplay.stop();forgetBits();energyHistogramUI?.update(null);clearZeroViewPresentation();parameterSession?.reset('source-change',{restoreResult:false});automaticD2Gesture?.reset('source-change');automaticD2Preview?.reset('source-change');energyHistogramVersion++;energyHistogramQueued=null;energyHistogramKey='';retireResult(preserve);releaseCompositeResult();$('composite-npz').disabled=true;clearTimeout(autoRunTimer);autoRunTimer=null;revision++;energyViewRevision++;energyUI?.cancelInteraction?.();for(const gesture of classicGestures)gesture.reset();elaPreviewVersion++;elaPreviewEpoch++;elaPreviewBusy=false;elaPreviewQueued=null;elaPreviewCommit=false;elaParameterDraft=false;elaParameterKind=null;energyPreviewed=false;energyViewPreview=null;energyUI?.resetBounds?.();$('energy-npz').disabled=true;$('energy-json').disabled=true;exportController?.abort();resultMeta=null;$('layer').value=previousPresentation?'result':'source';$('export-png').disabled=true;$('export-report').disabled=true;$('provenance').textContent='';draw();}
function loupeInputSurface(){return loupeComparisonFrame&&loupeComparisonCurrent?.()&&previewSurfaceIsCurrent(loupeComparisonFrame)?loupeComparisonFrame:presentedSurface;}
function loupeInputCamera(){return loupeComparisonCamera&&loupeInputSurface()===loupeComparisonFrame?loupeComparisonCamera:{scale:zoom,x:offset.x,y:offset.y};}
function setCompareOriginal(value){if(comparingOriginal===value)return;if(value&&pointerLoupe?.enabled&&presentedSurface){loupeComparisonFrame=presentedSurface;loupeComparisonCurrent=presentedFrameOwners.get(presentedSurface)??presentedFrameSourceCurrent();loupeComparisonCamera={scale:zoom,x:offset.x,y:offset.y};}comparingOriginal=value;individualUI?.setOriginal(value||drawing||localMagnifier()||$('app').classList.contains('original-mode'));draw();}
const displayedZoom=()=>Math.round((pointerLoupe?.enabled?loupeScale(loupeSettings,zoom,localMagnifier()):zoom)*100);

function controls(){syncRadicalisation(); syncChannelHistogram(activeAnalysis==='inspection.histogram'&&(!host.visible||host.visible()));syncWorkingDepthControl();visiblePreviewPreparation?.update();if(!firstSourceFrame.pending(source)&&nativeControlOperation()&&source&&nativeControlConstraints?.key!==nativeControlConstraintsKey()&&nativeControlConstraintsErrorKey!==nativeControlConstraintsKey()&&(!nativeControlConstraintsPending||nativeControlConstraintsPending.key!==nativeControlConstraintsKey()))void refreshNativeControlConstraints();const nativeConstraintsBusy=nativeControlOperation()&&!!nativeControlConstraintsPending;if(!firstSourceFrame.pending(source)&&activeAnalysis==='colors.plots'&&source&&plotSourceConstraints?.key!==plotSourceConstraintsKey()&&plotSourceConstraintsErrorKey!==plotSourceConstraintsKey()&&!plotSourceConstraintsPending)void refreshPlotSourceConstraints();syncOcrTextLayer();host.changed?.();individualUI?.lock(workingDepthTransition||busy||energyViewBusy||!!exportController||!!zeroViewPresentation||nativeConstraintsBusy||activeAnalysis==='colors.plots'&&!!plotSourceConstraintsPending,!!fileInput,{dynamic:sherloqDynamic()});for(const b of $('tool-tree').querySelectorAll('button'))b.disabled=busy&&!['original',activeAnalysis].includes(b.dataset.toolId);automaticControls();const locked=workingDepthTransition||busy||energyViewBusy||!!exportController||!!zeroViewPresentation;const previewLock=elaProvisional()||parameterProvisional();energyHistogramUI?.lock(locked||previewLock||!!energyHistogramJob||!hasRetainedEnergy());if(previewLock)for(const id of ['export-png','export-report','energy-npz','energy-json'])$(id).disabled=true;for(const key of ['histogramLow','histogramHigh','shadow','highlight'])for(const suffix of ['','-number'])$('energy-'+key+suffix).disabled=busy||!!exportController;for(const key of ['quality','block','minimum','profile','view','opacity'])$('energy-'+key).disabled=busy||!!exportController;regionController?.refresh();if(regionParent)for(const c of regionParent.querySelectorAll('button,input'))c.disabled=locked||!fileInput||c.dataset.detectionUnavailable==='true';if(regionParent)regionParent.hidden=!(regionController?.active()&&fileInput);if(regionController?.active()&&fileInput){$('inspector').hidden=!!host.regionParent;$('zones').closest('section').hidden=true;}for(const id of ['composite-quality','composite-stage','composite-view'])$(id).disabled=locked;$('composite-run').disabled=!fileInput||locked;$('composite-cancel').disabled=!locked;$('composite-npz').disabled=!compositeResult||locked; $('run').disabled=!fileInput||locked; $('cancel').disabled=!(locked||previewLock); $('file').disabled=locked;$('open-file').disabled=locked;$('empty-open').disabled=locked; for(const k of Object.keys(defaults)){ $(k).disabled=locked;if($('energy-ela-'+k))$('energy-ela-'+k).disabled=locked;} $('energy-run').disabled=!fileInput||locked;$('energy-cancel').disabled=!(locked||previewLock);$('ela-mode').disabled=locked;for(const mode of ['classic','energy','biomes']){const tab=$('ela-tab-'+mode);if(tab)tab.disabled=busy||!!exportController||(mode==='classic'&&energyViewBusy);}for(const id of ['energy-score-field','energy-score-view','energy-score-threshold','energy-score-threshold-number'])$(id).disabled=busy||!!exportController;$('energy-score-run').disabled=!fileInput||locked;$('energy-score-cancel').disabled=!(locked||previewLock); for(const id of ['ela-auto','energy-ela-auto'])if($(id))$(id).disabled=locked||previewLock||!fileInput||!source;$('preset').disabled=locked; $('reset').disabled=locked;$('load-session').disabled=locked;$('compute-profile').disabled=locked;for(const id of ['task-zones','task-auto-zones','task-detect-subimages'])if($(id))$(id).disabled=!fileInput||locked;if($('task-run'))$('task-run').disabled=!fileInput||locked||nativeConstraintsBusy||(individualMode()&&!individualUI?.canRun(individualComparisonRectangles()));syncRecompressionControls(locked);elaEqualizationMenu?.sync();syncSynthesisControls();const nativeExport=$('export-native16');if(nativeExport){nativeExport.hidden=true;nativeExport.disabled=locked||previewLock;const raster=resultMeta?.planeSurfaces?.sherloq7c_rgb16;if(raster){nativeExport.textContent='PNG16 · '+raster.width+' × '+raster.height;nativeExport.title='Export PNG16 · '+raster.width+' × '+raster.height+' px';}}if(sherloqDynamic()&&!exportController){for(const key of ['quality','scale','contrast'])$(key).disabled=false;elaEqualizationMenu?.sync();}}
function cleanupTemporarySessions(){for(const session of temporarySessions.values())void removeTerminatedTemporarySession(session.id,session.backend).catch(()=>{});temporarySessions.clear();}
function stop({keepIndividual=false,keepAutomatic=false}={}){sourceMeter?.stop();sourceMeter=null;progressDisplay.stop();sherloqPending=null;sherloqGeneration++;if(sherloqCurrent)cancelSherloqPresentation(sherloqCurrent);firstSourceFrame.clear();energyHistogramVersion++;energyHistogramQueued=null;energyHistogramKey='';const cancellingParameters=elaParameterDraft||elaPreviewBusy||elaPreviewCommit;elaPreviewVersion++;elaPreviewEpoch++;elaPreviewQueued=null;elaPreviewBusy=false;elaPreviewCommit=false;elaParameterDraft=false;elaParameterKind=null;lastScientificEnergy=lastScientificClassic=null;energyUI?.cancelInteraction?.();for(const gesture of classicGestures)gesture.reset();if(cancellingParameters){resultMeta=null;$('provenance').textContent='';$('export-report').disabled=true;}const cancellingEnergyView=!cancellingParameters&&(energyViewBusy||energyPreviewed);retireResult(!cancellingEnergyView);if(cancellingEnergyView)$('layer').value='source';stopIndividual({keepClient:keepIndividual});stopAutomatic(keepAutomatic);stopComposite();if(compositeMode()){result?.close?.();result=null;resultMeta=null;$('export-report').disabled=true;$('composite-detail').textContent='';}clearTimeout(autoRunTimer);autoRunTimer=null;revision++;$('energy-npz').disabled=true;$('energy-json').disabled=true;energyViewBusy=false;energyViewQueued=false;energyViewPreview=null;energyPreviewed=false;exportController?.abort();exportController=null;if(exportOwners.pending||elaBudgetOwner||elaSourceLoans.has(worker)){retainPendingElaBudgetRetirement();retiringExportWorker??={worker,forceCoreAck:elaSourceLoans.has(worker),budgetOwner:elaBudgetOwner,grant:elaBudgetOwner?.grant,sessions:[...temporarySessions.values()]};temporarySessions.clear();worker=null;elaBudgetOwner=null;void retireExportWorker().catch(error=>console.warn('ELA cleanup:',error));}else{terminatePanel(worker);worker=null;cleanupTemporarySessions();}loaded=!!(keepIndividual&&individualClient?.source&&individualClient.source.id===imageId&&individualClient.source.sha256===hash&&individualClient.source.width===source?.width&&individualClient.source.height===source?.height);for(const {reject} of pending.values())reject(Object.assign(new Error('Cancelled'),{code:'CANCELLED'}));pending.clear();busy=false;controls();$('export-png').disabled=!result;if(cancellingEnergyView||cancellingParameters)draw();}
function getWorker(){
 if(worker)return worker;
 const workerURL=new URL('./engine-worker.js?v=0.38.0',import.meta.url);let created;
 try{created=new Worker(workerURL,{type:'module'});}catch(cause){throw new EngineError('WORKER_FAILED',cause?.message||t('unavailable'),{cause,details:{phase:'worker-create',workerURL:workerURL.href}});}try{elaBudgetOwner?.bind(created);}catch(error){terminatePanel(created);throw error;}worker=created;
 const fail=error=>{if(worker!==created)return;diagnostic({level:'error',kind:'worker.failure',operation:activeAnalysis,workerURL:workerURL.href,error:serializeEngineError(error)});protocol.dispose();created.onerror=null;if(elaBudgetOwner||elaSourceLoans.has(created)){retiringExportWorker??={worker:created,forceCoreAck:elaSourceLoans.has(created),budgetOwner:elaBudgetOwner,grant:elaBudgetOwner?.grant,sessions:[...temporarySessions.values()]};temporarySessions.clear();worker=null;elaBudgetOwner=null;void retireExportWorker().catch(cleanup=>console.warn('ELA cleanup:',cleanup));}else{terminatePanel(created);worker=null;cleanupTemporarySessions();}loaded=false;for(const call of pending.values())call.reject(error);pending.clear();};
 const protocol=installWorkerMessageProtocol(created,async data=>{
  const returnedCredit=phonePanel&&settlePhonePanel(created,data);
  if(worker!==created)return;
  if(data.fatal){if(typeof data.fatal.code!=='string'||typeof data.fatal.message!=='string')throw workerMessageFailure('ela-client','message','invalid-fatal-response');fail(deserializeEngineError(data.fatal));return;}
  if(data.temporarySession){if(typeof data.temporarySession.id!=='string'||!data.temporarySession.id||typeof data.temporarySession.backend!=='string')throw workerMessageFailure('ela-client','message','invalid-storage-owner');temporarySessions.set(data.temporarySession.id,data.temporarySession);return;}
  if(!Number.isSafeInteger(data.id)||data.id<=0)throw workerMessageFailure('ela-client','message','invalid-response-id');
  const call=pending.get(data.id);if(!call)return;
  if(data.chunk!==undefined){
   if(!(data.chunk instanceof Uint8Array)||!Number.isSafeInteger(data.sequence)||data.sequence!==call.chunkSequence+1||call.chunkBusy||typeof call.onChunk!=='function')throw workerMessageFailure('ela-client','message','invalid-export-chunk');
   call.chunkBusy=true;let error;try{await call.onChunk(data.chunk);}catch(cause){error=serializeEngineError(cause);}
   if(worker!==created||pending.get(data.id)!==call)return;protocol.post({id:data.id,action:'export-ack',sequence:data.sequence,...(error?{error}:{})});call.chunkSequence=data.sequence;call.chunkBusy=false;return;
  }
  if(data.progress!==undefined){if(!data.progress||typeof data.progress!=='object'||Array.isArray(data.progress))throw workerMessageFailure('ela-client','message','invalid-progress');if(sourceOpeningPreview.progress(data.progress))return;const fraction=call.action==='load'&&sourceMeter?sourceMeter.event(data.progress):progressDisplay.current?.event(data.progress);workerProgressStatus(call,data.progress.phase,progressText(t('running'),data.progress,{counts:false,language:lang})+(fraction==null||host.combinedProgress?.()?'':' · '+Math.min(fraction===1?100:99,Math.floor(100*fraction))+'%'));return;}
  if(data.error!==undefined){if(!data.error||typeof data.error.code!=='string'||typeof data.error.message!=='string')throw workerMessageFailure('ela-client','message','invalid-error-response');const error=deserializeEngineError(data.error);if(['module-load','engine-create'].includes(error.details?.phase)){fail(error);return;}if(error.code!=='CANCELLED')diagnostic({level:'error',kind:'worker.request.failed',operation:activeAnalysis,action:call.action,error:serializeEngineError(error)});pending.delete(data.id);call.reject(error);return;}
  if(!Object.hasOwn(data,'result')||call.chunkBusy)throw workerMessageFailure('ela-client','message','invalid-result-response');pending.delete(data.id);call.resolve(returnedCredit?{...data.result,creditBytes:returnedCredit}:data.result);
 },{label:'ela-client',onFailure:fail});
 created.onerror=event=>fail(new EngineError('WORKER_FAILED',event?.message||t('unavailable'),{cause:event?.error,details:{phase:loaded?'worker-execution':'worker-startup',workerURL:workerURL.href,workerEvent:{type:event?.type,filename:event?.filename,line:event?.lineno,column:event?.colno}}}));
 return created;
}
function elaWorkerOptions(limit){const grant=elaBudgetOwner?.grant;return{...(limit===undefined?{}:{elaEngineBytes:limit}),energy:energyMode,uiRGBBudgetBytes:uiRGBBudget,uiReserveBytes:grant?.uiReserveBytes??(tileCache.limit+32*1024**2+Math.ceil((globalThis.innerWidth||1920)*(globalThis.innerHeight||1080)*Math.min(devicePixelRatio||1,2)**2*8)+4*1024**2),computeProfile:$('compute-profile').value,resourceHints:resolveWorkerProfile($('compute-profile').value).hints,...(grant?{parentBudgetGrant:grant}:{})};}
async function retireUnneededElaParentBudget(codec,{reload=true}={}){
 const owner=elaBudgetOwner??retiringExportWorker?.budgetOwner;if(!owner?.grant)return false;
 const previousWorker=worker,original={file:fileInput,imageId,hash,width:source?.width,height:source?.height,revision},grant=owner.grant;
 // The old scientific presentation stays adopted until the new native reply.
 // Retire its engine (including the warm codec), not just its budget ticket.
 if(!retiringExportWorker){retiringExportWorker={worker:previousWorker,budgetOwner:owner,grant,sessions:[...temporarySessions.values()]};temporarySessions.clear();}worker=null;elaBudgetOwner=null;loaded=false;
 for(const call of pending.values())call.reject(new EngineError('CANCELLED','The previous financed ELA envelope is retiring.'));pending.clear();
 await retireExportWorker();
 const current=()=>!destroyed&&fileInput===original.file&&imageId===original.imageId&&hash===original.hash&&revision===original.revision;
 if(!current())throw new EngineError('CANCELLED','ELA source changed while its financed envelope retired.');
 if(!reload){diagnostic({level:'info',kind:'ela.parent-budget.retired-for-upgrade',codec,previousGrantId:grant.id,previousEpoch:grant.epoch,creditReturned:true});return true;}
 const descriptor=await requestElaMessage('load',{id:imageId,blob:fileInput});
 if(!current())throw new EngineError('CANCELLED','ELA source changed during its historical reload.');
 if(descriptor.sha256!==original.hash||descriptor.width!==original.width||descriptor.height!==original.height)throw new EngineError('INVALID_INPUT','The reloaded ELA Original differs from the retired financed source.');
 loaded=true;source?.close?.();source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});
 diagnostic({level:'info',kind:'ela.parent-budget.unneeded',codec,previousGrantId:grant.id,previousEpoch:grant.epoch,creditReturned:true,historicalEnvelope:true});return true;
}
async function admitElaParentBudget(action,payload){
 // Ordinary JPEG, warm reads and proxies retain the historical queue/envelope.
 // Synthesis uses the same engine: its complete native live-set may ask the
 // Original governor to fund RAM instead of spilling an otherwise fitting matrix.
 if(!['run','estimate-ela-auto'].includes(action))return false;
 const selected=payload?.synthesisParams?.recompression??payload?.params?.recompression;
 const codec=selected?.codec==='source'?sourceEncodingFormat:selected?.codec??'jpeg',synthesis=action==='run'&&payload?.synthesis===true;
 if((!codec||codec==='jpeg')&&!synthesis)return retireUnneededElaParentBudget(codec??'jpeg');
 const parent=host.getParentBudgetSource?.();if(!parent)return false;
 const current=()=>!destroyed&&parent.file===fileInput&&parent.imageId===imageId&&parent.hash===hash&&source&&parent.source.width===source.width&&parent.source.height===source.height;
 if(!current())throw new EngineError('CANCELLED','ELA parent source is no longer current.');
 const options=elaWorkerOptions(),profile=resolveComputeProfile(options.computeProfile,options.resourceHints),legacyConsumer=Math.min(uiRGBBudget,Math.floor(profile.memoryBudgetBytes/3)),legacyEngineBytes=Math.max(0,profile.memoryBudgetBytes-options.uiReserveBytes-legacyConsumer);
 let nativeWorkspaceBytes=0;
 if(synthesis){
  const queriedWorker=worker,queriedRevision=revision;
  const metadata=await requestElaMessage('synthesis-budget-plan',{imageId,params:payload.synthesisParams??{},...(payload.sourceRegionDomain?{sourceRegionDomain:payload.sourceRegionDomain}:{})});
  if(!current()||worker!==queriedWorker||revision!==queriedRevision)throw new EngineError('CANCELLED','ELA source changed during synthesis admission.');
  const binding=metadata?.binding;
  if(metadata?.schema!=='sherloq.ela-synthesis-budget-plan/1'||metadata.admissionOnly!==true||metadata.cacheLookupPerformed!==true||binding?.imageId!==imageId||binding.sourceSha256!==hash||binding.sourceSurface?.width!==source.width||binding.sourceSurface?.height!==source.height||binding.domainFingerprint!==(payload.sourceRegionDomain?.fingerprint??null)||binding.codec!==codec)throw new EngineError('INVALID_INPUT','Synthesis memory metadata differs from its current Original or recipe.');
  if(metadata.known){if(!Number.isSafeInteger(metadata.nativeWorkspaceBytes)||metadata.nativeWorkspaceBytes<0)throw new EngineError('INVALID_INPUT','Invalid complete synthesis native workspace.');nativeWorkspaceBytes=metadata.nativeWorkspaceBytes;}
  diagnostic({level:'info',kind:'ela.synthesis-budget.plan',plan:metadata});
  // The validated median reader is retained by the same synthesis service and
  // consumed by begin. A hot median must never finance its old raw frame bank.
  if(metadata.cacheHit===true&&metadata.frameBankRequired===false)return false;
 }
 const planInput={mobile:!!profile.workingSet,width:source.width,height:source.height,codec,lossless:selected?.lossless===true,legacyEngineBytes,consumerBytes:uiRGBBudget,uiReserveBytes:options.uiReserveBytes,...(elaSourceLoans.descriptor(worker)?{borrowedSource:elaSourceLoans.descriptor(worker)}:{})},codecPlan=elaParentBudgetPlan(planInput),plan=elaParentBudgetPlan({...planInput,nativeWorkspaceBytes});
 // RAM for a cold synthesis matrix is a preference. The maintained codec-only
 // envelope remains an admissible choice and uses its normal temporary backing.
 if(synthesis&&plan&&codecPlan)for(const choice of codecPlan.choices)if(!plan.choices.some(value=>value.engineBytes===choice.engineBytes))plan.choices.push(choice);
 if(!plan)return retireUnneededElaParentBudget(codec);
 if(elaBudgetOwner){await elaBudgetOwner.prepare();if(elaParentBudgetCovers(elaBudgetOwner.grant,plan))return false;await retireUnneededElaParentBudget(codec,{reload:false});if(!current())throw new EngineError('CANCELLED','ELA source changed while upgrading its envelope.');}
 const previousWorker=worker,reloadRequired=!!previousWorker||!loaded,owner=elaBudgetOwner=createMobileElaOwner(createElaParentBudgetOwner,profile.workingSet?.form,{source:parent,plan,isCurrent:()=>elaBudgetOwner===owner&&current()});
 let grant;try{grant=await owner.prepare();}catch(error){
  if(elaBudgetOwner!==owner||owner.financed)throw error;
  elaBudgetOwner=null;
  // An upgrade may already have closed the old child. Restore a usable
  // historical Original before reporting refusal; its dimensions/SHA remain exact.
  if(reloadRequired&&!loaded&&current())try{
   const descriptor=await requestElaMessage('load',{id:imageId,blob:fileInput});
   if(!current())throw new EngineError('CANCELLED','ELA source changed while restoring its historical envelope.');
   if(descriptor.sha256!==hash||descriptor.width!==source.width||descriptor.height!==source.height)throw new EngineError('INVALID_INPUT','The restored ELA Original differs from its admission source.');
   loaded=true;source?.close?.();source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});
  }catch(cleanup){if(error&&typeof error==='object'&&Object.isExtensible(error))error.restorationError=cleanup;throw error;}
  if(synthesis&&!codecPlan&&current()&&['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code)){diagnostic({level:'info',kind:'ela.synthesis-budget.historical-backing',codec,reason:error.code});return reloadRequired;}
  throw error;
 }diagnostic({level:'info',kind:'ela.parent-budget.admitted',parentBudgetGrant:grant,minimumNativeBytes:plan.minimumNativeBytes,codec});
 if(previousWorker){
  if(worker!==previousWorker||elaBudgetOwner!==owner)throw new EngineError('CANCELLED','ELA worker changed during parent admission.');
  retiringExportWorker={worker:previousWorker,forceCoreAck:true,sessions:[...temporarySessions.values()]};temporarySessions.clear();worker=null;loaded=false;
  for(const call of pending.values())call.reject(new EngineError('CANCELLED','The previous ELA envelope is retiring.'));pending.clear();
  await retireExportWorker();
 }
 if(reloadRequired){
  if(elaBudgetOwner!==owner||!current())throw new EngineError('CANCELLED','ELA source changed during the financed transition.');
  const descriptor=await requestElaMessage('load',{id:imageId,blob:fileInput});
  if(elaBudgetOwner!==owner||!current())throw new EngineError('CANCELLED','ELA source changed during the financed reload.');
  if(descriptor.sha256!==hash||descriptor.width!==source.width||descriptor.height!==source.height)throw new EngineError('INVALID_INPUT','The financed ELA Original differs from its admission source.');
  loaded=true;source?.close?.();source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});
 }
 return reloadRequired;
}
function prepareElaParentBudget(action,payload){if(elaBudgetTransition)return elaBudgetTransition.then(()=>prepareElaParentBudget(action,payload));const task=admitElaParentBudget(action,payload);elaBudgetTransition=task;void task.finally(()=>{if(elaBudgetTransition===task)elaBudgetTransition=null;}).catch(()=>{});return task;}
const compositeSourceRequests=new Set();
function requestElaPacket(...args){
 const task=sendElaPacket(...args);
 if(phonePanel&&activeAnalysis==='composite'){
  compositeSourceRequests.add(task);
  const settle=()=>compositeSourceRequests.delete(task);
  task.then(settle,settle);
 }
 return task;
}
async function drainCompositeSource(signal){
 if(signal.aborted||!compositeSourceRequests.size)return;
 let onAbort;
 const cancelled=new Promise(resolve=>{
  onAbort=resolve;
  signal.addEventListener('abort',resolve,{once:true});
 });
 try{
  while(!signal.aborted&&compositeSourceRequests.size){
   await Promise.race([Promise.allSettled([...compositeSourceRequests]),cancelled]);
  }
 }finally{signal.removeEventListener('abort',onAbort);}
}
function dispatchElaAllowance(peer,action,post){
 const owner=elaBudgetOwner,issued=revision;
 if(!peer||!owner?.dispatch)return post();
 return owner.dispatch(peer,action,limit=>{
  if(destroyed||worker!==peer||owner!==elaBudgetOwner||revision!==issued)
   throw new EngineError('CANCELLED','ELA source changed during credit admission.');
  return post(limit);
 });
}
function sendElaPacket(action,payload,onChunk,transport){
 if(!elaBudgetOwner?.dispatch)return postElaPacket(action,payload,onChunk,transport);
 return dispatchElaAllowance(transport?.target??worker,action,limit=>postElaPacket(action,payload,onChunk,transport,limit));
}
function postElaPacket(action,payload,onChunk,{target,transfer,onPosted}={},limit){if(action==='load'&&elaBudgetOwner?.grant?.sourceBorrowed&&!payload?.remoteSource)return Promise.reject(new EngineError('INVALID_INPUT','This ELA envelope requires its admitted Original source loan.'));return new Promise((resolve,reject)=>{
 const id=++seq;pending.set(id,{resolve,reject,onChunk,action,provisionalPreview:action==='energy-histogram'||action==='preview-classic'||action==='preview-energy-parameters'||action==='view-energy'&&!!payload?.preview,chunkSequence:0,chunkBusy:false});
 try{
  const peer=target??getWorker(),options=elaWorkerOptions(limit),issued=revision;
  const post=limits=>{
    if(!pending.has(id)||peer!==worker||issued!==revision&&action==='run')
      throw new EngineError('CANCELLED','ELA owner or task changed before dispatch.');
    peer.postMessage({id,action,payload,options:limits},transfer??[]);onPosted?.();
  };
  if(phonePanel&&!options.parentBudgetGrant){
    const profile=resolveWorkerProfile(options.computeProfile,options.resourceHints);
    const recover=action!=='cool-results'&&host.reclaimIdleGraphs
      ?bytes=>pending.has(id)&&peer===worker&&issued===revision&&!destroyed?host.reclaimIdleGraphs(bytes):0
      :undefined;
    postPhonePanel(peer,id,options,profile.memoryBudgetBytes,post,error=>{pending.delete(id);reject(error);},recover);
  }else post(options);
 }
 catch(error){pending.delete(id);reject(error);}
});}
async function requestBorrowedElaLoad(payload,onChunk){
 const rev=revision,started=performance.now(),requiresParent=typeof host.getParentBudgetSourceReady==='function',parent=await(requiresParent?host.getParentBudgetSourceReady():host.getParentBudgetSource?.()),current=()=>!destroyed&&revision===rev&&parent?.isCurrent?.()!==false;
 if(!current()||requiresParent&&!parent)throw new EngineError('CANCELLED','The opening Original is not available for ELA.');
 const loan=await elaSourceLoans.acquire(payload,parent,{isCurrent:current});if(!loan){if(requiresParent)throw new EngineError('UNAVAILABLE','This workspace requires a canonical Original source loan for ELA.');return requestElaPacket('load',payload,onChunk);}
 let target,posted=false;
 try{
  if(!current())throw new EngineError('CANCELLED','ELA source changed before its borrowed load.');target=getWorker();elaSourceLoans.track(target,loan);
  const result=await requestElaPacket('load',{...payload,sourceSha256:parent.hash,remoteSource:{descriptor:loan.descriptor,port:loan.port}},onChunk,{target,transfer:[loan.port],onPosted(){posted=true;elaSourceLoans.transferred(loan);}});
  diagnostic({level:'info',kind:'opening.ela-source-loan',operation:'ela.classic',sourceSha256:parent.hash,elapsedMs:performance.now()-started,decodedAgain:false,cmsAgain:false,shaAgain:false});return result;
 }catch(error){
  try{if(!posted){if(target)await elaSourceLoans.rollback(target,loan);else await loan.dispose();}else{
   retiringExportWorker??={worker:target,forceCoreAck:true,budgetOwner:elaBudgetOwner,grant:elaBudgetOwner?.grant,sessions:[...temporarySessions.values()]};temporarySessions.clear();if(worker===target){worker=null;elaBudgetOwner=null;loaded=false;}await retireExportWorker();
  }}catch(cleanup){if(Object.isExtensible(error))error.cleanupError=cleanup;}
  throw error;
 }
}
function requestElaMessage(action,payload,onChunk){return action==='load'&&host.managed&&!host.sourceOnly&&payload?.blob&&host.getParentBudgetSource?requestBorrowedElaLoad(payload,onChunk):requestElaPacket(action,payload,onChunk);}
function requestEla(action,payload,onChunk,displayRead){if(retiringExportWorker)return retireExportWorker().then(()=>requestEla(action,payload,onChunk,displayRead));if(individualMode())return individualRequest(action,payload,displayRead);if(automaticMode())return automaticRequest(action,payload);const selected=payload?.synthesisParams?.recompression??payload?.params?.recompression,codec=selected?.codec==='source'?sourceEncodingFormat:selected?.codec??'jpeg';
 // Warm reads/proxies and JPEG keep their synchronous queue registration. In
 // particular an immediate raw input must still be able to cancel a histogram
 // already queued behind a native view, before that reader starts.
 if(!elaBudgetTransition&&(!['run','estimate-ela-auto'].includes(action)||!elaBudgetOwner?.grant&&(!codec||codec==='jpeg')&&!(action==='run'&&payload?.synthesis===true)))return requestElaMessage(action,payload,onChunk);
 const rev=revision;return prepareElaParentBudget(action,payload).then(()=>{if(rev!==revision||destroyed)throw new EngineError('CANCELLED','ELA worker source changed before admission.');return requestElaMessage(action,payload,onChunk);});}
function request(action,payload,onChunk,displayRead){return requestEla(action,payload,onChunk,displayRead);}
function cancelSupersededLocalPreviews({retainOwned=false}={}){
 // Native histograms are ancillary readers, not a completed proxy to keep for
 // continuity. Let the current gesture run before resuming them after commit.
 cancelLocalPreviewRequests({histogramOnly:true});
 const flight=localPreviewFlight;
 if(retainOwned&&flight?.frame?.isCurrent()){
  // An Energy, Biomes or Synthese frame may finish while only its held control moves. Its
  // successor already contains the latest intention; cancelling at 300 ms
  // can repeatedly discard full-grid preparation before any frame is shown.
  if(miniElaPreview()||flight.frame.gesture?.field==='equalization'||['biomes','scores'].includes(flight.frame.calculated?.mode)||flight.frame.calculated?.mode==='classic'&&flight.frame.calculated.synthesis===true)return;
  if(flight.timer===null)flight.timer=setTimeout(()=>{flight.timer=null;if(localPreviewFlight===flight&&flight.frame.isCurrent()){flight.missedPresentation=true;cancelLocalPreviewRequests();}},Math.max(0,300-(performance.now()-flight.started)));
  return;
 }
 localPreviewContinuity.reset();if(flight?.timer!==null)clearTimeout(flight?.timer);flight?.paintController?.abort();cancelLocalPreviewRequests();
}
function cancelLocalPreviewRequests({histogramOnly=false}={}){
 if(energyHistogramJob||energyHistogramQueued){energyHistogramVersion++;energyHistogramQueued=null;}
 if(!worker)return;const histogramRequests=[];
 for(const[id,entry]of pending)if(entry.provisionalPreview&&(!histogramOnly||entry.action==='energy-histogram')&&!entry.cancelRequested){entry.cancelRequested=true;if(!entry.waitingForCredit)worker.postMessage({id,action:'cancel-preview'});if(entry.action==='energy-histogram')histogramRequests.push(id);}
 if(histogramRequests.length)diagnostic({level:'info',kind:'ela.histogram.cancel',operation:'ela.energy',sourceSha256:hash,resultId:resultMeta?.id??null,reason:'interaction',requestIds:histogramRequests,preservesNativeBase:true});
}
function beginLocalPreviewFlight(frame,gesture,operation){const flight={frame,started:performance.now(),timer:null,progress:localPreviewContinuity.start({...gesture,operation,toolId:activeAnalysis}),missedPresentation:false};localPreviewFlight=flight;return flight;}
function finishLocalPreviewFlight(flight){if(!flight)return;if(flight.timer!==null)clearTimeout(flight.timer);localPreviewContinuity.finish(flight.progress,{milliseconds:Math.max(0,performance.now()-flight.started),eligible:flight.missedPresentation===true&&flight.frame?.isCurrent()===true});if(localPreviewFlight===flight)localPreviewFlight=null;}
function observeLocalPreviewPaint(surface,flight){if(surface&&flight)surface.parameterPreviewPainted=answer=>{if(answer?.presented===true)localPreviewContinuity.finish(flight.progress,{presented:true});};}
let displayFramePending=false;function scheduleDraw(){if(destroyed||displayFramePending)return;displayFramePending=true;requestAnimationFrame(()=>{displayFramePending=false;draw();});}
function failedDisplay(surface,error){
 if(destroyed||!surface||surface!==source&&surface!==result)return;
 progressDisplay.failed(surface);
 if(surface===source){sourceMeter?.stop();sourceMeter=null;}
 if(error.code!=='CANCELLED')status(t('error')+' · '+error.message);
}
function remoteSurface(display,onFailure){let surface;surface=createRemoteSurface(display,tileCache,(action,payload,displayRead)=>loaded?request(action,payload,undefined,displayRead):Promise.reject(Object.assign(Error('Source not loaded'),{code:'CANCELLED'})),scheduleDraw,onFailure??(error=>failedDisplay(surface,error)));observePreviewPresentation(surface,{adaptivePreview:display.adaptivePreview});return surface;}
function fit(){if(individualUI?.fit?.()){fittedCamera=null;return;}if(!navigationSource()||!view.clientWidth||!view.clientHeight)return;const frame=cameraFrame();zoom=Math.min(view.clientWidth/frame.width,view.clientHeight/frame.height)*.95;offset={x:(view.clientWidth-frame.width*zoom)/2,y:(view.clientHeight-frame.height*zoom)/2};fittedCamera={zoom,x:offset.x,y:offset.y,width:frame.width,height:frame.height};draw();}
function fitIndividualPresentation(frame){
 fit();
 const fitted=fittedCamera,width=view.clientWidth,height=view.clientHeight,sourceSha256=hash,operation=activeAnalysis;
 if(!fitted)return;
 // Rendering may finish and restore its controls within one layout frame.
 // ResizeObserver then sees no net resize, although the first fit used the
 // temporarily larger viewport. Only finish that same automatic fit here.
 requestAnimationFrame(()=>{
  if(destroyed||hash!==sourceSha256||activeAnalysis!==operation||result!==frame||selectedSurface()!==frame||fittedCamera!==fitted||zoom!==fitted.zoom||offset.x!==fitted.x||offset.y!==fitted.y||view.clientWidth===width&&view.clientHeight===height)return;
  fit();
 });
}
// A visual snapshot only: camera changes must never alter Source identities.
function pcaPresentationGeometry(display){
 const frame=selectedSurface();
 if(activeAnalysis!=='colors.pca'||!display||!frame||frame!==presentedSurface||cameraFrame()!==frame||frame.display?.id!==display.id||frame.display?.revision!==display.revision||!Number.isFinite(zoom)||zoom<=0||!view.clientWidth||!view.clientHeight)return null;
 return{frameId:display.id,revision:display.revision,width:frame.width,height:frame.height,scale:zoom,offsetX:offset.x,offsetY:offset.y,viewportWidth:view.clientWidth,viewportHeight:view.clientHeight};
}
function resizePanel(){const frame=cameraFrame();if(activeAnalysis!=='colors.plots'&&fittedCamera&&frame?.width===fittedCamera.width&&frame?.height===fittedCamera.height&&zoom===fittedCamera.zoom&&offset.x===fittedCamera.x&&offset.y===fittedCamera.y)fit();else draw();individualUI?.redraw?.();}
function syncOcrTextLayer(surface=presentedSurface){ocrTextLayer?.update({presentation:surface?.display?.ocrPresentation,camera:{scale:zoom,x:offset.x,y:offset.y},enabled:activeAnalysis==='various.ocr'&&!!source&&surface===result&&!surface?.previewOnly&&!busy&&!individualCancelled&&!drawing&&!comparingOriginal&&!pointerLoupe?.enabled&&!parameterProvisional()&&!elaProvisional()&&!$('app').classList.contains('original-mode')&&$('layer').value==='result'});}
let tutorialPaint=null;
function draw(){
 if(destroyed)return;
 if(host.visible&&!host.visible()){sourceFrameVisibilityChanged();ocrTextLayer?.clear();return;}
 if(panelResidency?.restoring)return;
 const dpr=Math.min(devicePixelRatio||1,2),w=view.clientWidth,h=view.clientHeight;
 if(!w||!h)return;
 // A lost oversized backing still needs to shrink when the layout settles.
 // Healthy frames keep their existing backing until prepare() is ready.
 if(mainGraphics.lost||ctx.isContextLost?.()){
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  return;
 }
 if(energyViewBusy&&!processedSurface()&&$('layer').value==='result'){$('legend').textContent=t('energyPreviousView');return;}
 const displayed=selectedSurface(),alignedReference=comparisonReference(displayed),cameraSurface=alignedReference??displayed;
 if(pointerLoupe?.enabled&&cameraSurface){zoom=Math.min(view.clientWidth/cameraSurface.width,view.clientHeight/cameraSurface.height)*.95;offset={x:(view.clientWidth-cameraSurface.width*zoom)/2,y:(view.clientHeight-cameraSurface.height*zoom)/2};}
 const comparisonGeometry=alignedReference?comparisonPresentationGeometry(displayed,alignedReference,{zoom,offset,width:w,height:h}):null;
 layouts?.draw();const bounds=comparisonGeometry?.bounds??{left:-offset.x/zoom,top:-offset.y/zoom,right:(w-offset.x)/zoom,bottom:(h-offset.y)/zoom},samplingScale=comparisonGeometry?.samplingScale??zoom;
 let nextSurface=layouts&&layouts.mode!=='tabs'&&!comparingOriginal&&!localMagnifier()?processedSurface():displayed;
 if(nextSurface?.sherloqToken&&(!sherloqPresentationCurrent(nextSurface.sherloqToken)))nextSurface=previousPresentation??null;
 if(!previewSurfaceIsCurrent(nextSurface)){nextSurface?.parameterPreviewPainted?.({presented:false,reason:'revoked-before-draw'});nextSurface=previousPresentation&&previewSurfaceIsCurrent(previousPresentation)?previousPresentation:null;if(!nextSurface)return;}
 if(nextSurface?.prepare&&!nextSurface.prepare(bounds,samplingScale*dpr)){
  if(nextSurface===result&&previousPresentation)nextSurface=previousPresentation;else{ocrTextLayer?.clear();return;}
 }else if(nextSurface===result&&previousPresentation){previousPresentation.close();previousPresentation=null;}
 if(!previewSurfaceIsCurrent(nextSurface))return;
 if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
 if(mainGraphics.lost||ctx.isContextLost?.())return;
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 if(nextSurface){ctx.save();ctx.translate(offset.x,offset.y);ctx.scale(zoom*(comparisonGeometry?.x??1),zoom*(comparisonGeometry?.y??1));ctx.imageSmoothingEnabled=samplingScale<3;nextSurface.draw(ctx,bounds,samplingScale*dpr);
  drawRegionOverlay(ctx,nextSurface);
  ctx.restore();
 }
 if(mainGraphics.lost||ctx.isContextLost?.())return;
 presentedSurface=nextSurface;if(nextSurface&&nextSurface===result){panelResidency?.painted();progressDisplay.presented(nextSurface);}if(!comparingOriginal){loupeComparisonFrame=null;loupeComparisonCurrent=null;loupeComparisonCamera=null;}if(nextSurface&&nextSurface===result&&!nextSurface.previewOnly&&!firstToolFrameReported){firstToolFrameReported=true;openingPhase('first-tool-result-drawn',{resultId:resultMeta?.id,width:nextSurface.width,height:nextSurface.height,compositorAcknowledged:false});}if(nextSurface===result&&nextSurface?.sherloqToken&&!nextSurface.sherloqPaintReported){nextSurface.sherloqPaintReported=true;sherloqSchedule.painted=(sherloqSchedule.painted??0)+1;sherloqSchedule.lastPaintLatencyMs=performance.now()-nextSurface.sherloqToken.requestedAt;sherloqEvent('painted',nextSurface.sherloqToken,{latencyMs:sherloqSchedule.lastPaintLatencyMs,resultId:resultMeta?.id});}if(nextSurface&&!presentedFrameOwners.has(nextSurface))presentedFrameOwners.set(nextSurface,presentedFrameSourceCurrent());reportPreparedMagnifierPainted(nextSurface);if(nextSurface===source||presentedLoupeSource(nextSurface)){if(openingDisplay){const priorOpening=openingDisplay;openingDisplay=null;priorOpening.close?.();}firstSourceFrame.presented(source);}syncOcrTextLayer(nextSurface);localChannelHistogram?.draw();
 if(nextSurface&&nextSurface===result){reportPresentedPreview(nextSurface);preparePaintedParameterWorker(nextSurface);finishZeroViewPresentation(nextSurface);if(!nextSurface.previewOnly)refreshEnergyHistogram({afterPaint:true});}
 $('analysis-state').hidden=individualMode()||!source||!!processedSurface()||$('app').classList.contains('original-mode');$('analysis-state').textContent=automaticMode()?autoText(busy?'Analyse automatique en cours…':'Prêt pour l’analyse automatique.',busy?'Automatic analysis running…':'Ready for automatic analysis.'):t(compositeMode()?(busy?'compositeComputing':'compositeWaiting'):(busy?'originalComputing':'originalPending'));
 $('zoom').value=displayedZoom()+'%';$('legend').textContent=zeroViewPresentation?zeroViewRendering():elaParameterDraft?t('elaDraftView'):energyViewBusy?t('energyPreviousView'):energyPreviewed?t('energyDraftView'):individualMode()?toolTitle(activeAnalysis,lang):automaticMode()&&$('layer').value==='result'&&result?automaticLegend():t($('layer').value==='result'&&processedSurface()?(compositeMode()?'compositeLegend':energyMode?(elaMode==='scores'?(energyUI?.presentation('scores').field==='both'?'energyScoreBothLegend':energyUI?.presentation('scores').field==='unified'?'energyScoreUnifiedLegend':'energyScoreLegend'):'energyLegend'):'resultLegend'):'legend');if(synthesisState.enabled&&resultMeta?.synthesis&&$('layer').value==='result'&&!individualMode()&&!automaticMode()&&!compositeMode())$('legend').textContent=energyMode||elaParameterDraft||energyPreviewed?$('legend').textContent+' · '+t('elaSynthesisExperimental'):t('elaSynthesisLegend');pointerLoupe?.draw();
 if(host.onTutorialFrame){
  tutorialPaint=source&&nextSurface?{source,width:source.width,height:source.height,x:offset.x,y:offset.y,scale:zoom,viewportWidth:w,viewportHeight:h,comparingOriginal}:null;
  host.onTutorialFrame();
 }
 host.changed?.();
}

// Presentation metadata stays with the actual frame, including a frozen prior
// viewport; native display descriptors and source selections remain untouched.
function rememberSourceRegionPresentationSpace(frame,presentation){
 const value=typeof presentation==='string'?{coordinateSpace:presentation}:presentation;if(!frame||!value)return;
 const context={};if(typeof value.coordinateSpace==='string')context.coordinateSpace=value.coordinateSpace;else if(typeof value.coordinates==='string')context.coordinateSpace=value.coordinates;
 if(Array.isArray(value.sourceOrigin)&&value.sourceOrigin.length===2&&value.sourceOrigin.every(n=>Number.isSafeInteger(n)&&n>=0)){context.sourceOrigin=Object.freeze([...value.sourceOrigin]);if(value.clip===true)context.clip=true;}
 if(value.sourceContours===false)context.sourceContours=false;
 if(value.sherloqOutput===true){
  context.sherloqOutput=true;context.sherloqSourceSha256=value.sherloqSourceSha256??hash;
  const dimensions=value.sourceDimensions??source;
  if(dimensions&&[dimensions.width,dimensions.height].every(n=>Number.isSafeInteger(n)&&n>0))context.sourceDimensions=Object.freeze({width:dimensions.width,height:dimensions.height});
 }
 sourceRegionPresentationSpaces.set(frame,Object.freeze(context));
}
function sourceRegionPresentationOrigin(frame){
 const explicit=sourceRegionPresentationSpaces.get(frame)?.sourceOrigin;if(explicit)return[...explicit];
 const origin=sourceRegionDisplayDomain?.origin;
 if(host.sourceOnly||!frame||frame===source||!Array.isArray(origin)||origin.length!==2||!origin.every(v=>Number.isSafeInteger(v)&&v>=0))return[0,0];
 // A native result may already be restored to the full Original grid. The
 // analysis crop origin then describes inputs, not this canvas coordinate frame.
 const width=source?.width??sourceRegionDisplayDomain?.sourceWidth,height=source?.height??sourceRegionDisplayDomain?.sourceHeight;
 if(frame.width===width&&frame.height===height)return[0,0];
 return[...origin];
}
function drawRegionOverlay(c,frame=presentedSurface){
 const originalScope=host.sourceOnly?host.getOriginalSourceRegions?.():null;
 const highlight=host.sourceOnly?host.getOriginalRegionsHighlight?.():regionController?.highlight;
 const openingZones=host.sourceOnly?openingInteraction?.regionDraft?.snapshot?.():null;
 const zoneItems=openingZones?.zones??(originalScope?originalScope.zones:regionController?.scope?.manual?.zones??regions);
 const zoneOrigin=sourceRegionPresentationOrigin(frame);
 const drawPoly=(poly,color,bright=false)=>{if(!poly?.length)return;c.beginPath();poly.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));if(poly.length>2)c.closePath();if(bright){c.fillStyle=color+'66';c.fill();c.strokeStyle='#ffffff';c.lineWidth=6/zoom;c.stroke();}c.strokeStyle=color;c.lineWidth=(bright?3:1.5)/zoom;c.stroke();};
 if(host.sourceOnly&&!openingZones&&originalScope&&!originalScope.enabled)return;
 if(regionController?.mode==='biomes'){if(highlight?.kind==='biome'){const group=regionController.groups.find(g=>g.id===highlight.id);for(const p of group?.polygons??[])drawPoly(p,'#328cff',true);}return;}
 const presentation=sourceRegionPresentationSpaces.get(frame),projection=presentation?.sherloqOutput?sourceRegionPresentationGeometry(frame,presentation):null;if(presentation?.sourceContours===false||['frequency','frequency-grid','independent-native-frequency-grid','independent-native-frequency-atlas'].includes(presentation?.coordinateSpace))return;
 if(!originalScope&&!$('show-zones').checked&&!regionController?.active())return;
 const clipped=presentation?.clip===true;if(clipped)c.save();
 try{if(clipped){c.beginPath();c.rect(0,0,frame.width,frame.height);c.clip();}for(const r of [...zoneItems,...(draft?[draft]:[])]){if(r.enabled===false)continue;const color=r.kind==='exclusion'?'#f34d42':'#38cf8c',poly=r.polygon??[[r.x0,r.y0],[r.x1,r.y0],[r.x1,r.y1],[r.x0,r.y1]];drawPoly(poly.map(([x,y])=>[(x-zoneOrigin[0])*(projection?.x??1),(y-zoneOrigin[1])*(projection?.y??1)]),color,highlight?.kind==='zone'&&highlight.id===r.id);}}
 finally{if(clipped)c.restore();}
}
const imageInteraction=e=>!e?.target?.closest?.('#tool-results,button,input,select,textarea,dialog');
function point(e){const r=view.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top};}
function imagePoint(p){
 const frame=selectedSurface()??source,origin=sourceRegionPresentationOrigin(frame),reference=comparisonReference(frame),x=reference?reference.width/frame.width:1,y=reference?reference.height/frame.height:1,presentation=sourceRegionPresentationSpaces.get(frame),projection=presentation?.sherloqOutput?sourceRegionPresentationGeometry(frame,presentation):null;
 return{x:origin[0]+Math.round(Math.max(0,Math.min(frame.width,(p.x-offset.x)/(zoom*x)))/(projection?.x??1)),y:origin[1]+Math.round(Math.max(0,Math.min(frame.height,(p.y-offset.y)/(zoom*y)))/(projection?.y??1))};
}
function zoomAt(p,factor){if(pointerLoupe?.enabled){loupeSettings={...loupeSettings,zoom:Math.min(3600,Math.max(loupeMinimumZoom(loupeSettings,zoom,localMagnifier()),loupeScale(loupeSettings,zoom,localMagnifier())*100*factor))};pointerLoupe.set(effectiveLoupe());host.onLoupeChange?.(loupeSettings);draw();return;}if(individualUI?.zoomBy?.(factor))return;const next=Math.max(.02,Math.min(36,zoom*factor));offset={x:p.x-(p.x-offset.x)*next/zoom,y:p.y-(p.y-offset.y)*next/zoom};zoom=next;draw();}
function renderRegions(){regionController?.refresh();$('zones').replaceChildren();regions.forEach((r,i)=>{const li=document.createElement('li');li.textContent=`${i+1}${r.envelope?' · '+autoText('Enveloppe','Envelope'):''} · [${r.x0}, ${r.y0}] → [${r.x1}, ${r.y1}]`;const b=document.createElement('button');b.textContent='×';b.setAttribute('aria-label',t('clear')+' '+(i+1));b.onclick=()=>{regions.splice(i,1);renderRegions();draw();};li.append(b);$('zones').append(li);});}
const sourceOpeningPreview=createSourceOpeningPreviewRelay({publish:(preview,owner)=>host.sourceOnly&&host.onSourcePreview?.(preview,{file:owner.file,imageId:owner.imageId})===true,isCurrent:owner=>!destroyed&&revision===owner.revision});
let sourceMeter=null;
async function openFile(file,{throwOnFailure=false,openingMeter}={}){
 if(!file)return;
 try{await localChannelHistogram?.drainDepthResults();}
 catch(error){
  const evidence=errorJournal.record(error,{operation:'file.load',phase:'source-retirement',sourceSha256:hash,width:source?.width,height:source?.height});
  resultMeta=resultMeta?{...resultMeta,ui:{...resultMeta.ui,failedSourceChange:evidence}}:{operation:'file.load',status:'error',error:evidence.error,context:evidence.context};
  $('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;translateTaskActions();status(t('error')+' · '+errorText(error,lang));controls();
  if(throwOnFailure)throw error;return false;
 }
 if(openingInteraction&&openingInteraction.file!==file)clearOpeningPresentation();firstToolFrameReported=false;stop({keepIndividual:individualMode(),keepAutomatic:automaticMode()});invalidate({preserve:false});nativeSourceSurface=null;sourcePrecisionCapabilities=null;workingDepth=8;workingDepthExplicit=false;fileInput=null;sourceEncodingFormat=null;loaded=false;source?.close?.();source=null;hash='';energyHistogramUI?.update(null);elaAutomatic=null;syncElaAutomatic();$('file-info').textContent=t('noImage');$('empty').hidden=false;draw();busy=true;controls();status(t('loading'));const rev=revision,openingAt=performance.now();let openingPreviewOwner=null;openingPhase('source-import-start');
 const meter=openingMeter??createOpeningProgress(file,{
  cold:!worker,valid:()=>!destroyed&&rev===revision,visible:()=>host.visible?.()!==false,
  publish:value=>host.analysisProgress?.(value)
 });
 sourceMeter=meter;meter.bind($('progress'));
 try{
  if(individualDisposing)await drainRetiredPanelClients('individual');if(automaticDisposing)await drainRetiredPanelClients('automatic');if(compositeDisposing)await compositeCleanup;if(rev!==revision)return;
  const id=crypto.randomUUID();openingPreviewOwner=sourceOpeningPreview.begin({file,imageId:id,revision:rev});
  openingPhase('source-client-bootstrap-start');const capabilitiesAt=performance.now();engineCapabilities=await request('capabilities');if(rev!==revision)return;openingPhase('source-client-bootstrap-end',{milliseconds:performance.now()-capabilitiesAt});renderCapabilities();
  const loadAt=performance.now();openingPhase('source-load-start');meter.decode();const descriptor=await request('load',{id,blob:file});openingPhase('source-load-end',{milliseconds:performance.now()-loadAt,preparationMs:descriptor.metrics?.preparationMs,decoder:descriptor.provenance?.decoder,width:descriptor.width,height:descriptor.height,sourceSha256:descriptor.sha256});if(rev!==revision)return;
  meter.render();const digest=descriptor.sha256;
  if(expectedHash&&digest!==expectedHash)throw new Error(t('sessionMismatch'));
  if(restoring&&regions.some(r=>r.x1>descriptor.width||r.y1>descriptor.height))throw new Error('Region outside image');
  loaded=true;adoptSourcePrecision(descriptor,{reset:true});sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});fileInput=file;hash=digest;imageId=id;syncRecompressionControls();beginSourceFrame();individualUI?.setFile(file);expectedHash='';captureInheritedSourceRegions({sourceRegions:null},{sourceChanged:true});if(pendingSourceRegionsLocalOverride!==null)sourceRegionsLocalOverride=pendingSourceRegionsLocalOverride;else sourceRegionsLocalOverride=false;pendingSourceRegionsLocalOverride=null;
  if(!restoring)regions=[];regionController?.sourceChanged();$('file-info').textContent=`${file.name} · ${descriptor.width} × ${descriptor.height} · ${(file.size/1024**2).toFixed(2)} MiB`;$('empty').hidden=true;if(!openingDisplay||openingDisplay.width!==source.width||openingDisplay.height!==source.height)fit();host.onSourceNativeReady?.({file:fileInput,imageId,hash,source,description:$('file-info').textContent,...(sourceRegionsSnapshot()?{sourceRegions:structuredClone(sourceRegionsSnapshot())}:{})});
  if(pendingScientificRegions){const pendingRegions=pendingScientificRegions;await regionController?.restore(pendingRegions);if(rev!==revision)return;if(pendingScientificRegions===pendingRegions)pendingScientificRegions=null;regions=regionController.rectangles();}restoring=false;renderRegions();draw();status(host.sourceOnly?(lang==='fr'?'Prêt.':'Ready.'):t('ready'));
  if(host.sourceOnly&&host.onSourcePreview&&host.sourcePreviewSatisfied?.(file)!==true){void sourceOpeningPreview.fallback(openingPreviewOwner,{display:descriptor.surface,readDisplay:payload=>request('read-display',payload)}).catch(error=>{if(rev===revision&&error.code!=='CANCELLED')diagnostic({level:'warning',kind:'opening-preview.shared-display',error:{code:error.code,message:error.message}});});}
 }catch(e){meter.stop();sourceOpeningPreview.clear(openingPreviewOwner);if(rev===revision){const evidence=errorJournal.record(e,{operation:'original',phase:'source-load'});if(e?.code!=='CANCELLED')console.debug('SHERLOQ source load diagnostic: '+JSON.stringify(evidence));if(elaBudgetOwner)stop();else{terminatePanel(worker);worker=null;loaded=false;cleanupTemporarySessions();}status(t('error')+' · '+errorText(e,lang));}}
 finally{if(rev!==revision||!fileInput)meter.stop();else if(!openingMeter)meter.loaded();
 if(rev===revision){openingPhase('source-import-settled',{milliseconds:performance.now()-openingAt,succeeded:!!fileInput});busy=false;controls();if(fileInput)queueAnalysis();}}
}

let restoring=false;
function publishCalculationError(error,{operation,phase='calculation',parameters,view,backend,preserveResult=false}={}){
 const evidence=errorJournal.record(error,{operation,phase,parameters,view,backend,width:source?.width,height:source?.height,sourceSha256:hash});
 if(!preserveResult){retireResult(false);presentedSurface=null;$('layer').value='source';}
 resultMeta={...(preserveResult&&resultMeta?{...resultMeta,calculationStatus:resultMeta.calculationStatus??resultMeta.status}:{}),operation,status:'error',originalSha256:hash,error:evidence.error,context:evidence.context};$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;translateTaskActions();status(t('error')+' · '+errorText(error,lang));
}
async function run(options={}){if(localChannelHistogram?.handlesAnalysis){localChannelHistogram.refresh();return;}if(sherloqDynamic())return requestSherloq(options);return runNow(options);}
async function runNow(options={}){firstSourceFrame.cancelAnalysis();if(busy||energyViewBusy||elaPreviewBusy){if(elaParameterDraft)commitElaParameters();return;}if(drawing)setDrawing(false);if(individualMode())return runIndividual(options);if(automaticMode())return runAutomatic();if(compositeMode())return runComposite();clearTimeout(autoRunTimer);autoRunTimer=null;if(busy||energyViewBusy)return;if(!fileInput)return status(t('needImage'));if(!energyMode&&experimentalRecompressionEnabled()&&params.recompression?.codec==='source'&&!elaSourceCompressionSupported(sourceEncodingFormat))return status(lang==='fr'?'Ce format source ne propose pas de mode avec perte pour l’ELA. Choisissez une autre compression.':'This source format has no lossy ELA mode. Choose another compression.');const mode=$('zone-mode').value;if(mode==='pair'&&regions.length!==2)return status(t('pairError'));if(mode!=='whole')return status(t('unsupported'));const previousSize=processedSurface()??source,previousWidth=previousSize?.width,previousHeight=previousSize?.height;busy=true;controls();invalidate();
 // A native run retires the worker's prior result before it can fail. Only a
 // successfully accepted replacement may supply IDs to subsequent previews.
 lastScientificClassic=lastScientificEnergy=null;const rev=revision,sourceRegionOwner=sourceRegionTaskIdentity();let presentationClamped=false,submitted,energyRequest,calculationPhase='preparation';
 const meter=startProgress(rev,energyMode?'ela.energy':'ela.classic',!loaded,synthesisState.enabled?'synthesis':energyMode?elaMode:params.recompression?.format,synthesisState.enabled?10:1,'',consumeCalibration());
 status(t('running'));try{await prepareResultSpace();if(rev!==revision)return;if(individualDisposing)await drainRetiredPanelClients('individual');if(automaticDisposing)await drainRetiredPanelClients('automatic');if(compositeDisposing)await compositeCleanup;if(rev!==revision)return;if(!loaded){engineCapabilities=await request('capabilities');if(rev!==revision)return;renderCapabilities();const descriptor=await request('load',{id:imageId,blob:fileInput});if(rev!==revision)return;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});$('tab-original').title='Engine RGB8';draw();}energyRequest=energyMode?prepareEnergyRequest():null;submitted=await bindSourceRegionTask({id:'ela-'+rev,imageId,operation:energyMode?'ela.energy':'ela.classic',params:energyMode?energyRequest.params:effectiveElaParams(),...(energyMode?{presentation:energyRequest.presentation}:{}),backend:requestedBackend({operation:energyMode?'ela.energy':'ela.classic',params:energyMode?energyRequest.params:effectiveElaParams()},{},getAdaptivePreferenceStore()),regions:[]});if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;bindSherloqTask(submitted,sourceRegionOwner);calculationPhase='calculation';if(synthesisState.enabled)submitted={...submitted,synthesis:true,synthesisParams:effectiveElaParams(),synthesisPresentation:synthesisState.displayParams(params)};meter.compute();const output=await request('run',submitted);meter.render();calculationPhase='presentation';if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;await acknowledgeSourceRegionTask(submitted,sourceRegionOwner);if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;adoptSourceRegionPresentation(output,submitted,sourceRegionOwner);if(energyMode&&!energyUI.accept(output.data.metadata,energyRequest.token))return;if(energyMode){lastScientificEnergy={id:output.id,quality:output.data.contexts?.[0]?.nativeMetadata?.quality??output.data.metadata.quality,params:{...output.provenance.params},synthesis:output.synthesis??null,synthesisSelection:synthesisSelection(),...(output.data.contextLayout?{emptyContexts:output.data.contexts.length===0}:{})};lastScientificClassic=null;energyHistogramUI?.setContexts(output.data.contexts??[],output.presentation?.sourceFragment);presentationClamped=energyUI.observePresentation?.(output.presentation)===true;}else{lastScientificClassic={id:output.id,...(output.synthesis?{synthesis:output.synthesis}:{})};lastScientificEnergy=null;}engineCapabilities=await request('capabilities');if(rev!==revision)return;renderCapabilities();retireResult();result=remoteSurface(energyMode?output.display:elaView(output.display,options));if(sherloqCurrent)result.sherloqToken=sherloqCurrent;const {pixels,display,...meta}=output;resultMeta={...meta,parameters:output.provenance.params,capabilities:{browser:browserCapabilities,engine:engineCapabilities},ui:{version:'0.38.0',sourcePreview:'engine.readDisplay: bounded sampled frames; exact original retained',regionMode:'whole',sourceSha256:hash,...(activeElaAutomatic()?{elaAutomatic:activeElaAutomatic()}:{}),...(energyMode?{elaMode,...(elaMode==='scores'?{elaParameters:effectiveElaParams(),elaBaseSource:'classic'}:{}),presentation:{...energyRequest.presentation,...output.presentation}}:{}),memory:{rgbBudgetBytes:uiRGBBudget,retainedRGBBytes:(source?.byteLength||0)+(result?.byteLength||0),tileCacheBytes:tileCache.bytes,tileCacheLimitBytes:tileCache.limit,storageEstimate,storageBackend:'engine surface storage; original Blob retained without UI arrayBuffer copy',display:'complete viewport frames; sampled preview below 100%; analysis/export unchanged'}}};if(!energyMode)radicalReport();rememberProcessing(resultMeta,submitted);$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('layer').value=$('app').classList.contains('original-mode')?'source':'result';$('export-png').disabled=false;$('export-report').disabled=false;$('energy-npz').disabled=!energyMode;$('energy-json').disabled=!energyMode;if(!presentationClamped){if(result.width!==previousWidth||result.height!==previousHeight)fit();draw();awaitResultFrame(meter);status(sourceRegionCompletedStatus(output));}}catch(e){if(rev===revision){lastScientificClassic=lastScientificEnergy=null;if(e.code==='CANCELLED')status(t('cancelled'));else publishCalculationError(e,{operation:submitted?.operation??(energyMode?'ela.energy':'ela.classic'),phase:calculationPhase,parameters:submitted?.params??(energyMode?energyRequest?.params:{...params}),view:energyRequest?.presentation,backend:submitted?.backend??(energyMode?'auto':'cpu')});}}finally{
 if(rev===revision){
  busy=false;controls();
  if(presentationClamped&&resultMeta&&hasRetainedEnergy()){
   void refreshEnergyView({meter}).finally(()=>meter.leave());
  }else{meter.leave();refreshEnergyHistogram();}
 }else meter.leave();
}}
let localDownloadShelf;
function download(value,name,options){if(host.download)return host.download(value,name,options);localDownloadShelf??=createDownloadShelf({document,parent:$('toolbox'),before:$('toolbox').querySelector('.availability-note'),language:()=>lang,onError:error=>status(t('error')+' · '+error.message)});return localDownloadShelf.download(value,name,options);}
function exportJSON(value,name){return download(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),name);}
async function restore(file){if(!file)return;try{if(file.size>1024**2)throw new Error('Session > 1 MiB');const v=JSON.parse(await file.text());v.operation=currentToolId(v.operation);if(v.workingDepth!==undefined&&![8,16].includes(v.workingDepth))throw new Error('Invalid working depth');if(v.schema!=='sherloq.session/1'||!['original','ela.classic','ela.energy','composite','analysis.complete','analysis.clones',...Object.keys(toolCatalog)].includes(v.operation))throw new Error('Unsupported session');const p=validParams(v.params),restoredSynthesis=validElaSynthesisSession(v.elaSynthesis),energy=validEnergySettings(v.energy),composite=validCompositeSettings(v.composite),automatic=validAutomaticSettings(v.automatic),restoredElaMode=v.operation==='ela.energy'?validElaMode(v.elaMode??'biomes'):'classic';if(!Array.isArray(v.regions)||v.regions.length>100)throw new Error('Invalid regions');for(const r of v.regions)if(!['x0','y0','x1','y1'].every(k=>Number.isInteger(r[k])&&r[k]>=0&&r[k]<100000)||r.x0>=r.x1||r.y0>=r.y1)throw new Error('Invalid region');if(!['whole','pair','cross','independent'].includes(v.regionMode))throw new Error('Invalid region mode');if(v.sha256&&!/^[a-f0-9]{64}$/.test(v.sha256))throw new Error('Invalid fingerprint');const restoredSourceRegions=v.sourceRegions?await validateOriginalSourceRegions(v.sourceRegions):null;if(restoredSourceRegions&&v.sha256&&restoredSourceRegions.sourceSha256!==v.sha256)throw new Error('Source-region session belongs to another image.');if(v.sourceRegionsLocalOverride!==undefined&&typeof v.sourceRegionsLocalOverride!=='boolean')throw new Error('Invalid local source region mode.');pendingWorkingDepth=v.workingDepth??null;pendingSourceRegions=restoredSourceRegions;pendingSourceRegionsLocalOverride=v.sourceRegionsLocalOverride??!!v.scientificRegions?.scope;await localChannelHistogram?.drainDepthResults();stop();invalidate({preserve:false});source?.close?.();source=null;fileInput=null;sourceEncodingFormat=null;hash='';params=synthesisState.restore(restoredSynthesis,loadRadical(p));energyUI.load(energy);loadAutomaticSettings(automatic);for(const key of ['quality','stage','view'])$('composite-'+key).value=composite[key];individualUI?.restore(v.individual);activeAnalysis=toolCatalog[v.operation]?v.operation:v.operation.startsWith('analysis.')?v.operation:v.operation==='composite'?'composite':'ela.classic';setElaMode(restoredElaMode);chooseTool(activeAnalysis);regions=v.regions;pendingScientificRegions=v.scientificRegions??null;expectedHash=v.sha256||'';restoring=true;$('zone-mode').value=v.regionMode;$('preset').value='manual';syncParams();renderRegions();$('empty').hidden=false;$('file').value='';$('file-info').textContent=t('noImage');controls();status(t('restored'));}catch(e){status(t('error')+' · '+e.message);if(host.managed)throw e;}finally{$('load-session').value='';}}
$('language').onchange=()=>{lang=$('language').value;translate();};$('file').accept=imageAccept;
$('file').onchange=e=>openFile(e.target.files[0]);$('run').onclick=run;$('cancel').onclick=()=>{if(automaticMode()){if(automaticD2Preview?.pending)return cancelAutomaticD2Preview();if(automaticPresentationDraft)return cancelAutomaticOpacityPreview();return pauseAutomatic();}host.openingCancelled?.();stop();$('progress').value=0;status(t('cancelled'));};
// Numeric gestures keep the engine's native source and scientific result alive.
// Each input replaces the sole queued draft; release discards drafts and commits
// the normal native calculation once, with the existing stage caches.
function beginElaParameters({newIntent=false}={}){forgetBits();if(sherloqDynamic()&&!miniElaPreview()){elaParameterDraft=false;elaPreviewQueued=null;elaPreviewCommit=false;return;}
 // A trailing change/blur belongs to the existing edit and must not cancel its
 // scheduled exact result. Only an actual new gesture can reopen that commit.
 if(elaParameterDraft){
  if(newIntent&&elaPreviewCommit){clearTimeout(autoRunTimer);autoRunTimer=null;elaPreviewCommit=false;elaPreviewQueued=null;elaPreviewVersion++;elaPreviewEpoch++;}
  return;
 }
 clearTimeout(autoRunTimer);autoRunTimer=null;
 if(!energyViewBusy&&!busy)revision++;
 energyViewRevision++;energyViewQueued=false;elaPreviewVersion++;elaPreviewEpoch++;elaPreviewCommit=false;elaParameterDraft=true;
 retireResult();if(previousPresentation)$('layer').value='result';
 exportController?.abort();controls();draw();status(t('running'));
}
function commitElaParameters(){if(sherloqDynamic()){
  if(miniElaPreview()){
   if(!elaParameterDraft||elaPreviewCommit)return;
   elaPreviewCommit=true;elaPreviewEpoch++;revokeElaParameterPreview();
   if(elaPreviewBusy)return;
  }
  void requestSherloq();return;
 }
 if(!elaParameterDraft||elaPreviewCommit)return;elaPreviewQueued=null;elaPreviewVersion++;elaPreviewEpoch++;elaPreviewCommit=true;
 if(['biomes','scores'].includes(elaMode)||elaMode==='classic'&&synthesisState.enabled)cancelSupersededLocalPreviews();
 controls();if(!elaPreviewBusy&&!energyViewBusy&&!busy)finishElaParameters();
}
async function estimateClassicAuto(){
 if(busy||energyViewBusy||elaProvisional()||exportController||!fileInput||!source||individualMode()||automaticMode()||compositeMode())return;
 clearTimeout(autoRunTimer);autoRunTimer=null;const owner=sourceRegionTaskIdentity(),rev=revision,sourceId=imageId,sourceHash=hash,sourceWidth=source.width,sourceHeight=source.height;busy=true;controls();status(t('elaAutoEstimating'));
 autoEstimate=null;
 const until=energyMode?.12:loaded?.24:.48;
 const calibration=startProgress(rev,'ela.auto',!loaded,elaMode,1,'',0,until);
 try{
  // An adopted workspace display is ready for Auto even before its native
  // worker exists. Each await must retain this exact source and operation.
  if(individualDisposing){await drainRetiredPanelClients('individual');if(!sourceRegionTaskIsCurrent(owner))return;}
  if(automaticDisposing){await drainRetiredPanelClients('automatic');if(!sourceRegionTaskIsCurrent(owner))return;}
  if(compositeDisposing){await compositeCleanup;if(!sourceRegionTaskIsCurrent(owner))return;}
  if(!loaded){
   const capabilities=await request('capabilities');if(!sourceRegionTaskIsCurrent(owner))return;engineCapabilities=capabilities;renderCapabilities();
   const descriptor=await request('load',{id:sourceId,blob:owner.file});if(!sourceRegionTaskIsCurrent(owner))return;
   loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});$('tab-original').title='Engine RGB8';draw();
  }
  const submitted=await bindSourceRegionTask({});if(!sourceRegionTaskIsCurrent(owner))return;calibration.compute();const domain=submitted.sourceRegionDomain??null,answer=await request('estimate-ela-auto',{imageId:sourceId,sourceSha256:sourceHash,params:effectiveElaParams(),backend:requestedBackend({operation:'ela.classic',params:effectiveElaParams()},{},getAdaptivePreferenceStore()),...(domain?{sourceRegionDomain:domain}:{})});
  if(!sourceRegionTaskIsCurrent(owner))return;
  if(answer.imageId!==sourceId||answer.sourceSha256!==sourceHash||answer.width!==sourceWidth||answer.height!==sourceHeight)throw new EngineError('INVALID_INPUT','Automatic ELA estimate differs from its native source.');
  if(domain){const observed=await compileOriginalSourceRegions(answer.sourceRegionDomain),grid=answer.analysisGrid;if(observed.fingerprint!==domain.fingerprint||!grid||grid.width!==domain.width||grid.height!==domain.height||grid.origin?.[0]!==domain.origin[0]||grid.origin?.[1]!==domain.origin[1])throw new EngineError('SOURCE_REGIONS_INVALID','Automatic ELA estimate differs from its admitted source domain.');}
  else if(answer.sourceRegionDomain)throw new EngineError('SOURCE_REGIONS_INVALID','Automatic ELA estimate unexpectedly belongs to a restricted source domain.');
  if(!sourceRegionTaskIsCurrent(owner))return;const current=await analysisSourceDomain();if(!sourceRegionTaskIsCurrent(owner))return;
  if((domain?.fingerprint??null)!==(current?.fingerprint??null)){sourceRegionsStale=true;status(t('changed'));return;}
  const proposal=validParams(answer.parameters);calibration.finish();busy=false;elaParameterKind='classic';beginElaParameters();params={...proposal,...(!experimentalRecompressionEnabled()&&params.recompression?{recompression:params.recompression}:{})};elaAutomatic={...answer,sourceRegionFingerprint:domain?.fingerprint??null,parameters:{...proposal}};syncParams();$('preset').value='manual';persistSettings();
  diagnostic({level:'info',kind:'ela.auto.estimated',operation:'ela.classic',sourceSha256:hash,...(domain?{sourceRegionDomain:domain,analysisGrid:answer.analysisGrid}:{}),estimate:answer.estimate,calibration:answer.calibration,parameters:{...params}});autoEstimate={settings:elaAutomatic,until};commitElaParameters();
 }catch(error){if(sourceRegionTaskIsCurrent(owner))status(error.code==='CANCELLED'?t('cancelled'):t('error')+' · '+errorText(error,lang));}
 finally{calibration.stop();if(rev===revision){busy=false;controls();}}
}
for(const id of ['ela-auto','energy-ela-auto'])if($(id))$(id).onclick=estimateClassicAuto;
function parameterGestureIdentity(event={}){return Number.isSafeInteger(event.gestureEpoch)&&event.gestureEpoch>0?{gestureEpoch:event.gestureEpoch,controlRequestId:event.controlRequestId,lastAdmittedInput:event.lastAdmittedInput}:{};}
const elaHeldOwners=createLocalHeldPreviewOwners(),energyHeldOwners=createLocalHeldPreviewOwners();let energyViewFrame=null;
function captureElaHeldOwner(){const owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,workerOwner=worker,rev=revision,epoch=elaPreviewEpoch,mode=elaMode,nativeEnergy=lastScientificEnergy,nativeClassic=lastScientificClassic,controller=regionController,scope=controller?.scope,scopeFingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride;return()=>!destroyed&&!sourceRegionsStale&&worker===workerOwner&&!!workerOwner&&source===sourceOwner&&fileInput===fileOwner&&revision===rev&&elaPreviewEpoch===epoch&&elaMode===mode&&lastScientificEnergy===nativeEnergy&&lastScientificClassic===nativeClassic&&regionController===controller&&controller?.scope===scope&&scope?.fingerprint===scopeFingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&sourceRegionTaskIsCurrent(owner);}
function elaHeldSettings(action){const prepared=prepareEnergyRequest();return{action,mode:elaMode,synthesis:synthesisState.enabled,params:action==='preview-classic'?effectiveElaParams():{...prepared.params},presentation:action==='preview-classic'?{}:{...prepared.presentation},context:energyContextSelection()};}
function energyHeldSettings(){return{mode:elaMode,params:prepareEnergyRequest().params,presentation:energyUI.presentation(elaMode),context:energyContextSelection()};}
function queueElaParameterPreview(gestureEvent){if(sherloqDynamic()&&!miniElaPreview()){void requestSherloq();return;}
 if(!loaded||!worker||!fileInput||busy||elaPreviewCommit||individualMode()||automaticMode()||compositeMode())return;
 const limit=miniElaPreview()?Math.min(768,Number(params.equalization.sherloq7c.maxSide)||768):gestureEvent?.field==='equalization'?768:0;
 const preview={adaptive:true,...(limit?{maxWidth:limit,maxHeight:limit}:{}),...(elaAdaptiveFeedback?{adaptiveFeedback:elaAdaptiveFeedback}:{})};let job;
 if(energyMode&&elaParameterKind!=='classic'){if(!lastScientificEnergy)return;const prepared=prepareEnergyRequest();energyHistogramUI?.markers(prepared.params,resultMeta?.data?.metadata,{draft:true});job={action:'preview-energy-parameters',payload:{resultId:lastScientificEnergy.id,...energyContextSelection(),params:{...prepared.params},presentation:{...prepared.presentation},backend:requestedBackend({operation:'ela.energy',params:prepared.params},{},getAdaptivePreferenceStore()),preview}};}
 else job={action:'preview-classic',payload:{imageId,...(lastScientificClassic?.id?{resultId:lastScientificClassic.id}:synthesisState.enabled&&lastScientificEnergy?.id?{resultId:lastScientificEnergy.id}:{}),params:effectiveElaParams(),backend:requestedBackend({operation:'ela.classic',params:effectiveElaParams()},{},getAdaptivePreferenceStore()),preview}};
 if(synthesisState.enabled)job.payload={...job.payload,synthesis:true};
 if(Number.isSafeInteger(gestureEvent?.gestureEpoch)&&gestureEvent.gestureEpoch>0){job.gesture={...gestureEvent};const held=gestureEvent.field.replace(/^energy-ela-|^energy-/,'').replace(/-number$/,''),nativeOwner=captureElaHeldOwner();job.frame=elaHeldOwners.own(job.gesture,{settings:elaHeldSettings(job.action),heldPath:held==='equalization'?['params','equalization','values',equalizationMethods.findIndex(m=>m.id===params.equalization.method)]:held==='palette-colors'?['params','recompression','paletteColors']:['params',held],getSettings:()=>elaHeldSettings(job.action),isCurrent:()=>elaParameterDraft&&!elaPreviewCommit&&nativeOwner()});}elaPreviewQueued=job;elaPreviewVersion++;cancelSupersededLocalPreviews({retainOwned:true});void pumpElaParameterPreview();
}
async function pumpElaParameterPreview(){
 if(!elaParameterDraft||elaPreviewCommit){elaPreviewQueued=null;return;}
 if(elaPreviewBusy||energyViewBusy||busy||!elaPreviewQueued)return;
 elaPreviewBusy=true;controls();const rev=revision,epoch=elaPreviewEpoch,sourceId=imageId;
 try{while(elaPreviewQueued&&rev===revision&&epoch===elaPreviewEpoch&&elaParameterDraft&&!elaPreviewCommit){
  const job=elaPreviewQueued,version=elaPreviewVersion;elaPreviewQueued=null;
  const submitted=await bindSourceRegionTask({operation:job.action==='preview-classic'?'ela.classic':'ela.energy',params:job.payload.params}),domain=submitted.sourceRegionDomain;if(rev!==revision||epoch!==elaPreviewEpoch||sourceId!==imageId)return;if(sourceRegionsStale||(job.frame?!job.frame.isCurrent():version!==elaPreviewVersion)){continue;}
  const flight=beginLocalPreviewFlight(job.frame,job.gesture,job.action==='preview-classic'?'ela.classic':'ela.energy');job.payload.preview={...job.payload.preview,...(job.frame?.calculated?.mode==='biomes'?{integerHalving:true,...(elaAdaptiveFeedback?{adaptiveFeedback:elaAdaptiveFeedback}:{})}:{}),continuity:localPreviewContinuity.snapshot(flight.progress)};let answer;try{answer=await request(job.action,{...job.payload,...(domain?{sourceRegionDomain:domain}:{})});}catch(error){if(rev!==revision||epoch!==elaPreviewEpoch)return;if(version!==elaPreviewVersion)continue;if(error.code==='DRAFT_BASE_MISMATCH'){status(t('elaDraftView'));continue;}throw error;}finally{finishLocalPreviewFlight(flight);}
  if(rev!==revision||epoch!==elaPreviewEpoch||sourceId!==imageId)return;if(!elaParameterDraft||elaPreviewCommit||sourceRegionsStale||(job.frame?!job.frame.isCurrent():version!==elaPreviewVersion))continue;
  if(job.action==='preview-classic'&&(answer.sourceRegionDomain?.fingerprint??null)!==(domain?.fingerprint??null))throw new EngineError('SOURCE_REGIONS_INVALID','The provisional image differs from its admitted source region.');
  if(domain)sourceRegionDisplayDomain=structuredClone(domain);
  // Complete drafts advance monotonically while inputs replace only the next
  // job. Their bounded RGB snapshot survives later worker display revisions.
  diagnostic({level:'info',operation:elaParameterKind==='classic'?'ela.classic':'ela.energy',sourceSha256:hash,parameters:job.payload.params,requestedParameters:job.payload.params,calculatedParameters:answer.presentation?.params??answer.draft?.params??job.payload.params,latestRequestedParameters:job.frame?.latest().params??job.payload.params,requestedView:job.payload.presentation??{},calculatedView:answer.presentation??{},latestRequestedView:job.frame?.latest().presentation??job.payload.presentation??{},presentation:answer.presentation,metrics:answer.metrics??answer.draft,provisional:true,...job.gesture,gestureKind:job.gesture?.kind,kind:'ela.preview.displayed'});const next=createPreviewSurface(radicalActive()&&job.action==='preview-classic'?radicalDraft(answer.pixels):answer.pixels,{document});next.previewOnly=true;if(answer.draft?.nativeScientificCandidate===true&&answer.draft.exact===true)next.nativeEnergyPreview={worker,basis:lastScientificEnergy,paramsKey:JSON.stringify(job.payload.params),sourceCurrent:presentedFrameSourceCurrent()};next.parameterPreviewCurrent=()=>rev===revision&&epoch===elaPreviewEpoch&&elaParameterDraft&&!elaPreviewCommit&&(job.frame?job.frame.isCurrent():version===elaPreviewVersion);observePreviewPresentation(next,answer.metrics??answer.draft);observeLocalPreviewPaint(next,flight);retireResult();result=next;$('layer').value=$('app').classList.contains('original-mode')?'source':'result';draw();status(autoText('Aperçu provisoire','Provisional preview'));
 }}catch(error){if(rev===revision)status(error.code==='CANCELLED'?t('cancelled'):t('error')+' · '+error.message);}
 finally{if(rev===revision){elaPreviewBusy=false;controls();if(elaPreviewCommit)finishElaParameters();else if(elaPreviewQueued)void pumpElaParameterPreview();}}
}
function revokeElaParameterPreview({retainOwned=false}={}){elaPreviewVersion++;elaPreviewQueued=null;cancelSupersededLocalPreviews({retainOwned});}
function revokeEnergyViewPreview(){energyViewRevision++;energyViewQueued=false;cancelSupersededLocalPreviews({retainOwned:true});}
// Both native and replacement sliders can send change after pointerup.
// A completed Mini gesture has already submitted this value. Reopening its
// draft would disable exports without an outstanding calculation to clear it.
function repeatedMiniChange(control,previous,editing){
 return !editing&&!elaParameterDraft&&control.value!==''&&Number(control.value)===previous&&miniElaPreview();
}
function takeManualControl(options){
 if(options?.newIntent!==false)revokeElaParameterPreview();elaAutomatic=null;syncElaAutomatic();$('preset').value='manual';elaParameterKind='classic';beginElaParameters(options);persistSettings();
}
function updateClassicValue(key,control=$(key)){
 const raw=control.value;if(raw===''&&typeof defaults[key]!=='boolean')return false;
 try{params=validParams({...params,[key]:typeof defaults[key]==='boolean'?control.checked:Number(raw)});return true;}catch{return false;}
}
async function handleElaRecompressionChanged(menuId){
 const original={file:fileInput,imageId,hash},current=()=>!destroyed&&fileInput===original.file&&imageId===original.imageId&&hash===original.hash;
 try{const selected=$(menuId).value,next={...params};if(selected==='jpeg')delete next.recompression;else{next.recompression=recompressionFromChoice(selected);if(recompressionQualityControl(selected,params.quality,{sourceFormat:paletteSourceFormat()}).palette)next.recompression.paletteColors=Number($(menuId==='recompression'?'palette-colors':'energy-palette-colors').value);}params=validParams(next);elaAutomatic=null;syncParams();$('preset').value='manual';persistSettings();invalidate();status(t('changed'));
  // invalidate() already froze the painted viewport without retaining a native
  // reader. Retire an unneeded funded engine on selection, even if Calculate
  // will remain idle. The ordinary historical reload performs no recompression.
  if(elaBudgetOwner?.grant||elaBudgetTransition||retiringExportWorker)await prepareElaParentBudget('run',{params:effectiveElaParams()});
  if(current())queueAnalysis();
 }catch(error){if(!current())return;if(error?.code==='CANCELLED'){queueAnalysis();return;}syncParams();status(t('error')+' · '+errorText(error,lang));}
}
for(const menuId of ['recompression','energy-recompression'])if($(menuId))$(menuId).onchange=()=>handleElaRecompressionChanged(menuId);
for(const controlId of ['palette-colors','energy-palette-colors'])if($(controlId)){
 const control=$(controlId);let newIntent=false;
 const update=()=>{const colors=Number(control.value);if(control.disabled||!Number.isInteger(colors)||colors<2||colors>256||!params.recompression)return false;try{params=validParams({...params,recompression:{...params.recompression,paletteColors:colors}});takeManualControl({newIntent});if(energyMode)elaParameterKind='energy';newIntent=false;syncRecompressionControls();persistSettings();return true;}catch{return false;}};
 const gesture=bindElaPreviewGesture(control,{keys:['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'],begin:()=>{newIntent=true;},commitUnchanged:false,preview:event=>queueElaParameterPreview({field:controlId,...event}),finish:commitElaParameters,onDiagnostic:value=>diagnostic({level:'info',kind:'parameter-preview.gesture',operation:energyMode?'ela.energy':'ela.classic',field:controlId,metrics:value})});classicGestures.push(gesture);
 control.oninput=event=>{if(update()&&gesture.active)gesture.markChanged(event);};
 control.onchange=event=>{if(repeatedMiniChange(control,params.recompression?.paletteColors,newIntent||gesture.active)||!update())return;if(gesture.active)gesture.markChanged(event);else commitElaParameters();};
}
for(const key of ['quality','scale','contrast'])for(const id of [key,'energy-ela-'+key]){
 const control=$(id);if(!control)continue;let newGestureIntent=false;const takeInputControl=()=>{const newIntent=newGestureIntent;newGestureIntent=false;takeManualControl({newIntent});};const gesture=bindElaPreviewGesture(control,{onDiagnostic:value=>diagnostic({level:'info',kind:'parameter-preview.gesture',operation:elaMode==='classic'?'ela.classic':'ela.energy',field:id,metrics:value}),begin:()=>{newGestureIntent=true;},commitUnchanged:false,preview:event=>queueElaParameterPreview({field:id,...event}),finish:commitElaParameters});classicGestures.push(gesture);
 control.addEventListener('beforeinput',e=>{if(!control.disabled&&!(gesture.active&&miniElaPreview())&&/^(insert|delete)/.test(e.inputType||''))newGestureIntent=true;},{capture:true});
 control.oninput=event=>{if(control.disabled||!updateClassicValue(key,control))return;takeInputControl();syncParams();persistSettings();if(gesture.active)gesture.markChanged(event);};
 control.onchange=event=>{if(repeatedMiniChange(control,params[key],newGestureIntent||gesture.active))return;if(!updateClassicValue(key,control)){syncParams();if(!gesture.active)commitElaParameters();return;}takeInputControl();syncParams();persistSettings();if(gesture.active)gesture.markChanged(event);else commitElaParameters();};
 control.addEventListener('blur',()=>{if(control.dataset?.hoverSliderActive==='true')return;if(!updateClassicValue(key,control))syncParams();if(!gesture.active)commitElaParameters();});
 bindSliderReset(control,defaults[key]);
}
for(const key of ['linear','grayscale'])for(const id of [key,'energy-ela-'+key])if($(id))$(id).onchange=()=>{try{params=validParams({...params,[key]:$(id).checked});syncParams();$('preset').value='manual';if(elaMode==='scores'){takeManualControl();commitElaParameters();}else{invalidate();status(t('changed'));queueAnalysis();}}catch(e){syncParams();status(t('error')+' · '+e.message);}};
addRadicalButton();
const elaEqualizationHost=document.createElement('div');elaEqualizationHost.className='ela-equalization';$('linear').closest('label').after(elaEqualizationHost);
elaEqualizationMenu=mountEqualizationMenu(elaEqualizationHost,{sourceDimensions:()=>source?{width:source.width,height:source.height}:null,resultMetrics:()=>resultMeta?.metrics,getState:()=>equalizationState(params.equalization),language:()=>lang,experimentalTools:experimentalRecompressionEnabled,disabled:()=>busy&&!sherloqDynamic()||synthesisState.enabled,onChange:changeElaEqualization});
function synthesisSelection(){const {quality,paletteColors,...selection}=effectiveElaParams().recompression??{codec:'jpeg'};return JSON.stringify([sourceEncodingFormat,selection]);}
function syncSynthesisControls(){
 synthesisControls?.sync();if(!synthesisState.enabled)return;
 for(const id of ['quality','energy-quality','energy-ela-quality'])if($(id))$(id).closest('label').hidden=true;
 for(const id of ['palette-control','energy-palette-control'])if($(id))$(id).hidden=true;
 for(const id of ['quality','linear','energy-ela-quality','energy-ela-linear','energy-quality','palette-colors','energy-palette-colors','ela-auto','energy-ela-auto'])if($(id))$(id).disabled=true;
}
function toggleElaSynthesis(enabled){
 if(busy||energyViewBusy||exportController||elaProvisional()||!fileInput||!source)return;
 params=synthesisState.set(enabled,params);elaAutomatic=null;syncParams();invalidate();controls();status(t('changed'));queueAnalysis();
}
synthesisControls=mountElaSynthesisControls({document,language:()=>lang,onToggle:toggleElaSynthesis,state:()=>{
 const info=resultMeta?.synthesis,axis=info?.axis,count=axis?.count,fr=lang==='fr';
 return{enabled:synthesisState.enabled,locked:busy||energyViewBusy||!!exportController||elaProvisional(),available:!!source&&!!fileInput,detail:count?String(axis.codec??'').toUpperCase()+' · '+count+' '+(count===1?(fr?'niveau fixe':'fixed level'):(fr?'niveaux':'levels'))+(info.persisted===false?' · '+(fr?'mémoire de session':'session memory'):''):undefined};
}});
$('reset').onclick=()=>{loadRadical(defaults);params=synthesisState.restore(undefined,{...defaults});syncParams();$('preset').value='native';invalidate();queueAnalysis();};
$('preset').onchange=()=>{const value=$('preset').value;if(value==='manual')return;const profile=profiles.find(p=>p.id===value);params=synthesisState.restore(undefined,loadRadical(profile?profile.params:defaults));syncParams();invalidate();queueAnalysis();};
function renderProfiles(){const selected=$('preset').value||'native';$('preset').replaceChildren(new Option(t('native'),'native'),new Option(t('manual'),'manual'),...profiles.map(p=>new Option(p.name,p.id)));$('preset').value=[...$('preset').options].some(o=>o.value===selected)?selected:'manual';}
$('save-preset').onclick=()=>{const p=profiles.find(p=>p.id===$('preset').value);$('profile-name').value=p?.name||'';$('save-dialog').showModal();$('profile-name').focus();};
$('favorite').setAttribute('aria-pressed',String(!!localGet('favorite')));$('favorite').onclick=()=>{const v=$('favorite').getAttribute('aria-pressed')!=='true';$('favorite').setAttribute('aria-pressed',String(v));localSet('favorite',v);renderToolTree();};
function setDrawing(value){
 clearTimeout(autoRunTimer);autoRunTimer=null;drawing=value;draft=null;pointers.clear();gesture=null;
 $('draw').setAttribute('aria-pressed',String(drawing));$('task-zones')?.setAttribute('aria-pressed',String(drawing));view.classList.toggle('drawing',drawing);
 if(host.managed)$('inspector').hidden=regionController?.active()&&fileInput?!!host.regionParent:!drawing;
 if(drawing){$('show-zones').checked=true;const different=result&&(result.width!==source?.width||result.height!==source?.height);$('layer').value='source';individualUI?.setOriginal(true);if(different)fit();}
 else{const original=comparingOriginal||localMagnifier()||$('app').classList.contains('original-mode');$('layer').value=result&&!original?'result':'source';if(result&&!original)fit();individualUI?.setOriginal(original);}
 translateTaskActions();draw();
}
$('draw').onclick=()=>{if(!busy&&fileInput){if(regionController?.active())void regionController.edit({tool:'acquisition'}).catch(e=>status(t('error')+' · '+e.message));else setDrawing(!drawing);}};$('clear-zones').onclick=()=>{if(regionController?.scope)return void regionController.edit({tool:'select'}).catch(e=>status(t('error')+' · '+e.message));regions=[];renderRegions();draw();};$('show-zones').onchange=draw;$('layer').onchange=()=>{if($('layer').value==='result'&&!result)status(t('noResult'));individualUI?.setOriginal($('layer').value==='source'||comparingOriginal||drawing||localMagnifier()||$('app').classList.contains('original-mode'));draw();};$('fit').onclick=()=>{fit();layouts?.fit();};$('zoom-in').onclick=()=>zoomAt({x:view.clientWidth/2,y:view.clientHeight/2},1.25);$('zoom-out').onclick=()=>zoomAt({x:view.clientWidth/2,y:view.clientHeight/2},.8);
bindViewerNavigation(view,{enabled:e=>!pointerLoupe?.enabled&&!drawing&&imageInteraction(e)&&!!navigationSource()&&(layouts?.mode==='tabs'||!!result),getMode:()=>$('navigation-mode').value,panBy:(x,y)=>{offset.x+=x;offset.y+=y;draw();},zoomBy:zoomAt,isTouchActive:()=>pointers.size>1});
view.addEventListener('dblclick',e=>{if(pointerLoupe?.enabled)return;if(!imageInteraction(e)||e.button!==0||drawing||!navigationSource()||(layouts?.mode!=='tabs'&&!result))return;e.preventDefault();if(regionController?.active()&&!viewerCameraIsFitted({scale:zoom,x:offset.x,y:offset.y},selectedSurface()??source,{width:view.clientWidth,height:view.clientHeight})){fit();return;}if(regionController?.active()){const local=point(e),p={x:(local.x-offset.x)/zoom,y:(local.y-offset.y)/zoom};void regionController.resetAt(p).then(reset=>{if(!reset)fit();}).catch(error=>status(t('error')+' · '+error.message));return;}if(energyMode&&elaMode==='scores'&&energyUI.presentation('scores').field==='both'&&selectedSurface()!==source){fit();return;}const c=doubleClickCamera({scale:zoom,x:offset.x,y:offset.y},selectedSurface()??source,{width:view.clientWidth,height:view.clientHeight},point(e));zoom=c.scale;offset={x:c.x,y:c.y};draw();});
view.onpointerdown=e=>{if(pointerLoupe?.enabled&&!drawing)return;if(!imageInteraction(e)||e.button!==0||!navigationSource()||(layouts?.mode!=='tabs'&&!result))return;view.setPointerCapture(e.pointerId);const p=point(e);pointers.set(e.pointerId,p);if(pointers.size===2){draft=null;const [a,b]=[...pointers.values()];gesture={distance:Math.hypot(a.x-b.x,a.y-b.y),center:{x:(a.x+b.x)/2,y:(a.y+b.y)/2}};}else if(drawing){const q=imagePoint(p);draft={id:crypto.randomUUID(),...(openingInteraction?.tool?{kind:openingInteraction.tool}:{}),x0:q.x,y0:q.y,x1:q.x,y1:q.y};gesture={origin:q};}else gesture={pan:p};};
view.onpointermove=e=>{if(!pointers.has(e.pointerId))return;const p=point(e);pointers.set(e.pointerId,p);if(pointers.size===2){const[a,b]=[...pointers.values()],distance=Math.hypot(a.x-b.x,a.y-b.y),center={x:(a.x+b.x)/2,y:(a.y+b.y)/2};if(gesture?.distance){zoomAt(gesture.center,distance/Math.max(1,gesture.distance));offset.x+=center.x-gesture.center.x;offset.y+=center.y-gesture.center.y;}gesture={distance,center};}else if(draft&&gesture?.origin){const q=imagePoint(p),a=gesture.origin;draft={...draft,x0:Math.min(a.x,q.x),y0:Math.min(a.y,q.y),x1:Math.max(a.x,q.x),y1:Math.max(a.y,q.y)};}else if(gesture?.pan){offset.x+=p.x-gesture.pan.x;offset.y+=p.y-gesture.pan.y;gesture.pan=p;}draw();};
function endPointer(e){pointers.delete(e.pointerId);if(draft){if(draft.x1>draft.x0&&draft.y1>draft.y0){if(openingInteraction?.tool&&openingInteraction.regionDraft)openingInteraction.regionDraft.add(openingInteraction.tool,draft);else if(regions.length<100)regions.push(draft);}draft=null;renderRegions();}gesture=pointers.size?{pan:[...pointers.values()][0]}:null;draw();if(!pointers.size)openingInteraction?.onInteractionEnd?.();}view.onpointerup=endPointer;view.onpointercancel=()=>{pointers.clear();gesture=null;draft=null;draw();};
view.onkeydown=e=>{if(!imageInteraction(e))return;if(host.sourceOnly&&openingInteraction?.regionDraft&&(e.ctrlKey||e.metaKey)&&e.key?.toLowerCase()==='z'){e.preventDefault();openingInteraction.regionDraft.undo();draw();return;}if(host.sourceOnly&&host.onOriginalRegionsKeydown?.(e))return;if(!host.managed&&e.code==='Space'&&source){e.preventDefault();$('layer').value=$('layer').value==='source'&&result?'result':'source';individualUI?.setOriginal($('layer').value==='source'||comparingOriginal||drawing||localMagnifier()||$('app').classList.contains('original-mode'));draw();}if(e.key==='Escape')setDrawing(false);if((e.ctrlKey||e.metaKey)&&e.key==='z'){e.preventDefault();regions.pop();renderRegions();draw();}};
pointerLoupe=createPointerLoupe(view,{baseCanvas:canvas,getWorkspace:getLoupeWorkspace,getSurface:()=>localMagnifier()?comparisonSurface():loupeInputSurface(),getComparisonSurface:comparisonSurface,getComparingOriginal:()=>comparingOriginal,getCamera:loupeInputCamera,getEffectsSurface:(_source,effects)=>nativeMagnifierEffectsSurface(effects),getEffectsPending:()=>effectiveLoupe().effects.enhance.enabled&&nativeMagnifierCoreEnabled()&&!nativeMagnifierPublished(),canInteract:e=>!drawing&&!globalThis.document.querySelector('dialog[open]:not(#loupe-dialog)')&&imageInteraction(e)&&(!host.visible||host.visible()),onZoom:value=>{if(localMagnifier()){setLoupeEffectsContext(value.effects);value={...value,effects:loupeSettings.effects};}loupeSettings=value;host.onLoupeChange?.(value);draw();},effectsAllowed:()=>!selectedSurface()?.openingPresentation,keepVisibleAtMinimum:()=>localMagnifier(),onEffectsState:value=>{host.onLoupeEffectsState?.(value);if(value.error)status(autoText('Loupe : le traitement n’a pas abouti. ','Magnifier: processing failed. ')+value.error.message);},onPresented:value=>host.onLoupePresented?.(value),onSweepChange:value=>host.onLoupeSweepChange?.(value),onError:()=>status(autoText('La loupe nécessite WebGL dans ce navigateur.','The magnifier requires WebGL in this browser.'))});
function loupeEffectsContext(){
 if(individualUI?.active!=='inspection.magnifier')return null;
 const p=individualUI.params(),extras=individualUI.extras;
 extras.magnifierEffects??={adjust:{...loupeSettings.effects.adjust,enabled:false},sweep:{...loupeSettings.effects.sweep,enabled:false}};
 return validateLoupeEffects({...extras.magnifierEffects,enhance:{enabled:extras.magnifierEffects.enhanceEnabled!==false,mode:p.mode,percent:p.percent,channel:p.channel,equalization:equalizationState(p.equalization,p.mode,'inspection.magnifier')}});
}
function setLoupeEffectsContext(value){
 const previous=loupeEffectsContext();if(!previous)return;const next=validateLoupeEffects(value);
 const equalization=equalizationState(next.enhance.equalization,next.enhance.mode,'inspection.magnifier');
 const parametersChanged=['mode','percent','channel'].some(key=>next.enhance[key]!==previous.enhance[key])||JSON.stringify(equalization)!==JSON.stringify(previous.enhance.equalization);
 const extrasChanged=JSON.stringify(next.adjust)!==JSON.stringify(previous.adjust)||JSON.stringify(next.sweep)!==JSON.stringify(previous.sweep);
 individualUI.extras.magnifierEffects={adjust:next.adjust,sweep:next.sweep,enhanceEnabled:next.enhance.enabled};syncWorkingDepthControl();
 if(parametersChanged)individualUI.updateParams({mode:next.enhance.mode,percent:next.enhance.percent,channel:next.enhance.channel,equalization});
 else if(extrasChanged){persistSettings();if(localMagnifier()&&nativeMagnifierPublished())refreshLocalMagnifier();else{pointerLoupe?.set(effectiveLoupe());draw();queueAnalysis({restoreDepthResult:true});}host.onLoupeContextChange?.();}
 else if(next.enhance.enabled!==previous.enhance.enabled){
  // Activation is a presentation choice. Keep the immutable Core publication
  // and its preloaded tiles so re-enabling does not repeat the calculation.
  persistSettings();pointerLoupe?.set(effectiveLoupe());individualUI?.setOriginal(comparingOriginal||drawing||localMagnifier()||!hasLoupeEffects(next));draw();host.onLoupeContextChange?.();
  if(nativeMagnifierSdrExtras()||next.enhance.enabled&&nativeMagnifierCoreEnabled()&&!nativeMagnifierPublished())queueAnalysis({restoreDepthResult:true});
 }
}
function effectiveLoupe(){const effects=loupeEffectsContext();return effects?{...loupeSettings,effects}:loupeSettings;}
// Only the Main Magnifier may borrow its own typed Core final. Other tools'
// pointer effects continue to process their displayed result through SDR8.
function nativeMagnifierSdrExtras(){const extras=individualUI?.active==='inspection.magnifier'?individualUI.extras?.magnifierEffects:null;return extras?.adjust?.enabled===true||extras?.sweep?.enabled===true;}
function magnifierBoundsRestricted(parameters){const b=parameters?.bounds;return !!b&&!(Array.isArray(b)&&b.length===4&&b[0]===0&&b[1]===0&&b[2]===source?.width&&b[3]===source?.height);}
function nativeMagnifierCoreEnabled(){const p=individualUI?.parameterState?.()??{};return activeAnalysis==='inspection.magnifier'&&!nativeMagnifierSdrExtras()&&(p.equalization?.method==='sherloq7c'||!!nativeSourceSurface&&native16Supported('inspection.magnifier',p));}
function nativeMagnifierTaskKey(){if(!nativeMagnifierCoreEnabled())return null;const p=individualUI.params(regions.filter(r=>r.kind!=='exclusion'),{scientificScope:regionController?.scope});return JSON.stringify([imageId,hash,nativeSourceSurface?.id??source?.display?.id??null,nativeSourceSurface?.revision??source?.display?.revision??null,currentOperationWorkingDepth('inspection.magnifier',p),p,individualUI.backend(),regionController?.scope?.fingerprint??null]);}
// Visual continuity intentionally ignores new parameters/depth; pending lens
// textures remain at their old coordinates and cannot request stale tiles.
function nativeMagnifierVisualBinding(){return{file:fileInput,imageId,sourceSha256:hash,source,nativeSurfaceId:nativeSourceSurface?.id,nativeRevision:nativeSourceSurface?.revision,scope:regionController?.scope?.fingerprint??null,snapshot:sourceRegionsSnapshot(),localOverride:sourceRegionsLocalOverride};}
function nativeMagnifierVisualCurrent(){if(!nativeMagnifierVisual)return false;const before=nativeMagnifierVisual.binding,now=nativeMagnifierVisualBinding();if(destroyed||activeAnalysis!=='inspection.magnifier'||Object.keys(now).some(key=>now[key]!==before[key])){nativeMagnifierVisual.effect.close?.();nativeMagnifierVisual=null;return false;}return true;}
function clearNativeMagnifierEffect(){nativeMagnifierEffect?.close?.();nativeMagnifierEffect=null;nativeMagnifierVisualCurrent();}
function rememberNativeMagnifierPublication(output){if(output?.operation!=='inspection.magnifier'||!nativeMagnifierCoreEnabled())return;const depth=output.provenance?.precision?.effectiveWorkingDepth??output.metrics?.nativeInputDepth??output.metrics?.inputDepth??(!nativeSourceSurface?8:undefined);if(depth!==currentOperationWorkingDepth('inspection.magnifier'))return;clearNativeMagnifierEffect();nativeMagnifierPublication={output,key:nativeMagnifierTaskKey(),owner:sourceRegionTaskIdentity(),visualBinding:nativeMagnifierVisualBinding()};}
function nativeMagnifierPublished(){return nativeMagnifierRetained()&&nativeMagnifierPublication.key===nativeMagnifierTaskKey();}
function nativeMagnifierRetained(){const p=nativeMagnifierPublication;return !!p&&sourceRegionTaskIsCurrent(p.owner)&&resultMeta?.id===p.output.id&&(p.output.data?.empty===true||result&&nativeMagnifierEffect?.frame===result);}
function attachNativeMagnifierEffect(frame){const p=nativeMagnifierPublication,base=comparisonSurface();if(!p||!frame||!base||!sourceRegionTaskIsCurrent(p.owner)||p.key!==nativeMagnifierTaskKey()||resultMeta?.id!==p.output.id||p.output.surface?.id!==frame.display?.id)return;
 const bounds=p.output.data?.bounds??[0,0,base.width,base.height];if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isSafeInteger)||bounds[0]<0||bounds[1]<0||bounds[2]>base.width||bounds[3]>base.height||bounds[2]<=bounds[0]||bounds[3]<=bounds[1])return;
 const transform=p.output.presentationCoordinateTransform,scaled=p.output.data?.coordinateDomain==='selected-output-resolution'&&transform?.sourceWidth===bounds[2]-bounds[0]&&transform?.sourceHeight===bounds[3]-bounds[1]&&transform?.outputWidth===frame.width&&transform?.outputHeight===frame.height;
 if(!scaled&&(bounds[2]-bounds[0]!==frame.width||bounds[3]-bounds[1]!==frame.height))return;
 const [x,y,right,bottom]=bounds,whole=x===0&&y===0&&right===base.width&&bottom===base.height,local=b=>({left:Math.max(x,b.left)-x,top:Math.max(y,b.top)-y,right:Math.min(right,b.right)-x,bottom:Math.min(bottom,b.bottom)-y}),intersects=b=>b.right>x&&b.bottom>y&&b.left<right&&b.top<bottom;
 // A reduced SHERLOQ final is cached on its actual output lattice. Only the
 // lens presentation maps it back onto the Original; exports remain reduced.
 if(scaled&&(frame.width!==right-x||frame.height!==bottom-y)){
  let closed=false;const originals=new Map(),revision=++nativeMagnifierPresentationSerial;
  const current=()=>!closed&&nativeMagnifierPublished()&&nativeMagnifierEffect===effect;
  const check=()=>{if(!current())throw Object.assign(Error('Magnifier publication retired.'),{code:'CANCELLED'});};
  const producer={width:frame.width,height:frame.height,readPixels:rect=>producer.readDisplayPixels(rect),async readDisplayPixels(rect){check();try{const pixels=await frame.readDisplayPixels(rect);check();return pixels;}catch(error){check();throw error;}}};
  function original(scale){const key=String(scale);let value=originals.get(key);if(value)return value;while(originals.size>=3){const [old,entry]=originals.entries().next().value;if(entry!==base)entry.close?.();originals.delete(old);}value=base.fork?.(scheduleDraw)??base;originals.set(key,value);return value;}
  function presentation(image){const mapped=mapLoupePresentation(image,{width:right-x,height:bottom-y});return{width:base.width,height:base.height,frame,metrics:{...p.output.metrics,coreFinal:true,workingDepth:8},get presentationRevision(){return revision+':'+(image.presentationRevision??0);},effectsKey:'',setInteractive:value=>image.setInteractive?.(value),
   prepare(b,scale,options){if(!current())return false;return(whole||original(scale).prepare?.(b,scale,options)!==false)&&(!intersects(b)||mapped.prepare?.(local(b),scale,options)!==false);},
   draw(c,b,scale){if(!current())return;if(!whole)original(scale).draw(c,b,scale);if(intersects(b)){c.save();try{c.beginPath();c.rect(x,y,right-x,bottom-y);c.clip();c.translate(x,y);mapped.draw(c,local(b),scale);}finally{c.restore();}}}
  };}
  const effect=presentation(frame);effect.prefetchSource=producer;effect.mapPrefetched=image=>presentation(image);effect.close=()=>{if(closed)return;closed=true;for(const entry of originals.values())if(entry!==base)entry.close?.();originals.clear();};nativeMagnifierEffect=effect;nativeMagnifierVisual={effect,publication:p,binding:p.visualBinding};return;
 }
 // The renderer retains three lens windows. Give each scale its existing
 // remote presentation fork, so one viewport cannot obsolete another's read.
 const readers=new Map();let closed=false;
 function reader(scale){const key=String(scale);let r=readers.get(key);if(r){readers.delete(key);readers.set(key,r);return r;}while(readers.size>=3){const [old,value]=readers.entries().next().value;value.effect!==frame&&value.effect.close?.();value.original&&value.original!==base&&value.original.close?.();readers.delete(old);}r={effect:frame.fork?.(scheduleDraw)??frame,original:whole?null:base.fork?.(scheduleDraw)??base};readers.set(key,r);return r;}
 const effect={width:base.width,height:base.height,frame,presentationRevision:++nativeMagnifierPresentationSerial,metrics:{...p.output.metrics,coreFinal:true,workingDepth:currentOperationWorkingDepth('inspection.magnifier')},effectsKey:'',
  async readDisplayPixels(rect){
   const current=()=>!closed&&nativeMagnifierPublished()&&nativeMagnifierEffect===effect;
   const check=()=>{if(!current())throw Object.assign(Error('Magnifier publication retired.'),{code:'CANCELLED'});};check();
   const guarded=async read=>{check();try{const pixels=await read();check();return pixels;}catch(error){check();throw error;}};
   const {x:rx,y:ry,width:rw,height:rh}=rect;
   if(![rx,ry,rw,rh].every(Number.isSafeInteger)||rx<0||ry<0||rw<1||rh<1||rx+rw>base.width||ry+rh>base.height)throw new RangeError('Invalid magnifier presentation window.');
   if(whole)return guarded(()=>frame.readDisplayPixels(rect));
   const left=Math.max(rx,x),top=Math.max(ry,y),r=Math.min(rx+rw,right),b=Math.min(ry+rh,bottom),inside=left===rx&&top===ry&&r===rx+rw&&b===ry+rh;
   let pixels=inside?{width:rw,height:rh,format:'rgb8',data:new Uint8Array(rw*rh*3)}:await guarded(()=>(base.readDisplayPixels??base.readPixels).call(base,rect));
   if(left<r&&top<b){const part=await guarded(()=>frame.readDisplayPixels({x:left-x,y:top-y,width:r-left,height:b-top}));for(let row=0;row<part.height;row++)pixels.data.set(part.data.subarray(row*part.width*3,(row+1)*part.width*3),((top-ry+row)*rw+left-rx)*3);}
   return pixels;
  },
  readPixels(rect){return effect.readDisplayPixels(rect);},
  prepare(b,scale,options){if(closed||!nativeMagnifierPublished())return false;const r=reader(scale),originalReady=whole||r.original.prepare?.(b,scale,options)!==false,roiReady=!intersects(b)||r.effect.prepare?.(local(b),scale,options)!==false;return originalReady&&roiReady;},
  draw(c,b,scale){if(closed||!nativeMagnifierPublished())return;const r=reader(scale);if(!whole)r.original.draw(c,b,scale);if(intersects(b)){c.save();c.beginPath();c.rect(x,y,right-x,bottom-y);c.clip();c.translate(x,y);r.effect.draw(c,local(b),scale);c.restore();}},
  close(){if(closed)return;closed=true;for(const r of readers.values()){r.effect!==frame&&r.effect.close?.();r.original&&r.original!==base&&r.original.close?.();}readers.clear();}
 };nativeMagnifierEffect=effect;nativeMagnifierVisual={effect,publication:p,binding:p.visualBinding};
}
function nativeMagnifierEffectsSurface(effects){if(!localMagnifier()||effects.adjust.enabled||effects.sweep.enabled||!nativeMagnifierCoreEnabled())return undefined;if(!effects.enhance.enabled)return null;if(nativeMagnifierPublished()){if(nativeMagnifierPublication.output.data?.empty)return null;nativeMagnifierEffect.effectsKey=JSON.stringify(effects);return nativeMagnifierEffect;}return nativeMagnifierVisualCurrent()?nativeMagnifierVisual.effect:null;}

function refreshLocalMagnifier(){clearTimeout(autoRunTimer);autoRunTimer=null;pointerLoupe.set(effectiveLoupe());if(nativeMagnifierCoreEnabled()){individualUI?.setOriginal(true);$('layer').value='source';if(nativeMagnifierPublished()){$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=!resultMeta;$('export-png').disabled=nativeMagnifierPublication.output.data?.empty===true||!result;status(nativeMagnifierPublication.output.data?.empty?autoText('Région vide.','Empty region.'):autoText('Loupe améliorée · résultat natif prêt. L pour appliquer à toute l’image.','Enhanced magnifier · native result ready. L to apply to the whole image.'));draw();return;}status(autoText('Loupe · préparation du résultat natif…','Magnifier · preparing native result…'));draw();if(!busy)queueAnalysis({restoreDepthResult:true});return;}if(!nativeMagnifierRetained()){individualUI?.invalidateResult({preserve:true});resultMeta=null;}individualUI?.setOriginal(true);$('export-report').disabled=true;$('provenance').textContent='';$('layer').value='source';$('export-png').disabled=!source;status(autoText('Loupe améliorée · effet local. L pour appliquer à toute l’image.','Enhanced magnifier · local effect. L to apply to the whole image.'));draw();}
function setLoupe(value){const next=validateLoupeSettings(value);if(JSON.stringify(next)===JSON.stringify(loupeSettings))return;const wasEnabled=loupeSettings.enabled;loupeSettings=next;pointerLoupe.set(effectiveLoupe());pointers.clear();gesture=null;if(loupeSettings.enabled)fit();else draw();if(activeAnalysis==='inspection.magnifier'&&fileInput){if(localMagnifier())refreshLocalMagnifier();else if(wasEnabled){$('layer').value=processedSurface()?'result':'source';if(busy)queueAnalysis();else void runIndividual();}}}

if(!host.managed)document.addEventListener('keydown',e=>{if(loupeKey(e)){e.preventDefault();setLoupe({...loupeSettings,enabled:!loupeSettings.enabled});}});
async function exportImage(settingsOverride,{write=download,resultOnly=false,groupSignal,groupMemory,groupProgress}={}){
 if(groupMemory!==undefined&&(!resultOnly||!groupSignal||!['png','webp','avif','heic','tiff'].includes(settingsOverride?.format)||
    !Number.isSafeInteger(groupMemory)||groupMemory<1))throw Error('Invalid raster archive allowance.');
 if(parameterProvisional())return status(autoText('Attendez le rendu final avant d’exporter.','Wait for the final rendering before exporting.'));
 if(!host.sourceOnly&&!individualMode()&&!automaticMode()&&!compositeMode()&&elaProvisional())return status(t('elaExactNeeded'));
 const histogramPresentation=activeAnalysis==='inspection.histogram'?localChannelHistogram?.exportPresentation?.({retained:resultOnly}):null;if(activeAnalysis==='inspection.histogram'&&!histogramPresentation)return status(autoText('Attendez le calcul de l’histogramme.','Wait for the histogram to finish.'));if(exportController)return;const histogramTarget=histogramPresentation?createHistogramImageExportSurface(histogramPresentation):null;const target=histogramTarget??(host.sourceOnly?source:localMagnifier()||magnifierEffectsDisabled()||!resultOnly&&$('layer').value==='source'?comparisonSurface():result);if(!target||resultOnly&&target===source)return;if(target.previewOnly)return status(autoText('Attendez le rendu final avant d’exporter.','Wait for the final rendering before exporting.'));
 if(!host.sourceOnly&&target===source&&host.exportOriginalImage){const task=value=>host.exportOriginalImage(value);return settingsOverride?task(settingsOverride):host.requestExport(task);}
 const selectedRevision=revision,exportMeta=histogramPresentation?histogramReport(histogramPresentation,individualUI):resultMeta,exportOperation=activeAnalysis;
 const ghostReference=ghostReferences.get(target);
 const isOriginal=!!ghostReference||host.sourceOnly||target===source||!histogramTarget&&target!==result;
 const processing=isOriginal?null:analysisExport(exportMeta,exportOperation,null,target,source);
 const execute=async settings=>{
  if(selectedRevision!==revision||exportController)return;
  groupSignal?.throwIfAborted();
  const rev=revision,controller=new AbortController(),abort=()=>controller.abort(groupSignal.reason);
  const direct=individualMode()&&target.display?.id&&!target.display.pixels&&!target.display.m2Result&&!target.display.cloneView&&!target.display.biomePresentation&&!target.display.dtdPresentation&&!target.display.comprintPresentation&&!target.display.retainedParameterView;
  // A grouped export already holds all selected previews until delivery.
  // Park the same optional owner before a standalone native raster export.
  const hold=direct&&!groupSignal&&target===result?parkPreviewForExport():null;
  groupSignal?.addEventListener('abort',abort,{once:true});exportController=controller;controls();$('export-png').disabled=true;
  let options,output;
  const meter=progressDisplay.begin({operation:'file.export',variant:settings.format,width:target.width,height:target.height},
    ()=>rev===revision&&!destroyed&&!controller.signal.aborted,groupProgress);
  const progress=event=>{if(rev===revision){meter.event(event);status(progressText(t('exporting'),event,{language:lang}));}};
  try{
   if(hold?.ready){
    await hold.ready;
    if(destroyed||panelDisposal||rev!==revision||controller.signal.aborted||exportController!==controller)return;
   }
   if(resultOnly||panelResidency?.state().creditBytes){await prepareResultSpace('export');if(rev!==revision||controller.signal.aborted)return;}
   options=rasterOptions(settings.resize?{...settings,...linkedExportSize(settings,target)}:settings,source?.display?.chroma??engineCapabilities?.sourceChroma);
   meter.compute();
   if(direct){output=await(await ensureIndividualClient()).export(options.format,target.display,options,groupMemory?{groupMemory}:undefined);}
   else if(!individualMode()&&!automaticMode()&&!compositeMode()){
    await exportOwners.retryFailed();const owner=exportOwners.begin();try{const sink=await owner.open(createExportSink,{memoryBudgetBytes:groupMemory||uiRGBBudget,memoryOnly:!!groupMemory,signal:controller.signal,mime:'image/'+options.format});const answer=await request('export-raster',{display:target.display,options,...(groupMemory?{groupMemory}:{})},chunk=>sink.write(chunk));output={...owner.borrow(owner.finish(sink,await sink.finish())),descriptor:answer.descriptor};}catch(error){await owner.fail(error);}
   }else{
    const owner=automaticMode()?automaticClient:individualMode()?await ensureIndividualClient():compositeClient;
    const scope=exportSinkScopeFor(owner);await scope.retryFailed();const exportOwner=scope.begin();try{output=exportOwner.borrow(await exportPresentationRaster(target,options,{groupMemory,reserve:bytes=>owner.reserveExport(bytes,target.display),signal:controller.signal,onProgress:progress,onOwner:exportOwner.adopt}));}catch(error){await exportOwner.fail(error);}
   }
   meter.render();
   const current=()=>rev===revision&&!controller.signal.aborted&&!destroyed;
   if(!current()){await output?.cleanup?.();return;}
   if(ghostReference==='region')await write(output,'SHERLOQ-original-ROI.'+options.format,{signal:controller.signal});
   else if(isOriginal)await write(output,analysisImageFilename(exportMeta,{fallbackOperation:exportOperation,format:options.format,original:true}),{signal:controller.signal});
   else await writeProcessed({output,processing,report:exportMeta,options,surface:target,signal:controller.signal,write,current});
   if(current()){meter.finish();status(t('done'));}
  }catch(error){if(output&&!error?.downloadOwnershipTransferred)try{await output.cleanup?.();}catch(secondary){error=withDownloadCleanupFailure(error,secondary);}if(rev===revision){if(error?.code!=='CANCELLED'){errorJournal.record(error,{operation:'export.image',format:options?.format??settings.format,width:target.width,height:target.height});translateTaskActions();}status(error?.code==='CANCELLED'?t('cancelled'):t('error')+' · '+errorText(error,lang));}if(resultOnly)throw error;}
  finally{
   meter.stop();groupSignal?.removeEventListener('abort',abort);
   try{
    if(exportController===controller){
     exportController=null;controls();$('export-png').disabled=!result;
     if(parameterWorkerPreparation)scheduleDraw();
     if(resultOnly)await panelResidency?.afterExport();
    }
   }finally{hold?.resume();}
  }
 };
 try{return settingsOverride?await execute(settingsOverride):host.requestExport?await host.requestExport(execute):await execute({...exportDefaults});}finally{histogramTarget?.close();}
}
const exportNative16Button=document.createElement('button');exportNative16Button.id='export-native16';exportNative16Button.textContent='PNG16 · SHERLOQ';exportNative16Button.hidden=true;$('export-png').after(exportNative16Button);
exportNative16Button.onclick=async()=>{const snapshot=resultMeta,native=snapshot?.planeSurfaces?.sherloq7c_rgb16;if(!native||busy||exportController)return;const selectedRevision=revision,controller=new AbortController();exportController=controller;controls();
 const meter=startProgress(selectedRevision,'file.export',false,'png16');meter.compute();
 let output,owner;try{await exportOwners.retryFailed();owner=exportOwners.begin();const sink=await owner.open(createExportSink,{memoryBudgetBytes:uiRGBBudget,signal:controller.signal,mime:'image/png'}),answer=await request('export-raster',{sherloq7c:true,display:{...native,kind:'native-result'},options:{format:'png',bitDepth:16,storage:'memory'}},chunk=>sink.write(chunk));output={...owner.borrow(owner.finish(sink,await sink.finish())),descriptor:answer.descriptor};const current=()=>selectedRevision===revision&&snapshot===resultMeta&&!controller.signal.aborted&&!destroyed;
 if(current()){meter.render();await writeProcessed({output,processing:analysisExport(snapshot,activeAnalysis),report:snapshot,
  options:{format:'png',bitDepth:16},signal:controller.signal,write:download,current,suffix:'-7c-rgb16'});if(current())meter.finish();}
 else await output.cleanup?.();}catch(error){if(!error?.downloadOwnershipTransferred)try{if(output)await output.cleanup?.();else if(owner)await owner.fail(error);}catch(cleanup){if(cleanup!==error)error=withDownloadCleanupFailure(error,cleanup);}if(selectedRevision===revision)status(error?.code==='CANCELLED'?t('cancelled'):t('error')+' · '+errorText(error,lang));}finally{meter.stop();if(exportController===controller)exportController=null;controls();}};
$('export-png').onclick=()=>exportImage();$('export-report').onclick=()=>exportReport();
async function exportReport({write=download,groupReport,groupProgress}={}){
 if(!resultMeta||elaProvisional()||parameterProvisional())return;
 const report={...resultMeta,...(regionController?.active()?{scientificRegions:regionController.serialize()}:{}),...(errorJournal.length?{diagnosticHistory:errorJournal.snapshot()}:{})};
 const rev=revision;
 const meter=progressDisplay.current?null:progressDisplay.begin({operation:'file.report'},()=>!destroyed&&rev===revision,groupProgress);
 const phases={'prepare-session-file':.03,'serialize-report':.13,'read-session-log':.12,
  'serialize-session-log':.55,'stream-session-log':.32,'finish-session-file':.86};
 const onPhase=phase=>{
  if(phase==='download-dispatch')meter?.render();
  else if(Object.hasOwn(phases,phase))meter?.part(phases[phase],'report');
 };
 try{
  meter?.compute();
  const outcome=await downloadSession({document,button:$('export-report'),operation:'tool-report',report,
   sinkFactory:groupReport?.(report),download:write,name:processingReportName(resultMeta,activeAnalysis),onPhase});
  if(outcome?.ok)meter?.finish();
  return outcome;
 }finally{meter?.stop();}
}
$('save-session').onclick=()=>exportJSON(serialize(),'sherloq-session.json');$('load-session').onchange=e=>restore(e.target.files[0]);

function renderCapabilities(){const m=engineCapabilities?.memory?.budgetBytes;const workers=engineCapabilities?.resourceProfile?.maxWorkers;$('capabilities').textContent=t('memory')+': '+(m?Math.round(m/1024**2)+' MiB':'—')+' · '+t('workerBudget')+': '+(workers||browserCapabilities.cpuThreadsHint||'—')+' · '+t('displayMemory')+' '+Math.round(tileCache.limit/1024**2)+' MiB / RGB '+Math.round(uiRGBBudget/1024**2)+' MiB'+(storageEstimate?.quota?' · '+t('storageQuota')+' '+Math.round(storageEstimate.quota/1024**2)+' MiB':'')+' · WebGPU '+(browserCapabilities.webgpuAPI?'API ✓ / engine —':'API — / CPU ✓');}
$('compute-profile').onchange=()=>{stop();engineCapabilities=null;invalidate();renderCapabilities();status(t('computeChanged'));};
let theme=localGet('theme');
if(!['light','dark'].includes(theme)){try{theme=localStorage.getItem('gd-iso-studio-theme');}catch{} }
if(!['light','dark'].includes(theme))theme=matchMedia('(prefers-color-scheme:light)').matches?'light':'dark';
function updateChrome(){document.documentElement.dataset.theme=theme;$('theme-label').textContent=t(theme==='light'?'darkTheme':'lightTheme');$('theme-toggle').setAttribute('aria-label',t(theme==='light'?'darkTheme':'lightTheme'));$('theme-toggle').setAttribute('aria-pressed',String(theme==='light'));$('locale-label').textContent=lang==='fr'?'EN':'FR';$('language-toggle').setAttribute('aria-label',lang==='fr'?'Display in English':'Afficher en français');$('home').title=t('home');$('home').setAttribute('aria-label',t('home'));$('fullscreen').title=t(document.fullscreenElement?'exitFullscreen':'fullscreen');$('fullscreen').setAttribute('aria-label',$('fullscreen').title);}
function panelToolAvailable(id){return isDetectorAlias(id)?localFeaturePolicy.isTaskAvailable(detectorTask(id)):localFeaturePolicy.isToolAvailable(id);}
function chooseTool(id){id=currentToolId(id);if(isExperimentalTool(id)&&!experimentalRecompressionEnabled()){status(autoText('Activez les outils expérimentaux dans les réglages pour utiliser cet outil.','Enable experimental tools in Settings to use this tool.'));return;}if(!panelToolAvailable(id)){status('FEATURE_UNINSTALLED · '+autoText('Réinstallez cette fonction dans les réglages locaux.','Reinstall this function in local settings.'));return;}if(busy&&id!=='original'&&id!==activeAnalysis)return;const previousAutomatic=automaticMode(),previousIndividual=individualMode(),original=id==='original';if(!original&&id!==activeAnalysis){if(previousIndividual&&toolCatalog[id]){individualUI.hideResult();invalidate({preserve:false});void individualClient?.release().catch(error=>{if(error.code!=='CANCELLED')console.warn('Tool result cleanup:',error);});}else{stop();invalidate({preserve:false});source?.close?.();source=null;}activeAnalysis=id;}syncAnalysisControls();const selectedComposite=compositeMode();$('tab-composite').setAttribute('aria-selected',String(!original&&selectedComposite));layouts?.focus(original?'original-window':'analysis-window');$('app').classList.toggle('original-mode',original);if(individualMode()){individualUI?.setOriginal(original||comparingOriginal||drawing||localMagnifier());if(original&&result&&(result.width!==source?.width||result.height!==source?.height))fit();}$('tab-original').setAttribute('aria-selected',String(original));$('tab-ela').setAttribute('aria-selected',String(!original&&!selectedComposite&&!automaticMode()&&!individualMode()));$('layer').value=original?'source':(result?'result':'source');renderToolTree();draw();if(!original&&fileInput&&(previousAutomatic!==automaticMode()||previousIndividual!==individualMode())){void reloadToolSource();}else if(!original&&!result)queueAnalysis();else if(original){clearTimeout(autoRunTimer);autoRunTimer=null;}if(innerWidth<=760){$('app').classList.add('tools-hidden');$('toggle-tools').setAttribute('aria-pressed','false');}}
function renderToolTree(){if(host.managed)return;const tree=$('tool-tree');tree.replaceChildren();const original=$('app').classList.contains('original-mode');const groups=[...($('favorite').getAttribute('aria-pressed')==='true'?[{en:'Favorites',fr:'Favoris',items:[{en:'Error Level Analysis',fr:'ELA — Analyse du niveau d’erreur',id:'ela.classic'}]}]:[]),...toolGroups];for(const g of groups){const items=g.items.filter(item=>panelToolAvailable(item.id)&&(experimentalRecompressionEnabled()||!isExperimentalTool(item.id)));if(!items.length)continue;const d=document.createElement('details');d.className='tool-group';d.open=['General','JPEG','Favorites'].includes(g.en)||g.items.some(item=>item.id===activeAnalysis);const summary=document.createElement('summary');summary.textContent='['+g[lang]+']';d.append(summary);for(const item of items){const b=document.createElement('button');b.dataset.toolId=item.id;b.textContent=item[lang];colorDetectorToolbarWarning(b,item.id);if(item.newFeature)b.dataset.newFeature=item.newFeature;b.disabled=busy&&item.id!=='original'&&item.id!==activeAnalysis;if(b.disabled)b.title=t('treeLimit');b.classList.toggle('active',item.id===(original?'original':activeAnalysis));b.onclick=()=>chooseTool(item.id);d.append(b);}tree.append(d);}}
function pickImage(){$('file').value='';$('file').click();}
$('open-file').onclick=$('empty-open').onclick=pickImage;
$('toggle-tools').onclick=()=>{const hide=$('app').classList.toggle('tools-hidden');$('toggle-tools').setAttribute('aria-pressed',String(!hide));};
if(innerWidth<=760){$('app').classList.add('tools-hidden');$('toggle-tools').setAttribute('aria-pressed','false');}
$('toggle-inspector').onclick=()=>{$('inspector').hidden=!$('inspector').hidden;$('toggle-inspector').setAttribute('aria-expanded',String(!$('inspector').hidden));};
$('language-toggle').onclick=()=>{lang=lang==='fr'?'en':'fr';translate();};
$('theme-toggle').onclick=()=>{theme=theme==='light'?'dark':'light';localSet('theme',theme);updateChrome();draw();};
$('fullscreen').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{status(lang==='fr'?'Le navigateur ne permet pas le plein écran ici.':'Full screen is unavailable here.');}};
document.addEventListener('fullscreenchange',updateChrome);
$('tab-composite').onclick=()=>chooseTool('composite');
$('tab-original').onclick=()=>chooseTool('original');$('tab-ela').onclick=()=>chooseTool('ela.classic');
const homeParam=new URLSearchParams(location.hash.slice(1)).get('home');
try{const home=new URL(homeParam||'../../../../',location.href);if(home.origin===location.origin)$('home').href=home.href;}catch{}
// Capture file drops across both image panes and the welcome overlay. A new
// image explicitly replaces the current job; never let the browser navigate.
let fileDragDepth=0;
const isFileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files')||e.dataTransfer?.files?.length;
document.addEventListener('dragenter',e=>{if(!isFileDrag(e))return;e.preventDefault();fileDragDepth++;$('window-desk').classList.add('file-drag');});
document.addEventListener('dragover',e=>{if(!isFileDrag(e))return;e.preventDefault();e.dataTransfer.dropEffect='copy';});
document.addEventListener('dragleave',e=>{if(!isFileDrag(e))return;if(--fileDragDepth<=0){fileDragDepth=0;$('window-desk').classList.remove('file-drag');}});
document.addEventListener('drop',e=>{if(host.managed)return;if(!isFileDrag(e))return;e.preventDefault();fileDragDepth=0;$('window-desk').classList.remove('file-drag');const file=e.dataTransfer.files[0];if(file){chooseTool(activeAnalysis);openFile(file);}});
document.addEventListener('dragend',()=>{fileDragDepth=0;$('window-desk').classList.remove('file-drag');});
document.addEventListener('keydown',e=>{if(!host.managed&&(e.ctrlKey||e.metaKey)&&e.key==='o'){e.preventDefault();if(!busy)pickImage();}});


function compositeSettings(){return validCompositeSettings({quality:Number($('composite-quality').value),stage:$('composite-stage').value,view:$('composite-view').value});}
function settingsBundle(){return{individual:individualUI?.serialize(),automatic:automaticSettings(),composite:compositeSettings(),schema:'sherloq.settings/1',profiles:structuredClone(profiles),current:normalElaParams(),activeProfile:$('preset').value,...(energyUI?{energy:energyUI.bundle()}:{}),preferences:{allSliders:host.getAllSliders?.()??($('all-sliders')?.checked===true),highlightNewFeatures:$('highlight-new-features').checked,elaMode,theme,language:lang,layout:layouts.mode,computeProfile:$('compute-profile').value,navigationMode:$('navigation-mode').value||'auto',regionMode:$('zone-mode').value,favorite:$('favorite').getAttribute('aria-pressed')==='true',showZones:$('show-zones').checked,toolsVisible:!$('app').classList.contains('tools-hidden'),inspectorVisible:!$('inspector').hidden}};}
function persistSettings(){if(destroyed)return true;if(!settingsReady)return true;if(!canPersistSettingsDraft($))return true;return localSet('settings',settingsBundle());}
function applySettings(v){
 stop();invalidate();individualUI?.restore(v.individual);loadAutomaticSettings(v.automatic);const composite=v.composite||{quality:0,stage:'map',view:'map'};for(const key of ['quality','stage','view'])$('composite-'+key).value=composite[key];energyUI?.load(v.energy);profiles=v.profiles;params=synthesisState.restore(undefined,loadRadical(v.current));const q=v.preferences;setElaMode(q.elaMode??'classic');if($('all-sliders'))$('all-sliders').checked=q.allSliders===true;hoverSliders?.setEnabled(q.allSliders===true);$('highlight-new-features').checked=q.highlightNewFeatures===true;applyHighlights();theme=q.theme;lang=q.language;
 $('compute-profile').value=q.computeProfile;$('navigation-mode').value=q.navigationMode||'auto';$('zone-mode').value=q.regionMode;$('show-zones').checked=q.showZones;
 $('favorite').setAttribute('aria-pressed',String(q.favorite));$('app').classList.toggle('tools-hidden',!q.toolsVisible);$('toggle-tools').setAttribute('aria-pressed',String(q.toolsVisible));
 $('inspector').hidden=!q.inspectorVisible;$('toggle-inspector').setAttribute('aria-expanded',String(q.inspectorVisible));
 layouts.set(q.layout);renderProfiles();$('preset').value=v.activeProfile;syncParams();translate();queueAnalysis();
}
function applyHighlights(){$('app').classList.toggle('highlight-new-features',$('highlight-new-features').checked);}
if($('all-sliders'))$('all-sliders').onchange=()=>{hoverSliders?.setEnabled($('all-sliders').checked);persistSettings();};
$('highlight-new-features').onchange=()=>{applyHighlights();persistSettings();};
function downloadSettings(){exportJSON({...settingsBundle(),adaptiveRuntime:getAdaptivePreferenceStore().exportSettings(),exportedAt:new Date().toISOString()},settingsFilename());}
layouts=createWindowLayout({document,getSource:()=>sourceRegionComparison??source,getNavigationMode:()=>$('navigation-mode').value,onResize:()=>{fit();draw();}});
for(const mode of ['tabs','tile','cascade'])$('layout-'+mode).onclick=()=>{layouts.set(mode);persistSettings();};
for(const b of document.querySelectorAll('[data-close-dialog]'))b.onclick=()=>$(b.dataset.closeDialog).close();
$('save-profile-form').onsubmit=e=>{
 e.preventDefault();const name=$('profile-name').value.trim();if(!name){$('profile-name').focus();return;}
 if(energyMode){try{energyUI.save(name);const saved=persistSettings();$('save-dialog').close();$('backup-status').textContent=t(saved?'profileSaved':'storageUnavailable');$('backup-dialog').showModal();}catch(e){status(e.message);}return;}
 const existing=profiles.find(p=>p.name===name);if(!existing&&profiles.length>=100){status(t('profileLimit'));return;}
 const profile={id:existing?.id||'profile-'+crypto.randomUUID(),name,operation:'ela.classic',params:normalElaParams()};
 profiles=existing?profiles.map(p=>p.id===existing.id?profile:p):[...profiles,profile];renderProfiles();$('preset').value=profile.id;
 const saved=persistSettings();$('save-dialog').close();$('backup-status').textContent=t(saved?'profileSaved':'storageUnavailable');$('backup-dialog').showModal();
};
$('download-settings').onclick=()=>{downloadSettings();$('backup-dialog').close();};$('export-settings').onclick=downloadSettings;
$('recall-settings').onclick=()=>$('recall-dialog').showModal();
$('choose-settings').onclick=()=>{$('recall-dialog').close();$('settings-file').value='';$('settings-file').click();};
$('settings-file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;
 try{if(file.size>2*1024**2)throw new Error('JSON > 2 MiB');const original=JSON.parse(await file.text()),recovery=recoverSettings(original,{fallback:settingsBundle()}),rescue=await capturePreferenceBackup();rescue.importedSource=original;await downloadPreferenceBackup(document,rescue,{download});pendingSettings=recovery.value;$('import-summary').textContent=t('profileCount')+' '+(pendingSettings.profiles.length+(pendingSettings.energy?.profiles.length||0))+(recovery.issues.length?' · '+recovery.issues.length+' '+autoText('champs conservés dans la sauvegarde de secours','fields retained in the recovery backup'):'');$('import-dialog').showModal();}
 catch(error){pendingSettings=null;status(t('error')+' · '+t('settingsRejected')+' '+error.message);}finally{$('settings-file').value='';}
};
$('confirm-import').onclick=()=>{if(!pendingSettings)return;importAdaptiveSettings(pendingSettings);applySettings(pendingSettings);pendingSettings=null;$('import-dialog').close();status(t(persistSettings()?'settingsRestored':'storageUnavailable'));};
$('close-all').onclick=()=>$('close-dialog').showModal();
$('confirm-close').onclick=()=>{
 persistSettings();stop();$('close-dialog').close();invalidate({preserve:false});
 individualUI?.hideResult();void individualClient?.release().catch(error=>{if(error.code!=='CANCELLED')console.warn('Tool result cleanup:',error);});
 regions=[];pointers.clear();gesture=null;draft=null;drawing=false;
 $('draw').setAttribute('aria-pressed','false');view.classList.remove('drawing');renderRegions();
 chooseTool('original');$('progress').value=0;controls();status(t('ready'));
};
if($('energy-histograms'))energyHistogramUI=createEnergyHistogramUI({root:document,document,t,contextHost:$('energy-presentation'),onSelection:energyContextChanged});
energyUI=createEnergyUI({$,t,persist:persistSettings,valueChanged:kind=>{if(kind==='parameters')revokeElaParameterPreview({retainOwned:true});else revokeEnergyViewPreview();},changed:(calculate=true,options={})=>{if(options.cancel){clearTimeout(autoRunTimer);autoRunTimer=null;elaPreviewVersion++;elaPreviewEpoch++;elaPreviewQueued=null;elaParameterDraft=elaPreviewCommit=false;elaParameterKind=null;if(hasRetainedEnergy())void refreshEnergyView();controls();return;}if(options.intent||options.preview||options.commit){elaParameterKind='energy';beginElaParameters({newIntent:options.intent===true});if(options.preview)queueElaParameterPreview(options.gesture);if(calculate)commitElaParameters();return;}if(elaParameterDraft){commitElaParameters();return;}if(busy||energyViewBusy)stop();invalidate();status(t('changed'));if(calculate)queueAnalysis();},viewChanged:refreshEnergyView});
$('ela-mode').value='classic';
for(const [tabId,mode]of [['classic','classic'],['energy','scores'],['biomes','biomes']]){const tab=$('ela-tab-'+tabId);if(tab)tab.onclick=()=>{if(!tab.disabled&&elaMode!==mode){$('ela-mode').value=mode;$('ela-mode').onchange();}};}
function setElaMode(value){elaMode=validElaMode(value);energyMode=elaMode!=='classic';for(const [tabId,mode]of [['classic','classic'],['energy','scores'],['biomes','biomes']])$('ela-tab-'+tabId)?.setAttribute('aria-selected',String(elaMode===mode));$('ela-mode').value=elaMode;$('classic-controls').hidden=energyMode;$('energy-controls').hidden=!energyMode;$('energy-score-controls').hidden=elaMode!=='scores';if($('energy-ela-controls'))$('energy-ela-controls').hidden=elaMode!=='scores';$('energy-biome-controls').hidden=elaMode!=='biomes';$('energy-biome-options').hidden=elaMode!=='biomes';$('energy-biome-presentation').hidden=elaMode!=='biomes';$('energy-presentation').hidden=!energyMode||compositeMode();controls();}
function setEnergyMode(enabled){setElaMode(enabled?'biomes':'classic');}
function prepareEnergyRequest(mode=elaMode){const prepared=energyUI.prepare(mode),parameters={...prepared.params,...(mode==='scores'?{quality:params.quality}:{}),...(synthesisState.enabled?{quality:0}:{})};if(experimentalRecompressionEnabled()&&params.recompression)parameters.recompression={...params.recompression};else delete parameters.recompression;return{...prepared,params:parameters};}
function retainedEnergyQualityMatches(requested){const native=lastScientificEnergy;if(synthesisState.enabled||native?.synthesis)return synthesisState.enabled&&!!native?.synthesis&&native.synthesisSelection===synthesisSelection();if(JSON.stringify(requested.recompression??null)!==JSON.stringify(native?.params?.recompression??null))return false;if(native?.emptyContexts)return requested.quality===native.params.quality; if(!native||!Number.isInteger(native.quality)||!native.params)return false;const q=requested.quality===0?(native.params.quality===0?native.quality:null):requested.quality;return q===native.quality;}
function retainedEnergyMatches(requested,mode=elaMode){
 const native=lastScientificEnergy;if(synthesisState.enabled||native?.synthesis){if(!synthesisState.enabled||!native?.synthesis||native.synthesisSelection!==synthesisSelection()||!native.params)return false;return ['block','minimum','profile',...(requested.profile==='manual'?['histogramLow','histogramHigh','shadow','highlight']:[])].every(key=>requested[key]===native.params[key]);}if(JSON.stringify(requested.recompression??null)!==JSON.stringify(native?.params?.recompression??null))return false;if(native?.emptyContexts)return ['quality','block','minimum','profile',...(requested.profile==='manual'?['histogramLow','histogramHigh','shadow','highlight']:[])].every(key=>requested[key]===native.params[key]);if(!native||!Number.isInteger(native.quality)||native.quality<1||native.quality>100)return false;
 const stored=native.params;if(!stored)return false;const q=requested.quality===0?(stored.quality===0?native.quality:null):requested.quality;if(q!==native.quality)return false;
 const keys=['block','minimum','profile',...(requested.profile==='manual'?['histogramLow','histogramHigh','shadow','highlight']:[])];return keys.every(key=>requested[key]===stored[key]);
}
function completedNativeEnergyPreviewMatches(){const proof=result?.nativeEnergyPreview;return elaMode==='biomes'&&!synthesisState.enabled&&proof?.worker===worker&&proof?.basis===lastScientificEnergy&&typeof proof?.sourceCurrent==='function'&&proof.sourceCurrent()===true&&proof.paramsKey===JSON.stringify(prepareEnergyRequest().params);}
function finishElaParameters(){if(miniElaPreview()){void requestSherloq();return;}if(elaMode==='scores'&&elaParameterKind==='classic'){const prepared=prepareEnergyRequest();if(retainedEnergyMatches(prepared.params)){void finishEnergyEla();return;}diagnostic({level:'info',kind:'ela.energy.base.changed',operation:'ela.energy',sourceSha256:hash,previousQuality:lastScientificEnergy?.quality??null,requestedQuality:params.quality,parameters:prepared.params,state:'native-pending'});}queueAnalysis({completedNativePreview:completedNativeEnergyPreviewMatches(),...(autoEstimate?.settings&&autoEstimate.settings===activeElaAutomatic()?{delayMs:0}:{})});}
async function finishEnergyEla(){
 if(elaPreviewBusy||energyViewBusy||busy||!elaPreviewCommit||!resultMeta)return;
 const prepared=prepareEnergyRequest(),rev=revision,epoch=elaPreviewEpoch,id=lastScientificEnergy.id,elaParams=effectiveElaParams();energyViewBusy=true;controls();status(t('energyRendering'));
 const meter=startProgress(rev,'ela.energy',false,'retained',1,'',consumeCalibration());meter.compute();
 let retry=false,superseded=false;diagnostic({level:'info',kind:'ela.energy.presentation.commit',operation:'ela.energy',sourceSha256:hash,baseResultId:id,elaParameters:elaParams,scientificParameters:prepared.params,state:'rendering'});
 try{const answer=await request('commit-energy-ela',{imageId,resultId:id,...energyContextSelection(),params:elaParams,energyParams:prepared.params,presentation:prepared.presentation});if(rev!==revision||epoch!==elaPreviewEpoch||!elaPreviewCommit){superseded=rev===revision&&elaPreviewCommit;return;}
  meter.render();retireResult();result=remoteSurface(answer.display);elaParameterDraft=false;elaPreviewCommit=false;elaParameterKind=null;energyPreviewed=false;resultMeta.ui.elaMode=elaMode;resultMeta.ui.elaParameters=elaParams;resultMeta.ui.elaBaseSource='classic';diagnostic({level:'info',kind:'ela.energy.presentation.commit',operation:'ela.energy',sourceSha256:hash,baseResultId:id,elaParameters:elaParams,state:'done',reusedNativeEnergy:true,nativeRun:false});resultMeta.ui.presentation={...prepared.presentation,...answer.presentation};$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('layer').value=$('app').classList.contains('original-mode')?'source':'result';draw();awaitResultFrame(meter);status(sourceRegionCompletedStatus(resultMeta));
 }catch(error){if(rev===revision){if(epoch!==elaPreviewEpoch||!elaPreviewCommit)superseded=elaPreviewCommit;else if(error.code==='ENERGY_BASE_CHANGED')retry=true;else status(error.code==='CANCELLED'?t('cancelled'):t('error')+' · '+errorText(error,lang));}}
 finally{meter.leave();if(rev===revision){energyViewBusy=false;controls();if(!elaProvisional()){for(const name of ['export-png','export-report','energy-npz','energy-json'])$(name).disabled=false;}if(superseded&&elaPreviewCommit)finishElaParameters();else if(retry)queueAnalysis();else if(energyViewQueued&&!elaParameterDraft)void refreshEnergyView({preview:energyViewPreview});else if(elaPreviewQueued)void pumpElaParameterPreview();}}
}
function energyContextSelection(){const sourceFragment=energyHistogramUI?.selected().sourceFragment,planFingerprint=resultMeta?.data?.metadata?.contextPlanFingerprint;return planFingerprint?{...(sourceFragment?{sourceFragment}:{}),planFingerprint}:{};}
function energyContextChanged(selection){const context=resultMeta?.data?.contexts?.find(c=>c.id===selection.sourceFragment);if(context&&lastScientificEnergy&&selection.sourceFragment!==resultMeta?.ui?.presentation?.sourceFragment){lastScientificEnergy.quality=context.nativeMetadata.quality;energyUI?.resetBounds?.();energyViewRevision++;energyHistogramVersion++;energyHistogramQueued=null;energyHistogramKey='';void refreshEnergyView();}else refreshEnergyHistogram();}
function hasRetainedEnergy(){return !!worker&&loaded&&!!lastScientificEnergy&&!!resultMeta&&(resultMeta.operation==='ela.energy'||resultMeta.provenance?.operation==='ela.energy');}
function refreshEnergyHistogram({afterPaint=false}={}){
 if(!energyHistogramUI||elaMode!=='biomes'||!hasRetainedEnergy()||busy||elaProvisional()||!result||result!==presentedSurface||result.previewOnly)return;
 const selection=energyHistogramUI.selected(),key=resultMeta.id+'|'+JSON.stringify(selection);
 if(key===energyHistogramKey){if(!afterPaint)energyHistogramUI.markers(prepareEnergyRequest('biomes').params,resultMeta.data?.metadata);return;}
 if(energyHistogramQueued?.key===key||!energyHistogramQueued&&energyHistogramJob?.ticket?.key===key)return;
 energyHistogramQueued={key,version:++energyHistogramVersion,id:resultMeta.id,imageId,revision,selection};
 if(energyHistogramJob)return;
 const job={};energyHistogramJob=job;controls();
 void(async()=>{let failure=null;try{while(energyHistogramQueued){const ticket=energyHistogramQueued;job.ticket=ticket;energyHistogramQueued=null;
   const selected=Object.fromEntries(Object.entries(ticket.selection).filter(([,value])=>value!==null&&value!==undefined));
   const answer=await request('energy-histogram',{resultId:ticket.id,imageId:ticket.imageId,...energyContextSelection(),...selected});
   if(ticket.version!==energyHistogramVersion||ticket.revision!==revision||ticket.imageId!==imageId||ticket.id!==resultMeta?.id||elaMode!=='biomes'||elaProvisional())continue;
   if(answer.histogram?.source?.resultId!==ticket.id||answer.histogram.source.imageId!==imageId||answer.histogram.source.sourceSha256!==hash)throw new EngineError('INVALID_INPUT','Native histogram differs from its source or analysis.');
   energyHistogramUI.update(answer.histogram);energyHistogramUI.markers(prepareEnergyRequest('biomes').params,resultMeta.data?.metadata);energyHistogramKey=ticket.id+'|'+JSON.stringify(energyHistogramUI.selected());
   diagnostic({level:'info',kind:'ela.histogram.native',operation:'ela.energy',sourceSha256:hash,resultId:ticket.id,selection:answer.histogram.selection,counts:{scores:answer.histogram.scores.count,reference:answer.histogram.reference?.count??0},native:true});
  }}catch(error){if(error.code!=='CANCELLED'&&job.ticket?.version===energyHistogramVersion&&job.ticket.revision===revision&&job.ticket.imageId===imageId&&job.ticket.id===resultMeta?.id&&elaMode==='biomes'&&!elaProvisional()){failure=error;diagnostic({level:'error',kind:'ela.histogram.error',operation:'ela.energy',error:serializeEngineError(error)});}}
  finally{if(energyHistogramJob===job){energyHistogramJob=null;controls();if(failure&&$('energy-histogram-status')){$('energy-histogram-status').hidden=false;$('energy-histogram-status').textContent=t('error')+' · '+failure.message;}if(energyHistogramQueued)refreshEnergyHistogram();}}
 })();
}
$('ela-mode').onchange=()=>{const next=validElaMode($('ela-mode').value);if(next===elaMode){setElaMode(next);return;}if(elaParameterDraft)elaPreviewEpoch++;const target=next!=='classic'&&lastScientificEnergy?prepareEnergyRequest(next):null;if(target&&elaParameterDraft&&!elaPreviewCommit&&energyMode&&next!=='classic'&&retainedEnergyQualityMatches(target.params)){setElaMode(next);persistSettings();void refreshEnergyView();return;}const reuse=next!=='classic'&&hasRetainedEnergy()&&retainedEnergyMatches(target.params,next);if(reuse){setElaMode(next);persistSettings();void refreshEnergyView();}else{invalidate();setElaMode(next);persistSettings();queueAnalysis();}};
$('energy-run').onclick=$('energy-score-run').onclick=run;$('energy-cancel').onclick=$('energy-score-cancel').onclick=$('cancel').onclick;
$('energy-save').onclick=()=>{$('profile-name').value=energyUI.selectedName;$('save-dialog').showModal();$('profile-name').focus();};
async function refreshEnergyView(options={}){
 if(!options.preview){energyHeldOwners.reset();energyViewFrame=null;}else if(options.gesture){const nativeOwner=captureElaHeldOwner(),held=options.gesture.field==='energy-opacity'?'opacity':'threshold';energyViewFrame=energyHeldOwners.own(options.gesture,{settings:energyHeldSettings(),heldPath:['presentation',held],getSettings:energyHeldSettings,isCurrent:()=>!elaParameterDraft&&nativeOwner()});}
 if(elaParameterDraft){if(elaPreviewCommit){energyViewQueued=true;energyViewPreview=options.preview??null;energyViewRevision++;cancelSupersededLocalPreviews();}else queueElaParameterPreview();return;}if(!energyMode||!resultMeta||busy)return;if(!hasRetainedEnergy()){status(t('energyRecompute'));return;}energyViewQueued=true;energyViewPreview=options.preview??null;energyViewRevision++;cancelSupersededLocalPreviews({retainOwned:!!options.preview});
 if(energyViewBusy)return;energyViewBusy=true;controls();const rev=revision,previousSize=processedSurface()??source;let previousWidth=previousSize?.width,previousHeight=previousSize?.height;
 try{retireResult();draw();status(t('energyRendering'));while(energyViewQueued&&rev===revision&&resultMeta){energyViewQueued=false;const viewRev=energyViewRevision,presentation=energyUI.presentation(elaMode),id=resultMeta.id,frame=energyViewFrame,preview=energyViewPreview?{...energyViewPreview,...(elaAdaptiveFeedback?{adaptiveFeedback:elaAdaptiveFeedback}:{})}:null;
 $('energy-npz').disabled=true;$('energy-json').disabled=true;$('export-png').disabled=true;$('export-report').disabled=true;
 const flight=preview?beginLocalPreviewFlight(frame,frame?.gesture,'ela.energy'):null;if(preview)preview.continuity=localPreviewContinuity.snapshot(flight.progress);let answer;try{answer=await request('view-energy',{resultId:id,...energyContextSelection(),presentation,...(preview?{preview}:{})});}catch(error){if(rev!==revision)return;if(viewRev!==energyViewRevision||elaParameterDraft)continue;throw error;}finally{finishLocalPreviewFlight(flight);}if(rev!==revision)return;if(elaParameterDraft||(preview&&frame?!frame.isCurrent():viewRev!==energyViewRevision))continue;
 const draft=!!preview||answer.display.preview===true;if(draft)diagnostic({level:'info',operation:'ela.energy',...frame?.gesture,gestureKind:frame?.gesture?.kind,kind:'parameter-preview.frame',provisional:true,requestedView:presentation,calculatedView:answer.presentation??presentation,latestRequestedView:frame?.latest().presentation??presentation,metrics:answer.metrics??answer.draft});if(!draft&&energyUI.observePresentation?.(answer.presentation)===true){energyViewQueued=true;energyViewPreview=null;energyViewRevision++;continue;}
 const next=draft&&answer.pixels?createPreviewSurface(answer.pixels,{document}):remoteSurface(answer.display);try{if(draft){next.previewOnly=true;next.parameterPreviewCurrent=()=>rev===revision&&!elaParameterDraft&&(frame?frame.isCurrent():viewRev===energyViewRevision);observePreviewPresentation(next,answer.metrics??answer.draft);observeLocalPreviewPaint(next,flight);}retireResult();}catch(error){next.close?.();throw error;}result=next;energyPreviewed=draft;if(!energyPreviewed){resultMeta.ui.elaMode=elaMode;resultMeta.ui.presentation={...presentation,...answer.presentation};$('provenance').textContent=JSON.stringify(resultMeta,null,2);}$('layer').value=$('app').classList.contains('original-mode')?'source':'result';if(result.width!==previousWidth||result.height!==previousHeight)fit();previousWidth=result.width;previousHeight=result.height;draw();
 if(options.meter&&!draft&&result===next&&viewRev===energyViewRevision&&rev===revision&&
    options.meter===progressDisplay.current)awaitResultFrame(options.meter);
 status(energyPreviewed?autoText('Aperçu provisoire','Provisional preview'):sourceRegionCompletedStatus(resultMeta));
 }}catch(e){if(rev===revision){if(e.code==='CANCELLED')status(t('cancelled'));else publishCalculationError(e,{operation:'ela.energy',phase:'presentation',parameters:lastScientificEnergy?.params,view:energyUI.presentation(elaMode),backend:e.details?.backend??resultMeta?.provenance?.backend??'auto',preserveResult:true});}}finally{if(rev===revision){energyViewBusy=false;controls();$('energy-npz').disabled=!hasRetainedEnergy()||elaProvisional();$('energy-json').disabled=!hasRetainedEnergy()||elaProvisional();$('export-png').disabled=!result||elaProvisional();$('export-report').disabled=!resultMeta||elaProvisional();draw();if(!energyPreviewed&&!elaProvisional())refreshEnergyHistogram();if(elaPreviewCommit)finishElaParameters();else if(elaPreviewQueued)void pumpElaParameterPreview();else if(energyViewQueued&&!elaParameterDraft)void refreshEnergyView({preview:energyViewPreview});}}
}
async function exportEnergy(format){
 if(!energyMode||!resultMeta||busy||elaProvisional())return;if(!hasRetainedEnergy()){status(t('energyRecompute'));return;}
 const rev=revision,id=resultMeta.id,controller=new AbortController();let sink,owner;
 exportController=controller;busy=true;controls();status(t('energyExporting'));
 const meter=startProgress(rev,'file.export',false,'energy-'+format);meter.compute();
 const stem=processingReportName(resultMeta,activeAnalysis).slice(0,-12);
 try{
  await exportOwners.retryFailed();owner=exportOwners.begin();sink=await owner.open(createExportSink,{memoryBudgetBytes:uiRGBBudget,signal:controller.signal,mime:format==='npz'?'application/zip':'application/json'});
  // The writer streams raw arrays. Estimate data volume without serializing a
  // second copy. No byte estimate is used to size or limit the actual file.
  const expected=Math.max(1,(result?.width||source?.width||1)*(result?.height||source?.height||1))*(format==='npz'?28:82);
  let emitted=0;
  await request('export-energy',{resultId:id,...energyContextSelection(),format},bytes=>{
   emitted+=bytes.byteLength;
   const lower=format==='npz'?.43:.018;
   meter.range(lower,.97,Math.min(1,emitted/expected),'energy-'+format);
   return sink.write(bytes);
  });
  if(rev!==revision||controller.signal.aborted){owner.complete();await owner.retire();return;}
  const artifact=owner.borrow(owner.finish(sink,await sink.finish()));meter.render();await download(artifact,stem+'.'+format,{signal:controller.signal});if(!controller.signal.aborted)meter.finish();status(t('energyExported'));
 }catch(error){try{if(error?.downloadOwnershipTransferred||!owner)throw error;await owner.fail(error);}catch(primary){if(rev===revision)status(t('error')+' · '+errorText(primary,lang));}}
 finally{meter.stop();if(exportController===controller)exportController=null;if(rev===revision){busy=false;controls();}}
}
$('energy-npz').onclick=()=>exportEnergy('npz');$('energy-json').onclick=()=>exportEnergy('json');
function syncAnalysisControls(){
 individualUI?.select(individualMode()?activeAnalysis:null);

 $('automatic-controls').hidden=!automaticMode();$('tab-automatic').setAttribute('aria-selected',String(automaticMode()&&!$('app').classList.contains('original-mode')));
 const composite=compositeMode();$('analysis-controls').hidden=composite||automaticMode()||individualMode();$('composite-controls').hidden=!composite;$('energy-presentation').hidden=composite||automaticMode()||individualMode()||!energyMode;$('analysis-title').textContent=individualMode()?toolTitle(activeAnalysis,lang):automaticMode()?autoText('Analyse automatique','Automatic analysis'):composite?t('compositeTitle'):'ELA';const option=[...$('layer').options].find(o=>o.value==='result');if(option)option.textContent=individualMode()?toolTitle(activeAnalysis,lang):automaticMode()?autoText('Analyse automatique','Automatic analysis'):composite?t('compositeTitle'):t('result');
}
for(let quality=51;quality<=101;quality++)$('composite-quality').append(new Option(quality===101?'101 · No JPEG':String(quality),String(quality)));
$('composite-quality').value='0';$('composite-stage').value='map';$('composite-view').value='map';
for(const key of ['quality','stage'])$('composite-'+key).onchange=()=>{invalidate();persistSettings();queueAnalysis();};
$('composite-run').onclick=run;$('composite-cancel').onclick=$('cancel').onclick;
function showComposite(previousDimensions){
 if(!compositeResult||!compositeClient)return;const previous=previousDimensions??selectedSurface(),previousWidth=previous?.width,previousHeight=previous?.height;let selected=$('composite-view').value;
 if(selected==='map'&&!compositeResult.fields.map_rgb){selected='noise';$('composite-view').value=selected;}
 result?.close?.();let next;result=next=compositeClient.surface(compositeResult,selected,tileCache,scheduleDraw,error=>failedDisplay(next,error));
 rememberDisplay(result,{view:selected});
 $('layer').value=$('app').classList.contains('original-mode')?'source':'result';$('export-png').disabled=false;if(selectedSurface()===result&&(result.width!==previousWidth||result.height!==previousHeight))fit();draw();
}
$('composite-view').onchange=()=>{
 const meter=compositeResult&&compositeClient&&!busy&&!exportController?startProgress(revision,'view.change',false,'composite'):null;
 try{
  meter?.compute();showComposite();persistSettings();
  if(meter)awaitResultFrame(meter);
 }finally{meter?.leave();}
};
async function runComposite(){
 clearTimeout(autoRunTimer);autoRunTimer=null;if(busy||energyViewBusy||!fileInput)return;
 const previousFrame=selectedSurface(),previousDimensions={width:previousFrame?.width,height:previousFrame?.height};
 busy=true;controls();invalidate();const rev=revision,sourceRegionOwner=sourceRegionTaskIdentity(),abort=new AbortController(),compositeBackend=requestedBackend({operation:'composite'},{},getAdaptivePreferenceStore());let pendingCompositeResult,pendingCompositePresentation;compositeAbort=abort;const meter=startProgress(rev,'composite',!compositeClient,compositeSettings().stage);status(t('compositeLoading'));draw();
 try{
  await prepareResultSpace();if(rev!==revision)return;
  await compositeRetirement.drain();if(rev!==revision)return;
  // Resolve only the requested clients. No current source, grant or
  // capabilities may be captured across this module-loading boundary.
  const [{openSharedPanel},{createCompositeClient}]=await Promise.all([
   import('./tool-client.js?v=0.38.0'),import('./composite-client.js?v=0.38.0')
  ]);
  if(destroyed||panelDisposal||abort.signal.aborted||rev!==revision)return;
  if(!loaded){engineCapabilities=await request('capabilities');if(rev!==revision)return;const descriptor=await request('load',{id:imageId,blob:fileInput});if(rev!==revision)return;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});draw();}
  // Source display remains in its own engine. Reserve all memory it accounts
  // before admitting M2; no ELA computation runs concurrently with Composite.
  if(phonePanel&&!compositeClient&&compositeSourceRequests.size){
   await drainCompositeSource(abort.signal);
   if(destroyed||abort.signal.aborted||rev!==revision)return;
  }
  engineCapabilities=await request('capabilities');if(rev!==revision)return;
  if(!compositeClient){
   const memory=engineCapabilities.memory||{},profile=resolveComputeProfile($('compute-profile').value),sourceBytes=(memory.retainedBytes||0)+(memory.cacheBytes||0)+(memory.activeReservationBytes||0)+(memory.knownHeapCapacityBytes||0);
   const reserve=sourceBytes+tileCache.limit+32*1024**2+Math.ceil(view.clientWidth*view.clientHeight*Math.min(devicePixelRatio||1,2)**2*8);
   const client=await openSharedPanel(createCompositeClient,{memoryBudgetBytes:Math.floor(profile.memoryBudgetBytes-reserve),computeProfile:$('compute-profile').value,resourceHints:profile.hints},{
     form:resolveWorkerProfile($('compute-profile').value).workingSet?.form,
     getSource:()=>host.getParentBudgetSource?.(),source:{imageId,hash,width:source.width,height:source.height},
     signal:abort.signal,current:()=>rev===revision&&!destroyed
   });
   if(rev!==revision){await client.dispose();return;}compositeClient=client;
  }
  const activeCompositeClient=compositeClient,{quality,stage}=compositeSettings(),parameters={quality,stage};
  let submitted=await bindSourceRegionTask({operation:'composite',imageId,params:parameters,backend:compositeBackend});if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;
  meter.compute();const execution=await runWithSourceFallback(submitted,sourceRegionOwner,{
   execute:task=>activeCompositeClient.analyze(fileInput,parameters,{...task,expectedSourceSha256:hash,signal:abort.signal,backend:task.backend,onProgress:event=>{if(rev!==revision)return;meter.event(event);status(progressText(t('running'),event,{language:lang}));}}),
   makeWhole:task=>({...task})
  });submitted=execution.task;const output=execution.output;meter.render();pendingCompositeResult={client:activeCompositeClient,result:output.result};
  if(!sourceRegionTaskIsCurrent(sourceRegionOwner)){compositeRetirement.retainResult(activeCompositeClient,output.result);pendingCompositeResult=null;await compositeRetirement.drain();return;}
  await acknowledgeSourceRegionTask(submitted,sourceRegionOwner);if(!sourceRegionTaskIsCurrent(sourceRegionOwner)){compositeRetirement.retainResult(activeCompositeClient,output.result);pendingCompositeResult=null;await compositeRetirement.drain();return;}
  if(output.sourceRegionDomain){const originalDisplay=source.display,capturedHash=hash,capturedImageId=imageId;pendingCompositePresentation=createCompositeRegionalPresentation({display:originalDisplay,domain:output.sourceRegionDomain,sourceSha256:capturedHash,cache:tileCache,request,isCurrent:()=>rev===revision&&hash===capturedHash&&imageId===capturedImageId&&loaded&&compositeMode(),changed:scheduleDraw,onError:error=>{if(error.code!=='CANCELLED')status(t('error')+' · '+error.message);}});sourceRegionComparison?.close?.();sourceRegionComparison=pendingCompositePresentation.fork(scheduleDraw);compositeSourcePresentation=pendingCompositePresentation;pendingCompositePresentation=null;sourceRegionDisplayDomain=structuredClone(output.sourceRegionDomain);}else adoptSourceRegionPresentation(output,submitted,sourceRegionOwner);compositeResult=output.result;pendingCompositeResult=null;resultMeta={...output.metadata,...(activeCompositeClient.externalAdmission?{
   metrics:{...output.metadata.metrics,externalAdmission:activeCompositeClient.externalAdmission}}:{}),
   parameters,fields:output.result.fields,ui:{version:'0.38.0',operation:'composite',engineCommit:compositeClient.deployment.engineCommit,sourceSha256:hash}};
  $('provenance').textContent=JSON.stringify(resultMeta,null,2);
  $('composite-detail').textContent=t('compositeReady')+' '+output.metadata.model+' · '+(output.metadata.provenance?.statisticsPolicy||'Noiseprint')+(output.metadata.mapError?' · '+t('compositePartial')+' : '+(output.metadata.mapError.message||JSON.stringify(output.metadata.mapError)):'');
  $('composite-view').value=parameters.stage==='noise'||output.metadata.mapError?'noise':'map';showComposite(previousDimensions);$('export-report').disabled=false;awaitResultFrame(meter);const finalStatus=output.metadata.mapError?t('compositePartial'):t('done');status(finalStatus);if(wholeSourceFallbackTasks.has(submitted))status(finalStatus+' · '+autoText('Analyse effectuée sur l’image originale entière ; vos zones sont conservées.','Analysis used the complete original image; your regions are kept.'));
 }catch(error){if(pendingCompositeResult){compositeRetirement.retainResult(pendingCompositeResult.client,pendingCompositeResult.result,pendingCompositePresentation);pendingCompositeResult=null;pendingCompositePresentation=null;try{await compositeRetirement.drain();}catch(cleanup){if(error&&typeof error==='object'&&Object.isExtensible(error))error.cleanupError=cleanup;}}if(rev===revision){if(error?.code==='CANCELLED')status(t('cancelled'));else publishCalculationError(error,{operation:'composite',phase:'calculation',parameters:compositeSettings(),backend:compositeBackend});}}
 finally{meter.leave();if(rev===revision){compositeAbort=null;busy=false;controls();draw();}}
}
$('composite-npz').onclick=async()=>{
 if(!compositeResult||busy)return;const client=compositeClient,id=compositeResult.id,rev=revision,abort=new AbortController();const scope=exportSinkScopeFor(client);let sink,output,owner;
 compositeAbort=abort;exportController=abort;busy=true;controls();status(t('energyExporting'));
 const meter=startProgress(rev,'file.export',false,'npz');meter.compute();
 try{
  await scope.retryFailed();owner=scope.begin();owner.after(async()=>{if(output){await client.releaseExport(output.id);output=null;}});const memory=await client.memory(),headroom=Math.max(0,memory.budgetBytes-memory.retainedBytes-memory.cacheBytes-memory.activeReservationBytes-4*client.ready.windowBytes);
  sink=await owner.open(createExportSink,{memoryBudgetBytes:Math.min(uiRGBBudget,headroom),signal:abort.signal,mime:'application/zip'});
  output=await client.beginExport(id,{signal:abort.signal,onProgress:event=>{if(rev===revision){meter.range(0,.64,event.fraction??event.completed/event.total,'prepare-zip');status(progressText(t('energyExporting'),event,{language:lang}));}}});
  for(let at=0;at<output.bytes;at+=client.ready.windowBytes){if(abort.signal.aborted)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});await sink.write(await client.readExport(output.id,at,Math.min(client.ready.windowBytes,output.bytes-at)));if(rev===revision)meter.range(.64,1,(at+client.ready.windowBytes)/output.bytes,'write-zip');}
  if(rev!==revision||abort.signal.aborted){owner.complete();await owner.retire();return;}
  const artifact=owner.borrow(owner.finish(sink,await sink.finish()));meter.render();await download(artifact,processingReportName(resultMeta,activeAnalysis).replace('-report.json','-covariance-floor-v1.npz'),{signal:abort.signal});if(!abort.signal.aborted)meter.finish();status(t('energyExported'));
 }catch(error){try{if(error?.downloadOwnershipTransferred||!owner)throw error;await owner.fail(error);}catch(primary){if(rev===revision)status(primary?.code==='CANCELLED'?t('cancelled'):t('error')+' · '+errorText(primary,lang));}}
 finally{meter.stop();if(rev===revision){exportController=null;compositeAbort=null;busy=false;controls();}}
};
initAutomaticControls();
// Generic parameter drafts retain the scientific result until one native
// replacement commits. Their owner is independent from the engine run queue.
// Parameter events carry a UI recipe without the currently displayed regions.
// Build their scientific input with the same live UI factory as Calculate;
// event/session and source owners still reject a superseded gesture afterward.
function parameterScientificInput(event){
 let intent;try{intent=individualUI.params();}catch{intent=individualUI.serialize()[event.toolId];}
 if(event.toolId!==activeAnalysis||event.operation!==individualUI.operation()||JSON.stringify(event.params)!==JSON.stringify(intent)||JSON.stringify(event.view)!==JSON.stringify(individualUI.view())||JSON.stringify(event.extras??{})!==JSON.stringify(individualUI.extras??{}))throw Object.assign(Error('Parameter intent changed before scientific geometry was prepared.'),{code:'CANCELLED'});
 const analysisRegions=regions.filter(region=>region.kind!=='exclusion'),options={scientificScope:regionController?.scope};
 return{toolId:event.toolId,operation:event.operation,workingDepth:currentOperationWorkingDepth(event.operation,intent),params:individualUI.params(analysisRegions,options),view:event.view,regions:individualUI.taskRegions(analysisRegions,options),backend:individualUI.backend()};
}
// A completed Frequency frame can lag within one held gesture, but its source,
// domain, view and owner must still be the live UI context. This owns no pixels.
function ownCompletedFrequencyPreview(event){
 if(event.phase!=='preview'||event.operation!=='detail.frequency'||!event.continuous)return event;
 const owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,snapshot=sourceRegionsSnapshot(),local=sourceRegionsLocalOverride,view=JSON.stringify(event.view),extras=JSON.stringify(event.extras??{}),backend=individualUI?.backend?.();
 return{...event,completedPreviewCurrent:()=>!destroyed&&!sourceRegionsStale&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&regionController===controller&&controller?.scope===scope&&controller?.scope?.fingerprint===fingerprint&&sourceRegionsSnapshot()===snapshot&&sourceRegionsLocalOverride===local&&JSON.stringify(individualUI?.view())===view&&JSON.stringify(individualUI?.extras??{})===extras&&individualUI?.backend?.()===backend};
}
// Only the held numeric display field may move while an exact native clone
// frame finishes. All scientific settings and the retained basis stay owned.
function ownCompletedRetainedClonePreview(event){
 if(event.phase!=='preview'||!event.continuous||!['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(event.operation)||event.policy?.kind!=='retained'||event.policy.strategy!=='clones'||event.policy.final==='explicit')return event;
 const key=event.field?.startsWith('view.')?event.field.slice(5):null;
 const settings=(view,extras={})=>{if(!key||key.includes('.')||typeof view?.[key]!=='number'||!Number.isFinite(view[key]))return null;const rest={...view},other={...extras};delete rest[key];if(other.sparseView){if(Object.hasOwn(other.sparseView,key)&&other.sparseView[key]!==view[key])return null;other.sparseView={...other.sparseView};delete other.sparseView[key];}return JSON.stringify([rest,other]);};
 const display=settings(event.view,event.extras);if(display===null)return event;
 const owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,backend=individualUI?.backend?.(),client=individualClient,basis=client?.result,nativeSource=client?.source,parameters=JSON.stringify(event.params);
 return{...event,completedPreviewCurrent:()=>{let params;try{params=individualUI?.params();}catch{params=individualUI?.serialize()?.[event.toolId];}return !!client&&!!basis&&!!nativeSource&&!destroyed&&!sourceRegionsStale&&event.toolId===activeAnalysis&&event.operation===individualUI?.operation?.()&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&regionController===controller&&controller?.scope===scope&&controller?.scope?.fingerprint===fingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&individualUI?.backend?.()===backend&&individualClient===client&&client.result===basis&&client.source===nativeSource&&JSON.stringify(params)===parameters&&settings(individualUI?.view(),individualUI?.extras)===display;}};
}
// Median and SSG localization drafts borrow native tables/checkpoints, but
// their sampled pixels remain provisional. Only one held parameter may move.
function ownCompletedRetainedParameterPreview(event){
 const median=event.operation==='various.median'&&event.policy?.strategy==='median',ssg=event.operation==='tampering.copyMove.sparse'&&event.params?.algorithm==='SSG'&&event.policy?.strategy==='ssg-localization',fields=median?['threshold','variance']:ssg?['maskThreshold','minimumArea','ssimRadius','ssimOpening','roiRadius']:[];
 if(event.phase!=='preview'||!event.continuous||event.policy?.kind!=='retained'||event.policy.final==='explicit'||!fields.includes(event.field))return event;
 const settings=params=>{if(typeof params?.[event.field]!=='number'||!Number.isFinite(params[event.field]))return null;const rest={...params};delete rest[event.field];return JSON.stringify(rest);},parameters=settings(event.params);if(parameters===null)return event;
 const owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,backend=individualUI?.backend?.(),client=individualClient,basis=client?.result,nativeSource=client?.source,view=JSON.stringify(event.view),extras=JSON.stringify(event.extras??{});
 return{...event,completedPreviewCurrent:()=>{let params;try{params=individualUI?.params();}catch{params=individualUI?.serialize()?.[event.toolId];}return !!client&&!!basis&&!!nativeSource&&basis.operation===event.operation&&(!ssg||basis.data?.params?.algorithm==='SSG')&&!destroyed&&!sourceRegionsStale&&event.toolId===activeAnalysis&&event.operation===individualUI?.operation?.()&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&regionController===controller&&controller?.scope===scope&&controller?.scope?.fingerprint===fingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&individualUI?.backend?.()===backend&&individualClient===client&&client.result===basis&&client.source===nativeSource&&settings(params)===parameters&&JSON.stringify(individualUI?.view())===view&&JSON.stringify(individualUI?.extras??{})===extras;}};
}
function ownCompletedRetainedD2Preview(event){
 if(event.phase!=='preview'||!event.continuous||event.operation!=='ai.clones.d2prl'||event.field!=='minimum'||event.policy?.kind!=='retained'||event.policy.strategy!=='d2prl-refilter')return event;
 const settings=params=>{if(!Number.isInteger(params?.minimum)||params.minimum<0||params.minimum>5000)return null;const rest={...params};delete rest.minimum;return JSON.stringify(rest);},parameters=settings(event.params);if(parameters===null)return event;
 const owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,backend=individualUI?.backend?.(),client=individualClient,basis=client?.result,nativeSource=client?.source,analysisId=basis?.data?.metadata?.analysisId,nativeResultId=basis?.data?.metadata?.resultId,view=JSON.stringify(event.view),extras=JSON.stringify(event.extras??{});
 return{...event,completedPreviewCurrent:()=>{let params;try{params=individualUI?.params();}catch{params=individualUI?.serialize()?.[event.toolId];}return !!client&&!!basis&&!!nativeSource&&basis.operation==='ai.clones.d2prl'&&typeof analysisId==='string'&&!!analysisId&&basis.data?.metadata?.analysisId===analysisId&&basis.data?.metadata?.resultId===nativeResultId&&!destroyed&&!sourceRegionsStale&&event.toolId===activeAnalysis&&event.operation===individualUI?.operation?.()&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&regionController===controller&&controller?.scope===scope&&controller?.scope?.fingerprint===fingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&individualUI?.backend?.()===backend&&individualClient===client&&client.result===basis&&client.source===nativeSource&&settings(params)===parameters&&JSON.stringify(individualUI?.view())===view&&JSON.stringify(individualUI?.extras??{})===extras;}};
}
function captureIndividualHeldPreviewOwner(event={toolId:activeAnalysis,operation:individualUI?.operation?.()}){
 const owner=sourceRegionTaskIdentity(),client=individualClient,basis=client?.result,nativeSource=client?.source,sourceOwner=source,fileOwner=fileInput,controller=regionController,scope=controller?.scope,scopeFingerprint=scope?.fingerprint,snapshot=sourceRegionsSnapshot(),fingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,backend=individualUI?.backend?.(),scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),attachments=['file','reference','mask','database','training'].map(k=>individualUI?.extras?.[k]);
 return()=>!!client&&!!nativeSource&&!destroyed&&!sourceRegionsStale&&event.toolId===activeAnalysis&&event.operation===individualUI?.operation?.()&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&regionController===controller&&controller?.scope===scope&&scope?.fingerprint===scopeFingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===fingerprint&&sourceRegionsLocalOverride===local&&individualUI?.backend?.()===backend&&individualClient===client&&client.result===basis&&client.source===nativeSource&&attachments.every((v,i)=>individualUI?.extras?.[['file','reference','mask','database','training'][i]]===v);
}
const genericHeldPreviewOwner=createGenericHeldPreviewOwner({getState:()=>({params:individualUI?.params(),view:individualUI?.view(),extras:individualUI?.extras??{}}),capture:captureIndividualHeldPreviewOwner,mirrors:event=>event.toolId==='tampering.copyMove.sparse'&&event.field?.startsWith('view.')?['extras.sparseView.'+event.field.slice(5)]:[]});
function ensureRetainedParameterBasis(event,task,{unavailable=false}={}){
 const basis=retainedNativeBasisStatus(event.policy,individualClient,task);if(!unavailable&&basis.available)return true;
 discardIndividualPresentation();const message=autoText('Résultat natif indisponible pour ces réglages. Cliquez sur Calculer.','Native result unavailable for these settings. Click Calculate.');
 resultMeta={operation:event.operation,status:'unavailable',parameters:event.params,error:{code:'NATIVE_BASIS_UNAVAILABLE',message,reason:basis.reason??'retained-final-unavailable'}};
 $('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;status(message);controls();return false;
}
function showParameterPreviewAnswer(answer,event,presentationOwner={},nativeSurface,nativeAdopt){
  if(event.toolId!==activeAnalysis||destroyed||sourceRegionsStale)return;
  let painted;const nativePresentation=captureNativeParameterPresentation(answer,event,presentationOwner);
  if(answer.sourceRegionDomain)sourceRegionDisplayDomain=structuredClone(answer.sourceRegionDomain);
  diagnostic({level:'info',kind:'parameter-preview.frame',operation:event.operation,field:event.field,exact:answer.exact===true,metrics:answer.metrics,...(answer.heldPreview?{heldPreview:answer.heldPreview}:{}),...parameterGestureIdentity(event),...(nativePresentation?{presentationId:nativePresentation.id,previewEpoch:nativePresentation.epoch,calculatedPreviewEpoch:nativePresentation.epoch,currentPreviewEpoch:nativePresentation.currentEpoch()}:{} )});
  if(answer.pixels){const coordinates=answer.pixels.previewCoordinates??'source';if(coordinates!=='source')sourceRegionDisplayDomain=null;const next=nativeSurface??createPreviewSurface({...answer.pixels,preview:true,logicalWidth:answer.pixels.logicalWidth??answer.logicalWidth??source?.width,logicalHeight:answer.pixels.logicalHeight??answer.logicalHeight??source?.height},{document,...(coordinates==='source'&&answer.pixels.membership?{background:source,backgroundOrigin:answer.sourceRegionOrigin??[0,0]}:{})});rememberSourceRegionPresentationSpace(next,coordinates);retireResult();result=next;nativeAdopt?.();observePreviewPresentation(result,answer.metrics);if(nativePresentation)nativeParameterPresentations.set(next,nativePresentation);if(typeof presentationOwner.isCurrent==='function')next.parameterPreviewCurrent=presentationOwner.isCurrent;if(answer.heldPreview&&typeof presentationOwner.isCurrent==='function'){const strict=captureIndividualHeldPreviewOwner(event);next.parameterPreviewCurrent=()=>presentationOwner.isCurrent()===true&&strict()===true;}else if(['median','ssg-localization','d2prl-refilter'].includes(event.policy?.strategy)&&typeof event.completedPreviewCurrent==='function'&&typeof presentationOwner.isCurrent==='function')next.parameterPreviewCurrent=presentationOwner.isCurrent;if(event.operation==='detail.frequency'||answer.metrics?.adaptivePreview)painted=waitForParameterPreviewPaint(result,presentationOwner);$('layer').value='result';draw();}
  const completedView=answer.metrics?.continuousPreview??(answer.heldPreview?{typedFamily:answer.heldPreview.family,requestedParameters:answer.heldPreview.requested.params,calculatedParameters:answer.heldPreview.calculated.params,latestRequestedParameters:event.params,requestedView:answer.heldPreview.requested.view,calculatedView:answer.heldPreview.calculated.view,latestRequestedView:event.view}:null),heldKey=event.field?.slice(5);individualUI.renderParameterPreview?.(answer);status(completedView?.typedFamily?autoText('Aperçu provisoire','Provisional preview'):completedView?.retainedD2===true?autoText('Aperçu D2 provisoire · minimum calculé : ','Provisional D2 preview · calculated minimum: ')+completedView.calculatedParameters.minimum+autoText(' · minimum demandé : ',' · requested minimum: ')+completedView.latestRequestedParameters.minimum:completedView?.retainedParameters===true?autoText('Aperçu provisoire · valeur calculée : ','Provisional preview · calculated value: ')+completedView.calculatedParameters[event.field]+autoText(' · valeur demandée : ',' · requested value: ')+completedView.latestRequestedParameters[event.field]:completedView?.retainedNative===true?autoText('Vue calculée : ','Calculated view: ')+completedView.calculatedView[heldKey]+autoText(' · valeur demandée : ',' · requested value: ')+completedView.latestRequestedView[heldKey]:event.policy?.strategy==='ssg-localization'?autoText('Aperçu temporaire de localisation — résultat natif au relâchement','Temporary localization preview — native result on release'):autoText('Aperçu rapide','Quick preview'));controls();return painted;
}
parameterSession=createParameterPreviewSession({previewIntervalMs:50,
 // Brief clicks coalesce into a native calculation and never paint a proxy.
 // Retained trace controls have no feature extraction or matching work.
 // Keep latest-intent coalescing, without the generic scientific-edit wait.
 schedule:(finish,event)=>setTimeout(finish,event.continuous||event.operation==='colors.pca'&&event.policy?.strategy==='pca'&&!event.continuous||(event.operation==='ai.clones.d2prl'&&event.policy?.kind==='retained'&&event.policy.strategy==='d2prl-refilter'&&event.field==='minimum')||(event.operation==='tampering.copyMove.sparse'&&event.policy?.kind==='retained'&&event.policy.strategy==='clones'&&['view.circles','view.lines','view.points','view.areas','view.traceOverlap','view.maxBiomeArea','view.circleScale','view.clipLinesToCircles','view.biomeMethod'].includes(event.field))?0:120),
 computed:answer=>{const feedback=reportAdaptivePreviewComputed(answer.metrics);if(feedback)diagnostic({level:'info',kind:'parameter-preview.computed-cost',metrics:feedback});},
 onControl:metrics=>diagnostic({level:'info',kind:'parameter-preview.control',metrics}),
 preview:async(event,{signal,previewControl})=>{
  const previewSessionEpoch=parameterSession.epoch,previewIntention={field:event.field,toolId:event.toolId,gestureEpoch:event.gestureEpoch,controlRequestId:event.controlRequestId};
  if(!signal.aborted&&previewControl?.yieldBeforeNative?.()){previewControl.report?.({phase:'superseded-before-source-preparation',intentAgeMilliseconds:previewControl.ageMilliseconds(),queueWaitMs:previewControl.queueWaitMs});return null;}
  if(!fileInput||busy||event.toolId!==activeAnalysis||event.previewHandled||event.policy?.final==='explicit')return null;if(!ensureRetainedParameterBasis(event))return null;if(event.policy?.strategy==='ssg-localization'&&individualClient?.result?.data?.params?.algorithm!=='SSG')return null;
  const owner=sourceRegionTaskIdentity(),rev=revision,taskOwner=await prepareParameterScientificTask(parameterScientificInput(event),{getController:()=>regionController,bindTask:bindSourceRegionTask,isSourceCurrent:()=>sourceRegionTaskIsCurrent(owner)}),submitted=taskOwner.task;if(signal.aborted||!taskOwner.isCurrent()||sourceRegionsStale)return null;if(!ensureRetainedParameterBasis(event,submitted))return null;const client=await ensureIndividualClient();if(signal.aborted||!taskOwner.isCurrent())return null;
  if(!client.source){const descriptor=await client.load({id:imageId,blob:fileInput});if(signal.aborted||rev!==revision)return null;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});}
  const previewNativeSource=client.source,publicationControl=event.operation==='detail.frequency'&&previewControl?{...previewControl,publicationSnapshot:()=>captureFrequencyPreviewPublication(event,{signal,sessionEpoch:previewSessionEpoch,client,taskOwner,rev,nativeSource:previewNativeSource,intention:previewIntention})}:previewControl;
  const answer=await client.previewParameters(submitted,{field:event.field,extras:event.extras,heldPreviewIntent:{params:event.params??{},view:event.view??{}},signal,...(publicationControl?{previewControl:publicationControl}:{}),...(elaAdaptiveFeedback?{adaptiveFeedback:elaAdaptiveFeedback}:{})});if(nativePreviewAnswerOwned(answer))return acceptNativePreviewForUI(answer,()=>!signal.aborted&&taskOwner.isCurrent()&&!sourceRegionsStale);if(signal.aborted||!taskOwner.isCurrent()||sourceRegionsStale)return null;return answer;
 },
 show:(answer,event,presentationOwner={})=>{
  if(!nativePreviewAnswerOwned(answer))return showParameterPreviewAnswer(answer,event,presentationOwner);
  const coordinates=answer.pixels?.previewCoordinates??'source';
  return showNativePreviewForUI(answer,{isCurrent:()=>event.toolId===activeAnalysis&&!destroyed&&!sourceRegionsStale&&(typeof presentationOwner.isCurrent!=='function'||presentationOwner.isCurrent()===true),options:{document,...(coordinates==='source'&&answer.pixels.membership?{background:source,backgroundOrigin:answer.sourceRegionOrigin??[0,0]}:{})},show:(surface,adopt)=>showParameterPreviewAnswer(answer,event,presentationOwner,surface,adopt)});
 },
 commit:async(event,{isCurrent=()=>true}={})=>{
  if(!fileInput||event.toolId!==activeAnalysis||destroyed)return;
  persistSettings();translateTaskActions();diagnostic({level:'info',kind:'parameter-preview.commit',operation:event.operation,field:event.field,parameters:event.params});
  // Explicit analyses retain the submitted settings until Calculate. Their
  // parameter commit must not configure a model or start inference/OCR.
  if(event.policy?.final==='explicit'){status(autoText('Choisissez les réglages, puis cliquez sur Calculer.','Choose settings, then click Calculate.'));controls();return;}
  // Discrete PCA edits first try an already completed exact final. Only a
  // miss returns to the existing edit delay; continuous proxy commits stay below.
  if(event.operation==='colors.pca'&&event.policy?.strategy==='pca'&&!event.continuous){
   const owner=sourceRegionTaskIdentity();parameterCommitting=true;
   try{const answer=await runIndividual({restoreDepthResult:true,restoreDepthOnly:true});if(!isCurrent()||!sourceRegionTaskIsCurrent(owner)||event.toolId!==activeAnalysis||destroyed)return;if(answer?.depthRestorationMiss){parameterSession.reset('pca-cache-miss',{restoreResult:false});queueAnalysis({delayMs:120});}}
   finally{parameterCommitting=false;}
   return;
  }
  // A committed setting is a native calculation intention, including fields
  // without a provisional proxy. The initial Calculate command stays available.
  if(!ensureRetainedParameterBasis(event))return;
  parameterCommitting=true;
  try{
   const client=individualClient,owner=sourceRegionTaskIdentity(),taskOwner=await prepareParameterScientificTask(parameterScientificInput(event),{getController:()=>regionController,bindTask:bindSourceRegionTask,isSourceCurrent:()=>sourceRegionTaskIsCurrent(owner)}),submitted=taskOwner.task;if(!isCurrent()||!taskOwner.isCurrent())return;if(!ensureRetainedParameterBasis(event,submitted))return;
   const retainedSsg=event.policy?.strategy==='ssg-localization',retainedD2=event.policy?.strategy==='d2prl-refilter',retainedTransaction=retainedSsg||retainedD2||['clones','median'].includes(event.policy?.strategy),present=async(next,{previous=client?.result}={})=>{const current=()=>isCurrent()&&taskOwner.isCurrent()&&event.toolId===activeAnalysis&&!destroyed;if(!current())return false;try{adoptSourceRegionPresentation(next,submitted,owner);await acknowledgeSourceRegionTask(submitted,owner);if(!current())return false;await individualUI.render(next);if(current())return true;if(previous&&event.toolId===activeAnalysis&&!destroyed&&sourceRegionTaskIsCurrent(owner))await individualUI.render(previous);return false;}catch(error){if(previous&&event.toolId===activeAnalysis&&!destroyed&&sourceRegionTaskIsCurrent(owner))try{await individualUI.render(previous);}catch(cleanup){if(Object.isExtensible(error))error.cleanupErrors=[...(error.cleanupErrors??[]),cleanup];}throw error;}};
   const next=client&&await client.updateRetainedParameters(submitted,{field:event.field,isCurrent:()=>isCurrent()&&taskOwner.isCurrent(),...(retainedTransaction?{onRetainedResult:present}:{})});
   if(!isCurrent()||!taskOwner.isCurrent())return;
   if(next){if(!retainedTransaction&&!await present(next))return;resultMeta={id:next.id,operation:next.operation,status:next.status,provenance:next.provenance,metrics:next.metrics};rememberProcessing(resultMeta,submitted);$('provenance').textContent=JSON.stringify(resultMeta,null,2);status(t('done'));}
   else if(event.policy?.strategy==='ssg-localization'){individualUI?.restorePresentation?.();status(autoText('Checkpoint de localisation indisponible. Cliquez sur Calculer.','Localization checkpoint unavailable. Click Calculate.'));controls();}
   else if(retainedD2){individualUI?.restorePresentation?.();status(autoText('Les données D2PRL retenues ne correspondent plus à ces zones. Le résultat précédent est conservé ; cliquez sur Calculer pour une nouvelle analyse.','The retained D2PRL data no longer match these regions. The previous result is preserved; choose Calculate for a new analysis.'));controls();}
   else if(event.policy?.nativeBasis==='required')ensureRetainedParameterBasis(event,submitted,{unavailable:true});
   else await run();
  }finally{parameterCommitting=false;}
 },
 restore:reason=>{const restored=individualUI?.restorePresentation?.(),native=individualClient?.result;if(reason==='unchanged'&&restored&&!busy&&!destroyed&&!sourceRegionsStale&&resultMeta?.id&&native?.id===resultMeta.id&&native.operation===resultMeta.operation&&native.operation===individualUI?.operation?.()&&native.status==='ok')status(sourceRegionCompletedStatus(resultMeta));},
 state:({pending})=>{if(!individualUI||destroyed)return;if(!pending)retainedDisplayReads.settle();controls();if(!pending&&!busy){$('export-png').disabled=!result||!!result.previewOnly||parameterProvisional();$('export-report').disabled=!resultMeta;}host.changed?.();},
 error:(error,context)=>{diagnostic({level:'warning',kind:'parameter-preview.'+context.phase,operation:activeAnalysis,code:error.code,message:error.message});if(context.event?.policy?.strategy==='d2prl-refilter'&&['PREVIEW_UNAVAILABLE','CACHE_MISS'].includes(error.code)){individualUI?.restorePresentation?.();status(autoText('Données D2PRL retenues indisponibles ; le résultat précédent est conservé. Cliquez sur Calculer pour une nouvelle analyse.','Retained D2PRL data unavailable; the previous result is preserved. Choose Calculate for a new analysis.'));controls();return;}if(context.event?.policy?.nativeBasis==='required'&&['PREVIEW_UNAVAILABLE','CACHE_MISS'].includes(error.code)){ensureRetainedParameterBasis(context.event,undefined,{unavailable:true});return;}if(error.code==='CANCELLED')return;if(context.phase==='final'&&context.event?.policy?.strategy==='ssg-localization')individualUI?.restorePresentation?.();else if(context.phase==='final')discardIndividualPresentation();publishCalculationError(error,{operation:context.event?.operation??activeAnalysis,phase:'parameter-'+context.phase,parameters:context.event?.params,view:context.event?.view,backend:individualUI?.backend?.(),preserveResult:true});controls();}
});
individualUI=createToolWorkspace({document,language:()=>lang,getClient:ensureIndividualClient,getNavigationMode:()=>$('navigation-mode').value,getSourceContext:individualSourceContext,getPresentationGeometry:pcaPresentationGeometry,createDisplaySurface:(display,changed,onError)=>createRemoteSurface(display,tileCache,(action,payload,displayRead)=>individualRequest(action,payload,displayRead),changed,onError),experimentalTools:experimentalRecompressionEnabled,manualRecomputeAvailable:()=>{const b=parameterWorkerBase;return activeAnalysis==='noise.separation'&&b?.task?.params?.mode===4&&['native-regions','membership'].includes(b.output?.metrics?.sourceRegion?.shape)&&b.recomputeCurrent?.()===true;},run,cancel:()=>{const zeroCancelled=clearZeroViewPresentation({restore:true});parameterSession.reset('cancel',{restoreResult:false});individualCancelled=true;regionController?.cancel();pointerLoupe?.cancelImage();individualClient?.cancel();individualUI?.hideResult();if(zeroCancelled){status(t('cancelled'));controls();draw();}},activity:individualActivity,showSurface:showIndividualSurface,capturePreviewOwner:()=>captureIndividualHeldPreviewOwner(),onLoupe:()=>host.openLoupeSettings?.(),download,notify:status,onInteractive:event=>{if(event.phase==='begin'){rememberHumanDepthSettings();revokeFinalDepthResults('parameter-edit');}if(localChannelHistogram?.handlesAnalysis&&event.operation==='inspection.histogram'){localChannelHistogram.refresh();return;}if((sherloqDynamic()||sherloqCurrent)&&event.toolId===activeAnalysis&&!miniToolPreview(event)){if(['preview','commit'].includes(event.phase)){persistSettings();void requestSherloq();}return;}if(event.phase==='begin'&&event.operation==='ai.clones.d2prl'&&event.field==='minimum'&&event.policy?.strategy==='d2prl-refilter')retainedDisplayReads.begin();event=genericHeldPreviewOwner(ownCompletedRetainedD2Preview(ownCompletedRetainedParameterPreview(ownCompletedRetainedClonePreview(ownCompletedFrequencyPreview(event)))));if(event.operation==='jpeg.zero'&&event.field==='view'&&event.phase==='commit')beginZeroViewPresentation(event.params.view);if(event.phase==='begin'||event.phase==='cancel'&&event.reason!=='result-change')individualClient?.cancelRetainedParameters?.();if(parameterCommitting&&event.phase==='cancel'&&event.reason==='result-change')return;if(event.phase==='cancel'&&event.reason!=='unchanged'){if(event.reason!=='result-change')clearZeroViewPresentation();parameterSession.reset(event.reason,{restoreResult:false});}else parameterSession.handle(event);},onSettings:({presentationOnly=false,requireCalculate=false}={})=>{if(!presentationOnly){rememberHumanDepthSettings();revokeFinalDepthResults('settings-edit');}persistSettings();controls();translateTaskActions();if(localChannelHistogram?.handlesAnalysis){localChannelHistogram.refresh();return;}if(!presentationOnly&&(sherloqDynamic()||sherloqCurrent)){void requestSherloq();return;}if(requireCalculate){firstSourceFrame.cancelAnalysis();clearTimeout(autoRunTimer);autoRunTimer=null;}else if(!presentationOnly)queueAnalysis(activeAnalysis==='colors.pca'?{restoreDepthResult:true}:undefined);if(activeAnalysis==='inspection.magnifier')host.onLoupeContextChange?.();}});
localChannelHistogram=createLocalChannelHistogram({document,viewport:view,language:()=>lang,getSource:channelHistogramSource,getNativeSource:nativeHistogramSource,reserveRetainedHistogram,readSensorHistogram:readOriginalRawSensorHistogram,getCamera:()=>({scale:zoom,x:offset.x,y:offset.y}),getParams:()=>activeAnalysis==='inspection.histogram'?individualUI.params():{channel:3,start:0,end:255},getState:()=>individualUI?.extras.localHistogram,onRawMode:selectHistogramDevelopment,onImage:presentHistogramImage,onPresentation:({ready})=>{
 if(ready){chartMeter?.finish();chartMeter=null;}
 host.changed?.();
},onState:value=>{individualUI.extras.localHistogram=value;persistSettings();},onMode:(mode,{sync=false}={})=>{if(activeAnalysis!=='inspection.histogram')return;individualUI.histogramLocal(true);$('layer').value='source';if(!sync)draw();}});
regionParent=host.regionParent??document.createElement('div');regionParent.className='individual-region-owner';if(!host.regionParent)$('inspector').prepend(regionParent);
regionController=(host.regionControllerFactory??createIndividualRegionController)({...(host.scopeEditorFactory?{scopeEditorFactory:host.scopeEditorFactory}:{}),document,parent:regionParent,panelMode:'editor-only',canEditScope:id=>!host.sourceOnly&&id!=='composite'&&sourceRegionApplicability({operation:id,params:toolCatalog[id]?.params??{}}).applicable,language:()=>lang,source:()=>fileInput&&source?{blob:fileInput,name:fileInput.name,id:imageId,width:source.width,height:source.height,sourceSha256:hash,...(!host.sourceOnly&&sourceRegionsSnapshot()?{sourceRegionCeiling:sourceRegionsSnapshot()}:{})}:null,operation:()=>activeAnalysis,getClient:ensureIndividualClient,getSourceDomain:analysisSourceDomain,prepareSourceScope:syncInheritedSourceRegions,computeProfile:()=>$('compute-profile').value,navigationMode:()=>$('navigation-mode').value,
 onHighlight:()=>draw(),onPresentation:display=>{if(display&&individualMode()){individualUI.setOriginal(false);showIndividualSurface(display);}else if(source){$('layer').value='source';individualUI?.setOriginal(true);draw();}},
 onChange:({scopeChanged,preparationOnly}={})=>{if(scopeChanged){if(!preparationOnly)revokeFinalDepthResults('scope-change');clearZeroViewPresentation();if(!preparationOnly)sourceRegionsLocalOverride=true;void refreshPlotSourceConstraints();clearTimeout(autoRunTimer);autoRunTimer=null;regions=regionController.rectangles();renderRegions();$('layer').value='source';individualUI?.setOriginal(true);if(resultMeta){resultMeta.ui={...resultMeta.ui,pendingScientificScope:regionController.scope?.fingerprint};$('provenance').textContent=JSON.stringify(resultMeta,null,2);}if(!busy||!preparationOnly)status(autoText('Zones modifiées. Cliquez sur Calculer pour les appliquer.','Regions edited. Click Calculate to apply them.'));if(automaticMode())automaticControls();draw();controls();const notice=comparisonRunNotice();if(notice&&(!busy||!preparationOnly))status(notice);translateTaskActions();}if(scopeChanged&&activeAnalysis==='colors.pca')queueAnalysis();host.changed?.();},
 onError:error=>status(t('error')+' · '+error.message),onProgress:event=>status(autoText('Détection des zones','Detecting regions')+' · '+(event.phase??'')),});
// Mirrored ELA fields have no HTML defaults. Initialize every mounted panel
// before optional preference recovery; managed panels have no local settings.
syncParams();
try{const stored=localGet('settings');if(stored)applySettings(stored);else{const old=localGet('classicPreset');if(old){profiles=[{id:'profile-legacy',name:t('savedProfile'),operation:'ela.classic',params:validParams(old)}];renderProfiles();}}}catch(error){console.warn('SHERLOQ settings ignored:',error.message);}
const onFeatureChange=()=>{renderToolTree();if(!busy)individualUI?.refreshFeatures?.();controls();};window.addEventListener('local-feature-change',onFeatureChange);
settingsReady=true;
// Changes stay in browser storage; explicit exports always include every profile.
document.addEventListener('change',()=>{if(!persistSettings())status(t('storageUnavailable'));});
document.addEventListener('click',()=>queueMicrotask(()=>{if(!persistSettings())status(t('storageUnavailable'));}));

navigator.storage?.estimate?.().then(value=>{storageEstimate={usage:value.usage??null,quota:value.quota??null};renderCapabilities();}).catch(()=>{});
// Preparation uses only the optional preview owners. Native bases and exports
// remain with their existing clients even when a different document is selected.
const preparationIDs=new WeakMap(),elaPreparedSources=new WeakMap();let preparationSequence=0;
function preparationID(value){if(!value)return null;if(!preparationIDs.has(value))preparationIDs.set(value,++preparationSequence);return preparationIDs.get(value);}
function previewPreparationBusy(){return busy||energyViewBusy||!!exportController||!!autoRunTimer||zeroViewTaskBusy()||elaPreviewBusy||!!elaPreviewQueued||elaPreviewCommit||elaParameterDraft||parameterCommitting||parameterSession?.pending===true||individualUI?.interactiveActive===true||individualUI?.interactivePending===true||classicGestures.some(gesture=>gesture.active)||previewInputActive||drawing||firstSourceFrame.pending(source)||!!energyHistogramJob||!!nativeControlConstraintsPending||!!plotSourceConstraintsPending;}
let archivePreviewPauses=0;
function parkPreviewForExport(){
 const preparation=visiblePreviewPreparation;
 if(!preparation||destroyed||panelDisposal||!individualMode()||!supportsParameterPreviewPreparation(activeAnalysis)||
    preparation.busy||preparation.retiring||previewPreparationBusy())return;
 // Only suspend optional grid preparation. A real gesture or live
 // presentation keeps its owner throughout the export.
 const context=visiblePreparationState().context;
 const report=error=>diagnostic({level:'warning',kind:'parameter-preview.archive',operation:activeAnalysis,error:{code:error?.code??'PREVIEW_UNAVAILABLE'}});
 archivePreviewPauses++;
 let resumed=false;
 const resume=()=>{
  if(resumed)return;
  resumed=true;
  if(--archivePreviewPauses||destroyed||panelDisposal)return;
  try{preparation.update();}catch(error){report(error);}
 };
 try{
  if(context?.kind!=='generic')return {resume};
  preparation.update();
  const ready=context.client.parkForArchive?.(context.output);
  return {resume,ready:ready?.catch(report)};
 }catch(error){report(error);return {resume};}
}
function visiblePreparationState(){
 const active=!destroyed&&!panelDisposal&&!host.sourceOnly&&!!source&&!!fileInput&&document.hidden!==true&&document.visibilityState!=='hidden'&&($('app').classList.contains('original-mode')!==true)&&(host.isActive?host.isActive():!host.visible||host.visible());
 const generic=individualMode()&&supportsParameterPreviewPreparation(activeAnalysis),ela=(!synthesisState.enabled||elaMode==='biomes')&&!individualMode()&&!automaticMode()&&!compositeMode()&&activeAnalysis==='ela.classic';
 if(!active||!generic&&!ela)return{active:false,allowed:false,key:null};
 const domainKey=[sourceRegionsSnapshot()?.fingerprint??null,sourceRegionsLocalOverride,sourceRegionsLocalOverride?regionController?.scope?.fingerprint??null:null],profile=$('compute-profile').value;
 const baseAllowed=!panelResidency?.restoring&&!archivePreviewPauses&&!previewPreparationBusy()&&!sourceRegionsStale&&(!host.previewPreparationAllowed||host.previewPreparationAllowed());
 if(generic){
  const ticket=parameterWorkerBase,client=individualClient,backend=individualUI?.backend?.()??'auto';
  const key=JSON.stringify(['generic',preparationID(client),preparationID(fileInput),imageId,hash,domainKey,activeAnalysis,backend,profile]);
  const adopted=!!ticket&&ticket.client===client&&client?.result===ticket.output&&client?.source===ticket.source&&ticket.panelSource===source&&ticket.file===fileInput&&ticket.isCurrent();
  return{active:true,allowed:baseAllowed&&adopted,key,context:adopted?{kind:'generic',...ticket}:null};
 }
 const basis=elaMode==='biomes'?lastScientificEnergy:lastScientificClassic??lastScientificEnergy,backend=requestedBackend({operation:elaMode==='classic'?'ela.classic':'ela.energy',params:elaMode==='classic'?effectiveElaParams():lastScientificEnergy?.params??{}},{},getAdaptivePreferenceStore());
 const key=JSON.stringify(['ela',preparationID(worker),preparationID(fileInput),imageId,hash,domainKey,backend,profile,elaMode,...(elaMode==='biomes'?[basis?.id??null]:[])]);
 return{active:true,allowed:baseAllowed&&!!worker&&loaded&&!!basis&&!!resultMeta&&!elaProvisional(),key,context:{kind:'ela',worker,imageId,sourceSha256:hash,resultId:basis?.id,backend,params:elaMode==='biomes'?basis?.params:effectiveElaParams(),mode:elaMode,retainWhileBusy:elaMode==='biomes',...(elaMode==='biomes'?{presentation:energyUI.presentation(elaMode),...energyContextSelection(),preview:{adaptive:true,integerHalving:true,...(elaAdaptiveFeedback?{adaptiveFeedback:elaAdaptiveFeedback}:{})}}:{}),owner:sourceRegionTaskIdentity()}};
}
// The common panel boundary covers manual runs, automatic analyses and
// mobile navigation. Do not retire a previous result to make the next fit.
async function prepareResultSpace(reason){
 try{await host.prepareResultSpace?.(reason);}
 catch(error){diagnostic({level:'warning',kind:'storage.prepare',operation:activeAnalysis,error:{code:error?.code??'STORAGE_ERROR'}});}
}
panelResidency=createPanelResidency({
 cache:tileCache,canvas,redraw(){scheduleDraw();visiblePreviewPreparation?.update();},prepare:prepareResultSpace,
 onRestore:milliseconds=>diagnostic({level:'info',kind:'workspace.restored',tool:activeAnalysis,milliseconds}),
 read(){
  const ela=!individualMode()&&!automaticMode()&&!compositeMode();
  const client=individualMode()?individualClient:automaticMode()?automaticClient:compositeMode()?compositeClient:null;
  const valid=!destroyed&&!busy&&!exportController&&!energyViewBusy&&!zeroViewTaskBusy()&&!parameterProvisional()&&
   !host.sourceOnly&&!host.tutorial&&!pending.size&&!individualDisposing&&!automaticDisposing&&!compositeDisposing&&
   (!ela||!!(worker&&loaded&&resultMeta?.id&&!elaProvisional()&&!retiringExportWorker&&!elaBudgetTransition));
  const allowance=ela?elaBudgetOwner?.resultAllowance?.():client?.resultAllowance?.();
  const scene=(activeAnalysis==='colors.pca'||activeAnalysis==='colors.plots')?individualUI?.sceneResidency:null;
  return {source,result,meta:resultMeta,output:client?.result,revision,valid,client,ela,allowance,scene,mayParkConsumer:phonePanel&&!elaBudgetOwner,visible:!destroyed&&!!host.visible?.()};
 },
 ela:targetBytes=>sendElaPacket('cool-results',{imageId,sourceSha256:hash,resultId:resultMeta.id,targetBytes,
  parkPresentation:targetBytes!==0&&host.visible?.()===false,
  ...(phonePanel&&!elaBudgetOwner&&targetBytes!==0&&host.visible?.()===false&&
      !destroyed&&!panelDisposal&&!retiringExportWorker&&!elaBudgetTransition&&!pending.size&&
      !exportController&&!exportOwners.pending&&!elaProvisional()&&!previewPreparationBusy()&&!visiblePreviewPreparation?.retiring?{parkConsumer:true}:{})},undefined,{target:worker})
});
function visibleElaRPC(context,action,payload,options){
 if(phonePanel&&!elaBudgetOwner?.grant)return postPhonePreview({worker:context.worker,currentWorker:()=>worker,pending,nextId:()=>++seq,options:elaWorkerOptions,resolveProfile:resolveWorkerProfile,reclaimIdleGraphs:host.reclaimIdleGraphs},action,payload,options);
 return dispatchElaAllowance(context.worker,action,limit=>visiblePreviewRPC({worker:context.worker,currentWorker:()=>worker,pending,nextId:()=>++seq,options:()=>elaWorkerOptions(limit)},action,payload,options));
}
visiblePreviewPreparation=createVisiblePreviewPreparation({read:visiblePreparationState,changed:()=>host.changed?.(),
 async prepare(context,{signal,isCurrent}){
  if(context.kind==='generic')return context.client.prepareParameterPreview(context.task,{expectedResult:context.output,isCurrent:()=>isCurrent()&&context.isCurrent(),signal,warmSource:true});
  const domain=await analysisSourceDomain();if(signal.aborted||!isCurrent()||!sourceRegionTaskIsCurrent(context.owner))return{prepared:false,reason:'not-current'};
  context.sourceKey=JSON.stringify([context.imageId,context.sourceSha256,domain?.fingerprint??null,context.backend]);elaPreparedSources.set(context.worker,context.sourceKey);
  return visibleElaRPC(context,'prepare-visible-preview',{imageId:context.imageId,sourceSha256:context.sourceSha256,resultId:context.resultId,params:context.params,backend:context.backend,mode:context.mode,...(context.mode==='biomes'?{sourceKey:context.sourceKey,presentation:context.presentation,sourceFragment:context.sourceFragment,planFingerprint:context.planFingerprint,preview:context.preview}:{}),...(domain?{sourceRegionDomain:domain}:{})},{signal});
 },
 async release(context){if(context.kind==='generic')return context.client.releasePreparedParameterPreview();const sourceKey=context.sourceKey??elaPreparedSources.get(context.worker);if(sourceKey){const answer=await visibleElaRPC(context,'park-visible-preview',{sourceKey,mode:context.mode});if(answer?.parked!==false&&elaPreparedSources.get(context.worker)===sourceKey)elaPreparedSources.delete(context.worker);return answer;}},
 report:event=>diagnostic({level:'info',kind:'parameter-preview.preparation',operation:activeAnalysis,metrics:event}),
});
function preparationInputStart(event){if(!['INPUT','SELECT','TEXTAREA','CANVAS'].includes(event.target?.tagName))return;if(event.type==='keydown'&&!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(event.key))return;previewInputActive=true;visiblePreviewPreparation.update();host.changed?.();}
function preparationInputEnd(){if(!previewInputActive)return;previewInputActive=false;visiblePreviewPreparation.update();host.changed?.();}
$('app').addEventListener('pointerdown',preparationInputStart,{capture:true});$('app').addEventListener('keydown',preparationInputStart,{capture:true});
window.addEventListener('pointerup',preparationInputEnd);window.addEventListener('pointercancel',preparationInputEnd);window.addEventListener('keyup',preparationInputEnd);window.addEventListener('blur',preparationInputEnd);document.addEventListener('visibilitychange',sourceFrameVisibilityChanged);
const panelResize=new ResizeObserver(resizePanel);panelResize.observe(view);const onPageHide=()=>{stop();source?.close?.();};window.addEventListener('pagehide',onPageHide);translate();controls();status(t('ready'));

const onFonts=()=>draw();document.fonts?.addEventListener('loadingdone',onFonts);

function autoText(fr,en){return lang==='fr'?fr:en;}
async function ensureAutomaticClient(){
 if(automaticClient)return automaticClient;
 if(!automaticOpening||automaticOpeningEpoch!==automaticEpoch){const epoch=automaticEpoch,previous=automaticOpening,opening=(async()=>{
    if(previous)await Promise.allSettled([previous]);
    await drainRetiredPanelClients('automatic');
    if(destroyed||panelDisposal||epoch!==automaticEpoch)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});
    const {createAutomaticClient}=await import('./automatic-client.js?v=0.38.0');
    if(destroyed||panelDisposal||epoch!==automaticEpoch)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});
    const client=await createAutomaticClient({computeProfile:$('compute-profile').value,onProgress:event=>{if(epoch===automaticEpoch)automaticEvent(event);}});if(destroyed||panelDisposal||epoch!==automaticEpoch){
    automaticDisposing=true;await retirePanelClient('automatic',client);throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});}return automaticClient=client;})().finally(()=>{if(automaticOpening===opening)automaticOpening=null;});automaticOpeningEpoch=epoch;automaticOpening=opening;}
 return automaticOpening;
}
async function automaticRequest(action,payload){
 const client=await ensureAutomaticClient();
 if(action==='capabilities')return client.capabilities();
 if(action==='load')return client.load(payload);
 if(action==='read-display')return {pixels:await client.readTile(payload.display,payload.tile)};
 if(action==='read-window')return {pixels:await client.readWindow(payload.display,payload.rect)};
 throw Error('Unsupported automatic UI action: '+action);
}
function syncAutomaticElaContext(){return automaticElaContextControl?.update(automaticClient?.result?.data?.elaNativeContexts,automaticClient?.result?.data?.view?.elaNativeContextId,{locked:busy||energyViewBusy||!!exportController,complete:activeAnalysis==='analysis.complete'});}
function automaticControls(){
 syncAutomaticElaContext();
 // Clone-only analyses have no ELA provider; do not offer an unavailable layer.
 for(const option of $('automatic-view').options){const unavailable=activeAnalysis==='analysis.clones'&&option.value!=='corroboration';option.hidden=unavailable;option.disabled=unavailable;}
 if(activeAnalysis==='analysis.clones')$('automatic-view').value='corroboration';
 const availableForge=localFeaturePolicy.isTaskAvailable({operation:'m2.forgeryscope',params:{profile:'auto'}}),availableD2=localFeaturePolicy.isTaskAvailable({operation:'ai.clones.d2prl'});
 for(const option of $('automatic-source').options){const unavailable=option.value==='Forgeryscope Auto'&&!availableForge||option.value==='D2PRL'&&!availableD2;option.hidden=unavailable;option.disabled=unavailable;}
 $('automatic-branch').closest('label').hidden=!availableForge;$('automatic-d2-minimum').closest('label').hidden=!availableD2;
 const locked=busy||energyViewBusy||!!exportController;
 $('automatic-run').disabled=!fileInput||locked;$('automatic-pause').disabled=!busy;
 $('automatic-resume').disabled=!automaticClient?.checkpoint||locked||!automaticSourceContextMatches(automaticSubmittedContext,automaticCurrentSourceContext());
 $('automatic-export').disabled=!(automaticClient?.result||automaticClient?.checkpoint)||locked||parameterProvisional();
 $('automatic-progress-export').disabled=!automaticProgress;
 for(const id of ['automatic-scope','automatic-source','automatic-view','automatic-relation','automatic-branch','automatic-d2-minimum','automatic-opacity','automatic-clone-window-global'])$(id).disabled=locked;
}
function automaticEvent(event){
 if(!automaticMode())return;
 if(automaticProgress)automaticSnapshot=automaticProgress.accept(event);
 if(busy||energyViewBusy)progressDisplay.current?.event(event);
 if(event.phase==='automatic-state')renderAutomaticProgress();
 else if(!event.phase?.startsWith('diagnostic-')){
  status(progressText(autoText('Analyse automatique','Automatic analysis'),event,{counts:false,stage:true,language:lang}));
  renderAutomaticProgress();
 }
}
function renderAutomaticProgress(){
 if(!automaticProgress)return;
 const value=automaticProgress.snapshot();automaticSnapshot=value;
 const hours=Math.floor(value.elapsedMs/3600000),minutes=Math.floor(value.elapsedMs/60000)%60,seconds=Math.floor(value.elapsedMs/1000)%60;
 $('automatic-time').textContent=`${hours} h ${String(minutes).padStart(2,'0')} min ${String(seconds).padStart(2,'0')} s · ${value.recoveries} `+autoText('reprises mémoire','memory recoveries');
 const names={patchmatch:'PatchMatch',sift:'SIFT',forgeryscope:'Forgeryscope',d2prl:'D2PRL',ela:'ELA'};
 const states={pending:autoText('En attente','Pending'),running:autoText('En cours','Running'),done:autoText('Terminé','Done'),'feature-uninstalled':autoText('Désinstallé volontairement · non exécuté','Intentionally uninstalled · not executed'),failed:autoText('Échec','Failed'),cancelled:autoText('Suspendu','Paused'),'waiting-memory':autoText('Attend de la mémoire','Waiting for memory')};
 $('automatic-groups').replaceChildren();
 for(const [id,group]of Object.entries(value.groups)){
  const notice=automaticNativeGroupNotice(group,lang),row=document.createElement('li');row.dataset.state=group.state;row.dataset.method=names[id];row.dataset.error=group.error?.code??'';row.textContent=names[id]+' — '+(notice?.label??(states[group.state]||group.state))+(group.stage?' · '+group.stage:'')+(group.iteration!==undefined?' · '+autoText('itération ','iteration ')+group.iteration:'')+(hasProgressCounts(group)?' · '+Math.round(100*group.completed/group.total)+'% '+autoText('de cette sous-étape','of this sub-step'):'')+(notice?' · '+notice.text:'')+(group.error?' · '+group.error.code+' : '+group.error.message:'');$('automatic-groups').append(row);
 }
}
async function runAutomatic(resume=false){
 if(busy||!fileInput)return;if(resume&&!automaticSourceContextMatches(automaticSubmittedContext,automaticCurrentSourceContext()))return status(autoText('Zones modifiées. Cliquez sur Calculer pour appliquer ce nouveau périmètre.','Regions changed. Click Calculate to apply this new scope.'));clearTimeout(autoRunTimer);autoRunTimer=null;
 automaticPauseRequested=false;busy=true;controls();let submitted,submittedView,progressForRun=null,calculationPhase='preparation';const rev=revision,sourceRegionOwner=sourceRegionTaskIdentity();const checkPreparation=()=>{if(automaticPauseRequested)throw Object.assign(Error('Analysis paused before execution.'),{code:'CANCELLED'});};const meter=startProgress(rev,activeAnalysis,!automaticClient,resume?'resume':'start');status(autoText('Préparation de l’analyse automatique…','Preparing automatic analysis…'));
 const reportExecution=state=>{
  if(!progressForRun||progressForRun!==automaticProgress)return;
  automaticSnapshot=state==='running'?progressForRun.resume():progressForRun.settle(state);
  const runId=automaticSnapshot.runId;
  if(typeof runId==='string')diagnostic({level:'info',kind:'automatic.execution',operation:activeAnalysis,execution:{schema:'sherloq.automatic-execution/1',runId,state:automaticSnapshot.state,phase:calculationPhase,elapsedMs:automaticSnapshot.elapsedMs,settledAt:automaticSnapshot.settledAt}});
  renderAutomaticProgress();
 };
 try{
  await prepareResultSpace();if(rev!==revision)return;checkPreparation();
  await drainRetiredPanelClients('automatic');await compositeCleanup;if(rev!==revision)return;checkPreparation();
  const client=await ensureAutomaticClient();if(rev!==revision)return;checkPreparation();
  if(!loaded||!client.source){const descriptor=await client.load({id:imageId,blob:fileInput});if(rev!==revision)return;checkPreparation();loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});if(!zoom)fit();draw();}
  if(!resume&&regionController?.active())await regionController.prepareForCalculation();
  if(rev!==revision)return;checkPreparation();
  if(!resume){retireResult();resultMeta=null;$('provenance').textContent='';$('export-png').disabled=true;$('export-report').disabled=true;automaticProgress=createAutomaticProgress(activeAnalysis==='analysis.complete');progressForRun=automaticProgress;automaticStarted=Date.now();automaticSnapshot=automaticProgress.snapshot();}
  clearInterval(automaticClock);automaticClock=setInterval(renderAutomaticProgress,1000);renderAutomaticProgress();meter.compute();
  let output;
  if(resume){const currentUi=automaticCurrentSourceContext(),domain=await analysisSourceDomain();if(!sourceRegionTaskIsCurrent(sourceRegionOwner)||currentUi!==automaticCurrentSourceContext()){checkPreparation();throw Object.assign(Error('Automatic source changed before resume.'),{code:'CANCELLED'});}if(!automaticSourceContextMatches(automaticSubmittedContext,currentUi,domain))throw Object.assign(Error(autoText('Zones modifiées. Cliquez sur Calculer pour appliquer ce nouveau périmètre.','Regions changed. Click Calculate to apply this new scope.')),{code:'SCIENTIFIC_SCOPE_CHANGED'});checkPreparation();calculationPhase='calculation';progressForRun=automaticProgress;reportExecution('running');output=await client.resume();if(!sourceRegionTaskIsCurrent(sourceRegionOwner)||currentUi!==automaticCurrentSourceContext())return;}
  else{const submittedUi=automaticCurrentSourceContext(),selection=automaticSelection(source.width,source.height,regions.filter(r=>r.kind!=='exclusion'),$('automatic-scope').value);let task={id:'automatic-'+crypto.randomUUID(),imageId,operation:activeAnalysis,backend:'auto',params:{...(selection?{selection}:{}),maxConcurrent:5,d2Minimum:Number($('automatic-d2-minimum').value)}};task=regionController?.active()?regionController.task(task):task;task=await bindSourceRegionTask(task);if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;checkPreparation();if(submittedUi!==automaticCurrentSourceContext())throw Object.assign(Error('Automatic scientific scope changed during preparation.'),{code:'CANCELLED'});const submittedContext=captureAutomaticSourceContext(submittedUi,task);submitted=task;progressForRun.bindRunId(task.id);calculationPhase='calculation';try{output=await client.run(task);automaticSubmittedContext=submittedContext;}catch(error){if(error?.details?.retainedAnalysis?.analysisId)automaticSubmittedContext=submittedContext;throw error;}if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;await acknowledgeSourceRegionTask(task,sourceRegionOwner);if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;adoptSourceRegionPresentation(output,task,sourceRegionOwner);}
  if(rev!==revision)return;
  calculationPhase='presentation';syncAutomaticElaContext();
  submittedView=automaticViewActions();output=await client.update(submittedView);if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;
  if(output.sourceRegionDomain)adoptSourceRegionPresentation(output,{sourceRegionDomain:output.sourceRegionDomain},sourceRegionOwner);
  automaticEvent({phase:'automatic-state',state:output.data.state});
  meter.render();await showAutomatic();if(rev!==revision)return;
  const failed=automaticAnalysisIncomplete(output);reportExecution(failed?'partial':'completed');
  resultMeta=automaticReport(output,automaticProgress.snapshot(),client.deployment);rememberProcessing(resultMeta,{view:automaticSettings()});$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;
  status(failed?autoText('Analyse partielle : tous les groupes n’ont pas abouti. Les résultats acquis restent exportables.','Partial analysis: some groups did not complete. Completed results remain exportable.'):autoText('Analyse automatique terminée.','Automatic analysis complete.'));
  if(failed)meter.exclude();awaitResultFrame(meter);
 }catch(error){if(rev===revision){
  if(automaticClient?.checkpoint){const state=automaticClient.checkpoint.state;automaticEvent({phase:'automatic-state',state});}
  reportExecution(error?.code==='CANCELLED'?(automaticClient?.checkpoint?'suspended':'cancelled'):'failed');
  if(error?.imagesCleared){loaded=false;source?.close?.();source=null;}
  if(error?.code!=='CANCELLED')publishCalculationError(error,{operation:submitted?.operation??activeAnalysis,phase:calculationPhase,parameters:submitted?.params??automaticClient?.result?.provenance?.params,view:submittedView,backend:submitted?.backend??'auto',preserveResult:!!(resultMeta&&result)});
  if(error?.code==='CANCELLED')status(automaticClient?.checkpoint?autoText('Analyse suspendue. Reprendre conserve le travail acquis.','Analysis paused. Resume preserves completed work.'):autoText('Arrêt avant la création d’un point de reprise. Relancer pour commencer.','Stopped before a resume point was created. Run to start again.'));
 }}finally{meter.leave();if(rev===revision&&progressForRun?.snapshot().state==='running')reportExecution('cancelled');clearInterval(automaticClock);automaticClock=null;if(rev===revision){busy=false;controls();draw();}}
}
async function pauseAutomatic(){if(!busy)return;automaticPauseRequested=true;regionController?.cancel();status(autoText('Suspension en cours : conservation des étapes acquises…','Pausing: preserving committed work…'));$('automatic-pause').disabled=true;await automaticClient?.pause();controls();}
function automaticD2Event(event){
 const operation=activeAnalysis,client=automaticClient,basis=client?.result,analysisId=basis?.analysisId,nativeSource=client?.source,nativeSourceSha=nativeSource?.sha256,sourceOwner=source,fileOwner=fileInput,owner=sourceRegionTaskIdentity(),submitted=automaticSubmittedContext,controller=regionController,scope=controller?.scope,fingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,policy=JSON.stringify(localFeaturePolicy.snapshot()),basisView=JSON.stringify(basis?.data?.view),settings=automaticSettings(),strict={...settings};delete strict['d2-minimum'];const extras=JSON.stringify(strict);
 const scientificView=view=>{const value={...view};delete value.d2prlMinimum;return JSON.stringify(value);},viewExceptMinimum=scientificView(basis?.data?.view);
 const current=(final=false)=>{const now=automaticSettings(),rest={...now};delete rest['d2-minimum'];return !destroyed&&!sourceRegionsStale&&automaticMode()&&operation===activeAnalysis&&!!client&&!!basis&&!!nativeSource&&automaticClient===client&&(final?client.result?.analysisId===analysisId&&scientificView(client.result?.data?.view)===viewExceptMinimum:client.result===basis)&&client.source===nativeSource&&nativeSource.sha256===nativeSourceSha&&basis.analysisId===analysisId&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&automaticSubmittedContext===submitted&&automaticSourceContextMatches(submitted,automaticCurrentSourceContext())&&regionController===controller&&controller?.scope===scope&&controller?.scope?.fingerprint===fingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&JSON.stringify(localFeaturePolicy.snapshot())===policy&&(final||JSON.stringify(basis.data?.view)===basisView)&&JSON.stringify(rest)===extras&&Number.isInteger(now['d2-minimum'])&&now['d2-minimum']>=0&&now['d2-minimum']<=5000;};
 return{...event,operation,field:'automatic-d2-minimum',params:{minimum:event.value},view:{...structuredClone(basis?.data?.view),d2prlMinimum:event.value},extras:strict,completedPreviewCurrent:()=>current(),finalPreviewCurrent:()=>current(true)};
}
function showAutomaticD2Preview(answer,event,presentationOwner){
 if(!presentationOwner.isCurrent())return;automaticDisplayRevision++;
 const next=createPreviewSurface({...answer.pixels,preview:true,logicalWidth:answer.pixels.logicalWidth,logicalHeight:answer.pixels.logicalHeight},{document});next.previewOnly=true;next.parameterPreviewCurrent=presentationOwner.isCurrent;next.parameterPreviewPainted=presentationOwner.onPresented;
 retireResult();result=next;sourceRegionDisplayDomain=answer.sourceRegionDomain??null;rememberSourceRegionPresentationSpace(next,'source');observePreviewPresentation(next,answer.metrics);$('layer').value='result';
 const held=answer.metrics.continuousPreview;diagnostic({level:'info',kind:'parameter-preview.frame',operation:event.operation,field:event.field,exact:false,metrics:answer.metrics,...parameterGestureIdentity(event)});status(autoText('Aperçu D2 automatique provisoire · minimum calculé : ','Provisional automatic D2 preview · calculated minimum: ')+held.calculatedParameters.minimum+autoText(' · minimum demandé : ',' · requested minimum: ')+held.latestRequestedParameters.minimum);controls();draw();
}
function cancelAutomaticD2Preview(){
 const minimum=automaticClient?.result?.data?.view?.d2prlMinimum;if(Number.isInteger(minimum))$('automatic-d2-minimum').value=minimum;
 automaticD2Gesture?.reset('user-cancel');automaticD2Preview?.reset('user-cancel',{restore:true});status(t('cancelled'));controls();
}
const automaticOpacityOwners=createLocalHeldPreviewOwners(),automaticOpacityContinuity=createPreviewContinuity();let automaticOpacityQueued=null,automaticOpacityBusy=false,automaticOpacityCommitted=null,automaticOpacityGeneration=0,automaticOpacityAbort=null,automaticOpacityRunning=null,automaticOpacityObsoleteTimer=null,automaticOpacityLastPresented=0,automaticOpacityLatest=null;
function clearAutomaticOpacityDeadline(){if(automaticOpacityObsoleteTimer!==null)clearTimeout(automaticOpacityObsoleteTimer);automaticOpacityObsoleteTimer=null;}
function automaticOpacityPreviewTicket(event){
 if(!event?.continuous||!automaticPresentationDraft)return null;
 const operation=activeAnalysis,client=automaticClient,basis=client?.result,nativeSource=client?.source,nativeSha=nativeSource?.sha256,owner=sourceRegionTaskIdentity(),sourceOwner=source,fileOwner=fileInput,submitted=automaticSubmittedContext,controller=regionController,scope=controller?.scope,scopeFingerprint=scope?.fingerprint,scopeActive=!!controller?.active?.(),scopeScientific=!!controller?.scientificActive?.(),snapshot=sourceRegionsSnapshot(),snapshotFingerprint=snapshot?.fingerprint,local=sourceRegionsLocalOverride,policy=JSON.stringify(localFeaturePolicy.snapshot()),basisView=JSON.stringify(basis?.data?.view),version=automaticGestureVersion;
 const frame=automaticOpacityOwners.own({field:'automatic-opacity',...event},{settings:automaticSettings(),heldPath:['opacity'],getSettings:automaticSettings,isCurrent:()=>automaticPresentationDraft&&automaticGestureVersion===version&&!destroyed&&!sourceRegionsStale&&automaticMode()&&activeAnalysis===operation&&!!client&&!!basis&&!!nativeSource&&automaticClient===client&&client.result===basis&&client.source===nativeSource&&nativeSource.sha256===nativeSha&&source===sourceOwner&&fileInput===fileOwner&&sourceRegionTaskIsCurrent(owner)&&automaticSubmittedContext===submitted&&automaticSourceContextMatches(submitted,automaticCurrentSourceContext())&&regionController===controller&&controller?.scope===scope&&scope?.fingerprint===scopeFingerprint&&!!controller?.active?.()===scopeActive&&!!controller?.scientificActive?.()===scopeScientific&&sourceRegionsSnapshot()===snapshot&&snapshot?.fingerprint===snapshotFingerprint&&sourceRegionsLocalOverride===local&&JSON.stringify(localFeaturePolicy.snapshot())===policy&&JSON.stringify(basis?.data?.view)===basisView});
 if(!frame)return null;return{client,frame,generation:++automaticOpacityGeneration};
}
function supersedeAutomaticOpacityPreview(ticket){
 const running=automaticOpacityRunning;if(!running)return;const first=running.ticket.frame.gesture,last=ticket?.frame.gesture;
 if(!last||first.field!==last.field||first.generation!==last.generation||first.gestureEpoch!==last.gestureEpoch||!running.ticket.frame.isCurrent()||!ticket.frame.isCurrent()){clearAutomaticOpacityDeadline();running.abort.abort('superseded-context');return;}
 if(automaticOpacityObsoleteTimer!==null||running.computeStartedAt===null||automaticOpacityGeneration<=running.ticket.generation)return;
 automaticOpacityObsoleteTimer=setTimeout(()=>{automaticOpacityObsoleteTimer=null;if(automaticOpacityRunning===running&&automaticOpacityGeneration>running.ticket.generation){running.missedPresentation=running.ticket.frame.isCurrent();running.abort.abort('superseded-deadline');}},Math.max(0,300-(running.computeMilliseconds+Math.max(0,performance.now()-running.computeStartedAt))));
}
function updateAutomaticOpacityPreview(_value,event){
 automaticOpacityQueued=null;const ticket=automaticOpacityLatest=automaticOpacityPreviewTicket(event);if(ticket)supersedeAutomaticOpacityPreview(ticket);else if(automaticOpacityRunning)revokeAutomaticOpacityPreview();
}
function queueAutomaticOpacityPreview(event){
 const ticket=automaticOpacityLatest=automaticOpacityPreviewTicket(event);if(!ticket)return;supersedeAutomaticOpacityPreview(ticket);automaticOpacityQueued=ticket;void pumpAutomaticOpacityPreview();
}
async function pumpAutomaticOpacityPreview(){
 if(automaticOpacityBusy)return;automaticOpacityBusy=true;
 try{while(automaticOpacityQueued){const ticket=automaticOpacityQueued,{client,frame,generation}=ticket;automaticOpacityQueued=null;const abort=new AbortController(),running={ticket,abort,startedAt:performance.now(),computeStartedAt:null,computeMilliseconds:0};const progress=automaticOpacityContinuity.start({...frame.gesture,operation:activeAnalysis,toolId:activeAnalysis});automaticOpacityRunning=running;automaticOpacityAbort=abort;const current=()=>!abort.signal.aborted&&generation>=automaticOpacityLastPresented&&frame.isCurrent();
  try{if(!current())continue;const settings=frame.calculated,answer=await client.previewOpacity({layer:settings.view,overlay:settings.view==='corroboration',opacity:settings.opacity/100},{signal:abort.signal,isCurrent:current,continuity:automaticOpacityContinuity.snapshot(progress),onComputeStart:()=>{if(running.computeStartedAt===null&&current()){running.computeStartedAt=performance.now();if(automaticOpacityLatest)supersedeAutomaticOpacityPreview(automaticOpacityLatest);}},onComputeEnd:({milliseconds}={})=>{if(running.computeStartedAt!==null){running.computeMilliseconds+=Number.isFinite(milliseconds)&&milliseconds>=0?milliseconds:Math.max(0,performance.now()-running.computeStartedAt);running.computeStartedAt=null;if(automaticOpacityRunning===running)clearAutomaticOpacityDeadline();}}});if(!answer||!current())continue;
   automaticDisplayRevision++;const next=createPreviewSurface(answer.pixels,{document});next.previewOnly=true;next.parameterPreviewCurrent=current;next.parameterPreviewPainted=receipt=>{if(receipt?.presented===true&&current())automaticOpacityContinuity.finish(progress,{presented:true});};retireResult();result=next;rememberSourceRegionPresentationSpace(next,'source');observePreviewPresentation(next,answer.metrics);$('layer').value='result';diagnostic({level:'info',operation:activeAnalysis,...frame.gesture,gestureKind:frame?.gesture?.kind,kind:'parameter-preview.frame',provisional:true,calculatedPresentation:answer.presentation,requestedSettings:frame.calculated,latestRequestedSettings:frame.latest(),metrics:answer.metrics});status(autoText('Opacité calculée : ','Calculated opacity: ')+answer.presentation.opacity+autoText(' · opacité demandée : ',' · requested opacity: ')+frame.latest().opacity/100);automaticOpacityLastPresented=Math.max(automaticOpacityLastPresented,generation);controls();draw();
  }catch(error){if(error.code!=='CANCELLED'&&error.name!=='AbortError'&&current())status(t('error')+' · '+error.message);}finally{automaticOpacityContinuity.finish(progress,{milliseconds:running.computeMilliseconds+(running.computeStartedAt===null?0:Math.max(0,performance.now()-running.computeStartedAt)),eligible:running.missedPresentation===true&&automaticPresentationDraft&&frame.isCurrent()});if(automaticOpacityRunning===running){automaticOpacityRunning=null;clearAutomaticOpacityDeadline();}if(automaticOpacityAbort===abort)automaticOpacityAbort=null;}
 }}finally{automaticOpacityBusy=false;if(automaticOpacityQueued?.frame.isCurrent())void pumpAutomaticOpacityPreview();}
}
function revokeAutomaticOpacityPreview(){automaticOpacityLatest=null;automaticOpacityContinuity.reset();automaticOpacityGeneration++;clearAutomaticOpacityDeadline();automaticOpacityAbort?.abort();automaticOpacityOwners.reset();automaticOpacityQueued=null;automaticOpacityLastPresented=0;}
function cancelAutomaticOpacityPreview(){revokeAutomaticOpacityPreview();automaticGesture?.reset('user-cancel');if(Number.isFinite(automaticOpacityCommitted))$('automatic-opacity').value=automaticOpacityCommitted;const token=++automaticGestureVersion;automaticPresentationDraft=true;void showAutomatic({isCurrent:()=>token===automaticGestureVersion}).catch(error=>status(t('error')+' · '+error.message)).finally(()=>{if(token!==automaticGestureVersion)return;automaticPresentationDraft=false;controls();});status(t('cancelled'));controls();}
async function showAutomatic({preview=false,isCurrent=()=>true}={}){
 const client=automaticClient;if(!client?.result||!isCurrent())return;
 const token=++automaticDisplayRevision,rev=revision,layer=$('automatic-view').value;
 const meter=!preview&&!busy&&!energyViewBusy&&!exportController?startProgress(rev,'view.change',false,'automatic'):null;
 try{
 meter?.compute();
 const opacity=Number($('automatic-opacity').value)/100;
 let display=await client.display(layer,{overlay:layer==='corroboration',opacity});
 if(preview){const plan=displayAdaptive.plan({key:'automatic/'+layer,width:display.width,height:display.height,sourceIdentity:String(hash),maxSide:ADAPTIVE_PREVIEW_MAX_SIDE,maxPixels:Math.min(ADAPTIVE_PREVIEW_MAX_PIXELS,Math.max(1,Math.floor(uiRGBBudget/6)))});display={...display,previewStep:plan.step,adaptivePreview:{token:plan.token}};}
 if(token!==automaticDisplayRevision||rev!==revision||client!==automaticClient||!isCurrent())return;
 retireResult();result=remoteSurface(display);
 rememberDisplay(result,{view:layer},{opacity});
 $('layer').value='result';$('export-png').disabled=preview||automaticPresentationDraft;draw();
 if(meter)awaitResultFrame(meter);
 }finally{meter?.leave();}

}
async function updateAutomaticView({heldD2Final=false,minimum,isCurrent=()=>true}={}){
 const requestedActions=automaticViewActions();
 if(!heldD2Final){revokeAutomaticOpacityPreview();automaticD2Gesture?.reset('settings-change');automaticD2Preview?.reset('settings-change');}
 if(!automaticClient?.result||busy||energyViewBusy||!isCurrent())return;const actions=requestedActions.map(action=>heldD2Final&&action.method==='setD2prlMinimum'?{...action,value:minimum}:action);energyViewBusy=true;controls();const rev=revision,client=automaticClient;
 const meter=startProgress(rev,'view.change',false,'automatic-update');
 try{
  meter.compute();
  const output=await client.update(actions);meter.render();
  if(rev!==revision||client!==automaticClient||!isCurrent())return;resultMeta=automaticReport(output,automaticProgress?.snapshot(),client.deployment);rememberProcessing(resultMeta,{view:automaticSettings()});$('provenance').textContent=JSON.stringify(resultMeta,null,2);await showAutomatic({isCurrent});
  if(rev===revision&&client===automaticClient&&isCurrent())awaitResultFrame(meter);
 }catch(error){if(rev===revision)status(t('error')+' · '+error.message);}finally{meter.leave();if(rev===revision){energyViewBusy=false;controls();}}
}
async function exportAutomatic(){
 const client=automaticClient;if(!client||busy||parameterProvisional())return;busy=true;controls();let sink,owner;const rev=revision,scope=exportSinkScopeFor(client);
 const meter=startProgress(rev,'file.export',false,'automatic-npz');meter.compute();
 try{
  await scope.retryFailed();owner=scope.begin();const {memory}=await client.capabilities();sink=await owner.open(createExportSink,{memoryBudgetBytes:Math.max(0,Math.min(64*1024**2,memory.budgetBytes-memory.retainedBytes-memory.cacheBytes-memory.activeReservationBytes)),mime:'application/zip'});
  await client.exportTo(sink);if(rev!==revision){owner.complete();await owner.retire();return;}
  const artifact=owner.borrow(owner.finish(sink,await sink.finish()));meter.render();await download(artifact,processingReportName(resultMeta,activeAnalysis).replace('-report.json',client.result?.status==='ok'?'.npz':'-partial.npz'));meter.finish();status(t('done'));
 }catch(error){try{if(error?.downloadOwnershipTransferred||!owner)throw error;await owner.fail(error);}catch(primary){if(rev===revision)status(t('error')+' · '+errorText(primary,lang));}}finally{meter.stop();if(rev===revision){busy=false;controls();}}
}
function initAutomaticControls(){
 automaticElaContextControl=createAutomaticElaContextControl({after:$('automatic-view'),language:()=>lang,onChange:()=>{void updateAutomaticView();}});
 $('automatic-scope').value='detected';$('automatic-source').value='overlay';$('automatic-view').value='corroboration';$('automatic-relation').value='within';$('automatic-branch').value='';$('automatic-d2-minimum').value=500;$('automatic-opacity').value=70;
 $('tab-automatic').onclick=()=>chooseTool('analysis.complete');$('automatic-run').onclick=()=>runAutomatic(false);$('automatic-resume').onclick=()=>runAutomatic(true);$('automatic-pause').onclick=pauseAutomatic;$('automatic-export').onclick=exportAutomatic;
 $('automatic-scope').onchange=queueAnalysis;
 $('automatic-clone-window-global').checked=false;$('automatic-clone-window-global').onchange=()=>{persistSettings();automaticControls();queueAnalysis();};
 $('automatic-progress-export').onclick=()=>{if(!automaticProgress)return;exportJSON(automaticReport(automaticClient?.result,automaticProgress.snapshot(),automaticClient?.deployment||{}),'SHERLOQ-avancement.json');};
 for(const id of ['automatic-source','automatic-relation','automatic-branch'])$(id).onchange=updateAutomaticView;
 const minimum=$('automatic-d2-minimum');automaticD2Preview=createAutomaticD2PreviewSession({preview:(event,{signal,isCurrent,continuity,onComputeStart,onComputeEnd})=>automaticClient?.previewD2Minimum({minimum:event.params.minimum,layer:event.extras.view,overlay:true,opacity:event.extras.opacity/100},{signal,isCurrent,continuity,onComputeStart,onComputeEnd}),show:showAutomaticD2Preview,commit:async(event,{isCurrent})=>{if(!isCurrent())return;persistSettings();await updateAutomaticView({heldD2Final:true,minimum:event.params.minimum,isCurrent});},restore:(_event,{isCurrent=()=>true}={})=>showAutomatic({isCurrent}),changed:()=>{controls();},error:(error,{phase})=>{diagnostic({level:'warning',kind:'parameter-preview.'+phase,operation:activeAnalysis,field:'automatic-d2-minimum',code:error.code,message:error.message});status(autoText('Aperçu D2 indisponible ; le résultat engagé est conservé.','D2 preview unavailable; the committed result is preserved.'));controls();}});
 automaticD2Gesture=bindInteractiveControl(minimum,{onDiagnostic:value=>diagnostic({level:'info',kind:'parameter-preview.gesture',operation:activeAnalysis,field:'automatic-d2-minimum',metrics:value}),read:()=>({valid:minimum.value!==''&&minimum.checkValidity(),value:Number(minimum.value)}),update:(_value,event)=>automaticD2Preview.valueChanged(automaticD2Event(event)),begin:event=>{revokeAutomaticOpacityPreview();automaticGesture?.reset('d2-minimum');automaticD2Preview.begin(automaticD2Event(event));},preview:event=>automaticD2Preview.preview(automaticD2Event(event)),commit:event=>automaticD2Preview.commit(automaticD2Event(event)),cancel:event=>automaticD2Preview.reset(event.reason,{restore:event.reason==='unchanged'})});bindSliderReset(minimum,validAutomaticSettings()['d2-minimum'],()=>{automaticD2Gesture.input();automaticD2Gesture.finish('reset');});
 $('automatic-view').onchange=()=>{revokeAutomaticOpacityPreview();automaticGesture?.reset('settings-change');automaticD2Gesture?.reset('settings-change');automaticD2Preview?.reset('settings-change');void showAutomatic().catch(error=>status(t('error')+' · '+error.message));};
 const opacity=$('automatic-opacity');automaticGesture=bindInteractiveControl(opacity,{onDiagnostic:value=>diagnostic({level:'info',kind:'parameter-preview.gesture',operation:activeAnalysis,field:'automatic-opacity',metrics:value}),read:()=>({valid:opacity.value!==''&&opacity.checkValidity(),value:Number(opacity.value)}),update:updateAutomaticOpacityPreview,begin:()=>{automaticOpacityCommitted=Number(opacity.value);revokeAutomaticOpacityPreview();automaticD2Gesture?.reset('opacity-change');automaticD2Preview?.reset('opacity-change');automaticPresentationDraft=true;automaticGestureVersion++;controls();},preview:queueAutomaticOpacityPreview,commit:()=>{revokeAutomaticOpacityPreview();const token=++automaticGestureVersion;persistSettings();void showAutomatic({isCurrent:()=>token===automaticGestureVersion}).catch(error=>status(t('error')+' · '+error.message)).finally(()=>{if(token!==automaticGestureVersion)return;automaticPresentationDraft=false;controls();$('export-png').disabled=!result;});},cancel:event=>{revokeAutomaticOpacityPreview();const token=++automaticGestureVersion;automaticPresentationDraft=event.reason==='unchanged';if(event.reason==='unchanged')void showAutomatic({isCurrent:()=>token===automaticGestureVersion}).catch(error=>status(t('error')+' · '+error.message)).finally(()=>{if(token===automaticGestureVersion){automaticPresentationDraft=false;controls();}});controls();}});
 bindSliderReset(opacity,validAutomaticSettings().opacity,()=>{automaticGesture.input();automaticGesture.finish('reset');});
}

async function reloadToolSource(){
 const rev=revision;busy=true;controls();
 try{await drainRetiredPanelClients('individual');await drainRetiredPanelClients('automatic');await compositeCleanup;if(rev!==revision)return;const caps=await request('capabilities');if(rev!==revision)return;engineCapabilities=caps;const descriptor=await request('load',{id:imageId,blob:fileInput});if(rev!==revision)return;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});renderCapabilities();draw();}
 catch(error){if(rev===revision)status(t('error')+' · '+error.message);}
 finally{if(rev===revision){busy=false;controls();queueAnalysis();}}
}

function automaticLegend(){const layer=$('automatic-view').value;return layer==='corroboration'?autoText('Corroboration : nombre de détecteurs × contextes de recherche. L’ELA ne compte pas comme un vote.','Corroboration: detector × search-context count. ELA is not a vote.'):layer==='ela-preview'?autoText('Aperçu ELA calculé sur l’image originale.','ELA preview calculated from the original image.'):autoText('Énergie JPEG relative, affichée de 0 à 1. Ce n’est pas une probabilité.','Relative JPEG energy, displayed from 0 to 1. This is not a probability.');}
function automaticSettings(){return validAutomaticSettings({cloneWindowMode:$('automatic-clone-window-global').checked?'global':'independent',...Object.fromEntries(['scope','source','view','relation','branch','d2-minimum','opacity'].map(key=>[key,['d2-minimum','opacity'].includes(key)?Number($('automatic-'+key).value):$('automatic-'+key).value]))});}
function loadAutomaticSettings(value){for(const [key,item]of Object.entries(validAutomaticSettings(value))){if(key==='cloneWindowMode')$('automatic-clone-window-global').checked=item==='global';else $('automatic-'+key).value=item;}}

function automaticViewActions(){return [...(activeAnalysis==='analysis.complete'&&automaticElaContextControl?.available?[{method:'setElaNativeContext',value:automaticElaContextControl.value}]:[]),{method:'selectTab',value:$('automatic-source').value},{method:'setRelation',value:$('automatic-relation').value},{method:'setForgeryscopeBranch',value:$('automatic-branch').value},{method:'setD2prlMinimum',value:Number($('automatic-d2-minimum').value)}];}

async function individualActivity(fn){if(busy)return;busy=true;controls();try{return await fn();}finally{busy=false;controls();if(parameterWorkerPreparation)scheduleDraw();}}
function detectorBudget(id,mode) {
  if(!isDetectorAlias(id))return {};
  return ['phone','tablet'].includes(resolveWorkerProfile(mode).workingSet?.form)?{}:{memoryBudgetBytes:4_000_000_000};
}
async function ensureIndividualClient(){
 if(individualClient)return individualClient;
 if(!individualOpening||individualOpeningEpoch!==individualEpoch){
    const epoch=individualEpoch,previous=individualOpening,opening=(async()=>{
    if(previous)await Promise.allSettled([previous]);
    await drainRetiredPanelClients('individual');
    if(destroyed||epoch!==individualEpoch)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});
    const client=await createTruForWorkspaceClient(activeAnalysis,{computeProfile:$('compute-profile').value,...detectorBudget(activeAnalysis,$('compute-profile').value),onParameterExportRetired:rearmParameterWorkerAfterExport,reclaimIdleGraphs:host.reclaimIdleGraphs,...(host.engineFactory?{engineFactory:host.engineFactory}:{}),onInvalidated:({resultLost})=>{if(epoch!==individualEpoch||!resultLost)return;discardIndividualPresentation();resultMeta={...resultMeta,status:'unavailable',error:{code:'WORKER_RECREATED',message:autoText('Le moteur a été recréé. L’image originale est conservée ; ce résultat doit être recalculé.','The engine was recreated. The original is retained; this result must be recalculated.')}};$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-png').disabled=true;status(resultMeta.error.message);controls();draw();},onProgress:event=>{if(epoch!==individualEpoch)return;if(sourceOpeningPreview.progress(event))return;if(exportController&&!individualComputing){progressDisplay.current?.event(event);return;}if(individualComputing?.revision!==revision)return;lastIndividualProgress={phase:event.phase,completed:event.completed,total:event.total,fragmentIndex:event.fragmentIndex,fragments:event.fragments};individualComputing.meter?.event(event);status(isExtensionTool(activeAnalysis)?extensionProgressText(event,lang):progressText(t('running'),event,{language:lang}));}});if(epoch!==individualEpoch||destroyed){
    individualDisposing=true;await retirePanelClient('individual',client);throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});}return individualClient=client;})().finally(()=>{if(individualOpening===opening)individualOpening=null;});
    individualOpeningEpoch=epoch;individualOpening=opening;}
 return individualOpening;
}
async function individualRequest(action,payload,displayRead){const ticket=action==='read-display'&&zeroViewCurrent()&&zeroViewPresentation.surface?.display===payload.display?zeroViewPresentation:null;if(ticket)ticket.reads++;try{const client=await ensureIndividualClient();if(action==='capabilities')return client.capabilities();if(action==='load')return client.load(payload);if(action==='read-display')return {pixels:await client.readTile(payload.display,payload.tile,displayRead)};if(action==='read-window')return {pixels:await client.readWindow(payload.display,payload.rect)};throw Error('Unsupported tool action: '+action);}finally{if(ticket){ticket.reads--;if(zeroViewCurrent(ticket))host.changed?.();}}}
function discardIndividualPresentation(){
 const preserveZero=zeroViewCurrent();if(zeroViewPresentation){clearZeroViewPresentation({restore:preserveZero});if(preserveZero){individualUI?.invalidateResult();draw();return;}}
 individualUI?.invalidateResult();retireResult(false);presentedSurface=null;$('layer').value='source';$('export-png').disabled=true;
 // The original may still need its first viewport. Clear the old canvas now,
 // so it cannot be mistaken for a result belonging to this failed operation.
 ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.restore();
}
// A Ghosts reference can be a separate handle, including a regional crop.
// The committed layer, not a previous task's quality or a live selector,
// identifies this surface. Keep only the distinction for the export name.
const ghostReferences=new WeakMap();
function showIndividualSurface(display,presentation={}){
 if(sherloqCurrent&&!sherloqPresentationCurrent(sherloqCurrent))return;
 const previousFrame=processedSurface()??presentedSurface??selectedSurface()??source,previousSizing=currentIndividualSizing(),previousWidth=previousSizing?.width??previousFrame?.width,previousHeight=previousSizing?.height??previousFrame?.height;
 const nextSherloq=presentation.sherloqOutput===true||activeAnalysis==='inspection.sherloq7c',sherloqSizing=nextSherloq||previousSizing?.sherloq===true||sourceRegionPresentationSpaces.get(previousFrame)?.sherloqOutput===true;
 if(display.responsePreview&&display.pixels){
  if(typeof presentation.previewCurrent!=='function'||presentation.previewCurrent()!==true)return;
  const next=createPreviewSurface(display.pixels,{document});next.parameterPreviewCurrent=presentation.previewCurrent;next.parameterPreviewPainted=presentation.onPresented;rememberSourceRegionPresentationSpace(next,presentation);observePreviewPresentation(next,{adaptivePreview:display.adaptivePreview});retireResult();result=next;$('layer').value=$('app').classList.contains('original-mode')?'source':'result';$('export-png').disabled=true;
  diagnostic({level:'info',operation:individualUI.operation(),...presentation.gesture,gestureKind:presentation.gesture?.kind,kind:'parameter-preview.frame',provisional:true,calculatedPresentation:presentation.calculated,requestedPresentation:presentation.requested,latestRequestedSettings:presentation.latest?.(),metrics:{adaptivePreview:display.adaptivePreview}});draw();status(autoText('Aperçu provisoire','Provisional preview'));return;
 }
 const rev=revision,operation=resultMeta?.operation??individualUI.operation(),view=structuredClone(individualUI.view()),reportOwner=resultMeta,sourceOwner=sourceRegionTaskIdentity();let next;
 retireResult();next=remoteSurface(display,error=>{
  // A failed viewport must not keep showing an older calculation. Reads may
  // finish after a layer change or cancellation; only their current owner acts.
  if(destroyed||rev!==revision||result!==next||individualCancelled)return;
  if(display.responsePreview){
   // Failure of a disposable preview cannot invalidate retained scientific data.
   next.close?.();result=null;$('layer').value=previousPresentation?'result':'source';
   diagnostic({level:'info',kind:'parameter-preview.unavailable',operation,code:error.code,message:error.message});
   status(autoText('Aperçu indisponible ; le résultat natif est conservé. Relâchez pour terminer.','Preview unavailable; the native result is retained. Release to finish.'));controls();draw();return;
  }
  const evidence=errorJournal.record(error,{operation,phase:'display-read',surfaceId:display.id,surfaceRevision:display.revision,width:display.width,height:display.height,sourceSha256:hash,view});
  progressDisplay.stop();const calculationStatus=resultMeta?.status;discardIndividualPresentation();
  resultMeta={...resultMeta,operation,status:'error',calculationStatus,phase:'display',error:evidence.error,context:evidence.context};$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;translateTaskActions();status(t('error')+' · '+errorText(error,lang));controls();draw();
 });if(sherloqCurrent&&reportOwner?.id===sherloqCurrent.taskId)next.sherloqToken=sherloqCurrent;rememberSourceRegionPresentationSpace(next,presentation);observePreviewPresentation(next,{adaptivePreview:display.adaptivePreview});result=next;rememberDisplay(next,display,view,$('tool-layer'));
 if(operation==='jpeg.ghosts'&&view?.layerId==='original'){
  const domain=reportOwner?.provenance?.sourceRegionDomain;
  const regional=domain&&sourceRegionDomainShape(domain)!=='identity'||source&&(next.width!==source.width||next.height!==source.height);
  ghostReferences.set(next,regional?'region':'whole');
 }
 attachNativeMagnifierEffect(next);individualPresentationSizing={operation:activeAnalysis,sourceSha256:hash,width:display.width,height:display.height,sherloq:nextSherloq};if(zeroViewCurrent()&&zeroViewPresentation.outputId===resultMeta?.id)zeroViewPresentation.surface=next;const ocrPresentation=ocrPresentationSnapshot(display,reportOwner,hash);if(ocrPresentation&&!individualCancelled&&resultMeta===reportOwner&&sourceRegionTaskIsCurrent(sourceOwner)){resultMeta={...reportOwner,presentation:{...reportOwner.presentation,ocr:ocrPresentation}};$('provenance').textContent=JSON.stringify(resultMeta,null,2);}$('layer').value=$('app').classList.contains('original-mode')?'source':'result';$('export-png').disabled=!!display.responsePreview||!!parameterSession?.pending;if(localMagnifier()&&nativeMagnifierCoreEnabled()){individualUI?.setOriginal(true);$('layer').value='source';pointerLoupe?.set(effectiveLoupe());draw();return;}if(sherloqSizing?selectedSurface()===next&&(display.width!==previousWidth||display.height!==previousHeight):source&&(display.width!==source.width||display.height!==source.height)){if(sherloqSizing)fitIndividualPresentation(next);else fit();}else draw();
 // A layer selected after a completed calculation still needs a new frame.
 // The original calculation, exports and live slider previews own their meters.
 if(!busy&&!energyViewBusy&&!exportController&&!display.responsePreview&&!presentation.previewCurrent&&
    !parameterProvisional()&&result===next&&selectedSurface()===next){
  const meter=startProgress(rev,'view.change',false,operation);
  meter.compute();meter.ready(next,presentedSurface);
 }
}
async function runWithSourceFallback(task,owner,{execute,makeWhole}){
 try{return{task,output:await execute(task)};}
 catch(error){
  if(error.code!=='SOURCE_SCOPE_UNSUPPORTED'||!task.sourceRegionDomain||!host.requestWholeSourceFallback||!sourceRegionTaskIsCurrent(owner))throw error;
  let fullTask;try{fullTask=makeWhole(task);}catch{throw error;}
  delete fullTask.sourceRegionDomain;delete fullTask.sourceRegionLocalization;
  const context={sourceSha256:hash,requestedFingerprint:task.sourceRegionDomain.fingerprint,reason:error.details?.sourceRegionCapability?.limitation??error.code};
  const current=async()=>sourceRegionTaskIsCurrent(owner)&&context.requestedFingerprint===(await analysisSourceDomain())?.fingerprint;
  const limitation=error.details?.sourceRegionCapability?.limitation;
  const reason=limitation==='ORIGINAL_ENCODED_SOURCE_REQUIRED'?autoText('Cet outil examine les données du fichier original ; des pixels recadrés ne peuvent pas les remplacer.','This tool examines the original encoded file; cropped pixels cannot replace that evidence.'):autoText('Cet outil ne prend pas encore en charge ce périmètre de sélection avant son calcul.','This tool does not yet support this selection domain before its calculation.');
  const approved=await host.requestWholeSourceFallback({operation:task.operation,reason,isCurrent:current});
  if(!approved||!await current())throw Object.assign(Error('Whole-source calculation cancelled.'),{code:'CANCELLED'});
  const output=await execute(fullTask);
  if(!await current())throw Object.assign(Error('Source regions changed during whole-source fallback.'),{code:'CANCELLED'});
  wholeSourceFallbackTasks.set(fullTask,context);
  const receipt={...context,wholeOriginal:true,userAuthorized:true};
  return{task:fullTask,output:{...output,provenance:{...output.provenance,sourceScopeFallback:receipt},...(output.metadata?{metadata:{...output.metadata,sourceScopeFallback:receipt}}:{})}};
 }
}
async function runScopedIndividualTask(client,task,owner,context){
 const extras=individualUI.extras;
 return runWithSourceFallback(task,owner,{
  execute:submitted=>client.run(submitted,{...extras,sourceRegionDomain:submitted.sourceRegionDomain},context),
  makeWhole:submitted=>({...submitted,id:'whole-source-'+crypto.randomUUID(),params:individualUI.params([]),regions:individualUI.taskRegions([])})
 });
}
async function runIndividual(options={}){
 const recomputeBackend=['cpu','webgpu'].includes(options?.recomputeBackend)?options.recomputeBackend:null;
 if(!parameterCommitting)parameterSession?.reset('calculate',{restoreResult:false});
 clearTimeout(autoRunTimer);autoRunTimer=null;if(workingDepthTransition||busy||!fileInput||activeAnalysis==='file.similarity')return;if(activeAnalysis==='inspection.magnifier'&&!hasLoupeEffects(loupeEffectsContext())){pointerLoupe?.set(effectiveLoupe());individualUI?.setOriginal(true);draw();return;}if(localMagnifier()&&!nativeMagnifierCoreEnabled()&&!await sourceDomainRestricted()){refreshLocalMagnifier();return;}
 if(nativeControlOperation()&&!await refreshNativeControlConstraints({retry:true}))return;
 const form=$('tool-form');if(!form.reportValidity())return;
 if(individualUI.operation()==='jpeg.multiple'){
  const file=fileInput,owner=sourceRegionTaskIdentity();
  let jpeg;try{jpeg=await checkOriginalJpeg(file);}catch(error){if(sourceRegionTaskIsCurrent(owner))status(t('error')+' · '+errorText(error,lang));return;}
  if(file!==fileInput||!sourceRegionTaskIsCurrent(owner)||busy||individualUI.operation()!=='jpeg.multiple')return;
  if(!jpeg)return status(jpegDctFormatNotice({code:'UNSUPPORTED_FORMAT',message:'JPEG signature required.'},{operation:'jpeg.multiple',language:lang}));
 }
 if(activeAnalysis==='inspection.magnifier'&&nativeMagnifierSdrExtras()){
  const owner=sourceRegionTaskIdentity(),effects=loupeEffectsContext(),scope=regionController?.scope,inherited=sourceRegionsSnapshot(),local=sourceRegionsLocalOverride,parameters=individualUI.params(regions.filter(r=>r.kind!=='exclusion'));let restricted;
  try{restricted=magnifierBoundsRestricted(parameters)||await sourceDomainRestricted();}catch(error){if(sourceRegionTaskIsCurrent(owner))publishCalculationError(error,{operation:activeAnalysis,phase:'preparation',parameters:{...parameters,effects},view:individualUI.view(),backend:individualUI.backend(),preserveResult:true});return;}
  if(!sourceRegionTaskIsCurrent(owner)||scope!==regionController?.scope||inherited!==sourceRegionsSnapshot()||local!==sourceRegionsLocalOverride||JSON.stringify(effects)!==JSON.stringify(loupeEffectsContext()))return;
  if(restricted){publishCalculationError(new EngineError('SOURCE_SCOPE_UNSUPPORTED',autoText('Les réglages globaux et le balayage de la loupe ne sont pas disponibles dans les zones sélectionnées.','Global adjustments and magnifier sweep are unavailable within selected regions.')),{operation:activeAnalysis,phase:'preparation',parameters:{...parameters,effects},view:individualUI.view(),backend:individualUI.backend(),preserveResult:true});return;}
 }
 const previousCore=(stagedCoreOperation({operation:activeAnalysis,params:individualUI?.serialize()?.[activeAnalysis]})||finalDepthResultEnabled()||activeAnalysis==='various.ocr'&&individualUI.params().algorithm==='tesseract')?{client:individualClient,output:individualClient?.result,metadata:resultMeta,recomputeTicket:parameterWorkerBase,file:fileInput,hash,revision,operation:activeAnalysis}:null;
 const restorePreviousCore=async()=>{if(options.restoreDepthOnly)return false;const previousDepth=previousCore?.output?.provenance?.precision?.effectiveWorkingDepth??previousCore?.output?.metrics?.nativeInputDepth??previousCore?.output?.metrics?.inputDepth;const current=()=>!!previousCore?.output&&(!finalDepthResultEnabled()||previousDepth===currentOperationWorkingDepth())&&individualClient===previousCore.client&&individualClient.result===previousCore.output&&fileInput===previousCore.file&&hash===previousCore.hash&&revision===previousCore.revision&&activeAnalysis===previousCore.operation&&!destroyed&&(!recomputeBackend||previousCore.recomputeTicket?.output===previousCore.output&&previousCore.recomputeTicket.recomputeCurrent?.()===true);if(!current())return false;resultMeta=previousCore.metadata??{id:previousCore.output.id,operation:previousCore.output.operation,status:previousCore.output.status,provenance:previousCore.output.provenance,metrics:previousCore.output.metrics};await individualUI.render(previousCore.output);if(!current())return false;if(recomputeBackend){parameterWorkerBase=previousCore.recomputeTicket;parameterWorkerPreparation=null;}resultMeta={...resultMeta,ui:{...resultMeta.ui,pendingScientificScope:regionController?.scope?.fingerprint}};$('provenance').textContent=JSON.stringify(resultMeta,null,2);return true;};
 const zeroTicket=activeAnalysis==='jpeg.zero'?(zeroViewCurrent()?zeroViewPresentation:beginZeroViewPresentation(individualUI.params().view)):null;individualCancelled=false;lastIndividualProgress=null;busy=true;controls();const rev=revision,sourceRegionOwner=sourceRegionTaskIdentity(),computation={revision:rev};individualComputing=computation;let submitted;const meter=startProgress(rev,individualUI.operation(),!individualClient?.source,activeAnalysis,1,individualUI.backend());
 computation.meter=meter;status(t('running'));individualUI.invalidateResult({preserve:true});retireResult();resultMeta=null;$('provenance').textContent='';$('export-png').disabled=true;$('export-report').disabled=true;
 try{await prepareResultSpace();if(rev!==revision||individualCancelled)return;
 await drainRetiredPanelClients('individual');await drainRetiredPanelClients('automatic');await compositeCleanup;if(rev!==revision)return;
 let output;
 if(activeAnalysis==='inspection.magnifier'&&!nativeMagnifierCoreEnabled()&&!magnifierBoundsRestricted(individualUI.params(regions))&&!await sourceDomainRestricted()){
  meter.compute();const effects=loupeEffectsContext(),parameters=individualUI.params(),prepared=await pointerLoupe.prepareImage(comparisonSurface(),effects,scheduleDraw);
  if(individualComputing===computation)individualComputing=null;
  if(rev!==revision||individualCancelled){prepared.close();throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});}
  result=prepared;output={operation:activeAnalysis,status:'ok',provenance:{params:parameters,effects,sourceSha256:hash},metrics:prepared.metrics};
  resultMeta={...output,ui:{presentation:'shared prepared loupe image'}};individualUI.renderPrepared(output);$('layer').value='result';$('export-png').disabled=false;
 }else{
 const client=await ensureIndividualClient();if(!client.source){const descriptor=await client.load({id:imageId,blob:fileInput});if(rev!==revision)return;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});}
 individualUI.setFile(fileInput);
 await syncInheritedSourceRegions();if(regionController?.active()&&!options.restoreDepthOnly)await regionController.prepareForCalculation();if(individualCancelled)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});
 const coreScopeOwner=(stagedCoreOperation({operation:activeAnalysis,params:individualUI?.serialize()?.[activeAnalysis]})||finalDepthResultEnabled()||activeAnalysis==='various.ocr'&&individualUI.params().algorithm==='tesseract')?{client,nativeSource:client.source,panelSource:source,scope:regionController?.scope,fingerprint:regionController?.scope?.fingerprint,inherited:sourceRegionsSnapshot(),localOverride:sourceRegionsLocalOverride}:null,coreScopeCurrent=()=>!!coreScopeOwner&&sourceRegionTaskIsCurrent(sourceRegionOwner)&&!individualCancelled&&client===individualClient&&client.source===coreScopeOwner.nativeSource&&source===coreScopeOwner.panelSource&&regionController?.scope===coreScopeOwner.scope&&regionController?.scope?.fingerprint===coreScopeOwner.fingerprint&&sourceRegionsSnapshot()===coreScopeOwner.inherited&&sourceRegionsLocalOverride===coreScopeOwner.localOverride,coreRecomputeScopeCurrent=()=>!!coreScopeOwner&&sourceRegionTaskIsCurrent(sourceRegionOwner)&&client===individualClient&&client.source===coreScopeOwner.nativeSource&&source===coreScopeOwner.panelSource&&regionController?.scope===coreScopeOwner.scope&&regionController?.scope?.fingerprint===coreScopeOwner.fingerprint&&sourceRegionsSnapshot()===coreScopeOwner.inherited&&sourceRegionsLocalOverride===coreScopeOwner.localOverride;
 const plotConstraintOwner=activeAnalysis==='colors.plots'?plotSourceConstraintsKey():null;const analysisRegions=regions.filter(r=>r.kind!=='exclusion');submitted={id:'tool-'+crypto.randomUUID(),imageId,operation:individualUI.operation(),params:individualUI.params(analysisRegions,{scientificScope:regionController?.scope}),backend:individualUI.backend(),view:individualUI.view(),regions:individualUI.taskRegions(analysisRegions,{scientificScope:regionController?.scope})};submitted=regionController?.active()?regionController.task(submitted):submitted;submitted=await bindSourceRegionTask(submitted);if(!sourceRegionTaskIsCurrent(sourceRegionOwner))return;bindSherloqTask(submitted,sourceRegionOwner);if(nativeControlOperation()){const key=nativeControlConstraintsKey(),contexts=await nativeParameterContexts({width:source.width,height:source.height,sourceSha256:hash,sourceRegionDomain:submitted.sourceRegionDomain});if(!sourceRegionTaskIsCurrent(sourceRegionOwner)||key!==nativeControlConstraintsKey())return;adoptNativeControlConstraints(contexts,key,submitted.sourceRegionDomain?sourceRegionDomainShape(submitted.sourceRegionDomain):'identity');if(!form.reportValidity())return;submitted.params=individualUI.params(analysisRegions,{scientificScope:regionController?.scope});}if(activeAnalysis==='colors.plots'){if(plotConstraintOwner!==plotSourceConstraintsKey())throw Object.assign(Error('Original regions changed before the plot input was ready.'),{code:'CANCELLED'});adoptPlotSourceConstraints(submitted.sourceRegionDomain,plotConstraintOwner);submitted.params=individualUI.params(analysisRegions,{scientificScope:regionController?.scope});}if(recomputeBackend){if(submitted.operation!=='noise.separation'||submitted.params?.mode!==4||submitted.backend!==recomputeBackend)throw Object.assign(Error('The explicit recomputation selection changed.'),{code:'CANCELLED'});submitted={...submitted,recompute:{kind:'human-backend',backend:recomputeBackend}};}const guardedCore=stagedCoreOperation(submitted)||finalDepthResultEnabled()||submitted.operation==='various.ocr'&&submitted.params?.algorithm==='tesseract',context=guardedCore?{...(recomputeBackend?{humanRecompute:true}:{}),...(finalDepthResultEnabled()?{finalDepthReuse:true,restoreDepthResult:submitted.operation==='colors.pca'||options.restoreDepthResult===true,restoreDepthOnly:options.restoreDepthOnly===true,...(submitted.operation==='noise.planes'?{depthBitIntent:depthBitIntent.requested(nativeSourceSurface)}:{})}:{}),isCurrent:coreScopeCurrent,onCoreResult:async(next,{task:completed,isCurrent})=>{
 if(!isCurrent()||!sourceRegionTaskIsCurrent(sourceRegionOwner)||!await acknowledgeSourceRegionTask(completed,sourceRegionOwner)||!isCurrent()||!sourceRegionTaskIsCurrent(sourceRegionOwner)){await restorePreviousCore();return false;}
 try{
  adoptSourceRegionPresentation(next,completed,sourceRegionOwner);rememberNativeMagnifierPublication(next);resultMeta={id:next.id,operation:next.operation,status:next.status,provenance:next.provenance,metrics:next.metrics};rememberProcessing(resultMeta,completed);meter.render();if(zeroViewCurrent(zeroTicket)){zeroTicket.outputId=next.id;zeroTicket.wholeFallback=wholeSourceFallbackTasks.has(completed);meter.render();status(zeroViewRendering());}await individualUI.render(next);
  if(!isCurrent()||!sourceRegionTaskIsCurrent(sourceRegionOwner)||!await acknowledgeSourceRegionTask(completed,sourceRegionOwner)||!isCurrent()){await restorePreviousCore();return false;}
  if(regionController?.active())regionController.accept(next);if((completed.sourceRegionDomain||supportsParameterPreviewPreparation(completed.operation))&&result){const surface=result,ticket={client,task:completed,output:next,surface,source:client.source,panelSource:source,file:fileInput};ticket.recomputeCurrent=()=>coreRecomputeScopeCurrent()&&client.result===next;ticket.isCurrent=()=>!destroyed&&!panelDisposal&&client===individualClient&&client.source===ticket.source&&source===ticket.panelSource&&fileInput===ticket.file&&rev===revision&&!busy&&!individualCancelled&&activeAnalysis===completed.operation&&sourceRegionTaskIsCurrent(sourceRegionOwner)&&result===surface&&presentedSurface===surface;parameterWorkerBase=parameterWorkerPreparation=ticket;scheduleDraw();}$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;meter.render();if(zeroTicket){if(zeroViewCurrent(zeroTicket))status(zeroViewRendering());}else status(t('done'));return true;
 }catch(error){try{await restorePreviousCore();}catch(cleanup){try{if(Object.isExtensible(error))error.cleanupErrors=[...(error.cleanupErrors??[]),cleanup];}catch{}}throw error;}
}}:undefined;meter.compute();const execution=await runScopedIndividualTask(client,submitted,sourceRegionOwner,context);meter.render();if(guardedCore){if(execution.output&&execution.output.metrics?.finalDepthRestoration?.cacheHit!==true)warmAdoptedParameterWorker(client,execution.task,execution.output,{owner:sourceRegionOwner,revision:rev});if(!execution.output){if(options.restoreDepthOnly){status(t('ready'));return{depthRestorationMiss:true};}await restorePreviousCore();status(autoText('Zones modifiées. Cliquez sur Calculer pour les appliquer.','Regions edited. Click Calculate to apply them.'));}else if(resultMeta?.id===execution.output.id){$('provenance').textContent=JSON.stringify(resultMeta,null,2);awaitResultFrame(meter);}return;}submitted=execution.task;output=execution.output;if(!sourceRegionTaskIsCurrent(sourceRegionOwner)||zeroTicket&&!zeroViewCurrent(zeroTicket))return;await acknowledgeSourceRegionTask(submitted,sourceRegionOwner);if(!sourceRegionTaskIsCurrent(sourceRegionOwner)||zeroTicket&&!zeroViewCurrent(zeroTicket))return;adoptSourceRegionPresentation(output,submitted,sourceRegionOwner);if(individualComputing===computation)individualComputing=null;
 const subimageSelection=activeAnalysis==='ai.clones.d2prl'&&submitted.params.selectionPresent?individualSubimageProvenance(regions,{width:source?.width,height:source?.height,sourceSha256:hash}):null;
 resultMeta={id:output.id,operation:output.operation,status:output.status,provenance:output.provenance,metrics:output.metrics,...(output.notice?{notice:output.notice}:{}),...(isExtensionTool(output.operation)?{data:output.data}:{}),...(subimageSelection?{ui:{subimageSelection,requestedRegions:structuredClone(submitted.regions),selectionPresent:submitted.params.selectionPresent}}:{})};rememberProcessing(resultMeta,submitted);$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;
 if(zeroViewCurrent(zeroTicket)){zeroTicket.outputId=output.id;zeroTicket.wholeFallback=wholeSourceFallbackTasks.has(submitted);meter.render();status(zeroViewRendering());}warmAdoptedParameterWorker(client,submitted,output,{owner:sourceRegionOwner,revision:rev});await individualUI.render(output);if(regionController?.active())regionController.accept(output);
 if(supportsParameterPreviewPreparation(submitted.operation)&&result){const surface=result,ticket={client,task:submitted,output,surface,source:client.source,panelSource:source,file:fileInput};ticket.isCurrent=()=>!destroyed&&!panelDisposal&&client===individualClient&&client.source===ticket.source&&source===ticket.panelSource&&fileInput===ticket.file&&rev===revision&&!busy&&!individualCancelled&&activeAnalysis===submitted.operation&&sourceRegionTaskIsCurrent(sourceRegionOwner)&&result===surface&&presentedSurface===surface;parameterWorkerBase=parameterWorkerPreparation=ticket;scheduleDraw();}
 }
 $('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;
 if(rev!==revision||resultMeta?.phase==='display'&&resultMeta.status==='error')return;if(individualCancelled)throw Object.assign(Error('Cancelled'),{code:'CANCELLED'});individualUI.setOriginal(comparingOriginal||drawing||localMagnifier()||$('app').classList.contains('original-mode'));awaitResultFrame(meter);if(zeroViewCurrent(zeroTicket))status(zeroViewRendering());if(localMagnifier())refreshLocalMagnifier();else if(!zeroViewCurrent(zeroTicket))status((output.status==='insufficient-support'||output.status==='partial')?nativeSupportNotice(output,lang)??t('done'):output.status==='no-regions'?autoText('Aucune région correspondante.','No matching regions.'):t('done'));
 if(wholeSourceFallbackTasks.has(submitted)&&!zeroViewCurrent(zeroTicket))status(t('done')+' · '+autoText('Analyse effectuée sur l’image originale entière ; vos zones sont conservées.','Analysis used the complete original image; your regions are kept.'));
 }catch(error){if(rev===revision){let restoredCore=false;try{restoredCore=await restorePreviousCore();}catch(cleanup){try{if(Object.isExtensible(error))error.cleanupErrors=[...(error.cleanupErrors??[]),cleanup];}catch{}}if(!restoredCore){if(options.restoreDepthOnly){individualUI?.invalidateResult({preserve:true});retireResult();$('export-png').disabled=true;}else discardIndividualPresentation();}let diagnostic;if(error.code!=='CANCELLED'){const parameters=submitted?.params??individualUI.serialize()[activeAnalysis];diagnostic=errorJournal.record(error,{operation:submitted?.operation??individualUI.operation(),algorithm:parameters?.algorithm??parameters?.profile,parameters,view:individualUI.view(),backend:individualUI.backend(),width:source?.width,height:source?.height,progress:lastIndividualProgress});translateTaskActions();}const failedAttempt={operation:individualUI.operation(),status:error.code==='CANCELLED'?'cancelled':'error',originalSha256:hash,error:diagnostic?.error??errorEvidence(error),...(diagnostic?{context:diagnostic.context}:{})};resultMeta=restoredCore?{...resultMeta,ui:{...resultMeta.ui,failedAttempt}}:failedAttempt;$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;status(error.code==='CANCELLED'?t('cancelled'):t('error')+' · '+(jpegDctFormatNotice(error,{operation:submitted?.operation??individualUI.operation(),language:lang})??errorText(error,lang)));}}
 finally{meter.leave();if(individualComputing===computation)individualComputing=null;if(rev===revision){busy=false;controls();draw();if(pendingMagnifier)queueAnalysis();}}
}

 function translateTaskActions(){
  const calculate=$('task-run'),zones=$('task-zones'),detect=$('task-auto-zones'),subimages=$('task-detect-subimages'),errors=$('task-errors');
  if(errors){errors.hidden=!errorJournal.length;errors.textContent=autoText('Diagnostic','Diagnostics')+' ('+errorJournal.length+')';errors.title=autoText('Lire ou exporter les dernières erreurs de cet outil.','Read or export recent errors from this tool.');}
  if(calculate){calculate.textContent=individualMode()?autoText('Calculer','Calculate'):t('run');calculate.title=comparisonRunNotice()||autoText('Lancer ou recalculer avec les réglages et les zones actuels.','Run or recalculate with the current settings and regions.');}
  if(zones){zones.textContent=regionController?.active()?autoText('Modifier les zones','Edit regions'):drawing?autoText('Terminer le tracé','Finish drawing'):t('draw');zones.title=autoText('Cliquez puis glissez sur l’image pour ajouter une zone. Échap termine le tracé ; Calculer lance ensuite l’analyse.','Click and drag on the image to add a region. Escape ends drawing; Calculate then starts analysis.');}
  if(detect){detect.hidden=!regionController?.active();detect.textContent=autoText('Détecter automatiquement','Detect automatically');detect.title=autoText('Prépare les zones avec le classificateur de panneaux et le choix OCR actuel, comme dans Modifier les zones. Ajustez-les puis cliquez sur Calculer.','Prepares regions with the panel classifier and the current OCR choice, as in Edit regions. Adjust them then click Calculate.');}
  if(subimages){subimages.hidden=false;subimages.textContent=autoText('Détecter les sous-images','Detect subimages');subimages.title=autoText('Repère géométriquement les panneaux dans les pixels admis, sans classification ni OCR, comme dans Modifier les zones. Ajustez-les puis cliquez sur Calculer.','Detects geometric panels within the admitted pixels, without classification or OCR, as in Edit regions. Adjust them then click Calculate.');}
 }
 async function detectRegions(kind='subimages'){
  if(busy||!fileInput)return;clearTimeout(autoRunTimer);autoRunTimer=null;setDrawing(false);
  const rev=revision;busy=true;controls();status(kind==='automatic'?autoText('Détection automatique…','Detecting automatically…'):autoText('Détection des sous-images…','Detecting subimages…'));
  try{
   const client=await ensureIndividualClient();if(!client.source){const descriptor=await client.load({id:imageId,blob:fileInput});if(rev!==revision)return;loaded=true;adoptSourcePrecision(descriptor);source?.close?.();sourceEncodingFormat=descriptor.sourceFormat??descriptor.provenance?.sourceFormat??descriptor.provenance?.format??null;source=remoteSurface({...descriptor.surface,chroma:descriptor.provenance?.chroma,sourceFormat:sourceEncodingFormat,colorMetadata:descriptor.provenance});}
   if(regionController?.active()){const scope=await (kind==='automatic'?regionController.detectAutomatically():regionController.detectSubimages());if(rev!==revision||destroyed)return;regions=regionController.rectangles();renderRegions();status(scope.status==='ready'?autoText('Zones et exclusions préparées. Ajustez-les, puis cliquez sur Calculer.','Regions and exclusions prepared. Edit them, then Calculate.'):autoText('Préparation à vérifier. Ouvrez Modifier les zones avant de calculer.','Preparation requires review. Open Edit regions before calculating.'));return;}
   if(kind==='automatic')throw Object.assign(Error('Automatic region detection requires the editable region owner.'),{code:'SOURCE_SCOPE_UNSUPPORTED'});
   const neural=activeAnalysis==='ai.clones.d2prl';
   const found=await detectIndividualSubimages(client,{width:source.width,height:source.height,sourceSha256:hash,neural});if(rev!==revision||destroyed)return;
   if(found.length){regions=found;if(neural){const scope=$('tool-neural-scope');scope.value='regions';scope.onchange();}renderRegions();setDrawing(true);status(neural?autoText('Sous-images détectées. Chaque panneau sera analysé séparément. Ajustez les zones puis cliquez sur Calculer.','Subimages detected. Each panel will be analyzed independently. Adjust the regions then click Calculate.'):autoText('Sous-images détectées. Ajustez les zones si nécessaire, puis cliquez sur Calculer.','Subimages detected. Adjust the regions if needed, then click Calculate.'));}
   else status(autoText('Aucune sous-image détectée ; vos zones précédentes sont conservées.','No subimages detected; your previous regions are preserved.'));
  }catch(error){if(rev===revision&&!destroyed){resultMeta={...resultMeta,regionDetectionError:errorEvidence(error)};$('provenance').textContent=JSON.stringify(resultMeta,null,2);$('export-report').disabled=false;status(t('error')+' · '+errorText(error,lang));}}
  finally{if(rev===revision&&!destroyed){busy=false;controls();draw();}}
 }

 if(host.managed){
  activeAnalysis=host.sourceOnly?'file.digest':currentToolId(host.toolId);
  $('app').classList.add('embedded-panel');
  $('app').classList.toggle('original-mode',!!host.sourceOnly);
  $('compute-profile').value=host.computeProfile||'maximum';
  lang=host.language||'fr';theme=host.theme||theme;
  document.querySelectorAll('details').forEach(e=>e.open=false);
  syncAnalysisControls();translate();controls();
  const place=document.createElement('div');place.className='panel-actions';
  const calculate=document.createElement('button');calculate.id='task-run';calculate.className='primary';calculate.onclick=run;place.append(calculate);
  const errors=document.createElement('button');errors.id='task-errors';errors.hidden=true;errors.onclick=()=>showErrorJournal(document,errorJournal,{language:lang,download});place.append(errors);
  const zones=document.createElement('button');zones.id='task-zones';zones.setAttribute('aria-pressed','false');zones.onclick=()=>{if(regionController?.active()){void regionController.edit({tool:'select'}).catch(error=>status(t('error')+' · '+error.message));return;}$('draw').onclick();if(drawing&&automaticMode())$('automatic-scope').value='selected';if(drawing&&activeAnalysis==='ai.clones.d2prl'){const scope=$('tool-neural-scope');scope.value=neuralDrawingScope(individualUI.extras.neuralMethod,scope.value);scope.onchange();}};
  if(regionController?.active())place.append(zones);
  if(['tampering.copyMove.sparse','ai.clones.d2prl','analysis.complete','analysis.clones'].includes(activeAnalysis)){const detect=document.createElement('button'),subimages=document.createElement('button');detect.id='task-auto-zones';detect.onclick=()=>detectRegions('automatic');subimages.id='task-detect-subimages';subimages.onclick=()=>detectRegions('subimages');place.append(detect,subimages);}
  $('zone-mode').closest('label').hidden=true;document.querySelectorAll('[data-i18n=zoneLimit]').forEach(e=>e.hidden=true);
  const target=automaticMode()?$('automatic-controls'):individualMode()?$('tool-controls'):compositeMode()?$('composite-controls').querySelector('.parameter-bar'):$('analysis-controls');
  if(!host.sourceOnly){target.prepend(place);mountWorkingDepthControl(place);if(regionController?.active()){regionParent.classList.add('individual-region-inline');place.append(regionParent);}}
  // These are presentation controls of the current task, not a footer toolbar.
  if(!host.sourceOnly)$('energy-controls').append($('energy-presentation'));
  if(host.sourceOnly)$('tool-controls').hidden=true;
  translate();controls();
 }
 if(!host.managed)mountWorkingDepthControl(document.querySelector('.view-menu > div')??$('analysis-controls'));
 function adoptInput(input){if(!input)return;firstToolFrameReported=false;const sourceChanged=input.hash!==hash||input.imageId!==imageId||input.file!==fileInput;if(sourceChanged&&elaBudgetOwner)stop();if(sourceChanged){if(clearZeroViewPresentation()){retireResult(false);status(t('ready'));}sourceRegionsLocalOverride=false;inheritedScopeFingerprint=null;}if(pendingSourceRegionsLocalOverride!==null)sourceRegionsLocalOverride=pendingSourceRegionsLocalOverride;pendingSourceRegionsLocalOverride=null;captureInheritedSourceRegions(input,{sourceChanged});adoptSourcePrecision(input,{reset:sourceChanged});sourceRegionsStale=false;source?.close?.();fileInput=input.file;imageId=input.imageId;hash=input.hash;sourceEncodingFormat=input.sourceFormat??input.source?.sourceFormat??null;energyHistogramUI?.update(null);elaAutomatic=null;syncElaAutomatic();source=input.source.fork?.(scheduleDraw)??{...input.source,close(){}};if(sourceChanged||!presentedSurface)beginSourceFrame();loaded=false;syncRecompressionControls();individualUI.setFile(fileInput);regionController?.sourceChanged();if(pendingScientificRegions){const controller=regionController,sourceOwner=source;void controller?.restore(pendingScientificRegions).then(()=>{if(destroyed||regionController!==controller||source!==sourceOwner)return;regions=controller.rectangles();renderRegions();draw();controls();}).catch(e=>status(t('error')+' · '+e.message));pendingScientificRegions=null;}$('empty').hidden=true;$('file-info').textContent=input.description;fit();controls();queueAnalysis(host.managed&&sourceChanged?{initialInput:true,delayMs:0}:undefined);
 if(host.managed&&sourceChanged)settleOpeningChoice();}
 return {
  prepareOpeningTool(){if(host.sourceOnly||!individualMode())return Promise.resolve({prepared:false,reason:'no-unfunded-worker'});const started=performance.now();return ensureIndividualClient().then(()=>{openingPhase('selected-tool-client-ready',{milliseconds:performance.now()-started,sourceNotLoaded:true,sharedScope:true});return{prepared:true,sharedScope:true};});},
  showOpeningPresentation,clearOpeningPresentation,beginOpeningRegion,finishOpeningDraft,refreshOpeningDraft(){draw();},get openingRegionTool(){return drawing?openingInteraction?.tool??null:null;},get openingInteractionActive(){return !!openingInteraction?.regionDraft&&(pointers.size>0||!!draft);},
  async load(file,openingMeter){await openFile(file,{throwOnFailure:true,openingMeter});if(!fileInput)throw new Error($('status').textContent);},
  adopt:adoptInput,
  ...(host.tutorial?{tutorial:{
   reset(){
    invalidate({preserve:false});setElaMode('classic');params=validParams(defaults);
    $('preset').value='manual';syncParams();controls();
   },
   set(key,value){
    const setting=key==='equalization'?{...equalizationState(),method:value}:value;
    params=validParams({...params,[key]:setting});syncParams();controls();
   },
   result:({painted=false}={})=>!!result&&!result.previewOnly&&!elaProvisional()&&resultMeta?.operation==='ela.classic'&&(!painted||presentedSurface===result),
   cameraRead(bounds,scale){
    const surface=processedSurface();
    if(!surface?.readSampledDisplayPixels)return null;
    const declared=surface.display?.maximumDisplayPixels;
    const limit=Math.min(8*1024**2,Math.floor(tileCache.limit/16),Number.isSafeInteger(declared)&&declared>0?declared:Infinity);
    const tile=displayViewport(surface.width,surface.height,bounds,scale,limit);
    return tile?{surface,tile}:null;
   },
   layer(value){$('layer').value=value==='result'&&result?'result':'source';draw();},
   geometry(){const frame=tutorialPaint;return frame&&frame.source===source&&frame.x===offset.x&&frame.y===offset.y&&frame.scale===zoom&&frame.viewportWidth===view.clientWidth&&frame.viewportHeight===view.clientHeight&&frame.comparingOriginal===comparingOriginal?frame:null;},
   focus([x0,y0,x1,y1],{preview=false}={}){
    if(!source||!view.clientWidth||!view.clientHeight)return;
    const viewportWidth=view.clientWidth,viewportHeight=view.clientHeight;
    const scale=.94*Math.min(viewportWidth/(x1-x0),viewportHeight/(y1-y0));
    const x=(viewportWidth-(x0+x1)*scale)/2,y=(viewportHeight-(y0+y1)*scale)/2;
    if(!preview){fittedCamera=null;zoom=scale;offset={x,y};draw();}
    return{x,y,scale,viewportWidth,viewportHeight};
   },
  }}:{}),
  input(){return {file:fileInput,imageId,hash,source,sourceFormat:sourceEncodingFormat,nativeSurface:nativeSourceSurface,workingDepth:currentWorkingDepth(),workingDepthExplicit,precisionCapabilities:sourcePrecisionCapabilities,description:$('file-info').textContent,...(sourceRegionsSnapshot()?{sourceRegions:structuredClone(sourceRegionsSnapshot())}:{})};},
  analysisSourceDomain,markSourceRegionsStale,
  refreshInterfaceText(){individualUI?.refreshInterfaceText?.();localChannelHistogram?.refreshInterfaceText?.();},get calculating(){return busy;},residency:panelResidency.state,coolResults:panelResidency.cool,trimDisplay:panelResidency.trimDisplay,trimGraphs:panelResidency.trimGraphs,visibilityChanged:sourceFrameVisibilityChanged,attentionChanged(){visiblePreviewPreparation?.update();},
  get previewPreparationBusy(){return previewPreparationBusy();},get previewPreparationRetiring(){return visiblePreviewPreparation?.retiring===true;},refreshOriginalRegions(){draw();},regionDetectionClient:ensureIndividualClient,
  get busy(){return busy||energyViewBusy||!!exportController||zeroViewTaskBusy();},
  snapshot(){return {workingDepth:currentWorkingDepth(),nativeDepth:nativeSourceSurface?16:8,precisionCapabilities:sourcePrecisionCapabilities,sherloqScheduling:{...sherloqSchedule,active:!!sherloqCurrent,pending:!!sherloqPending,generation:sherloqGeneration},busy:busy||energyViewBusy||elaPreviewBusy||!!exportController||zeroViewTaskBusy(),status:$('status').textContent,progress:$('progress').hasAttribute('value')?Number($('progress').value):null,hasResult:!!result&&!result.previewOnly&&!elaProvisional()&&!parameterProvisional()||localMagnifier()&&!!source||activeAnalysis==='inspection.histogram'&&localChannelHistogram?.canExport===true,hasRetainedHistogram:activeAnalysis==='inspection.histogram'&&localChannelHistogram?.canExportRetained===true,hasReport:!!resultMeta&&!elaProvisional()&&!parameterProvisional(),zoom:displayedZoom(),loupe:pointerLoupe?.enabled,sourceRegionsStale,sourceRegionsLocalOverride,openingPresentation:!!openingDisplay,previewPending:!!zeroViewPresentation||!!previousPresentation&&!result||
    !!(panelResidency?.waitingForFrame(result,presentedSurface)&&!destroyed&&!mainGraphics.lost&&
     (!host.visible||host.visible())&&$('layer').value==='result'&&selectedSurface()===result),fileInfo:$('file-info').textContent};},
  setExperimentalTools(value){
   const previous=experimentalRecompressionEnabled();
   experimentalToolsEnabled=value===true;
   // Revealing the menu alone must not tear down the Original loan, worker,
   // pending first run or completed Classic result. A stored experimental
   // codec or radicalisation actually changes the effective presentation.
   const menuOnly=activeAnalysis==='ela.classic'&&!energyMode&&!synthesisState.enabled&&!radicalOn&&!params.recompression;
   syncRadicalisation();
   syncRecompressionControls(workingDepthTransition||busy||energyViewBusy||!!exportController||!!zeroViewPresentation);
   elaEqualizationMenu?.sync();individualUI?.refreshExperimentalTools?.();
   if(previous!==experimentalRecompressionEnabled()&&fileInput&&!host.sourceOnly&&!menuOnly){
    elaAutomatic=null;stop();invalidate();queueAnalysis();
   }
  },
  setHighlight(value){$('highlight-new-features').checked=!!value;applyHighlights();},setLanguage(value){lang=value;translate();individualUI?.redraw?.();localChannelHistogram?.refresh();},setTheme(value){theme=value;updateChrome();individualUI?.redraw?.();localChannelHistogram?.refresh();},
  toggleLoupeSweep:group=>pointerLoupe?.toggleSweep(group),stopLoupeSweep:()=>pointerLoupe?.stopSweep(),loupeSweepState:()=>pointerLoupe?.sweeping,loupeEffectsContext,setLoupeEffectsContext,loupeEffectSizeOwner(group){return individualUI?.active==='inspection.magnifier'?(group==='enhance'?individualUI.sherloqSizeOwner:individualUI):null;},loupeEnhancement(){return loupeEffectsContext()?.enhance??null;},setLoupeEnhancement(value){const current=loupeEffectsContext();if(current)setLoupeEffectsContext({...current,enhance:value});},setCompareOriginal,pinLoupe:value=>pointerLoupe?.pin(value),loupeAnchor:()=>pointerLoupe?.anchor(),loupeDiagnostics:()=>pointerLoupe?.diagnostics(),loupePresentationIdentity:()=>pointerLoupe?.presentationIdentity?.(),loupeKeydown:e=>pointerLoupe?.keydown(e),exportSize(){if(activeAnalysis==='inspection.histogram'){const presentation=localChannelHistogram?.exportPresentation?.();return presentation?histogramImageExportSize(presentation.canvas):null;}const s=host.sourceOnly?source:selectedSurface();return s?{width:s.width,height:s.height}:null;},setLoupe,loupeMinimum(){const frame=$('layer').value==='result'&&result?result:navigationSource();return frame&&view.clientWidth&&view.clientHeight?loupeMinimumZoom(loupeSettings,Math.min(view.clientWidth/frame.width,view.clientHeight/frame.height)*.95,activeAnalysis==='inspection.magnifier'):2;},activate(){syncChannelHistogram(activeAnalysis==='inspection.histogram');if(host.managed&&!host.tutorial&&!drawing)$('layer').value=host.sourceOnly||localMagnifier()?'source':processedSurface()?'result':'source';draw();individualUI?.redraw?.();},setNavigation(value){$('navigation-mode').value=value;},setComputeProfile(value){if(!individualClient&&!automaticClient&&!compositeClient&&!worker&&!busy)$('compute-profile').value=value;},restoreSession:restore,fit,zoomBy(factor){zoomAt({x:view.clientWidth/2,y:view.clientHeight/2},factor);},
  parkForArchive:parkPreviewForExport,
  tabExportGuard(){
   const epoch=revision,owner=resultMeta,frame=result;
   return ()=>!destroyed&&!panelDisposal&&epoch===revision&&owner===resultMeta&&frame===result;
  },
  exportImage,
  exportReport,saveSession(){return $('save-session').onclick();},
  settings:settingsBundle,
  applySettings(value,{adoptSource=true}={}){if(busy)throw new Error(t('running'));const validated=validateSettings(value);if(host.sourceOnly)return;applySettings(validated);if(host.managed){$('app').classList.remove('original-mode');syncAnalysisControls();if(adoptSource)adoptInput(host.sourceInput?.());}},
  dispose(){if(panelDisposal)return panelDisposal;return panelDisposal=(async()=>{exportController?.abort();await localChannelHistogram?.dispose();retireHistogramImage();await Promise.allSettled([...histogramImageRetiring]);histogramImageRenderer?.dispose();histogramImageRenderer=null;await closeHistogramDevelopment();await visiblePreviewPreparation?.dispose();await localDownloadShelf?.dispose();await exportOwners.dispose();await retireExportWorker();await drainRetiredPanelClients();if(!destroyed){
  if(await regionController?.dispose()===false)
   throw Object.assign(Error('Region editor retirement refused'),{code:'REGION_RETIREMENT_NACK'});
  regionController=null;await individualUI?.dispose?.();sourceMeter?.stop();sourceMeter=null;progressDisplay.stop();destroyed=true;synthesisControls?.dispose();mainGraphics.dispose();ocrTextLayer?.dispose();ocrTextLayer=null;hoverSliders?.dispose();selectMenus?.dispose();parameterSession?.dispose();automaticGesture?.dispose();automaticD2Gesture?.dispose();automaticD2Preview?.dispose();automaticElaContextControl?.dispose();pointerLoupe?.dispose();clearOpeningPresentation();energyUI?.dispose?.();energyHistogramUI?.dispose();for(const gesture of classicGestures)gesture.dispose();comparisonSource?.close?.();comparisonSource=comparisonBase=null;stop();}await retireExportWorker();retireResult(false);source?.close?.();source=result=fileInput=null;tileCache.release('');panelResize.disconnect();layouts?.dispose?.();$('app').removeEventListener('pointerdown',preparationInputStart,{capture:true});$('app').removeEventListener('keydown',preparationInputStart,{capture:true});window.removeEventListener('pointerup',preparationInputEnd);window.removeEventListener('pointercancel',preparationInputEnd);window.removeEventListener('keyup',preparationInputEnd);window.removeEventListener('blur',preparationInputEnd);document.removeEventListener('visibilitychange',sourceFrameVisibilityChanged);window.removeEventListener('pagehide',onPageHide);window.removeEventListener('local-feature-change',onFeatureChange);document.fonts?.removeEventListener('loadingdone',onFonts);await Promise.allSettled([individualCleanup,automaticCleanup,individualOpening,automaticOpening,compositeCleanup]);
  // A rejected retirement remains observable. The next explicit disposal
  // drains that owner at entry; never silently retry within this attempt.
  for(const entry of retiredPanelClients.values()){
   if(entry.task)await entry.task;
   else throw entry.failure??Object.assign(Error('Missing retirement acknowledgement'),{code:'CLIENT_RETIREMENT_NACK'});
  }})().catch(error=>{panelDisposal=null;throw error;});},
 };
}
