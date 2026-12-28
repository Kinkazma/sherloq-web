import {resolveComputeProfile as resolveSharedProfile} from './unified-engine/src/profiles.js';
import {native16TransformPreviewLayout} from './unified-engine/src/native16-transform-preview-layout.js';
import {assertNativeRegionPreviewSampling} from './unified-engine/src/source-region-preview-grid.js';
import {CAPTURED_OWNERSHIP_CONTROL} from './unified-engine/src/captured-ownership-control.js';
import {createFinalDepthResultBank,snapshotFinalDepthTask,finalDepthSourceBinding} from './final-depth-result-bank.js?v=0.38.0';
import {withRetirementOwner} from './unified-engine/src/owner-retirement-error.js';
import {NATIVE_PREVIEW_FINANCE,NATIVE_PREVIEW_PRESENTATIONS} from './unified-engine/src/native-preview-peer-finance.js';
import {createNativePreviewFrameOwner} from './native-preview-frame-owner.js?v=0.38.0';
import {produceNativePreviewAnswer,nativePreviewAnswerOwned,retireNativePreviewAnswer} from './native-preview-answer.js?v=0.38.0';
import {native16ParameterProxyAdmitted} from './unified-engine/src/native16-parameter-contract.js';
import {native16CompositeEqualizationPlan} from './unified-engine/src/native16-equalization-contract.js';
import {aiDetectorConfiguration} from './ai-detectors-config.js?v=0.38.0';
import {SPLICEBUSTER_OPERATION,splicebusterViews,readSplicebusterScalar} from './splicebuster-ui.js?v=0.38.0';
import {createUsefulOperationEvidence as packageMetadataEvidence} from './unified-engine/src/useful-operation-evidence.js';
const nativeUsefulEvidence=((createUsefulOperationEvidence)=>{
const SHA=/^[a-f0-9]{64}$/;
const NATIVE_CPU=new Set(['subimages.detect','colors.plots','file.digest','file.hex','metadata.structure','metadata.location','metadata.thumbnail','metadata.exiftool','metadata.c2pa','inspection.magnifier','inspection.histogram','various.illuminant','tampering.contrast','jpeg.multiple','colors.pca','colors.space','detail.echo','colors.stats','noise.planes','noise.minmax','pixels.defects']);
const positive=v=>Number.isFinite(v)&&v>0;
function pixelUsefulCached(answer){
 const m=answer?.metrics??{},c=m.cache??{};
 return c.result===true||c.analysis===true||m.analysisCacheHit===true||m.analysisCached===true||m.filterCacheHit===true||m.statisticsCached===true||m.coefficientsCached===true||m.residualCached===true||m.displayCached===true||m.maskCached===true||m.baseCached===true||m.searchCached===true||m.flowCached===true||m.grayCached===true||m.qualityCurveCached===true||Object.values(c.stages??{}).some(v=>v===true);
}
// Every predicate refers to a committed result/counter from an actual provider,
// never a requested backend, elapsed time, or mere existence of navigator.gpu.
function pixelUsefulBackend(owner,answer){
 const m=answer?.metrics??{},op=owner.operation;
 if(NATIVE_CPU.has(op)&&!owner.parameters?.nativeEqualization)return{backend:'cpu',cpu:true,gpu:false};
 const acceptedGpuResult=op==='ela.bitrate'&&m.gpuArithmetic==='integer-byte-lookup'&&positive(m.gpuLookupCalls)&&positive(m.gpuUploadedBytes)||m.kernel==='frequency-gpu-mask+cpu-dft'&&m.gpu?.accountedGpuBufferBytes>0||m.numericBackend==='webgpu-native-gray-islow'&&positive(m.bands)&&positive(m.qualities)||['native-RGB-ghost-shared-FDCT-integer-reduction','native-ISLOW420-GPU-and-native-coefficient-entropy'].includes(m.kernel)&&positive(m.gpu?.blocks);
 const currentGpu=op==='inspection.adjust'&&(m.kernel==='native-adjustment-prefix-and-exact-display-LUT'&&positive(m.gpuBatches)||m.kernel==='native16-adjustment-pipeline'&&m.inputDepth===16&&owner.parameters?.nativeTask?.workingDepth===16&&positive(m.gpuJobs))||acceptedGpuResult||positive(m.gpuForwardCalls)||positive(m.fourierFftGpuCalls)||positive(m.fourierMagnitudeGpuCalls)||positive(m.fourierPresentationGpuCalls)||positive(m.gpuRenderCalls)||positive(m.gpuJobs)||positive(m.gpuCalls)||positive(m.gpuReconstructionCalls)||positive(m.gpuForwardLevels)||positive(m.gpuDctCalls)||positive(m.gpu?.calls)||positive(m.gpu?.callBlocks)||positive(m.energyScoreGpu?.bands)||positive(m.gpu?.gpuJobs)||positive(m.gpuScoreCalls)||Array.isArray(m.gpuStages)&&m.gpuStages.length>0||positive(m.gpuSearch?.calls)||positive(m.flowGpu?.calls)||positive(m.flowGpu?.gpuCalls)||positive(m.flowMetrics?.gpuCalls)||positive(m.hammingGpuCalls);
 if(currentGpu)return{backend:'hybrid',cpu:true,gpu:true};
 const tags=[m.backend,m.numericBackend,m.hammingBackend].filter(x=>typeof x==='string');if(tags.some(x=>x==='webgpu'||x==='hybrid'||x.startsWith('webgpu-')))return null;
 if(tags.includes('cpu')||tags.includes('wasm')||typeof m.kernel==='string'&&(/^(cpu-|resampling-numpy-fft-cpu|ela-energy-reference|ela-energy-segmented|zero-native-|zero-reference-|jpeg-recompression-(pool|serial)|jpeg-quality-cached|copy-move-)/.test(m.kernel)))return{backend:'cpu',cpu:true,gpu:false};
 return null;
}
function pixelUsefulEvidence(owner,answer){
 if(!owner||answer?.status!=='ok'||answer.operation!==owner.operation)return null;
 if(owner.resourceContext?.trustRequired){const trust=answer.data?.metadata?.trust_sha256??answer.provenance?.params?.trustSha256;if(!SHA.test(trust??''))return null;owner={...owner,sourceShas:[owner.sourceShas[0],trust],performanceIdentityComplete:true};}
 if(answer.metrics?.memory?.budgetBytes!==undefined&&answer.metrics.memory.budgetBytes!==owner.budgetBytes)return null;
 const cached=pixelUsefulCached(answer);
 // Old counters may accompany a retained analysis. The current cache delivery
 // is CPU composition/transport only and cannot enter a speed pair.
 if(cached){
  // A retained native adjustment prefix can still feed a new, committed GPU
  // display lookup. A whole-result hit carries old counters and is excluded.
  const m=answer.metrics,adjustGpu=owner.operation==='inspection.adjust'&&m.cache?.result!==true&&(m.kernel==='native-adjustment-prefix-and-exact-display-LUT'&&positive(m.gpuBatches)||m.kernel==='native16-adjustment-pipeline'&&m.inputDepth===16&&owner.parameters?.nativeTask?.workingDepth===16&&positive(m.gpuJobs))&&owner.numericAdmissible?.webgpu===true,gradientGpu=owner.operation==='detail.gradient'&&m.cache?.result!==true&&m.kernel==='native-Sobel-byte-lookup-GPU'&&positive(m.gpuJobs)&&owner.numericAdmissible?.webgpu===true,currentGpu=adjustGpu||gradientGpu;
  return createUsefulOperationEvidence({...owner,actualBackend:currentGpu?'hybrid':'cpu',actualCpuWork:true,actualGpuWork:currentGpu,completedAfterAck:true,numericAdmissible:true,cache:'partial'});
 }
 const facts=pixelUsefulBackend(owner,answer);if(!facts)return null;
 if(facts.gpu&&owner.numericAdmissible?.webgpu!==true)return null;
 return createUsefulOperationEvidence({...owner,actualBackend:facts.backend,actualCpuWork:facts.cpu,actualGpuWork:facts.gpu,completedAfterAck:true,numericAdmissible:true,cache:'miss'});
}
 return (owner,answer)=>['metadata.structure','metadata.location'].includes(owner?.operation)?pixelUsefulEvidence(owner,answer):null;
})(packageMetadataEvidence);
import {usefulTaskInputs} from './useful-task-inputs.js?v=0.38.0';
import {externalUsefulOwner,externalUsefulEvidence} from './unified-engine/src/external-useful-operation.js';
import {stagedCoreOperation,coreResultContext,ordinaryCancellableCoreOperation} from './core-result-contract.js?v=0.38.0';
import {backendMethod,requestedBackend} from './backend-mode-preferences.js?v=0.38.0';
import {humanNlmRecompute} from './unified-engine/src/nlm-recompute-intent.js';
import {getAdaptivePreferenceStore} from './adaptive-preferences.js?v=0.38.0';
import {createNlmAdaptiveRuntime} from './nlm-adaptive-runtime.js?v=0.38.0';
import {createUsefulOperationRuntime} from './useful-operation-runtime.js?v=0.38.0';
import {describeUsefulNlm,passiveNlmEnvironment} from './nlm-useful-context.js?v=0.38.0';
import {USEFUL_WORK_CODE_IDENTITY} from './unified-engine/src/useful-work-code-identity.js';
import {prnuTrainingBackendChoice,prnuTrainingPreparationMetadata} from './prnu-training-request.js?v=0.38.0';
import {classicalContextPreviewCandidate} from './classical-context-preview.js?v=0.38.0';
import {medianContextPreviewCandidate} from './median-context-preview.js?v=0.38.0';
import {resamplingContextPreviewContract} from './resampling-context-parameter-preview.js?v=0.38.0';
import {nativeClonePreview} from './native-clone-preview.js?v=0.38.0';
import {createRetainedResultRetirement} from './retained-result-retirement.js?v=0.38.0';
import {readRitaStrictProjection} from './unified-engine/src/rita-strict-projection.js';
import {readNativeContextScalar} from './native-context-scalar.js?v=0.38.0';
import {readCatnetNativeScalar} from './catnet-native-scalar.js?v=0.38.0';
import {prepareCatnetScopedBlobRequest,analyzeCatnetScopedBlob,catnetScopedToolResult} from './catnet-scoped-client.js?v=0.38.0';
import {previewGhostContexts} from './ghost-context-parameter-preview.js?v=0.38.0';
import {createGhostSurfacePreview,ghostSurfacePreviewContract} from './ghost-surface-preview.js?v=0.38.0';
import {sourceRegionDetectionInput} from './source-region-preparation.js?v=0.38.0';
import {assertM2SourceRegionTask} from './unified-engine/src/m2-source-region-input.js';
import {withM2NativeSourceTransport} from './unified-engine/src/m2-native-source-client.js';
import {serveOriginalSourceLoan,ORIGINAL_SOURCE_LOAN_SCHEMA} from './unified-engine/src/original-source-loan.js';
import {compileOriginalSourceRegions} from './unified-engine/src/source-region-geometry.js';
import {sourceRegionDomainShape,assertSourceRegionOperation} from './unified-engine/src/source-region-capabilities.js';
import {resolveRecompressionPlan} from './unified-engine/src/recompression-plan.js';
import {ocrDisplay,updateOcrPresentation,renderOcrWindow} from './ocr-presentation.js?v=0.38.0';
import {createParameterPreview,supportsScopedParameterPreview,parameterPreviewPreparation,miniPreviewPixelTime} from './tool-parameter-preview.js?v=0.38.0';
export {supportsParameterPreviewPreparation} from './tool-parameter-preview.js?v=0.38.0';
import {createParameterRegionSampler} from './parameter-preview-source-regions.js?v=0.38.0';
import {createAdaptivePreview,ADAPTIVE_PREVIEW_MAX_SIDE,ADAPTIVE_PREVIEW_MAX_PIXELS} from './adaptive-preview.js?v=0.38.0';
// The original has no retained parameter view. Discover its renderer while
// a relevant tool computes, then share that same import with actual readers.
let retainedViews,retainedImport,retainedTools;
function retainedRenderers(){
 return retainedImport??=import('./retained-parameter-preview.js?v=0.38.0')
  .then(module=>retainedViews=module).catch(error=>{retainedImport=undefined;throw error;});
}
function prepareRetainedViews(task){
 if(retainedImport||globalThis.navigator?.connection?.saveData)return;
 retainedTools??=new Set(parameterPreviewInventory().filter(row=>row.kind==='retained').map(row=>row.toolId));
 if(retainedTools.has(task.toolId??task.operation))void retainedRenderers().catch(()=>{});
}
import {parameterPreviewInventory,parameterPreviewPolicy,retainedNativeBasisStatus} from './parameter-preview-policy.js?v=0.38.0';
import {isExtensionTool,extensionConfiguration} from './extension-tools.js?v=0.38.0';
import {dtdFrame,DEFAULT_DTD_THRESHOLD} from './dtd-presentation.js?v=0.38.0';
import {comprintFrame} from './comprint-presentation.js?v=0.38.0';
import {extensionSourcePresentation,responseSourceSurface,responseProxyKey} from './extension-source-presentation.js?v=0.38.0';
import {truforHeatFrame} from './trufor-palette.js?v=0.38.0';
import {ritaFrame,ritaDisplayThreshold,ritaDisplayOpacity} from './rita-presentation.js?v=0.38.0';
import {displayGeometry} from './unified-engine/src/display-sampling.js';
import {localFeaturePolicy} from './feature-policy.js?v=0.38.0';
import {composeCloneFrame,sampleCloneField,d2AnalysisKey,neuralDisplays} from './neural-clone-ui.js?v=0.38.0';
import {samplePixels} from './unified-engine/src/display-sampling.js';
import {individualModels,m2ToolClient,m2ToolConfiguration} from './tool-models.js?v=0.38.0';
import {createWorkerEngine} from './unified-engine/src/worker-client.js';
import {D2PRL_MODEL_IDENTITY} from './unified-engine/src/d2prl-model-identity.js';
import {d2prlInputSide} from './d2prl-input-size.js?v=0.38.0';
import {createExportSink} from './export-sink.js?v=0.38.0';
import {exportSinkScopeFor} from './export-sink-owner.js?v=0.38.0';
import {exportPresentationRaster} from './raster-export-client.js?v=0.38.0';
import {createCloneWindowPresenter,cloneScientificField} from './neural-window-presentation.js?v=0.38.0';
import {EngineError,checkAbort} from './unified-engine/src/errors.js';
import {readRawSensorHistogram} from './raw-sensor-histogram.js?v=0.38.0';
import {composeBiomeWindow,biomePresentationWorkingBytes} from './detection-biome-presentation.js?v=0.38.0';

// Dense native counters may exceed JS's exact-number range. Keep their decimal
// values as strings in JSON; borrow scientific typed arrays without copying them.
export function jsonExportValue(value){
 if(typeof value==='bigint')return value.toString();
 if(ArrayBuffer.isView(value))return value instanceof BigInt64Array||value instanceof BigUint64Array?Array.from(value,String):value;
 if(Array.isArray(value))return value.map(jsonExportValue);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key,item])=>!(key==='parameterViews'&&Array.isArray(item)&&item.every(view=>view?.retainedParameterView))).map(([k,v])=>[k,jsonExportValue(v)]));
 return value;
}

export function sparseNpzPreparationBytes(result){
 const bound=v=>ArrayBuffer.isView(v)?v.length*32+2:v===null||typeof v!=='object'?typeof v==='string'?v.length*6+2:32:Object.entries(v).reduce((n,[k,x])=>n+k.length*6+bound(x)+4,2);
 // The native NPZ keeps numeric arrays AND a nested JSON mirror of their rows.
 // Allow both representations and their row headers before serialization.
 return 65536+8*(bound(result.data)+bound(result.provenance)+bound(result.style)+bound(result.visible));
}

export function resultResources(result){
 const surfaces=new Map(),tables=new Map();const visit=value=>{if(!value||typeof value!=='object'||ArrayBuffer.isView(value)||value.retainedParameterView)return;
  if(typeof value.id==='string'&&Number.isInteger(value.revision)){if(Number.isInteger(value.rowCount)&&Array.isArray(value.columns))tables.set(value.id,value);else if(Number.isInteger(value.width)&&Number.isInteger(value.height)&&typeof value.format==='string')surfaces.set(value.id,value);}
  for(const v of Object.values(value))visit(v);
 };visit(result);return {surfaces:[...surfaces.values()],tables:[...tables.values()]};
}
// Configuration belongs to the engine, which can outlive an individual tool
// document. Query its actual state so retries and other documents cannot leave
// a client-side variant flag out of sync with the guarded native adapter.
export async function configureSegmentationModel(engine,model,hooks={}){
 checkAbort(hooks.signal);
 const capabilities=await engine.capabilities(),operation=capabilities.operations?.find(value=>value.id==='ai.clones.segmentation');
 if(!operation||!Object.hasOwn(operation,'configuredVariant'))throw new EngineError('UNSUPPORTED_OPERATION','Segmentation configuration state is unavailable.');
 checkAbort(hooks.signal);
 if(operation.configuredVariant===model.variant)return;
 if(operation.configuredVariant!==null)await engine.unloadSegmentationModel();
 checkAbort(hooks.signal);
 await engine.loadSegmentationModel(model,hooks);
}
export async function configureExtensionModels(engine,configuration,hooks={}){
 checkAbort(hooks.signal);const caps=await engine.capabilities();checkAbort(hooks.signal);
 if(!caps.extensions?.configured)await engine.loadExtensionModels(configuration,hooks);
}
export async function configureAiDetectors(engine,configuration,hooks={}){
 checkAbort(hooks.signal);const caps=await engine.capabilities();checkAbort(hooks.signal);
 const operation=caps.operations?.find(value=>value.id==='ai.generation.detect');
 if(!operation)throw new EngineError('UNSUPPORTED_OPERATION','AI image detection is not available in this engine.');
 if(!operation.configured)await engine.loadAiDetectors(configuration,hooks);
}
import {PREVIEW_WORKER_SLOT} from './preview-worker-slot.js?v=0.38.0';
import {createWorkerResidency,creditAckError,retryableCreditError} from './worker-residency.js?v=0.38.0';

export async function createToolClient({computeProfile='maximum',onProgress=()=>{},onInvalidated=()=>{},onParameterExportRetired,reclaimIdleGraphs,engineFactory=createWorkerEngine,m2Factory=m2ToolClient,truforWebGPUOperation,memoryBudgetBytes,m2MemoryBudgetBytes=Infinity,m2Projection,m2Compatible,resourceHints,resolvePrnuTrainingBackend,usefulWorkStore,usefulWorkCodeIdentity=USEFUL_WORK_CODE_IDENTITY,usefulWorkEnvironment=passiveNlmEnvironment}={}){
 const deployment=await (await fetch(new URL('./integrated-config.json?v=0.38.0',import.meta.url))).json();
 const base=new URL(deployment.assetBase,new URL('./integrated-config.json?v=0.38.0',import.meta.url));
 const asset=name=>new URL(name,base).href;
 const usefulNlmDomains=new WeakMap();
 let nlmAdaptive;try{nlmAdaptive=createNlmAdaptiveRuntime({store:usefulWorkStore??getAdaptivePreferenceStore(),describe:({task,source})=>{const seen=usefulNlmDomains.get(task.sourceRegionDomain);return describeUsefulNlm({task,source,domain:seen?.domain,capabilities:seen?.capabilities,codeIdentity:usefulWorkCodeIdentity,environment:{...usefulWorkEnvironment(),completionClass:'ui-core-transaction'}});}});}catch{/* Unavailable optional central storage must not refuse requested science. */}
 const usefulM2Configurations=new Map();
 let operationAdaptive;try{operationAdaptive=createUsefulOperationRuntime({store:usefulWorkStore??getAdaptivePreferenceStore(),codeIdentity:usefulWorkCodeIdentity,environment:usefulWorkEnvironment});}catch{}
 const engine=engineFactory({computeProfile,...(resourceHints?{resourceHints}:{}),...(memoryBudgetBytes?{memoryBudgetBytes}:{}),...(deployment.memoryExtensionId?{memoryExtensionId:deployment.memoryExtensionId}:{})});
 const sharedForm=()=>resolveSharedProfile(computeProfile,resourceHints).workingSet?.form;
 const recoverGraphs=async bytes=>{
  if(!reclaimIdleGraphs||!Number.isSafeInteger(bytes)||bytes<=0||disposed)return 0;
  try{return await reclaimIdleGraphs(bytes);}catch{return 0;}
 };
 const startSharedM2=(method,task,create)=>makeToolWorker(engine,{deferOpening,reclaimIdleGraphs:recoverGraphs,
   method,configuration:usefulM2Configurations.get(method),backend:task.backend,
   surface:source?.surface,computeProfile,m2MemoryBudgetBytes,projection:m2Projection,
   signal:controller?.signal,form:sharedForm()
 },create);
 const cloneWindowPresenter=createCloneWindowPresenter({reserve:bytes=>engine.reserveExternalMemory({bytes}),release:lease=>engine.releaseExternalMemory(lease.id)});
 let queue=Promise.resolve(),disposed=false,controller,source,result,reference,mask,prnu,median,quality,m3Loaded=false,m3OcrLoaded=false,d2Loaded=false,segmentationModels,m2=null,m2Method=null,m2PresentationSource=null;
 let parameterPreview=null,parameterReferenceInput=null,parameterPreviewReader=null,parameterPreviewKey=null,parameterPreviewRetirement=Promise.resolve(),parameterPreviewBarrier=null;const retiringParameterPreviews=new Set();
 const retainedPreviews=new Set();let disposal,ghostSurfacePreview,coreResultRetirement,publicResultRetirement,retainedController;
 // A live presenter still owns its buffers. Only a finally-started retirement
 // may be retried by another lifecycle operation; never wait for it in this lane.
 const retainedParameterPreviewLeases=new Map();
 const nativeWorkspaceLoans=new Map(),nativeSourceLoans=new Set();
 const retainedHistogramOwners=new Set();
 const originalColorReaders=new Set();
 async function closeOriginalColorReaders(){let failed=false,primary;for(const reader of [...originalColorReaders])try{await reader.dispose();}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;}

 async function closeRetainedHistogramOwners(){let failed=false,primary;for(const owner of [...retainedHistogramOwners])try{await owner.dispose();}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;}
 async function releaseRetainedParameterPreviewLease(lease){const record=retainedParameterPreviewLeases.get(lease.id);if(record)record.retiring=true;const ack=await engine.releaseExternalMemory(lease.id);if(ack===false||ack===0)throw new EngineError('PREVIEW_UNAVAILABLE','Preview RGB retirement was not acknowledged.');if(responseProxy?.lease.id===lease.id)responseProxy=null;if(ritaProxy?.lease.id===lease.id)ritaProxy=null;retainedParameterPreviewLeases.delete(lease.id);}
 async function drainRetainedParameterPreviewLeases(){let failed=false,primary;for(const record of [...retainedParameterPreviewLeases.values()])if(record.retiring)try{await releaseRetainedParameterPreviewLease(record.lease);}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;}
 const ritaNumericPreviewLeases=new Map();
 async function releaseRitaNumericPreviewLease(record){record.retiring=true;const ack=await record.owner.releaseExternalMemory(record.lease.id);if(ack===false||ack===0)throw new EngineError('PREVIEW_UNAVAILABLE','RITA numeric workspace retirement was not acknowledged.');ritaNumericPreviewLeases.delete(record.lease.id);}
 async function drainRitaNumericPreviewLeases(){for(const record of [...ritaNumericPreviewLeases.values()])if(record.retiring)await releaseRitaNumericPreviewLease(record);}
 const nativeClonePreviewLeases=new Map();
 async function releaseNativeClonePreviewLease(lease){const record=nativeClonePreviewLeases.get(lease.id);if(record)record.retiring=true;await engine.releaseExternalMemory(lease.id);nativeClonePreviewLeases.delete(lease.id);}
 async function drainNativeClonePreviewLeases(){let failed=false,primary;for(const record of [...nativeClonePreviewLeases.values()])if(record.retiring)try{await releaseNativeClonePreviewLease(record.lease);}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;}

 let finalDepthBank;
 const retainedRetirement=createRetainedResultRetirement({allowAbsentSurfaceRetirement:true,resources:resultResources,releaseSurface:id=>engine.releaseSurface(id),releaseTable:id=>engine.releaseTable(id),protectedResources:()=>{const current=resultResources(result);return{surfaces:[...current.surfaces,...(finalDepthBank?.protectedResources().surfaces??[]),...[...sourceAliases].map(id=>({id})),...(source?.surface?[source.surface]:[])],tables:[...current.tables,...(finalDepthBank?.protectedResources().tables??[])]};}});
 finalDepthBank=createFinalDepthResultBank({engine,createControl:request=>{if(typeof engine[CAPTURED_OWNERSHIP_CONTROL]!=='function')throw new EngineError('CAPTURED_CONTROL_REQUIRED','Captured ownership controls are unavailable.');return engine[CAPTURED_OWNERSHIP_CONTROL](request);},enqueue:work=>enqueue(work),getSource:()=>source,getResult:()=>result,setResult:value=>{result=value;},resources:output=>{const owned=resultResources(output),originals=new Set([...sourceAliases,...nativeSourceAliases.keys(),...[source?.surface?.id,source?.nativeSurface?.id].filter(Boolean)]);return{surfaces:owned.surfaces.filter(d=>!originals.has(d.id)),tables:owned.tables};}});
 const displayAdaptive=createAdaptivePreview();
 async function drainRetainedPreviewWorkspaces(){await drainRitaNumericPreviewLeases();await drainNativeClonePreviewLeases();await drainRetainedParameterPreviewLeases();}
 function hasRetiringRetainedPreviewWorkspace(){return [...retainedParameterPreviewLeases.values(),...nativeClonePreviewLeases.values()].some(record=>record.retiring);}
 function retainedPreviewFailureCode(error){try{return error?.code;}catch{return undefined;}}
 // These callers already own the engine queue. Do not enqueue their ACK into
 // the lane they occupy, or wait for another live presenter in that same lane.
 async function serialRetainedPreviewWorkspace(bytes,action){
  const basisSource=source,basisResult=result;
  await drainRetainedPreviewWorkspaces();
  if(disposed||source!==basisSource||result!==basisResult)throw new EngineError('CANCELLED','The provisional view owner changed before workspace admission.');
  let complete;const done=new Promise(resolve=>complete=resolve);retainedPreviews.add(done);
  let lease,record,failed=false,primary,output;
  try{
   lease=await engine.reserveExternalMemory({bytes});record={lease,retiring:false};retainedParameterPreviewLeases.set(lease.id,record);
   output=await action();
  }catch(error){failed=true;primary=error;if(record){record.failed=true;record.primary=error;}throw error;}
  finally{
   try{if(lease)await releaseRetainedParameterPreviewLease(lease);}
   catch(cleanup){
    // The record and its credit survive primitive/frozen primaries and NACKs.
    if(record)record.cleanupError=cleanup;
    if(!failed)throw cleanup;
    try{if(Object.isExtensible(primary))primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanup];}catch{}
   }finally{retainedPreviews.delete(done);complete();}
  }
  if(disposed||source!==basisSource||result!==basisResult)throw new EngineError('CANCELLED','The provisional view owner changed during its final workspace release.');
  return output;
 }
 async function previewPixelsBudget(bytesPerPixel=40,fixedBytes=256*1024){
  const memory=(await engine.capabilities()).memory??{};
  const budget=memory.budgetBytes??memoryBudgetBytes??64*1024**2;
  const used=(memory.retainedBytes??0)+(memory.cacheBytes??0)+(memory.activeReservationBytes??0)+(memory.knownHeapCapacityBytes??0);
  const available=Math.max(0,budget-used-fixedBytes),pixels=Math.min(ADAPTIVE_PREVIEW_MAX_PIXELS,Math.floor(available/bytesPerPixel));
  if(pixels<16**2)throw new EngineError('PREVIEW_UNAVAILABLE','No bounded workspace is available for a provisional display.');return pixels;
 }
 async function displayPreviewPlan(display,{continuity}={}){
  const key='response/'+(display.ritaPresentation?'rita':display.comprintPresentation?'comprint':'dtd')+'/'+(display.ritaPresentation?.mode??display.comprintPresentation?.mode??display.dtdPresentation?.mode??'map');
  const plan=displayAdaptive.plan({key,width:display.width,height:display.height,sourceIdentity:String(source?.sha256??source?.id??display.id),maxSide:ADAPTIVE_PREVIEW_MAX_SIDE,maxPixels:await previewPixelsBudget(40),continuity});
  return{...display,responsePreview:true,previewStep:plan.step,adaptivePreview:{token:plan.token}};
 }

 let d2Analysis=null,responseProxy=null,ritaProxy=null;let sourceInput,sourceIdentity;const sourceAliases=new Set(),nativeSourceAliases=new Map(),preparationSources=new Set();
 const nativeAliasKey=display=>JSON.stringify([display?.id,display?.revision]);
 function rememberSourceAliases(current){sourceAliases.add(current.surface.id);if(current.nativeSurface?.format==='rgb16')nativeSourceAliases.set(nativeAliasKey(current.nativeSurface),{width:current.nativeSurface.width,height:current.nativeSurface.height});}
 function sameSourceBinding(current,expected){return !!current&&!!expected&&current.id===expected.id&&current.sha256===expected.sha256&&current.width===expected.width&&current.height===expected.height;}
// Already inside the owner's queue. Calling the public readWindow here would
 // wait for this analysis itself. Only the original RGB8 surface is admissible.
 function dinoOriginal(blob){
  const image=source,binding=sourceIdentity,view=image?.surface;
  if(!sameSourceBinding(image,binding)||view?.format!=='rgb8'||
     view.width!==image.width||view.height!==image.height||!binding.sha256)return;
  const {id,revision}=view;
  function check(){
   checkAbort(controller?.signal);
   if(disposed||source!==image||sourceIdentity!==binding||!sameSourceBinding(source,binding)||
      source.surface.id!==id||source.surface.revision!==revision)
    throw new EngineError('SOURCE_CHANGED','L’original de DinoLizer a changé.');
  }
  return {
   width:image.width,height:image.height,sha256:binding.sha256,
   format:image.provenance?.sourceFormat??image.provenance?.format,
   boundFile:blob===binding.blob&&blob===sourceInput?.blob,
   async read(rect){
    check();
    const answer=await engine.readPixels({surfaceId:id,revision,rect},hooks());
    check();
    return answer.pixels;
   }
  };
 }
 async function restoreCanonicalSource(){
  const input=sourceInput,expected=sourceIdentity;
  if(!input?.blob||!expected||input.id!==expected.id||input.blob!==expected.blob)throw new EngineError('INVALID_INPUT','The canonical Original source is unknown.');
  if(!source){
   // Called only inside this client's queue. The shared pool serializes and
   // deduplicates the same id/Blob; never enqueue recursively in this lane.
   const restored=await engine.loadBlob({...input,layout:'segmented'},hooks());
   source=restored; // Retain ownership even if validation below refuses it.
   if(sourceInput!==input||sourceIdentity!==expected||!sameSourceBinding(restored,expected))throw new EngineError('INVALID_INPUT','The restored Original differs from its captured identity.');
   rememberSourceAliases(restored);
  }
  if(!sameSourceBinding(source,expected))throw new EngineError('INVALID_INPUT','The current Original differs from its captured identity.');
  return source;
 }
 async function nativeReadSurface(display){
  const alias=nativeSourceAliases.get(nativeAliasKey(display));
  if(alias){
   if(alias.width!==display.width||alias.height!==display.height)throw new EngineError('INVALID_INPUT','Native Original dimensions changed.');
   const current=await restoreCanonicalSource(),native=current.nativeSurface;if(native?.format!=='rgb16'||native.width!==alias.width||native.height!==alias.height)throw new EngineError('INVALID_INPUT','The restored Original has no matching native16 view.');return native;
  }
  // Scientific finals keep their own surface, revision and lifetime. Never
  // reinterpret their codes as an alias of the photographic Original.
  const currentResult=result?.imageId===source?.id&&result?.provenance?.originalSha256===source?.sha256;
  const native=finalDepthBank.readableSurface(display)??(currentResult?resultResources(result).surfaces.find(value=>value.id===display.id&&value.revision===display.revision):null);
  if(disposed||!source||native?.format!=='rgb16'||native.depth!==16||native.width!==display.width||native.height!==display.height)throw new EngineError('INVALID_INPUT','Native16 final does not belong to this current result.');return native;
 }

 const invalidated=()=>{finalDepthBank.revoke();for(const reader of preparationSources)reader.invalidate();preparationSources.clear();void clearResponseProxy().catch(()=>{});void clearRitaProxy().catch(()=>{});d2Analysis=null;const resultLost=!!result&&!result.m2Result;if(!result?.m2Result)result=null;source=reference=mask=prnu=median=quality=null;m3Loaded=m3OcrLoaded=d2Loaded=false;onInvalidated({resultLost});};
 engine.onSourceInvalidation?.(invalidated);
 const resolve=value=>Array.isArray(value)?value.map(resolve):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([key,v])=>[key,key==='url'?asset(v):resolve(v)])):value;
 const enqueue=fn=>{const task=queue.then(()=>{if(disposed)throw Object.assign(Error('Outil fermé'),{code:'CANCELLED'});return fn();});queue=task.catch(()=>{});return task;};
 const retiredM2Failures=new WeakSet();
 // A failed child or an unpublished CAT-Net candidate may still owe a
 // parent lease. Retry the same owner before admitting another job.
 const retiringM2=new Set(),m2Exports=new Map();
 // Keep a refused startup refund reachable even when construction never
 // returned a client. Error handlers and the queue share one retry.
 function deferOpening(credit){
   let flight;
   const retry=()=>flight??=Promise.resolve().then(()=>credit.release()).then(
     value=>{retiringM2.delete(owner);return value;},
     failure=>{flight=null;throw failure;});
   const owner={id:credit.id,bytes:credit.bytes,release:retry,dispose:retry};
   retiringM2.add(owner);
   return owner;
 }
 function checkM2Export(owner){
   if(m2Exports.has(owner))throw new EngineError('BUSY','An export still owns the M2 result.');
 }
 async function retireM2(owner){
   if(!owner)return;
   checkM2Export(owner);
   retiringM2.add(owner);
   await owner.dispose();
   retiringM2.delete(owner);
   if(m2===owner){m2=null;m2Method=null;if(result?.m2Result)result=null;}
 }
 async function drainRetiringM2(){
   for(const owner of retiringM2)await retireM2(owner);
 }

 const hooks=()=>({signal:controller?.signal,onProgress});
 async function retireOcrAuxiliary(){
  const settled=await Promise.allSettled([async()=>{if(reference){const old=reference;await engine.unload(old.id);reference=null;}},async()=>{if(mask){const old=mask;await engine.unload(old.id);mask=null;}},async()=>{if(prnu){const old=prnu;await engine.unload(old.id);prnu=null;}},async()=>{if(m2){await retireM2(m2);m2=null;m2Method=null;}}].map(retire=>retire()));
  const failure=settled.find(row=>row.status==='rejected');if(failure)throw failure.reason;
 }
 const work=async(fn,{signal:outerSignal}={})=>{const local=controller=new AbortController(),abort=()=>local.abort(outerSignal?.reason);outerSignal?.addEventListener('abort',abort,{once:true});if(outerSignal?.aborted)abort();try{checkAbort(local.signal);if(retiringM2.size)await drainRetiringM2();return await fn();}catch(error){
   if(m2&&!retiringM2.size&&!retiredM2Failures.has(error)&&!retryableCreditError(error)&&
      (m2.retireFailedRun?.(error)||['WORKER_FAILED','WORKER_MESSAGE_FAILED','WORKER_LOAD_FAILED','DISPOSED'].includes(error?.code))){
     try{await retireM2(m2);}
     catch(cleanup){if(error&&typeof error==='object'&&Object.isExtensible(error))try{error.cleanupError=cleanup;}catch{}}
   }
   if(error?.imagesCleared){finalDepthBank.revoke();for(const reader of preparationSources)reader.invalidate();preparationSources.clear();d2Analysis=null;source=result=reference=mask=prnu=median=quality=null;m3Loaded=m3OcrLoaded=d2Loaded=false;}throw error;}finally{outerSignal?.removeEventListener('abort',abort);if(controller===local)controller=null;}};
 async function clearGhostSurfacePreview(){const old=ghostSurfacePreview;if(!old)return;try{await old.dispose();if(ghostSurfacePreview===old)ghostSurfacePreview=null;}catch(error){throw error;}}
 async function release(){
   checkM2Export(m2);
   if(retiringM2.size)await drainRetiringM2();
   await drainRetainedPreviewWorkspaces();
   await cloneWindowPresenter.drain();
   await retainedRetirement.drain();
  await clearGhostSurfacePreview();await clearResponseProxy();await clearRitaProxy();
  if(!result){coreResultRetirement=null;if(m2PresentationSource){await m2PresentationSource.dispose();m2PresentationSource=null;}return;}
  if(result.m2Result){await m2.release(result.m2Result.id);result=null;if(m2PresentationSource){await m2PresentationSource.dispose();m2PresentationSource=null;}return;}
  const previous=result;
  if(coreResultRetirement?.result!==previous){const resources=resultResources(previous);coreResultRetirement={result:previous,surfaces:new Set(resources.surfaces.filter(s=>s.id!==source?.surface.id).map(s=>s.id)),tables:new Set(resources.tables.map(t=>t.id))};}
  const pending=coreResultRetirement,failures=[];
  // Successful ACKs retire only their own handles. Keep the public result and
  // every remaining owner reachable if another surface or table needs a retry.
  for(const id of [...pending.surfaces])try{await engine.releaseSurface(id);pending.surfaces.delete(id);}catch(error){failures.push(error);}
  for(const id of [...pending.tables])try{await engine.releaseTable(id);pending.tables.delete(id);}catch(error){failures.push(error);}
  if(!pending.surfaces.size&&!pending.tables.size){if(result===previous)result=null;if(coreResultRetirement===pending)coreResultRetirement=null;}
  if(failures.length){const primary=failures[0];if(failures.length>1&&Object.isExtensible(primary))try{primary.cleanupErrors=failures.slice(1);}catch{}throw primary;}
 }
 let nativeParameterFrames,nativeParameterFinance,nativeParameterFinanceOwner,nativeFrameSource,nativeFrameOpening,nativeFrameRetirement;
 async function retireNativeParameterFrames(){
  if(nativeFrameRetirement)return nativeFrameRetirement;
  const task=(async()=>{await nativeFrameOpening?.catch(()=>{});const owned=nativeParameterFrames,finance=nativeParameterFinance;
   await owned?.closePresentations();if(finance)await finance.dispose();else await owned?.dispose();await owned?.dispose();await nativeParameterFinanceOwner?.dispose();
   if(nativeParameterFrames===owned){nativeParameterFrames=nativeParameterFinance=nativeParameterFinanceOwner=nativeFrameSource=null;}
  })();nativeFrameRetirement=task;void task.finally(()=>{if(nativeFrameRetirement===task)nativeFrameRetirement=null;}).catch(()=>{});return task;
 }
 // Only a clean policy-admission refusal can replan the same native source.
 // An uncertain numeric owner or a reset is a retained failure, never a new
 // proxy request against a missing/replacement Original.
 function nativeAdmissionRefusal(error,original,signal,prior){
  if(error?.code!=='MEMORY_LIMIT'||signal?.aborted||source!==original||error.imagesCleared||error.details?.retainedAnalysis||error.details?.recovery?.loopDetected)return false;
  for(const key of ['cleanupOwner','cleanupError','cleanupErrors','previewCleanupError','temporaryCleanupFailures'])if(Object.hasOwn(error,key))return false;
  return !nativeParameterFrames||!prior&&nativeParameterFrames.state.closed||!nativeParameterFrames.state.closing&&!nativeParameterFrames.state.closed;
 }
 async function produceAdmittedNativePreview(request,{signal},original,domain){
  checkAbort(signal);if(source!==original)throw new EngineError('CANCELLED','Native16 preview source changed.');
  if(nativeParameterFrames&&nativeFrameSource!==original){await retireNativeParameterFrames();checkAbort(signal);if(source!==original)throw new EngineError('CANCELLED','Native16 preview source changed.');}
  const prior=nativeParameterFrames,inputWidth=Math.ceil(request.logicalWidth/request.step),inputHeight=Math.ceil(request.logicalHeight/request.step),transform=['detail.frequency','detail.wavelets'].includes(request.operation),layout=transform?native16TransformPreviewLayout(request.operation,{width:inputWidth,height:inputHeight,logicalWidth:request.logicalWidth,logicalHeight:request.logicalHeight},request.view):null,width=layout?layout.outputWidth:inputWidth,height=layout?layout.outputHeight:inputHeight;let attempt,submitted=false,nativeTaskId;
  try{
   // Only the actual attempted grid is prepaid, not every possible grid below
   // maxPixels. Core continues to admit its own numeric scratch independently.
   if(prior)attempt=await prior.beginCapacityAttempt();
   const frames=await ensureNativeParameterFrames(width*height,original);
   const answer=await produceNativePreviewAnswer(frames,{width,height,epoch:1,signal},frame=>{submitted=true;nativeTaskId='native16-proxy-'+crypto.randomUUID();return engine.previewParameters({id:nativeTaskId,imageId:original.id,operation:request.operation,params:request.params,backend:request.backend??'auto',workingDepth:request.operation==='ela.bitrate'?8:16,...(transform?{view:request.view}:{}),...(domain?{sourceRegionDomain:domain}:{})},{preview:{maxSide:request.maxSide,maxPixels:request.maxPixels,step:request.step},nativePresentation:nativeParameterFinance.bindFrame(frame),signal});});
   if(domain&&sourceRegionDomainShape(domain)!=='identity')try{assertNativeRegionPreviewSampling(answer.metrics?.sourceRegionSampling,domain,{width,height,step:request.step,native:request.operation==='ela.bitrate'?original.surface:original.nativeSurface,sourceSha256:original.sha256});}catch(primary){try{await retireNativePreviewAnswer(answer);}catch(cleanup){throw withRetirementOwner(primary,{dispose:()=>retireNativePreviewAnswer(answer)},cleanup);}throw primary;}
   attempt?.commit();return answer;
  }catch(primary){
   if(!nativeAdmissionRefusal(primary,original,signal,prior)){if(attempt&&!nativeParameterFrames?.state.closing)try{attempt.commit();}catch{}throw primary;}
   const numeric=primary.details?.nativePreviewRetirement,mayReplan=!submitted||numeric?.acknowledged===true&&numeric.attemptId===nativeTaskId&&numeric.imageId===original.id&&numeric.sourceSurfaceId===original.surface.id&&numeric.sourceRevision===original.surface.revision&&numeric.sourceSha256===original.sha256&&numeric.operation===request.operation&&numeric.step===request.step&&(!domain||sourceRegionDomainShape(domain)==='identity'||numeric.sourceRegionFingerprint===domain.fingerprint);
   try{if(attempt)await attempt.rollback();else await retireNativeParameterFrames();}
   catch(cleanup){throw withRetirementOwner(primary,prior??nativeParameterFrames??nativeParameterFinanceOwner,cleanup);}
   checkAbort(signal);if(source!==original||!mayReplan)throw primary;
   // Local-only evidence, created after every new presentation receipt has an
   // ACK. It is never sent to the Worker or saved as a scientific parameter.
   const retry=new EngineError('MEMORY_LIMIT',primary.message,{cause:primary});retry.nativePreviewAdmissionRetired=true;throw retry;
  }
 }
 async function ensureNativeParameterFrames(maximumPixels,original){
  if(nativeFrameOpening)await nativeFrameOpening;
  if(nativeParameterFrames&&nativeFrameSource!==original)await retireNativeParameterFrames();
  if(nativeParameterFrames){if(maximumPixels>nativeParameterFrames.state.maximumPixels)await nativeParameterFrames.admitMaximumPixels(maximumPixels);return nativeParameterFrames;}
  if(typeof engine[NATIVE_PREVIEW_FINANCE]!=='function')throw new EngineError('PREVIEW_UNAVAILABLE','The captured native presentation budget is unavailable.');
  const task=(async()=>{const binding={imageId:original.id,surfaceId:original.surface.id,revision:original.surface.revision,sourceSha256:original.sha256};nativeFrameSource=original;let capturedFrames;
   nativeParameterFinance=engine[NATIVE_PREVIEW_FINANCE]({binding,onOwner:owner=>{nativeParameterFinanceOwner=owner;},onRetireLocal:async()=>{await capturedFrames?.closePresentations();await capturedFrames?.dispose();}});
   return await createNativePreviewFrameOwner({binding,maximumPixels,finance:nativeParameterFinance,isCurrent:()=>!disposed&&source===original,onOwner:owner=>{capturedFrames=nativeParameterFrames=owner;}});
  })();nativeFrameOpening=task;void task.finally(()=>{if(nativeFrameOpening===task)nativeFrameOpening=null;}).catch(()=>{});return task;
 }
 function clearParameterPreview(){const previous=parameterPreviewRetirement,old=parameterPreview,reader=parameterPreviewReader;parameterPreview=null;parameterPreviewReader=null;parameterPreviewKey=null;if(old||reader)retiringParameterPreviews.add({old,reader});const retiring=(async()=>{await previous.catch(()=>{});const failures=[];for(const record of [...retiringParameterPreviews]){try{await record.old?.dispose();await record.reader?.dispose();retiringParameterPreviews.delete(record);}catch(error){failures.push(error);}}if(failures.length)throw failures[0];})();parameterPreviewRetirement=retiring;return retiring;}
 async function settleParameterPreview(){await parameterPreviewRetirement;await parameterPreview?.settle();}
 function beforeQueuedParameterPreview(retire){
  // Preserve the ordered source/run queue while allowing its own preview ACK
  // to finish after earlier reads and before the action waiting for that ACK.
  const barrier={before:parameterPreviewBarrier?.before??queue};parameterPreviewBarrier=barrier;
  let pending;try{pending=Promise.resolve(retire());}catch(error){pending=Promise.reject(error);}
  return pending.finally(()=>{if(parameterPreviewBarrier===barrier)parameterPreviewBarrier=null;});
 }
 function updateParameterPreviewReservation(lease,state){const update=()=>engine.updateExternalCache({id:lease.id,...state});return parameterPreviewBarrier?parameterPreviewBarrier.before.then(update):enqueue(update);}
 async function parameterSource({side=192,maxSide=side,signal,onComputeStart,onComputeEnd}={},paired=false,domain=null){
  return enqueue(async()=>{
   try{onComputeStart?.();}catch{}try{
   checkAbort(signal);await closePreparationSources({pendingOnly:true});let image;
   if(paired){
    const blob=parameterReferenceInput;if(!blob)throw new EngineError('INVALID_INPUT','A comparison reference is required.');
    if(reference?.blob!==blob){if(reference){const old=reference;await engine.unload(old.id);reference=null;}const id='reference-'+crypto.randomUUID(),descriptor=await engine.loadBlob({id,blob,layout:'segmented'});reference={id,blob,surface:descriptor.surface};}
    image=reference;
   }else{if(!source&&sourceInput){await restoreCanonicalSource();}image=source;if(domain&&['native-regions','membership'].includes(sourceRegionDomainShape(domain))){if(!parameterPreviewReader||parameterPreviewReader.sourceRegionDomain.fingerprint!==domain.fingerprint){await parameterPreviewReader?.dispose();parameterPreviewReader=createParameterRegionSampler({engine,source,domain});}return await parameterPreviewReader.read({maxSide,signal});}if(domain&&sourceRegionDomainShape(domain)==='rectangle'){if(!parameterPreviewReader||parameterPreviewReader.sourceRegionDomain.fingerprint!==domain.fingerprint){await parameterPreviewReader?.dispose();parameterPreviewReader=await acquireSourceRegionReaderNow({sourceRegionDomain:domain,purpose:'analysis-rectangle'},{ownerQueue:true});}image={id:source.id,sha256:source.sha256,surface:parameterPreviewReader.sourceRegionSourceSurface};}}
   if(!image?.surface)throw new EngineError('CACHE_MISS','Preview source is unavailable.');
   const d=image.surface,step=Math.max(1,Math.ceil(Math.max(d.width,d.height)/Math.max(1,Math.min(ADAPTIVE_PREVIEW_MAX_SIDE,maxSide)))),lease=await engine.reserveExternalMemory({bytes:Math.ceil(d.width/step)*Math.ceil(d.height/step)*3});
   try{const {pixels}=await engine.readDisplay({surfaceId:d.id,revision:d.revision,tile:{x:0,y:0,w:d.width,h:d.height,step}});checkAbort(signal);return {pixels,logicalWidth:d.width,logicalHeight:d.height,sourceIdentity:domain?[image.sha256??image.id,domain.fingerprint]:image.sha256??image.id};}
   finally{await engine.releaseExternalMemory(lease.id);}
   }finally{try{onComputeEnd?.();}catch{}}
  });
 }
 async function sourceRegionTask(task,extras={}, {admit=true,signal}={}){
  const input=task.sourceRegionDomain??extras.sourceRegionDomain;if(input===undefined||input===null)return task;
  checkAbort(signal);const domain=await compileOriginalSourceRegions(input);checkAbort(signal);
  const d=source?.surface;if(!d||source.sha256!==domain.sourceSha256||d.width!==domain.sourceWidth||d.height!==domain.sourceHeight)throw new EngineError('SOURCE_REGIONS_INVALID','These original-source regions belong to another source or native grid.');
  if(task.sourceRegionDomain&&extras.sourceRegionDomain&&task.sourceRegionDomain!==extras.sourceRegionDomain){const other=await compileOriginalSourceRegions(extras.sourceRegionDomain);if(other.fingerprint!==domain.fingerprint)throw new EngineError('SOURCE_REGIONS_INVALID','Task and source-region transport disagree.');}
  if(admit){if(task.operation?.startsWith('m2.'))assertM2SourceRegionTask(task,domain);else{const answer=await engine.capabilities(),capabilities=answer.sourceRegions;checkAbort(signal);assertSourceRegionOperation(task.operation,{shape:sourceRegionDomainShape(domain),params:task.params,task,capabilities});if(task.operation==='noise.separation'&&task.params?.mode===4)usefulNlmDomains.set(domain.descriptor,{domain:{shape:sourceRegionDomainShape(domain),fingerprint:domain.fingerprint,sourceSha256:domain.sourceSha256,width:domain.width,height:domain.height,countIncluded:domain.countIncluded,costDescriptor:domain.descriptor,sourceStorage:source?.surface?.storage},capabilities:{version:answer.version,calculationProfile:answer.calculationProfile,memory:{budgetBytes:answer.memory?.budgetBytes},operations:answer.operations?.filter(value=>value.id==='noise.separation'),usefulWork:{nlm:answer.usefulWork?.nlm}}});}}
  return{...task,sourceRegionDomain:domain.descriptor};
 }
 async function closePreparationSources({pendingOnly=false}={}){let failed=false,primary;for(const reader of [...preparationSources]){if(pendingOnly&&!reader.retiring)continue;try{await reader.close();}catch(error){if(!failed){failed=true;primary=error;}}}if(failed)throw primary;}
 function acquireSourceRegionReader(options={}){const{sourceRegionDomain,purpose,scientificConsumer}=options;return enqueue(()=>acquireSourceRegionReaderNow({sourceRegionDomain,purpose,scientificConsumer}));}
 function acquirePreparationSource(options={}){return acquireSourceRegionReader({...options,purpose:'preparation-envelope'});}
 // M2 owns the outer tool queue while it requests source windows. Its borrowed
 // reader uses a separate serialized lane, never enqueuing behind that M2 run.
 async function acquireSourceRegionReaderNow({sourceRegionDomain,purpose,scientificConsumer='m2.cfa'}={}, {ownerQueue=false}={}){
   if(!['analysis-rectangle','preparation-envelope','analysis-native-contexts'].includes(purpose))throw new EngineError('INVALID_INPUT','An explicit native source-reader purpose is required.');
   if(!source?.surface)throw new EngineError('NOT_FOUND','The original preparation source is no longer loaded.');
   const task=await sourceRegionTask({imageId:source.id,sourceRegionDomain},{},{admit:false});
   if(!task.sourceRegionDomain)throw new EngineError('SOURCE_REGIONS_INVALID','An explicit original-source domain is required for native preparation.');
   if(purpose==='analysis-rectangle'&&!['identity','rectangle'].includes(sourceRegionDomainShape(task.sourceRegionDomain)))throw new EngineError('SOURCE_SCOPE_UNSUPPORTED','A scientific native reader cannot replace holes by their enclosing rectangle.');
   const answer=await engine.deriveSourceRegionInput({imageId:source.id,sourceRegionDomain:task.sourceRegionDomain,purpose,...(purpose==='analysis-native-contexts'?{scientificConsumer}:{})}),display=answer.sourceRegionSourceSurface;
   let closed=false,invalid=false,retired=false,surfaceReleased=false,closing,disposal,readerQueue=Promise.resolve();const leases=new Map();
   const schedule=fn=>{if(!ownerQueue)return enqueue(fn);const task=readerQueue.then(fn);readerQueue=task.catch(()=>{});return task;};
   const close=()=>{if(retired)return Promise.resolve();if(closing)return closing;closed=true;return closing=(async()=>{let failed=false,primary;for(const lease of [...leases.values()])try{await engine.releaseExternalMemory(lease.id);leases.delete(lease.id);}catch(error){if(!failed){failed=true;primary=error;}}if(failed)throw primary;if(!invalid&&!surfaceReleased){await engine.releaseSurface(display.id);surfaceReleased=true;}retired=true;preparationSources.delete(owner);})().finally(()=>{closing=null;});};
   const owner={get retiring(){return closed&&!retired;},close(){closed=true;return ownerQueue?readerQueue.then(close):close();},invalidate(){closed=invalid=true;leases.clear();}};preparationSources.add(owner);
   return{width:answer.width,height:answer.height,format:'rgb8',sha256:answer.originalSha256,origin:answer.sourceRegionOrigin,sourceRegionDomain:answer.sourceRegionDomain,sourceRegionSourceSurface:display,purpose,sourceRegionContext:answer.sourceRegionContext,...(purpose!=='preparation-envelope'?{analysisContext:answer.analysisContext}:{preparationContext:answer.preparationContext}),provenance:answer.provenance,
    readWindow:(rect,{signal}={})=>schedule(async()=>{
     checkAbort(signal);if(closed)throw new EngineError('DISPOSED','Native preparation source is closed.');
     const {x,y,width,height}=rect??{},bytes=width*height*3;
     if(![x,y,width,height].every(Number.isSafeInteger)||x<0||y<0||width<1||height<1||x+width>answer.width||y+height>answer.height||!Number.isSafeInteger(bytes)||bytes>1024**2)throw new EngineError('INVALID_INPUT','Native preparation reads must fit one MiB of original RGB pixels.');
     // Window plus the provider's bounded transferable copy remain admitted together.
     const lease=await engine.reserveExternalMemory({bytes:bytes*2+65536});leases.set(lease.id,lease);let published=false,failed=false,primary;
     try{const output=await engine.readPixels({surfaceId:display.id,revision:display.revision,rect:{x,y,width,height}});checkAbort(signal);if(closed)throw new EngineError('DISPOSED','Native preparation source closed during its read.');
      if(output.pixels?.format!=='rgb8'||output.pixels.width!==width||output.pixels.height!==height||!(output.pixels.data instanceof Uint8Array)||output.pixels.data.length!==bytes)throw new EngineError('INVALID_RESULT','Native preparation returned another RGB grid.');
      published=true;let releasing;return{pixels:output.pixels,release(){if(!leases.has(lease.id))return Promise.resolve();if(releasing)return releasing;return releasing=schedule(async()=>{if(leases.has(lease.id))try{await engine.releaseExternalMemory(lease.id);leases.delete(lease.id);}catch(error){closed=true;throw error;}}).finally(()=>{releasing=null;});}};
     }catch(error){failed=true;primary=error;throw error;}finally{if(!published&&leases.has(lease.id))try{await engine.releaseExternalMemory(lease.id);leases.delete(lease.id);}catch(error){closed=true;if(failed){if(primary!==null&&(typeof primary==='object'||typeof primary==='function')&&Object.isExtensible(primary))try{primary.cleanupError=error;}catch{}}else throw error;}}
    }),
    dispose(){if(retired)return Promise.resolve();if(disposal)return disposal;closed=true;return disposal=schedule(close).finally(()=>{disposal=null;});}
   };
 }
 async function previewParameters(task,{field,signal,extras={},adaptiveFeedback,previewControl,heldPreviewIntent}={}){
  if(finalDepthBank.hasPendingRetirement)await finalDepthBank.drain();
  const intent=heldPreviewIntent?structuredClone(heldPreviewIntent):null;
  const held=(answer,family)=>{
   if(!answer||!intent||task.operation==='detail.frequency')return answer;
   let calculatedParams=answer.params??answer.preview?.params??answer.metrics?.previewParams??task.params;
   if(family==='native-postprocess'&&policy.strategy==='safire-grouping'&&Number.isFinite(answer.preview?.effectiveMinimum))calculatedParams={...calculatedParams,minimum:answer.preview.effectiveMinimum};
   return{...answer,heldPreview:{version:1,family,operation:task.operation,requested:intent,calculated:{params:structuredClone(calculatedParams??{}),view:structuredClone(task.view??{})},producerRequested:{params:structuredClone(task.params??{}),view:structuredClone(task.view??{})}}};
  };
  const retainedWorkspace=(bytes,fn)=>serialRetainedPreviewWorkspace(bytes,async()=>{try{previewControl?.onComputeStart?.();}catch{}try{return await fn();}finally{try{previewControl?.onComputeEnd?.();}catch{}}});
  const viewSource=source,viewResult=result;
  checkAbort(signal);
  const {renderRetainedPreview,retainedPreviewWorkingBytes,planRetainedPreview}=retainedViews??await retainedRenderers();
  if(disposed||viewSource!==source||viewResult!==result)throw new EngineError('CANCELLED','Parameter preview owner changed.');
  const planRetainedProxy=args=>planRetainedPreview({...args,adaptiveFeedback,continuity:previewControl?.continuity});
  checkAbort(signal);task=await sourceRegionTask(task,extras,{admit:false,signal});const domain=task.sourceRegionDomain,shape=domain?sourceRegionDomainShape(domain):'identity',policy=parameterPreviewPolicy(task.toolId??task.operation,field,task.params),sameDomain=(result?.sourceRegionDomain?.fingerprint??null)===(domain?.fingerprint??null),previewSource=sameDomain?(result?.sourceRegionSourceSurface??source?.surface):source?.surface;
  // Enter the retained transaction before taking its engine queue. Its RGB
  // callback must use private direct readers, never enqueue behind itself.
  if(policy.strategy==='d2prl-refilter'){
   if(task.operation!=='ai.clones.d2prl'||field!=='minimum'||!sameDomain)return null;
   const currentSource=source,currentResult=result,analysis=d2Analysis,started=performance.now(),layer=extras.neuralView??'overlay';
   const current=()=>!disposed&&!signal?.aborted&&source===currentSource&&!!currentSource&&result===currentResult&&!!currentResult&&d2Analysis===analysis&&!!analysis;
   const assertCurrent=()=>{checkAbort(signal);if(!current())throw new EngineError('CANCELLED','Retained D2PRL preview owner changed.');};
   if(!current()||!retainedNativeBasisStatus(policy,{source,result},task).available)return null;
   let answer;
   await updateRetained(task,{field,signal,temporaryD2:true,isCurrent:current,onRetainedResult:async(next,context)=>{
    assertCurrent();if(!context.isCurrent())return false;
    const minimum=next?.data?.metadata?.min_component,analysisId=next?.data?.metadata?.analysisId;
    if(next?.operation!=='ai.clones.d2prl'||next.metrics?.inferences!==0||minimum!==task.params?.minimum||analysisId!==analysis.analysisId)throw new EngineError('PREVIEW_UNAVAILABLE','The temporary D2PRL refilter differs from its native bank or minimum.');
    // Borrow the committed crop only for this local reader. Adding it to next
    // would make successor retirement mistake the donor's handle for its own.
    const displayOutput=currentResult.sourceRegionSourceSurface?{...next,sourceRegionSourceSurface:currentResult.sourceRegionSourceSurface,sourceRegionOrigin:currentResult.sourceRegionOrigin,sourceRegionDomain:currentResult.sourceRegionDomain}:next;
    const display=neuralDisplays(displayOutput,'en')?.find(value=>value.display.cloneView===layer)?.display;
    if(!display)return false;
    const maxPixels=await previewPixelsBudget(40,65536);assertCurrent();
    const plan=planRetainedProxy({output:next,operation:task.operation,params:task.params,view:{...task.view,mode:layer},field,source:previewSource,maxPixels});
    if(!plan||plan.logicalWidth!==display.width||plan.logicalHeight!==display.height)return false;
    await retainedWorkspace(plan.pixels*40+65536,async()=>{
     assertCurrent();if(!context.isCurrent())return;
     const pixels=await clonePixels(display,{x:0,y:0,w:display.width,h:display.height,step:plan.step},{assertCurrent});
     assertCurrent();if(!context.isCurrent())return;
     if(pixels?.format!=='rgb8'||pixels.width!==plan.width||pixels.height!==plan.height||!(pixels.data instanceof Uint8Array)||pixels.data.length!==plan.pixels*3)throw new EngineError('PREVIEW_UNAVAILABLE','The temporary D2PRL RGB differs from its admitted display grid.');
     const milliseconds=performance.now()-started;
     answer={operation:task.operation,pixels:{...pixels,logicalWidth:display.width,logicalHeight:display.height,previewCoordinates:'source'},logicalWidth:display.width,logicalHeight:display.height,params:{minimum},provisional:true,exact:false,approximate:true,exportable:false,...(next.sourceRegionDomain?{sourceRegionDomain:next.sourceRegionDomain,sourceRegionOrigin:[...next.sourceRegionOrigin]}:{}),metrics:{inferences:0,retainedD2Refilter:true,calculatedMinimum:minimum,nativeAnalysisId:analysisId,displayLayer:layer,displayStep:plan.step,maximumFramePixels:plan.pixels,totalMs:milliseconds,adaptivePreview:{token:plan.token,milliseconds,setupMilliseconds:0,cold:false,pixels:plan.pixels}}};
    });
    return false;
   }});
   return current()?answer??null:null;
  }
  const nativePca=task.operation==='colors.pca'&&!!source?.nativeSurface&&(task.workingDepth??source.workingDepth??16)===16&&native16ParameterProxyAdmitted(task.operation,task.params,source.precisionCapabilities,shape);
  const nativeScopedPixel=!!domain&&['native-regions','membership'].includes(shape)&&(policy.kind==='pixel-proxy'||policy.fallback==='pixel-proxy')&&supportsScopedParameterPreview(task.operation);
  const nativeGhostScientific=!!domain&&['native-regions','membership'].includes(shape)&&task.operation==='jpeg.ghosts'&&policy.kind==='pixel-proxy'&&['low','high','step','x','y'].includes(field);
  const nativeGhostRetained=sameDomain&&policy.kind==='retained'&&policy.strategy==='ghosts'&&ghostSurfacePreviewContract({output:result,params:task.params,view:task.view});
  const nativeSafireGrouping=sameDomain&&result?.operation===task.operation&&['native-regions','membership'].includes(shape)&&task.operation==='ai.sources.safire'&&policy.kind==='retained'&&policy.strategy==='safire-grouping';
  const nativeResearchView=sameDomain&&result?.operation===task.operation&&['native-regions','membership'].includes(shape)&&['ai.sources.safire','ai.localization.focal','ai.localization.adaifl'].includes(task.operation)&&policy.kind==='retained'&&policy.strategy==='research'&&['view.mode','researchView'].includes(field)&&result?.data?.metadata?.strictSourceRegions?.schema==='sherloq.strict-research/1'&&Array.isArray(result?.data?.fragments);
  const nativeNoisesnifferRetained=sameDomain&&result?.operation===task.operation&&['native-regions','membership'].includes(shape)&&task.operation==='noise.noisesniffer'&&policy.kind==='retained'&&policy.strategy==='noisesniffer-native-cache'&&['blockSize','samplesPerBin','lowFrequencyFraction','cellSize','lowNoiseFraction','view'].includes(field)&&result?.metrics?.sourceRegionStatistics===true;
  // Display-only clone previews borrow a verified native crop and complete
  // tables. RGB in its envelope is background, never an analysis observation.
  const clonePrior=task.operation==='tampering.copyMove.dense'?result?.provenance?.sourceRegionOriginalParams:result?.provenance?.params??result?.data?.params;
  const cloneParams=task.params??{},cloneParamsEqual=clonePrior&&new Set([...Object.keys(cloneParams),...Object.keys(clonePrior)]).size===Object.keys(cloneParams).length&&Object.keys(cloneParams).every(key=>Object.hasOwn(clonePrior,key)&&JSON.stringify(cloneParams[key])===JSON.stringify(clonePrior[key]));
  const cloneSurface=result?.sourceRegionSourceSurface,cloneGrid=result?.provenance?.sourceRegionGrid;
  const nativeClonesView=sameDomain&&policy.kind==='retained'&&policy.strategy==='clones'&&['tampering.copyMove.sparse','tampering.copyMove.dense'].includes(task.operation)&&result?.operation===task.operation&&['native-regions','membership'].includes(shape)&&result?.provenance?.originalSha256===source?.sha256&&cloneParamsEqual&&cloneSurface?.format==='rgb8'&&typeof cloneSurface.id==='string'&&Number.isSafeInteger(cloneSurface.revision)&&cloneSurface.revision>0&&cloneSurface.width===domain.width&&cloneSurface.height===domain.height&&cloneGrid?.width===domain.width&&cloneGrid.height===domain.height&&cloneGrid.sourceWidth===source.surface.width&&cloneGrid.sourceHeight===source.surface.height&&JSON.stringify(result.sourceRegionOrigin)===JSON.stringify(domain.origin)&&retainedNativeBasisStatus({...policy,nativeBasis:'required',nativeBasisMutableParams:[]},{source,result},task).available;
  const classicalZoned=!!domain&&shape!=='identity'&&['tampering.copyMove.brisk','tampering.copyMove.orb','tampering.copyMove.akaze'].includes(task.operation)&&policy.kind==='retained'&&policy.strategy==='clones-classical';
  const nativeClassicalRetained=classicalZoned&&sameDomain&&classicalContextPreviewCandidate({output:result,source,domain,operation:task.operation,params:task.params});
  if(classicalZoned&&!nativeClassicalRetained)return null;
  const nativeMedianRetained=sameDomain&&policy.kind==='retained'&&policy.strategy==='median'&&['native-regions','membership'].includes(shape)&&medianContextPreviewCandidate({output:result,source,domain,params:task.params,backend:task.backend??'auto'})&&retainedNativeBasisStatus(policy,{source,result},task).available;
  const resamplingContext=sameDomain&&policy.kind==='retained'&&policy.strategy==='resampling'&&['native-regions','membership'].includes(shape)?resamplingContextPreviewContract({output:result,source,domain,task,field}):null;
  const nativeResamplingRetained=!!resamplingContext;
  const nativeSsgRetained=sameDomain&&policy.strategy==='ssg-localization'&&result?.data?.params?.algorithm==='SSG';
   if(nativeSsgRetained){const currentSource=source,currentResult=result,assertCurrent=()=>{checkAbort(signal);if(disposed||source!==currentSource||result!==currentResult)throw new EngineError('CANCELLED','SSG retained preview source or result changed.');};
    if(!currentSource||typeof engine.previewParameters!=='function')return null;
    return enqueue(async()=>{assertCurrent();const maxPixels=await previewPixelsBudget(40);assertCurrent();const args={output:currentResult,operation:task.operation,params:task.params,view:task.view,field,source:previewSource,signal},plan=planRetainedProxy({...args,maxSide:ADAPTIVE_PREVIEW_MAX_SIDE,maxPixels});if(!plan)return null;return retainedWorkspace(plan.pixels*40+65536,async()=>{const started=performance.now();try{
     const answer=await engine.previewParameters({...task,id:'ssg-parameter-preview-'+crypto.randomUUID(),imageId:currentSource.id},{preview:{maxSide:plan.side,maxPixels:plan.pixels,targetMs:50,presentationGrid:{width:plan.width,height:plan.height,step:plan.step,logicalWidth:plan.logicalWidth,logicalHeight:plan.logicalHeight}},signal});assertCurrent();if(!answer?.ssgMaskDraft)return null;
     const rendered=await renderRetainedPreview({...args,adaptivePlan:plan,ssgMaskDraft:answer.ssgMaskDraft,readSource:g=>engine.readDisplay({surfaceId:previewSource.id,revision:previewSource.revision,tile:g},{signal}).then(r=>r.pixels)});assertCurrent();return rendered&&{...rendered,...(domain?{sourceRegionDomain:domain,sourceRegionOrigin:[...domain.origin]}:{}),metrics:{...rendered.metrics,nativeAnalysisCalls:0,inferenceCalls:0,adaptivePreview:{token:plan.token,milliseconds:performance.now()-started,setupMilliseconds:0,cold:false,pixels:rendered.pixels.width*rendered.pixels.height}}};
    }catch(error){if(['PREVIEW_UNAVAILABLE','CACHE_MISS'].includes(retainedPreviewFailureCode(error)))return null;throw error;}});});
   }
   if(!['identity','rectangle'].includes(shape)&&!(shape==='membership'&&sameDomain&&task.operation==='inspection.histogram'&&policy.kind==='retained')&&!nativeGhostRetained&&!nativeGhostScientific&&!nativeSafireGrouping&&!nativeResearchView&&!nativeNoisesnifferRetained&&!nativeScopedPixel&&!nativeClonesView&&!nativeMedianRetained&&!nativeResamplingRetained&&!nativeClassicalRetained)return null;
  if(shape==='rectangle'||nativeScopedPixel||nativeSafireGrouping||nativeResearchView||nativeNoisesnifferRetained||nativeMedianRetained||nativeResamplingRetained||nativeClassicalRetained){const capabilities=(await engine.capabilities()).sourceRegions;try{assertSourceRegionOperation(task.operation,{shape,params:task.params,task,capabilities});}catch(error){if(error.code==='SOURCE_SCOPE_UNSUPPORTED')return null;throw error;}}
  if(nativeGhostScientific){const currentSource=source,currentResult=result,assertCurrent=()=>{checkAbort(signal);if(disposed||source!==currentSource||result!==currentResult)throw new EngineError('CANCELLED','Scoped Ghost source or result changed.');};return enqueue(async()=>held(await previewGhostContexts({engine,task,source:currentSource,domain,signal,assertCurrent,memoryBudgetBytes}),'ghost-hybrid'));}
  if(policy.kind==='retained'&&['safire-grouping','stereo-native-cache','zero-native-cache','noisesniffer-native-cache'].includes(policy.strategy)){
   const currentResult=result,currentSource=source,assertCurrent=()=>{checkAbort(signal);if(disposed||result!==currentResult||source!==currentSource)throw new EngineError('CANCELLED','Preview source or result changed.');};if(!currentResult||!currentSource||!sameDomain)return null;
   const maxPixels=await enqueue(()=>previewPixelsBudget(40));assertCurrent();const plan=planRetainedProxy({output:currentResult,operation:task.operation,params:task.params,view:task.view,field,source:previewSource,maxPixels});if(!plan)return null;
   try{return await enqueue(async()=>{
    assertCurrent();
    if(typeof engine.previewParameters!=='function')throw new EngineError('PREVIEW_UNAVAILABLE','This engine does not expose retained parameter previews.');
    return retainedWorkspace(plan.pixels*8+65536,async()=>{const started=performance.now();let rendered;
    {
     assertCurrent();const memory=(await engine.capabilities()).memory??{};assertCurrent();const budget=memory.budgetBytes??memoryBudgetBytes??64*1024**2,available=memory.policyAvailableBytes??Math.max(0,budget-(memory.retainedBytes??0)-(memory.cacheBytes??0)-(memory.activeReservationBytes??0)),maxWorkingBytes=Math.max(0,Math.floor(Math.min(budget/3,available))),targetMs=policy.targetMs??(policy.strategy==='safire-grouping'?200:50);
     const answer=await engine.previewParameters({id:'parameter-preview-'+crypto.randomUUID(),imageId:currentSource.id,operation:task.operation,params:task.params,view:task.view,backend:task.backend??'auto',...(task.workingDepth!==undefined?{workingDepth:task.workingDepth}:{}),...(domain?{sourceRegionDomain:domain}:{})},{preview:{maxSide:plan.side,maxPixels:plan.pixels,maxWorkingBytes,targetMs},signal});assertCurrent();
     const pixels=answer?.pixels;if(!pixels||pixels.format!=='rgb8'||!(pixels.data instanceof Uint8Array)||pixels.data.length!==pixels.width*pixels.height*3||pixels.width*pixels.height>plan.pixels||pixels.width>ADAPTIVE_PREVIEW_MAX_SIDE||pixels.height>ADAPTIVE_PREVIEW_MAX_SIDE)throw new EngineError('INVALID_INPUT','Retained preview exceeded its admitted transport frame.');
     rendered={...answer,exact:false,provisional:true,metrics:{...answer.metrics,adaptivePreview:{token:plan.token,milliseconds:performance.now()-started,setupMilliseconds:answer.metrics?.setupMilliseconds??0,cold:!!answer.metrics?.cold,pixels:pixels.width*pixels.height}}};
    }
    assertCurrent();return held(rendered,'native-postprocess');});
   });}catch(error){if(hasRetiringRetainedPreviewWorkspace())throw error;const code=retainedPreviewFailureCode(error);if(nativeNoisesnifferRetained&&['PREVIEW_UNAVAILABLE','CACHE_MISS'].includes(code))return null;if(policy.fallback!=='pixel-proxy'||!['PREVIEW_UNAVAILABLE','CACHE_MISS'].includes(code))throw error;}
  }
  if(policy.kind==='retained'&&policy.strategy==='histogram'&&result&&sameDomain){
   // A histogram gesture reads the retained native bins, never a pixel raster.
   // Keep its small summary workspace independent from image-preview budgets.
   const currentResult=result,currentSource=source,current=()=>!disposed&&result===currentResult&&source===currentSource;
   const assertCurrent=()=>{checkAbort(signal);if(!current())throw new EngineError('CANCELLED','Histogram source or result changed.');};
   return enqueue(async()=>{
    assertCurrent();
    return retainedWorkspace(65536,async()=>{assertCurrent();const answer=await renderRetainedPreview({output:currentResult,operation:task.operation,params:task.params,view:task.view,field,signal});assertCurrent();return held(answer&&{...answer,...(domain?{sourceRegionDomain:domain,sourceRegionOrigin:[...domain.origin]}:{})},'retained-tables');});
   });
  }
  if(policy.kind==='retained'&&policy.strategy==='ghosts'&&result&&sameDomain){
   const currentResult=result,currentSource=source,assertCurrent=()=>{checkAbort(signal);if(disposed||result!==currentResult||source!==currentSource)throw new EngineError('CANCELLED','Ghost source or result changed.');};
   return enqueue(async()=>{
    assertCurrent();const args={output:currentResult,operation:task.operation,params:task.params,view:task.view,field,signal},native=ghostSurfacePreviewContract(args),maxPixels=await previewPixelsBudget(native?.spatial?15:native?12:3,native?131072:65536);assertCurrent();const plan=planRetainedProxy({...args,maxPixels});if(!plan)return null;
    return retainedWorkspace(plan.pixels*3+65536,async()=>{let rendered;
    {
     assertCurrent();let answer;
     if(native){
      // Read only retained scalar/membership handles. Numeric RPCs deliberately
      // settle before checking cancellation, preserving the native result owner.
      ghostSurfacePreview??=createGhostSurfacePreview({readSource:(d,tile)=>engine.readDisplay({surfaceId:d.id,revision:d.revision,tile}).then(r=>r.pixels),readPlane:(d,rect)=>engine.readPlane({surfaceId:d.id,revision:d.revision,rect}),readMask:(d,rect)=>engine.readMask({surfaceId:d.id,revision:d.revision,rect}),reserve:(request,hooks)=>engine.reserveExternalCache?engine.reserveExternalCache(request,hooks):engine.reserveExternalMemory(request),release:held=>engine.releaseExternalCache?engine.releaseExternalCache(held.id):engine.releaseExternalMemory(held.id),...(engine.updateExternalCache?{updateReservation:(held,state)=>engine.updateExternalCache({id:held.id,...state})}:{})});
      answer=await ghostSurfacePreview.preview({...args,plan});
     }else answer=await renderRetainedPreview({...args,adaptivePlan:plan});
     assertCurrent();rendered=answer&&{...answer,...(domain?{sourceRegionDomain:domain,sourceRegionOrigin:[...domain.origin]}:{})};
    }
    assertCurrent();return held(rendered,'ghost-hybrid');});
   });
  }
  if(policy.kind==='retained'&&result&&sameDomain&&policy.fallback!=='pixel-proxy'&&!nativePca){
   const currentResult=result,currentSource=source,pcaModel=task.operation==='colors.pca'&&!(currentResult.data?.mean instanceof Float64Array)?currentResult.tables?.pca_model:null,pcaBinding=pcaModel?JSON.stringify(finalDepthSourceBinding(currentSource)):null,pcaGeneration=finalDepthBank.generation,assertCurrent=()=>{checkAbort(signal);if(disposed||result!==currentResult||source!==currentSource||pcaModel&&(finalDepthBank.generation!==pcaGeneration||JSON.stringify(finalDepthSourceBinding(currentSource))!==pcaBinding))throw new EngineError('CANCELLED','Retained preview source or result changed.');};
   // This preview borrows native data across queued source reads. Disposal must
   // wait for its owned lease, even after new work has been disabled.
   let complete;const done=new Promise(resolve=>complete=resolve);retainedPreviews.add(done);let lease,failure,failed=false;
   try{
    assertCurrent();const args={output:currentResult,operation:task.operation,params:task.params,view:task.view,field,source:previewSource,signal,...(nativeResamplingRetained?{resamplingContext,assertResamplingCurrent:assertCurrent}:{}),...(nativeMedianRetained?{medianSource:currentSource,medianDomain:domain,isCurrent:()=>!disposed&&source===currentSource&&result===currentResult}:{}),readTile:(display,tile)=>client.readTile(display,tile),readTable:(table,offset,length)=>client.readTable(table,offset,length)};
    if(nativeClassicalRetained)Object.assign(args,{classicalSource:currentSource,classicalDomain:domain,isCurrent:()=>!disposed&&result===currentResult&&source===currentSource&&!signal?.aborted});
    await enqueue(()=>drainRetainedPreviewWorkspaces());assertCurrent();
    const maxPixels=await enqueue(()=>{assertCurrent();return previewPixelsBudget(40,retainedPreviewWorkingBytes({maxSide:1,operation:task.operation,params:task.params,view:task.view,output:currentResult,medianContexts:nativeMedianRetained,classicalContexts:nativeClassicalRetained})-40+256*1024);});assertCurrent();
    if(policy.strategy==='clones'&&retainedNativeBasisStatus(policy,{source,result},task).available){
     await enqueue(()=>drainNativeClonePreviewLeases());assertCurrent();
     const fullPixels=await enqueue(()=>previewPixelsBudget(40,65536));assertCurrent();
     try{
      const exact=await nativeClonePreview({task,field,source:previewSource,maxPixels:fullPixels,signal,
       isCurrent:()=>!disposed&&source===currentSource&&result===currentResult&&!signal?.aborted,
       // The temporary owner and its admitted RGB lease stay live until this
       // bounded read settles. Aborting a readDisplay RPC destroys the Worker
       // and its retained scientific basis; publication checks cancellation next.
       renderRetained:updateRetained,readDisplay:(display,tile)=>engine.readDisplay({surfaceId:display.id,revision:display.revision,tile:{x:tile.x,y:tile.y,w:tile.width,h:tile.height,step:tile.step}}),
       reserve:bytes=>enqueue(async()=>{assertCurrent();const held=await engine.reserveExternalMemory({bytes});nativeClonePreviewLeases.set(held.id,{lease:held,retiring:false});return held;}),
       release:held=>{const record=nativeClonePreviewLeases.get(held.id);if(record)record.retiring=true;return enqueue(()=>releaseNativeClonePreviewLease(held));}});
      assertCurrent();if(exact)return exact;
     }catch(error){if(nativeClonePreviewLeases.size||!['MEMORY_LIMIT','CACHE_MISS','PREVIEW_UNAVAILABLE'].includes(error?.code))throw error;}
    }
    const plan=planRetainedProxy({...args,maxPixels});if(!plan)return null;
    lease=await enqueue(async()=>{assertCurrent();const held=await engine.reserveExternalMemory({bytes:retainedPreviewWorkingBytes({plan,operation:task.operation,params:task.params,view:task.view,output:currentResult,medianContexts:nativeMedianRetained,classicalContexts:nativeClassicalRetained})});retainedParameterPreviewLeases.set(held.id,{lease:held,retiring:false});return held;});assertCurrent();
    let modelPage,modelData;
    try{
     if(pcaModel){
      if(pcaModel.format!=='float64-table'||pcaModel.rowCount!==5||pcaModel.columns?.join(',')!=='B,G,R')throw new EngineError('INVALID_RESULT','The retained PCA model table is invalid.');
      assertCurrent();modelPage=await client.readTable(pcaModel,0,5);assertCurrent();const values=modelPage?.data;
      if(!(values instanceof Float64Array)||modelPage.offset!==0||modelPage.length!==5||values.length!==15||!values.every(Number.isFinite))throw new EngineError('INVALID_RESULT','The retained PCA model is incomplete.');
      modelData={...currentResult.data,mean:values.subarray(0,3),eigenvectors:values.subarray(3,12),eigenvalues:values.subarray(12,15)};args.output={...currentResult,data:modelData};
     }
     const answer=await renderRetainedPreview({...args,adaptivePlan:plan});assertCurrent();
     return held(answer&&{...answer,...(domain?{sourceRegionDomain:domain,sourceRegionOrigin:[...domain.origin]}:{})},'retained-tables');
    }finally{if(modelData)modelData.mean=modelData.eigenvectors=modelData.eigenvalues=null;if(modelPage)modelPage.data=null;}
   }catch(error){failed=true;failure=error;throw error;}finally{
    try{if(lease){const cleanup=queue.then(()=>releaseRetainedParameterPreviewLease(lease));queue=cleanup.catch(()=>{});try{await cleanup;}catch(error){if(!failed)throw error;try{if(Object.isExtensible(failure))failure.cleanupErrors=[...(failure.cleanupErrors??[]),error];}catch{}}}if(!failed)assertCurrent();}
    finally{retainedPreviews.delete(done);complete();}
   }
  }
  if(policy.kind!=='pixel-proxy'&&policy.fallback!=='pixel-proxy'&&!nativePca)return null;
  if(shape!=='identity'&&extras.reference)return null;
  parameterReferenceInput=extras.reference;
  await ensureParameterPreview(domain,nativeScopedPixel,signal,task);
  let proxyTask=task;
  if(task.params?.recompression?.codec==='source'){
   const selected=await resolveRecompressionPlan(task.params,{provenance:source?.provenance,blob:sourceInput?.blob},{signal});checkAbort(signal);
   proxyTask={...task,params:{...task.params,recompression:{...task.params.recompression,codec:selected.stage.codec,lossless:selected.stage.lossless}}};
  }
  const answer=await parameterPreview.preview({...proxyTask,initialPixelMs:sameDomain?miniPreviewPixelTime(proxyTask,viewResult):undefined,...(source?.nativeSurface&&proxyTask.workingDepth===undefined?{workingDepth:source.workingDepth??16}:{}),field,...(adaptiveFeedback?{adaptiveFeedback}:{}),...(previewControl?{previewControl}:{}),sourceIdentity:domain?[source?.sha256??source?.id,domain.fingerprint]:source?.sha256??source?.id,logicalWidth:domain?.width??source?.surface.width,logicalHeight:domain?.height??source?.surface.height,signal});let published=false;try{const output=held(answer?{...answer,...(domain?{sourceRegionDomain:domain,sourceRegionOrigin:[...domain.origin]}:{})}:null,task.operation==='jpeg.ghosts'?'ghost-hybrid':'derived-pixel');published=true;return output;}finally{if(!published&&nativePreviewAnswerOwned(answer))await retireNativePreviewAnswer(answer);}
 }
 function parameterPreviewWorkerBudget(memory){const total=memory.budgetBytes??memoryBudgetBytes??256*1024**2,available=Math.max(0,total-(memory.retainedBytes??0)-(memory.cacheBytes??0)-(memory.activeReservationBytes??0)-(memory.knownHeapCapacityBytes??0)-256*1024);return Math.floor(Math.min(512*1024**2,available/1.4)/(16*1024**2))*(16*1024**2);}
 async function ensureParameterPreview(domain,nativeScopedPixel,signal,task){
  const native=task?.operation==='ela.bitrate'||!!source?.nativeSurface&&(task?.workingDepth??source.workingDepth??16)===16&&native16ParameterProxyAdmitted(task?.operation,task?.params,source?.precisionCapabilities,domain?sourceRegionDomainShape(domain):'identity'),original=source,key=JSON.stringify([source?.id,source?.sha256,domain?.fingerprint??null,...(native?[task?.operation==='ela.bitrate'?'native8-elabitrate':'native16']:[])]);if(parameterPreviewKey!==key){await clearParameterPreview();checkAbort(signal);parameterPreviewKey=key;}
  let previewWorkerBudget;if(!parameterPreview&&!native){let m=(await engine.capabilities()).memory??{};checkAbort(signal);previewWorkerBudget=parameterPreviewWorkerBudget(m);if(finalDepthBank.hasInactive&&previewWorkerBudget<512*1024**2){await finalDepthBank.retireInactive('preview-worker-admission');checkAbort(signal);m=(await engine.capabilities()).memory??{};checkAbort(signal);previewWorkerBudget=parameterPreviewWorkerBudget(m);}if(previewWorkerBudget<64*1024**2)throw new EngineError('PREVIEW_UNAVAILABLE','The native result leaves no admitted preview-worker workspace.');}
  parameterPreview??=createParameterPreview({engineFactory:engine[PREVIEW_WORKER_SLOT],memoryBudgetBytes:previewWorkerBudget,sourceRegions:nativeScopedPixel,...(native?{nativePreview:(request,{signal})=>enqueue(()=>produceAdmittedNativePreview(request,{signal},original,domain))}:{}),readSource:request=>parameterSource(request,false,domain),readReference:request=>parameterSource(request,true),reserve:({bytes,label},{onReclaim}={})=>enqueue(()=>engine.reserveExternalCache?engine.reserveExternalCache({bytes,label},{onReclaim}):engine.reserveExternalMemory({bytes})),release:lease=>engine.releaseExternalCache?engine.releaseExternalCache(lease.id):engine.releaseExternalMemory(lease.id),...(engine.updateExternalCache?{updateReservation:updateParameterPreviewReservation}:{})});

  return parameterPreview;
 }
 async function prepareParameterPreview(task,{expectedResult,isCurrent,signal,warmSource=false}={}){
  if(finalDepthBank.hasPendingRetirement)await finalDepthBank.drain();
  if(!parameterPreviewPreparation(task?.operation)||typeof isCurrent!=='function')return{prepared:false,reason:'unqualified-operation-or-adoption'};
  const currentSource=source,currentResult=result,current=()=>!disposed&&source===currentSource&&!!currentSource&&result===currentResult&&expectedResult===currentResult&&!!currentResult&&currentResult.operation===task.operation&&isCurrent();
  if(!current())return{prepared:false,reason:'not-current'};
  try{
   const prepared=await enqueue(async()=>{checkAbort(signal);if(!current())return null;const submitted=await sourceRegionTask(task,{}, {signal});if(!current())return null;const domain=submitted.sourceRegionDomain,shape=domain?sourceRegionDomainShape(domain):'identity';if(!['identity','rectangle','native-regions','membership'].includes(shape)||(currentResult.sourceRegionDomain?.fingerprint??null)!==(domain?.fingerprint??null))return null;return{task:submitted,domain,scoped:['native-regions','membership'].includes(shape)};});
   if(!prepared||!current())return{prepared:false,reason:'not-current-or-unqualified-domain'};
   const owner=await ensureParameterPreview(prepared.domain,prepared.scoped,signal,prepared.task);if(!current())return{prepared:false,reason:'not-current'};
   return await owner.prepare({signal,isCurrent:current,warmSource,request:{initialPixelMs:miniPreviewPixelTime(prepared.task,currentResult),operation:prepared.task.operation,params:prepared.task.params,view:prepared.task.view,backend:prepared.task.backend??'auto',...(prepared.task.workingDepth!==undefined?{workingDepth:prepared.task.workingDepth}:{}),sourceIdentity:prepared.domain?[currentSource.sha256??currentSource.id,prepared.domain.fingerprint]:currentSource.sha256??currentSource.id,logicalWidth:prepared.domain?.width??currentSource.surface.width,logicalHeight:prepared.domain?.height??currentSource.surface.height}});
  }catch(error){if(error?.code==='MEMORY_LIMIT')return{prepared:false,reason:'budget',code:error.code};if(error?.code==='CANCELLED')return{prepared:false,reason:'not-current',code:error.code};throw error;}
 }
  // A prepared download can own its file while native export inputs have
  // already retired. Only this existing ACK may rearm the optional UI worker.
  function watchParameterExportRetirement(owner,expectedSource,expectedResult){
   if(typeof onParameterExportRetired!=='function'||!parameterPreview||!expectedSource||!expectedResult)return;
   void owner.closed.then(()=>{
    if(!disposed&&source===expectedSource&&result===expectedResult)onParameterExportRetired({client,source:expectedSource,result:expectedResult});
   }).catch(()=>{console.warn('Optional parameter worker preparation after export was unavailable.');});
  }
  async function segmentationModel(variant){
  segmentationModels??=await individualModels();const model=segmentationModels.segmentation?.[variant];
  if(!model)throw new EngineError('MODEL_UNAVAILABLE','Segmentation model is not configured.',{details:{variant}});
  return {...resolve(model),variant};
 }
 async function configure(operation,params={}){
  if(operation==='ai.generation.detect'){
   const caps=await engine.capabilities();checkAbort(controller?.signal);
   if(!caps.operations?.find(value=>value.id===operation)?.configured){
    const configuration=await aiDetectorConfiguration({url:asset('ai-detectors/model-manifest.json'),signal:controller?.signal});checkAbort(controller?.signal);
    await configureAiDetectors(engine,{...configuration,modelBaseUrl:asset('ai-detectors/'),ortModuleUrl:new URL('./unified-engine/vendor/d2prl/ort.wasm.min.mjs',import.meta.url).href,ortWasmPaths:new URL('./unified-engine/vendor/d2prl/',import.meta.url).href,ortGpuModuleUrl:new URL('./unified-engine/vendor/segmentation/ort.bounded-cache.min.mjs',import.meta.url).href,ortGpuWasmPaths:new URL('./unified-engine/vendor/segmentation/',import.meta.url).href},hooks());
   }
  }

  if(operation==='ai.clones.d2prl'&&!d2Loaded){await engine.loadD2prlModel({...D2PRL_MODEL_IDENTITY,url:asset('d2prl/model.json')},hooks());d2Loaded=true;}
  const needsOcr=operation==='tampering.copyMove.sparse'&&params.algorithm==='SIFT + G2NN + RANSAC + Panels + Text';
  if((operation.startsWith('ai.sources.')||operation.startsWith('ai.localization.')||operation==='tampering.copyMove.sparse')&&(!m3Loaded||needsOcr&&!m3OcrLoaded)){
   const manifest=await individualModels();let language;
   // Learned matching and ordinary SIFT do not use OCR. Fetch it only for the
   // requested Panels + Text pass; a failed fetch leaves the image intact.
   if(needsOcr){
    const requestedUrl=asset('ocr/eng.traineddata'),response=await fetch(requestedUrl,{signal:controller?.signal});
    if(!response.ok)throw new EngineError('ASSET_HTTP','OCR dependency could not load.',{details:{requestedUrl,receivedUrl:response.url||requestedUrl,status:response.status,file:'ocr/eng.traineddata',sha256:deployment.englishSha256}});
    language={data:new Uint8Array(await response.arrayBuffer()),sha256:deployment.englishSha256};
   }
   await engine.loadM3Models({models:resolve(manifest.m3),...(language?{language}:{})},hooks());m3Loaded=true;m3OcrLoaded=!!language;
  }
  if(operation==='various.median'&&!median){const manifest=await individualModels();if(!manifest.median)throw Error('Choisissez un modèle médian XGBoost.');const response=await fetch(asset(manifest.median.url),{signal:controller?.signal});if(!response.ok)throw Error('Modèle médian absent.');await engine.loadMedianModel({id:'median-model',blob:await response.blob()},hooks());median='median-model';}
 }
 async function clonePixels(display,tile,{assertCurrent=()=>{}}={}){
  assertCurrent();
  if(!source&&sourceInput){await restoreCanonicalSource();}
  if(display.cloneWindowPlacement){
   if(display.cloneWindowSourceSha256&&source?.sha256!==display.cloneWindowSourceSha256)throw new EngineError('CACHE_MISS','The independent window belongs to another Original image.');
   const checked=async work=>{assertCurrent();const value=await work();assertCurrent();return value;};return cloneWindowPresenter.render(display,tile,{compose:composeCloneFrame,readField:(key,local)=>checked(async()=>{const d=display.cloneFields[key];return(await engine.readDisplay({surfaceId:d.id,revision:d.revision,tile:local,render:{range:d.range??[0,1]}},hooks())).pixels;}),readOriginal:window=>checked(async()=>(await engine.readDisplay({surfaceId:source.surface.id,revision:source.surface.revision,tile:window},hooks())).pixels)});
  }
  const field=display.cloneView==='overlay'?'map':display.cloneView;
  const read=async key=>{
   assertCurrent();if(display.m2Result){const value=await sampleCloneField(m2,display,key,tile);assertCurrent();return value;}
   const d=display.cloneFields[key],p=(await engine.readDisplay({surfaceId:d.id,revision:d.revision,tile,render:{range:d.range??[0,1]}},hooks())).pixels;assertCurrent();
   return Float32Array.from({length:p.width*p.height},(_,i)=>p.data[i*3]/255);
  };
  const values=await read(field),support=display.cloneFields.analyzed?await read('analyzed'):null;
  const mask=display.cloneView==='overlay'&&display.cloneMasked?await read('mask'):null;
  // D2 strict fields are local to the admitted source crop. Its owned RGB
  // handle applies the same Original offset as the native projected fields.
  const baseSource=display.sourceRegionSourceSurface??source.surface;
  if(display.sourceRegionSourceSurface&&(baseSource.width!==display.width||baseSource.height!==display.height))throw new EngineError('CACHE_MISS','The retained D2PRL source crop differs from its native field grid.');
  assertCurrent();const base=display.cloneView==='mask'?null:(await engine.readDisplay({surfaceId:baseSource.id,revision:baseSource.revision,tile},hooks())).pixels.data;
  assertCurrent();
  return composeCloneFrame({width:Math.ceil(tile.w/(tile.step??1)),height:Math.ceil(tile.h/(tile.step??1)),values,support,mask,base,view:display.cloneView,masked:display.cloneMasked});
 }
 async function biomePixels(display,window,sampled=false){
  if(!source&&sourceInput){await restoreCanonicalSource();}if(!source)throw new EngineError('CACHE_MISS','The original biome source is unavailable.');
  const original={width:source.surface.width,height:source.surface.height,sha256:source.sha256};if(display.width!==original.width||display.height!==original.height)throw new EngineError('INVALID_INPUT','Biome presentation dimensions differ from the original image.');
  const step=sampled?window.step??1:1,width=sampled?Math.ceil(window.w/step):window.width,height=sampled?Math.ceil(window.h/step):window.height,bytes=biomePresentationWorkingBytes(width,height,original.width,original.height,{scoped:!!display.biomePresentation.scope}),lease=await engine.reserveExternalMemory({bytes});
  try{const args={surfaceId:source.surface.id,revision:source.surface.revision,...(sampled?{tile:window}:{rect:window})},base=(await engine[sampled?'readDisplay':'readPixels'](args,hooks())).pixels;return composeBiomeWindow(base,display.biomePresentation.groups,window,{scope:display.biomePresentation.scope,source:original,signal:controller?.signal});}
  finally{await engine.releaseExternalMemory(lease.id);}
 }
 async function clearResponseProxy(){const old=responseProxy;if(old){await releaseRetainedParameterPreviewLease(old.lease);if(responseProxy===old)responseProxy=null;}}
 async function prepareResponseProxy(display){
  await drainRetainedPreviewWorkspaces();
  const p=display.comprintPresentation??display.dtdPresentation;if(!p)return null;
  const score=p.score,side=display.adaptivePreview?.token?.side??128;
  if(!source&&sourceInput){await restoreCanonicalSource();}
  const baseSource=responseSourceSurface(display,source?.surface),key=responseProxyKey(display,baseSource,side);
  if(responseProxy?.key===key)return responseProxy;
  await clearResponseProxy();
  const step=Math.max(1,Math.ceil(Math.max(display.width,display.height)/side)),tile={x:0,y:0,w:display.width,h:display.height,step},g=displayGeometry(display,tile),comprint=!!display.comprintPresentation,valueBytes=comprint?8:4,span=(g.width-1)*step+1;
  const lease=await engine.reserveExternalMemory({bytes:g.width*g.height*(valueBytes+6)+span*valueBytes});retainedParameterPreviewLeases.set(lease.id,{lease,retiring:false});let retained=false;
  try{
   const values=comprint?new Float64Array(g.width*g.height):new Float32Array(g.width*g.height),[lo,hi]=comprint?score.range??[0,1]:[0,1];
   for(let y=0;y<g.height;y++){
    checkAbort(controller?.signal);const answer=await engine.readPlane({surfaceId:score.id,revision:score.revision,rect:{x:0,y:y*step,width:span,height:1}},hooks());
    for(let x=0;x<g.width;x++){const value=answer.plane.data[x*step],level=Number.isFinite(value)?Math.round(Math.max(0,Math.min(1,(value-lo)/(hi-lo||1)))*255):NaN;values[y*g.width+x]=comprint?(Number.isFinite(value)?Math.round(value):NaN):lo+level/255*(hi-lo||1);}
   }
   const base=(await engine.readDisplay({surfaceId:baseSource.id,revision:baseSource.revision,tile},hooks())).pixels.data;
   responseProxy={key,width:g.width,height:g.height,step,values,base,lease};retained=true;return responseProxy;
  }finally{if(!retained)await releaseRetainedParameterPreviewLease(lease);}
 }
 async function responseProxyPixels(display,tile){
  const proxy=await prepareResponseProxy(display),g=displayGeometry(display,tile),comprint=!!display.comprintPresentation,p=display.comprintPresentation??display.dtdPresentation,overlay=p.mode.endsWith('overlay');
  if(g.width>ADAPTIVE_PREVIEW_MAX_SIDE||g.height>ADAPTIVE_PREVIEW_MAX_SIDE)throw new EngineError('INVALID_INPUT','Response preview exceeds its bounded grid.');
  return serialRetainedPreviewWorkspace(g.width*g.height*((comprint?8:4)+3+(overlay?3:0)),async()=>{
   const values=comprint?new Float64Array(g.width*g.height):new Float32Array(g.width*g.height),base=overlay?new Uint8Array(g.width*g.height*3):undefined;
   for(let y=0;y<g.height;y++)for(let x=0;x<g.width;x++){const px=Math.min(proxy.width-1,Math.round((g.x+x*g.step)/proxy.step)),py=Math.min(proxy.height-1,Math.round((g.y+y*g.step)/proxy.step)),from=py*proxy.width+px,to=y*g.width+x;values[to]=proxy.values[from];if(base)base.set(proxy.base.subarray(from*3,from*3+3),to*3);}
   const cutoff=comprint?Math.round(Math.max(0,p.threshold??0)):displayThresholdForProxy(p.threshold,DEFAULT_DTD_THRESHOLD);
   return comprint?comprintFrame(g.width,g.height,values,{range:p.score.range,mode:p.mode,opacity:p.opacity,threshold:cutoff,base}):dtdFrame(g.width,g.height,values,{opacity:p.opacity,threshold:cutoff,base});
  });
 }
 const displayThresholdForProxy=(value,fallback)=>Math.round((Number.isFinite(value)?value:fallback)*255)/255;
 async function activationPixels(display,tile){
  const g=displayGeometry(display,tile),comprint=!!display.comprintPresentation,presentation=display.comprintPresentation??display.dtdPresentation,score=presentation.score,overlay=presentation.mode.endsWith('overlay'),valueBytes=comprint?8:4;
  if(overlay&&!source&&sourceInput){await restoreCanonicalSource();}
  const baseSource=overlay?responseSourceSurface(display,source?.surface):null;
  const span=(g.width-1)*g.step+1,rows=g.step===1?Math.max(1,Math.min(32,Math.floor(1024**2/(span*valueBytes)))):1;
  const lease=await engine.reserveExternalMemory({bytes:g.width*g.height*(valueBytes+3+(overlay?3:0))+span*rows*valueBytes});
  try{
   const values=comprint?new Float64Array(g.width*g.height):new Float32Array(g.width*g.height);
   for(let row=0;row<g.height;row+=rows){
    checkAbort(controller?.signal);const count=Math.min(rows,g.height-row),rect={x:g.x,y:g.y+row*g.step,width:span,height:count},part=await engine.readPlane({surfaceId:score.id,revision:score.revision,rect},hooks());
    for(let y=0;y<count;y++)for(let x=0;x<g.width;x++)values[(row+y)*g.width+x]=part.plane.data[y*span+x*g.step];
   }
   const base=overlay?(await engine.readDisplay({surfaceId:baseSource.id,revision:baseSource.revision,tile},hooks())).pixels.data:undefined;
   return comprint?comprintFrame(g.width,g.height,values,{base,opacity:presentation.opacity,threshold:presentation.threshold,mode:presentation.mode,range:score.range}):dtdFrame(g.width,g.height,values,{base,opacity:presentation.opacity,threshold:presentation.threshold});
  }finally{await engine.releaseExternalMemory(lease.id);}
 }
 async function truforPalettePixels(display,tile){
  const g=displayGeometry(display,tile),bytes=g.width*g.height*7+m2.ready.windowBytes,lease=await m2.reserveExternalMemory({bytes});
  try{const values=await sampleCloneField(m2,{...display,cloneFields:display.truforFields},'map',tile);return truforHeatFrame(g.width,g.height,values);}
  finally{await m2.releaseExternalMemory(lease.id);}
 }
 async function clearRitaProxy(){const old=ritaProxy;if(old){await releaseRetainedParameterPreviewLease(old.lease);if(ritaProxy===old)ritaProxy=null;}}
 function ritaResultId(display){
  const id=display.ritaPresentation?.score?.m2Result??display.m2Result;
  if(!m2||!id||result?.m2Result?.id!==id)throw new EngineError('CACHE_MISS','The native RITA result is unavailable.');
  if(display.width!==result.m2Result.width||display.height!==result.m2Result.height||display.ritaPresentation?.score?.field!=='map')throw new EngineError('INVALID_INPUT','RITA display geometry or score identity differs from the native result.');
  return id;
 }
 const ritaWindowElements=()=>Math.max(1,Math.floor(Math.min(4*1024**2,m2.ready.windowBytes)/4));
 // Retained scores are sampled through bounded contiguous strips. Wide or
 // sparse requests also split horizontally; no numeric RPC exceeds 4 MiB.
 async function readRitaValues(display,g){
  const id=ritaResultId(display);if(result?.data?.metadata?.fragmented)return readRitaStrictProjection({width:display.width,height:display.height,pixels:result.data.pixelCount,fragments:result.data.metadata.fragments,windowBytes:m2.ready.windowBytes,readArray:(key,offset,count)=>m2.readArray(id,key,offset,count)},{x:g.x,y:g.y,w:g.w,h:g.h,step:g.step},{signal:controller?.signal});
  const out=new Float32Array(g.width*g.height),limit=ritaWindowElements(),span=(g.width-1)*g.step+1,field=display.ritaPresentation.score.field??'map';
  const read=async(offset,length)=>{const values=await m2.readArray(id,field,offset,length);if(!(values instanceof Float32Array)||values.length!==length)throw new EngineError('INVALID_INPUT','Invalid native RITA score window.');return values;};
  for(let row=0;row<g.height;){
   checkAbort(controller?.signal);
   if(span<=limit){
    const count=Math.min(g.height-row,Math.max(1,Math.floor((limit-span)/(display.width*g.step))+1)),length=(count-1)*g.step*display.width+span,values=await read((g.y+row*g.step)*display.width+g.x,length);
    for(let y=0;y<count;y++)for(let x=0;x<g.width;x++)out[(row+y)*g.width+x]=values[y*g.step*display.width+x*g.step];
    row+=count;
   }else{
    const columns=Math.max(1,Math.floor((limit-1)/g.step)+1);
    for(let x=0;x<g.width;x+=columns){const count=Math.min(columns,g.width-x),values=await read((g.y+row*g.step)*display.width+g.x+x*g.step,(count-1)*g.step+1);for(let at=0;at<count;at++)out[row*g.width+x+at]=values[at*g.step];}
    row++;
   }
  }
  return out;
 }
 async function ensureRitaSource(display){
  if(!source&&sourceInput){await restoreCanonicalSource();}
  const base=result?.sourceRegionSourceSurface??source?.surface;if(!base||base.width!==display.width||base.height!==display.height)throw new EngineError('CACHE_MISS','The original RITA image is unavailable.');return base;
 }
 async function prepareRitaProxy(display){
  await drainRetainedPreviewWorkspaces();
  const id=ritaResultId(display),side=display.adaptivePreview?.token?.side??128,key=id+':'+display.ritaPresentation.score.revision+':'+side;
  if(ritaProxy?.key===key)return ritaProxy;
  await clearRitaProxy();const baseSource=await ensureRitaSource(display);
  const step=Math.max(1,Math.ceil(Math.max(display.width,display.height)/side)),tile={x:0,y:0,w:display.width,h:display.height,step},g=displayGeometry(display,tile),count=g.width*g.height;
  // Retain the tiny score/base proxy and admit the RGB frame workspace once.
  // The dragging path below performs no worker messages or budget RPCs.
  const lease=await engine.reserveExternalMemory({bytes:count*13});retainedParameterPreviewLeases.set(lease.id,{lease,retiring:false});let transient,numeric,numericRecord,retained=false;
  try{
   transient=await engine.reserveExternalMemory({bytes:count*4});retainedParameterPreviewLeases.set(transient.id,{lease:transient,retiring:false});numeric=await m2.reserveExternalMemory({bytes:ritaWindowElements()*4});numericRecord={owner:m2,lease:numeric,retiring:false};ritaNumericPreviewLeases.set(numeric.id,numericRecord);
   const values=await readRitaValues(display,g),levels=new Uint8Array(count),validity=new Uint8Array(count);
   for(let i=0;i<count;i++)if(Number.isFinite(values[i])){validity[i]=1;levels[i]=Math.round(Math.max(0,Math.min(1,values[i]))*255);}
   const base=(await engine.readDisplay({surfaceId:baseSource.id,revision:baseSource.revision,tile},hooks())).pixels.data;
   ritaProxy={key,width:g.width,height:g.height,step,levels,validity,base,lease};retained=true;return ritaProxy;
  }finally{const failures=[];if(numericRecord)try{await releaseRitaNumericPreviewLease(numericRecord);}catch(e){failures.push(e);}if(transient)try{await releaseRetainedParameterPreviewLease(transient);}catch(e){failures.push(e);}if(!retained)try{await releaseRetainedParameterPreviewLease(lease);}catch(e){failures.push(e);}if(failures.length)throw failures[0];}
 }
 async function ritaProxyPixels(display,tile){
  const proxy=await prepareRitaProxy(display),g=displayGeometry(display,tile),p=display.ritaPresentation;
  if(g.width>ADAPTIVE_PREVIEW_MAX_SIDE||g.height>ADAPTIVE_PREVIEW_MAX_SIDE)throw new EngineError('INVALID_INPUT','RITA preview exceeds its bounded grid.');
  if(g.x===0&&g.y===0&&g.step===proxy.step&&g.width===proxy.width&&g.height===proxy.height)return ritaFrame(g.width,g.height,proxy.levels,{base:p.mode==='overlay'?proxy.base:undefined,validity:proxy.validity,quantized:true,mode:p.mode,threshold:ritaDisplayThreshold(p.threshold),opacity:p.opacity});
  const count=g.width*g.height,levels=new Uint8Array(count),validity=new Uint8Array(count),base=p.mode==='overlay'?new Uint8Array(count*3):undefined;
  for(let y=0;y<g.height;y++)for(let x=0;x<g.width;x++){const px=Math.min(proxy.width-1,Math.round((g.x+x*g.step)/proxy.step)),py=Math.min(proxy.height-1,Math.round((g.y+y*g.step)/proxy.step)),from=py*proxy.width+px,to=y*g.width+x;levels[to]=proxy.levels[from];validity[to]=proxy.validity[from];if(base)base.set(proxy.base.subarray(from*3,from*3+3),to*3);}
  return ritaFrame(g.width,g.height,levels,{base,validity,quantized:true,mode:p.mode,threshold:ritaDisplayThreshold(p.threshold),opacity:p.opacity});
 }
 async function ritaPixels(display,tile){
  ritaResultId(display);const g=displayGeometry(display,tile),p=display.ritaPresentation,overlay=p.mode==='overlay',lease=await engine.reserveExternalMemory({bytes:g.width*g.height*(overlay?10:7)});let numeric;
  try{
   numeric=await m2.reserveExternalMemory({bytes:ritaWindowElements()*4});const values=await readRitaValues(display,g);
   const baseSource=overlay?await ensureRitaSource(display):null;
   const base=overlay?(await engine.readDisplay({surfaceId:baseSource.id,revision:baseSource.revision,tile},hooks())).pixels.data:undefined;
   return ritaFrame(g.width,g.height,values,{base,mode:p.mode,threshold:p.threshold,opacity:p.opacity});
  }finally{if(numeric)await m2.releaseExternalMemory(numeric.id);await engine.releaseExternalMemory(lease.id);}
 }
 async function retainedPixels(display,tile){
  const cells=Math.ceil(tile.w/(tile.step??1))*Math.ceil(tile.h/(tile.step??1)),lease=await engine.reserveExternalMemory({bytes:cells*64+65536});
  try{if(display.ocrPresentation)return await renderOcrWindow(display,tile,(source,tile)=>engine.readDisplay({surfaceId:source.id,revision:source.revision,tile},hooks()).then(answer=>answer.pixels));const {renderRetainedWindow}=retainedViews??await retainedRenderers();return await renderRetainedWindow({display,tile,readSource:request=>{const base=display.sourceRegionSourceSurface??result?.sourceRegionSourceSurface??source.surface;return engine.readDisplay({surfaceId:base.id,revision:base.revision,tile:request}).then(answer=>answer.pixels);}});}
  finally{await engine.releaseExternalMemory(lease.id);}
 }
 async function pixels(display,rect){
  if(display.retainedParameterView)return retainedPixels(display,{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1});
  if(display.responsePreview)throw new EngineError('INVALID_INPUT','A transient preview cannot be exported.');
  if(display.ritaPresentation)return ritaPixels(display,{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1});
  if(display.dtdPresentation||display.comprintPresentation)return activationPixels(display,{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1});
  if(display.truforPalette)return truforPalettePixels(display,{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1});
  if(display.biomePresentation)return biomePixels(display,rect);
  if(display.cloneView)return clonePixels(display,{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1});
  if(sourceAliases.has(display.id)){if(!source&&sourceInput){await restoreCanonicalSource();}if(source)display=source.surface;}
  if(display.m2Result){const frame=await m2.renderWindow(display.m2Result,display.view,rect);try{const data=new Uint8Array(frame.bytes);for(let at=0;at<data.length;at+=m2.ready.windowBytes)data.set(await m2.readExport(frame.id,at,Math.min(m2.ready.windowBytes,data.length-at)),at);return {width:frame.width,height:frame.height,format:'rgb8',data};}finally{await m2.releaseExport(frame.id);}}
  if(display.pixels){const input=display.pixels,data=new Uint8Array(rect.width*rect.height*3);for(let y=0;y<rect.height;y++)data.set(input.data.subarray(((y+rect.y)*input.width+rect.x)*3,((y+rect.y)*input.width+rect.x+rect.width)*3),y*rect.width*3);return {width:rect.width,height:rect.height,format:'rgb8',data};}
  const input={surfaceId:display.id,revision:display.revision,rect};
  if(display.format==='rgb8')return (await engine.readPixels(input,hooks())).pixels;
  if(display.format==='rgb16')return (await engine.readDisplay({surfaceId:display.id,revision:display.revision,tile:{x:rect.x,y:rect.y,w:rect.width,h:rect.height,step:1}},hooks())).pixels;
  const read=display.format==='mask8'?await engine.readMask(input,hooks()):display.format==='rgb-flags8'?await engine.readFlags(input,hooks()):await engine.readPlane(input,hooks());
  const plane=read.plane??read.mask??read.flags??read.pixels,values=plane.data;const data=new Uint8Array(rect.width*rect.height*3),[lo,hi]=display.range??[0,1];
  for(let i=0;i<rect.width*rect.height;i++){if(display.format==='rgb-flags8'){for(let c=0;c<3;c++)data[i*3+c]=values[i*3+c]?255:0;}else{const value=display.format==='mask8'?(values[i]?255:0):Math.max(0,Math.min(255,Math.round((values[i]-lo)/(hi-lo||1)*255)));data.fill(value,i*3,i*3+3);}}return {width:rect.width,height:rect.height,format:'rgb8',data};
 }
 async function stream(descriptor,sink,owner){
  owner.after(async()=>{const ack=await engine.releaseExport(descriptor.id);if(sink.acceptArchive&&(ack===false||ack===0))throw new EngineError('STORAGE_IO','Export release refused.');});
  if(sink.acceptArchive?.(descriptor))return;
  for(let offset=0;offset<descriptor.byteLength;offset+=1024**2){const {bytes}=await engine.readExport({exportId:descriptor.id,revision:descriptor.revision,offset,length:Math.min(1024**2,descriptor.byteLength-offset)},hooks());await sink.write(bytes);}}
   async function updateRetained(task,{isCurrent=()=>true,field,signal,onRetainedResult,temporaryD2=false}={}){
   // Normalize only the hidden default alias to this client's loaded handle.
   if(task.operation==='various.median'&&task.params?.modelId===''&&median==='median-model')task={...task,params:{...task.params,modelId:median}};
   const policy=parameterPreviewPolicy(task.toolId??task.operation,field??'',task.params);
   // Cancellation may clear the engine source and every retained owner.
   // Decline reuse; the ordinary native run reloads the same Original and
   // validates its zones. A live retained owner still validates its domain.
   const d2Refilter=task.operation==='ai.clones.d2prl'&&policy.strategy==='d2prl-refilter',safireGrouping=policy.strategy==='safire-grouping',nativeTables=['median','clones'].includes(policy.strategy);
   if(temporaryD2&&!d2Refilter)throw new EngineError('INVALID_INPUT','Only a retained D2PRL refilter may be a temporary non-publishing transaction.');
   if(policy.strategy!=='ssg-localization'&&!safireGrouping&&!nativeTables&&!d2Refilter)return enqueue(async()=>{if(coreResultRetirement||!source||!result||!isCurrent()||!retainedNativeBasisStatus(policy,{source,result},task).available)return null;task=await sourceRegionTask(task,{},{admit:false});if(!isCurrent()||(result?.sourceRegionDomain?.fingerprint??null)!==(task.sourceRegionDomain?.fingerprint??null))return null;
    const viewSource=source,viewResult=result;
    const updateRetainedParameters=task.operation==='various.ocr'?null:(retainedViews??await retainedRenderers()).updateRetainedParameters;
    if(disposed||viewSource!==source||viewResult!==result||!isCurrent())return null;
    const next=task.operation==='various.ocr'?updateOcrPresentation(result,task.params,result?.sourceRegionSourceSurface??source?.surface):updateRetainedParameters({output:result,operation:task.operation,params:task.params,view:task.view});if(next&&isCurrent()){if(next.parameterViews&&next.sourceRegionDomain)next.parameterViews=next.parameterViews.map(view=>({...view,sourceRegionDomain:next.sourceRegionDomain,sourceRegionOrigin:next.sourceRegionOrigin,sourceRegionSourceSurface:next.sourceRegionSourceSurface}));result=next;return next;}return null;});
   let retirement;const scheduleRetirement=output=>{retainedRetirement.track(output);const pending=queue.then(()=>retainedRetirement.retire(output));queue=pending.catch(()=>{});return pending;};
   const transaction=enqueue(async()=>{const previous=result,currentSource=source;if(coreResultRetirement||!previous||!currentSource||!isCurrent()||!retainedNativeBasisStatus(policy,{source,result},task).available||(nativeTables?typeof engine.renderRetainedNativeParameters!=='function':!safireGrouping&&!d2Refilter&&(previous.data?.params?.algorithm!=='SSG'||typeof engine.localizeRetainedParameters!=='function')))return null;
    const local=new AbortController(),abort=()=>local.abort(signal?.reason);retainedController=local;signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();const current=()=>!disposed&&!local.signal.aborted&&isCurrent()&&result===previous&&source===currentSource;let next,accepted=false;
    try{checkAbort(local.signal);await retainedRetirement.drain();if(!current())return null;task=await sourceRegionTask(task,{},{admit:false,signal:local.signal});if(!current()||(previous.sourceRegionDomain?.fingerprint??null)!==(task.sourceRegionDomain?.fingerprint??null))return null;
     if(d2Refilter){
      const mode=task.cloneWindowMode??'independent';
      if(!d2Analysis||d2Analysis.key!==d2AnalysisKey({...task,imageId:currentSource.id})||previous.cloneWindowMode!==mode||previous.provenance?.cloneWindowMode!==mode)return null;
      const p=task.params??{};
      next=await engine.run({...task,...(temporaryD2?{retainedD2Preview:true}:{}),id:'d2prl-refilter-'+crypto.randomUUID(),imageId:currentSource.id,regions:undefined,params:{inputSide:d2prlInputSide(p.inputSide),minimum:p.minimum??500,refilterOf:d2Analysis.analysisId,...(p.exclusions!==undefined?{exclusions:p.exclusions}:{}),...(p.scientificScope?{scientificScope:p.scientificScope}:{})}},{signal:local.signal,onProgress});
      if(next?.metrics?.inferences!==0)throw new EngineError('INTERNAL','A retained D2PRL refilter must report zero new inferences.');
     }else next=await(nativeTables?engine.renderRetainedNativeParameters({task:{...task,id:'native-tables-'+crypto.randomUUID(),imageId:currentSource.id},retained:{surfaceId:previous.surface?.id,operation:previous.operation,sourceSha256:currentSource.sha256,domainFingerprint:previous.sourceRegionDomain?.fingerprint??null,cloneWindowMode:previous.cloneWindowMode??previous.provenance?.cloneWindowMode,params:previous.provenance?.params??previous.data?.params??{},data:previous.data,provenance:previous.provenance,semantics:previous.semantics}},{signal:local.signal}):safireGrouping?engine.run({...task,id:'safire-regroup-'+crypto.randomUUID(),imageId:currentSource.id,retainedNativeOnly:true},{signal:local.signal,onProgress}):engine.localizeRetainedParameters({...task,id:'ssg-localization-'+crypto.randomUUID(),imageId:currentSource.id},{signal:local.signal,onProgress}));if(!next)return null;if(!current()){retirement=scheduleRetirement(next);return null;}
     // Keep the accepted native frame alive until its UI successor is adopted.
     // A rejected/obsolete presentation never replaces the scientific owner.
     if(onRetainedResult&&await onRetainedResult(next,{previous,isCurrent:current})===false||!current()){retirement=scheduleRetirement(next);return null;}
     result=next;accepted=true;retirement=scheduleRetirement(previous);return next;
    }catch(error){if(next&&!accepted)retirement=scheduleRetirement(next);throw error;}
    finally{signal?.removeEventListener('abort',abort);if(retainedController===local)retainedController=null;}
   });
   return transaction.then(async next=>{try{await retirement;}catch(error){if(!next)throw error;next.metrics={...next.metrics,retainedCleanup:{pending:true,code:error.code??'RETIREMENT_FAILED',message:error.message}};}return next;},async error=>{try{await retirement;}catch(cleanup){if(Object.isExtensible(error))error.cleanupErrors=[...(error.cleanupErrors??[]),cleanup];}throw error;});
  }
const client={
  resultAllowance(){return m2?.resultAllowance?.();},
  trimGraphs({current,cacheTargetBytes}){
   const expected=result,child=m2;
   const safe=()=>!disposed&&result===expected&&m2===child&&expected?.m2Result&&!controller&&!retainedController&&
    !coreResultRetirement&&!m2Exports.size&&!retainedPreviews.size&&!nativeSourceLoans.size&&current();
   // Only the child is called here. Never wait on the Original client's
   // queue from a request that may originate inside that very queue.
   if(safe())return child?.trimGraphs?.({current:safe,cacheTargetBytes});
  },
  coolResults({current,targetBytes}={}){
   const expected=result,child=m2;
   if(disposed||controller||retainedController||m2Exports.size||!expected)return null;
   return enqueue(async()=>{
    if(result!==expected||m2!==child||current?.()===false||coreResultRetirement||m2Exports.size||
       retainedController||controller||retainedPreviews.size||nativeSourceLoans.size)return null;
    if(expected.m2Result)return child?.coolResults?.({targetBytes,current})??null;
    const {surfaces,tables}=resultResources(expected);
    const handles=[...surfaces,...tables].filter(s=>s.id!==source?.surface?.id&&s.id!==source?.nativeSurface?.id)
      .map(({id,revision})=>({id,revision}));
    return handles.length?engine.coolResults({handles,targetBytes}):{moved:0};
   });
  },
  parkForArchive(expected){
   if(disposed||!expected||result!==expected||controller||retainedController||coreResultRetirement||
      parameterPreviewBarrier||retiringParameterPreviews.size||retainedPreviews.size||nativeSourceLoans.size)return;
   const state=parameterPreview?.state;
   if(!state?.workerResident||!state.reservationActive||state.disposed||state.busy||
      state.starting||state.preparing||state.resetting)return;
   // Detach synchronously before any await. The normal owner returns its
   // credit only after the clean slot receipt or acknowledged destruction.
   return beforeQueuedParameterPreview(clearParameterPreview);
  },
  get hasNativeParameterPresentations(){return !!nativeParameterFrames||!!nativeFrameOpening;},
  [NATIVE_PREVIEW_PRESENTATIONS]:retireNativeParameterFrames,
  previewParameters,prepareParameterPreview,releasePreparedParameterPreview:()=>beforeQueuedParameterPreview(clearParameterPreview),acquirePreparationSource,acquireSourceRegionReader,
  updateRetainedParameters:updateRetained,cancelRetainedParameters(){retainedController?.abort();},
  invalidateFinalDepthResults:reason=>finalDepthBank.invalidate(reason),finalDepthResultState:()=>finalDepthBank.snapshot(),
  deployment,get source(){return source;},get result(){return result;},capabilities:()=>enqueue(()=>engine.capabilities()),
  readRawSensorHistogram(request,{signal}={}){
   const original=source;
   if(!original?.surface||original.id!==request?.imageId||original.sha256!==request.sourceSha256
    ||original.surface.id!==request.surfaceId||original.surface.revision!==request.revision){
    return Promise.reject(new EngineError('SOURCE_CHANGED','The raw sensor must be read from its canonical Original.'));
   }
   if(original.provenance?.rawSensorAvailableFromOriginal!==true
    ||!['prepareSourceSamples','readSourceSamples','retireSourceSamples'].every(method=>typeof engine[method]==='function')){
    return Promise.reject(new EngineError('SOURCE_SAMPLES_UNAVAILABLE','This Original has no qualified raw sensor reader.'));
   }
   const useOriginal=operation=>enqueue(()=>work(async()=>{
    checkAbort(signal);
    if(source!==original)throw new EngineError('SOURCE_CHANGED','The raw sensor Original changed.');
    return operation(hooks());
   },{signal}));
   return readRawSensorHistogram({
    prepareSourceSamples:value=>useOriginal(options=>engine.prepareSourceSamples(value,options)),
    readSourceSamples:value=>useOriginal(options=>engine.readSourceSamples(value,options)),
    // Retirement is the existing captured control lane. Waiting in the
    // useful-work queue here could block an unload awaiting this exact ACK.
    retireSourceSamples:receipt=>engine.retireSourceSamples(receipt),
   },original,{signal,byFilter:request.byFilter===true,...(request.rect?{rect:request.rect}:{}),reserve:bytes=>useOriginal(async()=>{
    const lease=await engine.reserveExternalMemory({bytes});
    return ()=>enqueue(()=>engine.releaseExternalMemory(lease.id));
   })});
  },
  // One Original peer, its existing SourceSamples service and a captured UI
  // workspace. Useful reads queue normally; every retirement bypasses unload.
  openRawSensorSamples(request,options={}){return client.openOriginalColorChannels(request,{...options,rawSensor:true});},
  async openOriginalColorChannels(request,{signal,onOwner,onInvalidate=()=>{},beforeRetire=()=>{},rawSensor=false,representation=null}={}){
   const original=source;
   if(!original?.surface||original.id!==request?.imageId||original.sha256!==request.sourceSha256||original.width!==request.width||original.height!==request.height)throw new EngineError('SOURCE_CHANGED','Native channels need the canonical Original.');
   if(typeof onOwner!=='function')throw new EngineError('INVALID_INPUT','A native-channel owner is required before admission.');
   if(typeof rawSensor!=='boolean'||rawSensor&&original.provenance?.rawSensorAvailableFromOriginal!==true)throw new EngineError('SOURCE_SAMPLES_UNAVAILABLE','This Original has no preserved RAW sensor bank.');
   if(representation!==null&&(rawSensor||representation.schema!=='sherloq.source-representation/1'||representation.kind!=='raw-demosaic-rgb'||![0,3,4].includes(representation.quality)||!['rgb16','sdr8'].includes(representation.view)||Object.keys(representation).sort().join(',')!=='kind,quality,schema,view'||original.provenance?.rawSensorAvailableFromOriginal!==true))throw new EngineError('INVALID_INPUT','Invalid captured RAW development representation.');
   representation=representation?Object.freeze({...representation}):null;
   const local=new AbortController(),bindingOriginal={imageId:original.id,sourceSurfaceId:original.surface.id,sourceRevision:original.surface.revision,sourceSha256:original.sha256,kind:'encoded'},tickets=new Set(),windows=new Map();
   let sourceReceipt,budgetOwner,releaseBudget,capturedControl,seekWorkspace,closing=false,closed=false,peerLost=false,disposal,localDrain,localDrained=false;
   const cancelled=()=>new EngineError('CANCELLED','The native-channel Original is closing.');
   const current=()=>!closing&&!closed&&!disposed&&source===original&&!signal?.aborted;
   const check=()=>{checkAbort(signal);checkAbort(local.signal);if(!current())throw new EngineError('SOURCE_CHANGED','The native-channel Original changed.');};
   function cancelQueued(){for(const ticket of tickets)if(!ticket.started){tickets.delete(ticket);ticket.reject(cancelled());}local.abort();}
   function invalidate(retiring){closing=true;peerLost||=retiring;cancelQueued();const ack=onInvalidate({retiring:peerLost});if(ack===false||ack===0||ack&&typeof ack.then==='function')throw new EngineError('BUSY','Native-channel reference invalidation was not acknowledged.');}
   function drainLocal(){if(localDrained)return Promise.resolve();if(localDrain)return localDrain;const task=Promise.resolve().then(()=>beforeRetire({retiring:peerLost})).then(ack=>{if(ack===false||ack===0)throw new EngineError('BUSY','Native-channel consumers have not retired.');localDrained=true;});localDrain=task;void task.finally(()=>{if(localDrain===task)localDrain=null;}).catch(()=>{});return task;}
   function schedule(operation,adopt){
    if(!current())return Promise.reject(cancelled());let ticket;
    const answer=new Promise((resolve,reject)=>{ticket={resolve,reject,started:false,done:null};tickets.add(ticket);});
    // A not-yet-posted ticket can be cancelled without waiting behind unload.
    const queued=enqueue(async()=>{if(!tickets.has(ticket))return;ticket.started=true;
     // Ownership-bearing SourceSamples replies already posted must reach this
     // owner before cancellation can reject visibility. No read buffer or
     // prepared-source receipt is stranded behind an automatic cancel cleanup.
     try{check();const value=await work(()=>operation({onProgress}),{signal:local.signal});adopt?.(value);check();ticket.resolve(value);}
     catch(error){ticket.reject(error);}finally{tickets.delete(ticket);}
    });ticket.done=queued;void queued.catch(error=>{tickets.delete(ticket);ticket.reject(error);});return answer;
   }
   // A RAW development has two view leases on one Core pair. The captured
   // UI envelope and peer are shared; each receipt/window still retires by ID.
   const defaultView=representation?.view??'default',views=new Map();
   function stateFor(view){
    if(view!==defaultView&&(!representation||!['rgb16','sdr8'].includes(view)))throw new EngineError('INVALID_INPUT','Invalid sibling RAW view.');
    let state=views.get(view);if(!state){state={view,receipt:null,flight:null,retiring:false};views.set(view,state);}return state;
   }
   function checkView(state){check();if(state.retiring)throw cancelled();}
   function validatePrepared(value,state){
    if(!representation)return;
    const d=value?.descriptor,depth=state.view==='rgb16'?16:8;
    if(value.domain!=='decoded'||value.frame!==0||!value.sourceLeaseId||value.sourceId!==d?.id||value.revision!==d?.revision
     ||!['imageId','sourceSurfaceId','sourceRevision','sourceSha256','kind'].every(key=>value.bindingOriginal?.[key]===bindingOriginal[key]&&d.bindingOriginal?.[key]===bindingOriginal[key])
     ||d.format!=='native-samples'||d.domain!=='decoded'||d.sampleType!==(depth===16?'uint16':'uint8')||d.containerBits!==depth||d.channels!==3
     ||d.width!==original.width||d.height!==original.height||d.sampleModel!==(depth===16?'raw-developed-rgb':'raw-developed-sdr-rgb')
     ||d.sampleSemantics?.qualityRequested!==representation.quality||d.sampleSemantics.view!==state.view||d.sampleSemantics.developmentApplied!==true||d.sampleSemantics.originalBanksUnchanged!==true)
     throw new EngineError('INVALID_INPUT','The RAW view receipt differs from its captured Original and recipe.');
   }
   function prepareView(view){
    const state=stateFor(view);checkView(state);if(state.receipt)return Promise.resolve(state.receipt);if(state.flight)return state.flight;
    const requested=representation?{...representation,view}:null;
    const task=schedule(hooks=>{checkView(state);return engine.prepareSourceSamples({imageId:original.id,domain:rawSensor?'sensor':'decoded',frame:0,bindingOriginal,...(rawSensor?{}:{representation:requested??{schema:'sherloq.source-representation/1',kind:'original-color-channels'}})},hooks);},value=>{
     // Adopt before validation/cancellation: even an invalid or late reply owns
     // a real lease which must remain reachable until its retirement ACK.
     state.receipt=value;if(view===defaultView)sourceReceipt=value;validatePrepared(value,state);
    }).then(value=>{checkView(state);return value;});state.flight=task;void task.finally(()=>{if(state.flight===task)state.flight=null;}).catch(()=>{});return task;
   }
   function readView(view,rect,sampled=false){const state=stateFor(view);checkView(state);if(!state.receipt)return Promise.reject(new EngineError('INVALID_INPUT','Original channels have not been prepared.'));return schedule(hooks=>{checkView(state);return engine.readSourceSamples({...state.receipt,...(sampled?{tile:rect}:{rect})},hooks);},value=>{windows.set(value.windowLeaseId,value);checkView(state);});}
   async function retireViewNow(state,beforeDrop){
    state.retiring=true;await Promise.allSettled([...tickets].filter(t=>t.started).map(t=>t.done));
    const dropped=await beforeDrop?.();if(dropped===false||dropped===0)throw new EngineError('BUSY','RAW view references have not been dropped.');
    // Replies which arrived after the consumer drop
    // after that drop are owned only by this ledger and cannot be published.
    for(const[id,value]of windows)if(value.sourceLeaseId===state.receipt?.sourceLeaseId)await owner.retireWindow(id);
    if(state.receipt){const ack=await engine.retireSourceSamples(state.receipt);if(ack===false||ack===0||ack?.retired!==true)throw new EngineError('BUSY','Original-channel Source retirement was not acknowledged.');if(state.receipt===sourceReceipt)sourceReceipt=null;state.receipt=null;}
    views.delete(state.view);
   }
   function retireView(state,beforeDrop){if(state.retirement)return state.retirement;const task=retireViewNow(state,beforeDrop);state.retirement=task;void task.finally(()=>{if(state.retirement===task)state.retirement=null;}).catch(()=>{});return task;}
   function sdrDisplay(){const state=views.get('sdr8'),display=state?.receipt?.descriptor?.displaySurface;checkView(state??{retiring:true});if(!representation||!display||display.format!=='rgb8'||display.width!==original.width||display.height!==original.height)throw new EngineError('INVALID_INPUT','A captured RAW SDR display lease is required.');return{state,display};}
   const owner={
    get closed(){return closed;},get unavailable(){return closing||peerLost;},get binding(){return bindingOriginal;},get sourceDescriptor(){return sourceReceipt?.descriptor??null;},
    sourceDescriptorFor(view){return views.get(view)?.receipt?.descriptor??null;},isViewCurrent(view){const state=views.get(view);return current()&&!!state?.receipt&&!state.retiring;},
    readDisplay(tile){const{state,display}=sdrDisplay();return schedule(hooks=>{checkView(state);return engine.readDisplay({surfaceId:display.id,revision:display.revision,tile},hooks);},()=>checkView(state));},
    readRenderedPixels(rect){const{state,display}=sdrDisplay();return schedule(hooks=>{checkView(state);return engine.readPixels({surfaceId:display.id,revision:display.revision,rect},hooks);},()=>checkView(state));},
    prepare(){return prepareView(defaultView);},prepareSibling(view){if(!representation)throw new EngineError('INVALID_INPUT','This consumer has no RAW sibling view.');return prepareView(view);},
    releaseSibling(view,beforeDrop){if(!representation)throw new EngineError('INVALID_INPUT','This consumer has no RAW sibling view.');const state=views.get(view);return state?retireView(state,beforeDrop):Promise.resolve();},
    reserveSeekWorkspace(bytes){return schedule(async()=>{if(seekWorkspace)throw new EngineError('BUSY','Native seek workspace already exists.');const lease=await capturedControl.reserveExternalMemory({bytes},{signal:local.signal});seekWorkspace=lease;return{...lease,engineBytes:bytes,release:()=>({transferredToCapturedConsumer:true})};});},
    async releaseSeekWorkspace(){if(!seekWorkspace)return;await capturedControl.releaseExternalMemory(seekWorkspace.id);seekWorkspace=null;},
    read(rect){return readView(defaultView,rect);},readSibling(view,rect){if(!representation)throw new EngineError('INVALID_INPUT','This consumer has no RAW sibling view.');return readView(view,rect);},
    readSampled(tile){return readView(defaultView,tile,true);},readSampledSibling(view,tile){if(!representation)throw new EngineError('INVALID_INPUT','This consumer has no RAW sibling view.');return readView(view,tile,true);},
    async retireWindow(id){const value=windows.get(id);if(!value)return;const ack=await engine.retireSourceSamples(value);if(ack===false||ack===0||ack?.retired!==true)throw new EngineError('BUSY','Native-channel window retirement was not acknowledged.');windows.delete(id);},
    dispose(){if(closed)return Promise.resolve();if(disposal)return disposal;
     const task=Promise.resolve().then(async()=>{invalidate(false);await drainLocal();await Promise.allSettled([...tickets].filter(t=>t.started).map(t=>t.done));for(const id of [...windows.keys()])await owner.retireWindow(id);
      for(const state of [...views.values()])await retireView(state);
      if(releaseBudget){await releaseBudget();releaseBudget=null;}else if(budgetOwner)await budgetOwner.dispose();
      closed=true;signal?.removeEventListener('abort',abort);originalColorReaders.delete(owner);
     }).catch(primary=>{throw withRetirementOwner(primary,owner,primary);});disposal=task;void task.finally(()=>{if(disposal===task)disposal=null;}).catch(()=>{});return task;
    },
    snapshot(){return{closed,closing,peerLost,windows:windows.size,source:!!sourceReceipt,views:[...views.values()].map(state=>({view:state.view,sourceLeaseId:state.receipt?.sourceLeaseId??null,retiring:state.retiring})),tickets:tickets.size,uiBytes:48*1024**2};},
   };
   const abort=()=>{try{invalidate(false);}catch{}void owner.dispose().catch(()=>{});};
   originalColorReaders.add(owner);
   try{
    onOwner(owner);check();signal?.addEventListener('abort',abort,{once:true});
    await enqueue(async()=>{
     check();const factory=engine[CAPTURED_OWNERSHIP_CONTROL];if(typeof factory!=='function')throw new EngineError('CAPTURED_CONTROL_REQUIRED','The Original captured consumer control is unavailable.');
     const binding={...bindingOriginal,nativeSurfaceId:original.nativeSurface?.id??null,nativeRevision:original.nativeSurface?.revision??null};delete binding.kind;
     factory({purpose:'external-memory',binding,ownerId:'native-channels-'+crypto.randomUUID(),onOwner(value){
      capturedControl=value;budgetOwner={dispose:async()=>{await capturedControl.dispose();if(capturedControl.snapshot().closed!==true)throw new EngineError('BUSY','Native-channel UI credit is not retired.');retainedHistogramOwners.delete(budgetOwner);}};retainedHistogramOwners.add(budgetOwner);releaseBudget=()=>budgetOwner.dispose();
     },onPeerUnavailable(){invalidate(capturedControl.snapshot().retiring===true);if(!localDrained){void drainLocal().catch(()=>{});return false;}return true;}});
     await capturedControl.reserveExternalMemory({bytes:48*1024**2},{signal:local.signal});check();
    });
    check();return owner;
   }catch(primary){try{await owner.dispose();}catch(cleanup){throw withRetirementOwner(primary,owner,cleanup);}throw primary;}
  },
  acquireElaSourceLoan:request=>enqueue(async()=>{
   if(!sameSourceBinding(sourceIdentity,{id:request?.imageId,sha256:request?.sourceSha256,width:request?.width,height:request?.height}))throw new EngineError('INVALID_INPUT','ELA source loan belongs to another canonical Original.');
   const current=await restoreCanonicalSource();if(disposed)throw new EngineError('DISPOSED','The Original client closed during source loan admission.');if(!current?.surface||current.id!==request?.imageId||current.sha256!==request.sourceSha256||current.width!==request.width||current.height!==request.height)throw new EngineError('INVALID_INPUT','ELA source loan belongs to another canonical Original.');
   const assertCurrent=()=>{if(disposed||source!==current||source.surface.id!==current.surface.id||source.surface.revision!==current.surface.revision)throw new EngineError('SOURCE_CHANGED','The canonical Original source loan is stale.');};
   const channel=new MessageChannel(),descriptor={schema:ORIGINAL_SOURCE_LOAN_SCHEMA,purpose:'ela-original',loanId:crypto.randomUUID(),width:current.width,height:current.height,format:'rgb8',sha256:current.sha256,byteLength:sourceInput.blob.size,sourceSurfaceId:current.surface.id,sourceRevision:current.surface.revision,sourceRgbBytes:current.width*current.height*3,sourceNativeRgbBytes:current.nativeSurface?.format==='rgb16'?current.nativeSurface.width*current.nativeSurface.height*6:0,sourceFormat:current.sourceFormat??current.provenance?.sourceFormat??current.provenance?.format,provenance:structuredClone(current.provenance),file:structuredClone(current.file)};
   const windowDebts=new Set(),windowDebtOwner={async dispose(){for(const debt of [...windowDebts])await debt.retire();}};
   async function admitted(bytes,read){return enqueue(async()=>{
    assertCurrent();for(const held of windowDebts)if(held.failed||held.flight)throw withRetirementOwner(new EngineError('RETIREMENT_PENDING','A previous Original read workspace still awaits retirement.'),windowDebtOwner,new EngineError('BUSY','Original workspace retirement is still pending.'));
    const lease=await engine.reserveExternalMemory({bytes:bytes*2+65536});let published=false,failed=false,primary;const debt={retired:false,failed:false,flight:null,retire(){if(debt.retired)return Promise.resolve();if(debt.flight)return debt.flight;const task=Promise.resolve().then(()=>engine.releaseExternalMemory(lease.id)).then(ack=>{if(ack===false||ack===0)throw new EngineError('BUSY','Borrowed Original window retirement was not acknowledged.');debt.retired=true;windowDebts.delete(debt);return ack;}).catch(error=>{debt.failed=true;throw error;});debt.flight=task;void task.finally(()=>{if(debt.flight===task)debt.flight=null;}).catch(()=>{});return task;}};windowDebts.add(debt);
    try{const output=await read();assertCurrent();const result={...output,release:()=>enqueue(()=>debt.retire())};published=true;return result;}
    catch(error){failed=true;primary=error;throw error;}
    finally{if(!published)try{await debt.retire();}catch(cleanup){throw withRetirementOwner(failed?primary:cleanup,windowDebtOwner,cleanup);}}
   });}
   let server;server=serveOriginalSourceLoan({descriptor,port:channel.port1,
    readWindow:(rect,{signal}={})=>admitted(rect.width*rect.height*3,()=>engine.readPixels({surfaceId:current.surface.id,revision:current.surface.revision,rect},{signal})),
    readSampledWindow:(tile,{signal}={})=>admitted(Math.ceil(tile.w/tile.step)*Math.ceil(tile.h/tile.step)*3,()=>engine.readDisplay({surfaceId:current.surface.id,revision:current.surface.revision,tile},{signal})),
    readOriginal:(range,{signal}={})=>admitted(range.length,()=>engine.readOriginal(current.id,range,{signal})),dispose:()=>windowDebtOwner.dispose(),onClosed:()=>nativeSourceLoans.delete(server)});nativeSourceLoans.add(server);
   let transferred=false;return{descriptor,port:channel.port2,markTransferred(){transferred=true;},dispose({childRetired=false}={}){if(transferred&&!server.closed&&!childRetired)return Promise.reject(new EngineError('BUSY','ELA Core must acknowledge retirement before its Original loan.'));return server.dispose();},get closed(){return server.closed;}};
  }),
  reserveNativeWorkspace:request=>enqueue(async()=>{
   if(retiringM2.size)await drainRetiringM2();
   if(!sameSourceBinding(sourceIdentity,{id:request?.imageId,sha256:request?.sourceSha256,width:request?.width,height:request?.height}))throw new EngineError('INVALID_INPUT','Native workspace belongs to another Original.');
   const original=await restoreCanonicalSource(),assertCurrent=()=>{if(disposed)throw new EngineError('DISPOSED','The Original client closed during workspace admission.');if(source!==original||!source||source.id!==request.imageId||source.sha256!==request.sourceSha256||source.width!==request.width||source.height!==request.height)throw new EngineError('SOURCE_CHANGED','Native workspace no longer belongs to its captured Original.');};assertCurrent();
   if(request.maximumBytes!==undefined)
    return reservePanelCredit(engine,nativeWorkspaceLoans,request,assertCurrent,deferOpening,recoverGraphs);
   let {memory}=await engine.capabilities();
   assertCurrent();
   const mobile=['tablet','phone'].includes(sharedForm());
   let selected=preferWorkspace(request.choices,memory,mobile);
   if(!selected&&mobile){
    const least=minimumWorkspace(request.choices);
    const available=memory.budgetBytes-(memory.activeReservationBytes??0)-(memory.knownHeapCapacityBytes??0);
    if(least&&await recoverGraphs(least-available)>0){
     memory=(await engine.capabilities()).memory;assertCurrent();
     selected=preferWorkspace(request.choices,memory,mobile);
    }
   }
   const available=memory.budgetBytes-(memory.retainedBytes??0)-
      (memory.cacheBytes??0)-(memory.activeReservationBytes??0)-(memory.knownHeapCapacityBytes??0);
   if(!selected)throw new EngineError('MEMORY_LIMIT','The shared Original budget cannot finance this complete native ELA workspace.',{details:{availableBytes:available,requestedChoices:request.choices}});
   const lease=await engine.reserveExternalMemory({bytes:selected.totalBytes});nativeWorkspaceLoans.set(lease.id,lease);
   let released=false,retirement;
   let held=lease.bytes;
   const grant={id:lease.id,bytes:lease.bytes,engineBytes:selected.engineBytes,
    async available(){return sharedSpace((await engine.capabilities()).memory).free;},
    async resize(fromBytes,bytes){
     if(released||retirement||held!==fromBytes||!Number.isSafeInteger(bytes)||bytes<1||bytes>lease.bytes)
      throw new EngineError('INVALID_INPUT','Inactive or stale ELA loan.');
     const ack=await engine.resizeExternalMemory({id:lease.id,fromBytes,bytes});
     if(ack?.id!==lease.id||ack.bytes!==bytes)throw creditAckError('Missing loan acknowledgement.');
     held=bytes;return ack;
    },
    release(){if(released)return Promise.resolve();if(retirement)return retirement;return retirement=Promise.resolve().then(()=>engine.releaseExternalMemory(lease.id)).then(ack=>{if(ack===false||ack===0)throw new EngineError('BUSY','Parent native workspace retirement was not acknowledged.');nativeWorkspaceLoans.delete(lease.id);released=true;return ack;}).finally(()=>{retirement=null;});}};
   try{assertCurrent();}catch(primary){return failedOpening(primary,grant,deferOpening);}return grant;
  }),
  reservePcaCloudPresentation(bytes,options){if(!Number.isSafeInteger(bytes)||bytes<1||bytes>48*1024**2)return Promise.reject(new EngineError('MEMORY_LIMIT','PCA presentation exceeds the existing48MiB UI envelope.'));return client.reserveRetainedHistogram(bytes,options);},
  reserveRetainedHistogram(bytes,{onOwner,onPeerUnavailable}={}){
   if(typeof onOwner!=='function'||typeof onPeerUnavailable!=='function')return Promise.reject(new EngineError('INVALID_INPUT','Captured histogram ownership callbacks are required.'));
   return enqueue(async()=>{
    if(disposed||!source?.surface)throw new EngineError('INVALID_INPUT','A loaded Original is required for retained histograms.');
    const original=source,binding={imageId:original.id,sourceSurfaceId:original.surface.id,sourceRevision:original.surface.revision,sourceSha256:original.sha256,nativeSurfaceId:original.nativeSurface?.id??null,nativeRevision:original.nativeSurface?.revision??null},factory=engine[CAPTURED_OWNERSHIP_CONTROL];
    if(typeof factory!=='function')throw new EngineError('CAPTURED_CONTROL_REQUIRED','The captured histogram control is unavailable.');
    let control,owner,retirement;
    const retire=()=>{if(retirement)return retirement;const task=Promise.resolve().then(()=>control.dispose()).then(()=>{if(control.snapshot().closed!==true)throw new EngineError('BUSY','Captured histogram retirement was not acknowledged.');retainedHistogramOwners.delete(owner);});retirement=task;void task.finally(()=>{if(retirement===task)retirement=null;}).catch(()=>{});return task;};
    try{
     factory({purpose:'external-memory',binding,ownerId:'histogram-'+crypto.randomUUID(),onOwner:adopted=>{control=adopted;owner={dispose:retire,snapshot:()=>control.snapshot()};retainedHistogramOwners.add(owner);return onOwner(owner);},onPeerUnavailable:()=>onPeerUnavailable({retiring:control.snapshot().retiring})});
     if(source!==original||disposed)throw new EngineError('SOURCE_CHANGED','The histogram Original changed before admission.');
     await control.reserveExternalMemory({bytes});return retire;
    }catch(primary){if(control?.snapshot().closed)retainedHistogramOwners.delete(owner);if(primary?.imagesCleared)invalidated();throw primary;}
   });
  },
  reserveExport:async(bytes,display)=>{
    if(!display?.m2Result){
      const lease=await enqueue(async()=>{
       try{return await engine.reserveExternalMemory({bytes});}
       catch(error){
        // No file was opened, no export was started, and no loan was
        // issued. Only the denied reservation itself may be repeated.
        const missing=error?.details?.shortfallBytes;
        if(error?.code!=='MEMORY_LIMIT'||!Number.isSafeInteger(missing)||missing<=0||
           await recoverGraphs(missing)<missing||disposed)throw error;
        return engine.reserveExternalMemory({bytes});
       }
      });
      return()=>engine.releaseExternalMemory(lease.id);
    }
    const owner=m2,id=display.m2Result.id??display.m2Result;
    return enqueue(async()=>{
      if(!owner||owner!==m2||id!==result?.m2Result?.id)throw new EngineError('CACHE_MISS','No current M2 export source.');
      m2Exports.set(owner,(m2Exports.get(owner)??0)+1);
      const done=()=>{
        const n=m2Exports.get(owner);
        if(n===1)m2Exports.delete(owner);else m2Exports.set(owner,n-1);
      };
      let lease,flight;
      try{lease=await owner.reserveExternalMemory({bytes});}
      catch(error){done();throw error;}
      return ()=>flight??=Promise.resolve().then(async()=>{
        let ack;
        try{ack=await owner.releaseExternalMemory(lease.id);}
        catch(error){
          if(!owner.exportChannelLost?.())throw error;
          retiringM2.add(owner);
          ack={channelLost:true,device:'unconfirmed'};
        }
        if(refused(ack))throw new EngineError('BUSY','M2 export credit is still in use.');
        done();
        return ack;
      }).catch(error=>{flight=null;throw error;});
    });
  },
  load:input=>{if(nativeWorkspaceLoans.size||nativeSourceLoans.size)return Promise.reject(new EngineError('BUSY','Native ELA owners must retire before replacing their Original.'));const finalDepthRetirement=finalDepthBank.invalidate('source-change').retirement;const previewDone=beforeQueuedParameterPreview(clearParameterPreview);return enqueue(()=>work(async()=>{await finalDepthRetirement;if(nativeWorkspaceLoans.size||nativeSourceLoans.size)throw new EngineError('BUSY','Native ELA owners must retire before replacing their Original.');await closeOriginalColorReaders();await closeRetainedHistogramOwners();await previewDone;if(nativeParameterFrames||nativeFrameOpening)await retireNativeParameterFrames();await drainRetainedPreviewWorkspaces();d2Analysis=null;await m2?.retirePendingNativeSources?.();await release();await closePreparationSources();
   if(m2?.prepareReuse&&sourceInput&&(sourceInput.id!==input.id||sourceInput.blob!==input.blob)){
    const state=await m2.prepareReuse();
    if(state?.reusable!==true)await retireM2(m2);
    else if(m2.externalAdmission)await m2.coolResults({targetBytes:0});
   }
   if(source){const old=source;await engine.unload(old.id);source=null;}if(sourceInput&&(sourceInput.id!==input.id||sourceInput.blob!==input.blob)){sourceAliases.clear();nativeSourceAliases.clear();}sourceInput=input;sourceIdentity=null;
   const load=()=>engine.loadBlob({...input,layout:'segmented'},hooks());
   try{source=await load();}
   catch(error){
     // The old result, presentation and original have already been retired.
     // A failed admission has no source to publish. Only the idle external
     // child can return this loan. Await its ACK before one decoder retry.
     if(error?.code!=='MEMORY_LIMIT'||error.imagesCleared||error.cleanupError||error.cleanupErrors?.length||
        !m2?.externalAdmission||result||m2PresentationSource)throw error;
     checkAbort(controller?.signal);
     await retireM2(m2);
     m2=null;m2Method=null;
     checkAbort(controller?.signal);
     source=await load();
   }sourceIdentity={id:source.id,blob:input.blob,sha256:source.sha256,width:source.width,height:source.height};rememberSourceAliases(source);return source;}));},
  release:()=>{if(publicResultRetirement)return publicResultRetirement;const finalDepthRetirement=finalDepthBank.invalidate('public-release').retirement;const task=enqueue(async()=>{await finalDepthRetirement;return release();});publicResultRetirement=task;void task.finally(()=>{if(publicResultRetirement===task)publicResultRetirement=null;}).catch(()=>{});return task;},
  detectSubimages:(options={})=>enqueue(()=>work(async()=>{
   await closePreparationSources({pendingOnly:true});if(!sourceInput?.blob)throw Object.assign(Error('Source not loaded'),{code:'INVALID_INPUT'});
   // The shipped detector has a full-memory API. Load an explicit temporary
   // input in the SAME engine budget and release it, preserving the current result.
   let detectedDomain,detectionInput;
   if(options.sourceRegionDomain){
    const requested=await sourceRegionTask({imageId:source.id,sourceRegionDomain:options.sourceRegionDomain},{},{admit:false,signal:controller?.signal});
    detectionInput=await sourceRegionDetectionInput(requested.sourceRegionDomain,{strict:options.strictSourceRegions??false});checkAbort(controller?.signal);
    const task=await sourceRegionTask({id:'detect-'+crypto.randomUUID(),imageId:source.id,operation:'subimages.detect',params:{},backend:'cpu',sourceRegionDomain:detectionInput.domain},{},{signal:controller?.signal});
    detectedDomain=detectionInput.requestedDomain;
    if(sourceRegionDomainShape(task.sourceRegionDomain)!=='identity'){const output=await engine.run(task,hooks());try{return{...output.data,sourceRegionDomain:detectedDomain,sourceRegionOrigin:detectionInput.origin,sourceRegionPreparation:detectionInput.preparation};}finally{const owned=resultResources(output);for(const surface of owned.surfaces)if(surface.id!==source.surface.id)await engine.releaseSurface(surface.id);for(const table of owned.tables)await engine.releaseTable(table.id);}}
   }
   const reusable=source?.availableOperations?.includes('subimages.detect');
   const id=reusable?source.id:'subimages-'+crypto.randomUUID();let opened=false,failed=false,failure,retirement;
   const temporaryOwner={get retiring(){return opened;},invalidate(){opened=false;preparationSources.delete(temporaryOwner);},close(){if(!opened)return Promise.resolve();if(retirement)return retirement;retirement=Promise.resolve().then(()=>engine.unload(id)).then(()=>{opened=false;preparationSources.delete(temporaryOwner);}).finally(()=>{retirement=null;});return retirement;}};
   try{
    if(!reusable){const input=await engine.loadBlob({id,blob:sourceInput.blob,layout:'auto'},hooks());opened=true;preparationSources.add(temporaryOwner);
     if(input.sha256!==source?.sha256)throw new EngineError('SOURCE_CHANGED','The subimage detector input no longer matches the loaded original source.');
     if(input.availableOperations&&!input.availableOperations.includes('subimages.detect'))throw Object.assign(Error('SUBIMAGES_MEMORY'),{code:'MEMORY_LIMIT'});}
    const output=await engine.run({id:'detect-'+crypto.randomUUID(),imageId:id,operation:'subimages.detect',params:{},backend:'cpu'},hooks());return detectedDomain?{...output.data,sourceRegionDomain:detectedDomain,sourceRegionOrigin:detectionInput.origin,sourceRegionPreparation:detectionInput.preparation}:output.data;
   }catch(error){failed=true;failure=error;throw error;}
   finally{if(opened)try{await temporaryOwner.close();}catch(cleanupError){if(failed){if(failure!==null&&(typeof failure==='object'||typeof failure==='function')&&Object.isExtensible(failure))try{failure.cleanupError=cleanupError;}catch{}}else throw cleanupError;}}
  },{signal:options.signal})),
  run:(task,extras={},context={})=>{task={...task,backend:requestedBackend(task,extras,getAdaptivePreferenceStore())};delete task.native16PreviewIntent;if(task.operation==='detail.gradient'||(['noise.separation','inspection.adjust','detail.echo','noise.blocking'].includes(task.operation)||task.operation==='colors.pca'&&native16CompositeEqualizationPlan(task.operation,task.params)?.kind==='post')&&(task.workingDepth??source?.workingDepth)===16&&native16ParameterProxyAdmitted(task.operation,task.params,source?.precisionCapabilities,task.sourceRegionDomain?sourceRegionDomainShape(task.sourceRegionDomain):'identity'))task.native16PreviewIntent=task.backend??'auto';let usefulObservation,usefulOperationObservation,usefulOwner,afterUseful=next=>next;const usefulOcr=task?.operation==='various.ocr'&&task.params?.algorithm==='tesseract'&&typeof engine.describeOcrUsefulWork==='function';const transactionalOcr=usefulOcr&&typeof context.onCoreResult==='function'&&typeof context.isCurrent==='function';const finalDepthOpt=finalDepthBank.eligible(task,context),finalDepthGeneration=finalDepthBank.generation,finalDepthRetirementCheckpoint=finalDepthOpt?finalDepthBank.retirementCheckpoint():null;let finalDepthRestoration,finalDepthRequestedTask;const transactionalCore=(stagedCoreOperation(task)||finalDepthOpt)&&coreResultContext(context);const publicCore=ordinaryCancellableCoreOperation(task)&&!transactionalCore;const completionClass=transactionalOcr||transactionalCore?'ui-core-transaction':'public-api-ack';const usefulNlm=task?.operation==='noise.separation'&&task.params?.mode===4&&typeof context.onCoreResult==='function'&&typeof context.isCurrent==='function';const previewDone=context.restoreDepthOnly===true&&finalDepthOpt?Promise.resolve():beforeQueuedParameterPreview(()=>['ela.bitrate','various.illuminant','noise.planes','colors.stats','detail.gradient','inspection.adjust','detail.echo','detail.frequency','noise.separation','noise.minmax','pixels.defects','detail.wavelets','noise.blocking'].includes(task.operation)||task.operation==='colors.pca'&&(task.workingDepth??source?.workingDepth??8)===8||(task.operation==='colors.space'&&(task.workingDepth??source?.workingDepth)===16&&native16ParameterProxyAdmitted(task.operation,task.params,source?.precisionCapabilities,task.sourceRegionDomain?sourceRegionDomainShape(task.sourceRegionDomain):'identity'))||(task.operation==='colors.pca'&&(task.workingDepth??source?.workingDepth)===16&&native16CompositeEqualizationPlan(task.operation,task.params)?.kind==='post'&&native16ParameterProxyAdmitted(task.operation,task.params,source?.precisionCapabilities,task.sourceRegionDomain?sourceRegionDomainShape(task.sourceRegionDomain):'identity'))?settleParameterPreview():clearParameterPreview());const requested=enqueue(()=>work(async()=>{
   if(finalDepthOpt&&!coreResultContext(context)||stagedCoreOperation(task)&&(!ordinaryCancellableCoreOperation(task)||task.operation==='inspection.adjust'&&task.params?.equalization?.method==='sherloq7c')&&typeof context.onCoreResult==='function'&&!coreResultContext(context))throw new EngineError('INVALID_ARGUMENT','A synchronous core publication owner is required');
   if(context.restoreDepthOnly===true&&!finalDepthOpt)return null;await previewDone;checkM2Export(m2);await drainRetainedPreviewWorkspaces();await closePreparationSources({pendingOnly:true});if(usefulNlm||transactionalOcr||operationAdaptive)await retainedRetirement.drain();if(transactionalOcr&&result?.operation==='various.ocr')await retireOcrAuxiliary();const featureTask=task.operation==='m2.trufor'&&(truforWebGPUOperation==='m2.trufor-v3'||truforWebGPUOperation==='m2.trufor-mini2p')?{...task,operation:truforWebGPUOperation}:task;
   localFeaturePolicy.assertTaskAvailable(featureTask);prepareRetainedViews(task);task=await sourceRegionTask(task,extras,{signal:controller?.signal});if(finalDepthOpt){task=snapshotFinalDepthTask(task);finalDepthRequestedTask=snapshotFinalDepthTask(task);
    if(coreResultRetirement)throw new EngineError('RETIREMENT_PENDING','The previous core result is still retiring');await retainedRetirement.drain();
    finalDepthRestoration=await finalDepthBank.beforeRun(finalDepthRequestedTask,{...context,signal:controller?.signal},finalDepthGeneration,finalDepthRetirementCheckpoint);
    if(finalDepthRestoration){const next=finalDepthRestoration.answer,previous=result,currentSource=source,current=()=>!disposed&&!controller?.signal.aborted&&source===currentSource&&result===previous&&context.isCurrent()===true&&finalDepthRestoration.current();let accepted=false,failed=false,primary;
     try{if(!current())return null;if(await context.onCoreResult(next,{previous,task,isCurrent:current})!==true||!current())return null;finalDepthRestoration.accept();result=next;accepted=true;if(previous&&previous!==next){retainedRetirement.track(previous);try{await retainedRetirement.retire(previous);}catch(cleanup){Object.assign(next.metrics??={},{retainedCleanup:{pending:true,code:cleanup?.code??'RETIREMENT_FAILED',message:String(cleanup?.message??cleanup)}});}}return next;}
     catch(error){failed=true;primary=error;throw error;}
     finally{if(!accepted)try{await finalDepthRestoration.abandon();}catch(cleanup){if(!failed)throw cleanup;try{if(Object.isExtensible(primary))primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanup];}catch{}}}
    }
    if(context.restoreDepthOnly===true||!context.isCurrent()||finalDepthGeneration!==finalDepthBank.generation||controller?.signal.aborted)return null;
   }
   if(humanNlmRecompute(task)&&(!(context.humanRecompute===true&&typeof context.onCoreResult==='function'&&typeof context.isCurrent==='function')||!['native-regions','membership'].includes(sourceRegionDomainShape(task.sourceRegionDomain))))throw new EngineError('RECOMPUTE_UNAVAILABLE','Explicit backend recomputation currently requires a current transactional NLM source-region result.');
   // Comparable work begins after this lane and its source/domain snapshot are admitted.
   // Previous display/preview/queue retirement is not CPU/GPU execution cost.
   if(usefulNlm&&nlmAdaptive){try{usefulObservation=await nlmAdaptive.prepare(task,{sha256:source?.sha256,width:source?.surface?.width,height:source?.surface?.height},{signal:controller?.signal});task=usefulObservation.task;}catch{/* Optional observation cannot reject the requested analysis. */}checkAbort(controller?.signal);if(!context.isCurrent())return null;if(usefulObservation?.decision.blocked)throw new EngineError('BACKEND_NOT_ADMITTED','The requested NLM backend is not admitted by the current capability or numerical contract.');}
   const genericEligible=!finalDepthRestoration&&!usefulOcr&&(!usefulNlm||!['native-regions','membership'].includes(usefulNlmDomains.get(task.sourceRegionDomain)?.domain?.shape));
   // A cold SSIM request has no reference descriptor yet. Use the very
   // same owned image for the admission, history key and eventual calculation.
   const lateReference=genericEligible&&operationAdaptive&&task.operation==='comparison.image'&&
    (task.backend??'auto')==='auto'&&task.params?.view==='ssim'&&!task.params?.metrics&&
    !!extras.reference&&reference?.blob!==extras.reference;
   async function prepareAdmittedOperation(){const actualSource=source,startedAt=performance.now();try{const described=usefulTaskInputs(task,extras,{median,quality,reference,mask,prnu,source:actualSource});let owner;
     if(task.operation.startsWith('m2.')){const method=task.operation.slice(3);let configuration=usefulM2Configurations.get(method);if(!configuration){configuration=await m2ToolConfiguration(method);usefulM2Configurations.set(method,configuration);}const caps=await engine.capabilities(),memory=caps.memory,existing=m2Method===method?m2:null,limit=existing?.ready?.memory?.budgetBytes??sharedLimit(memory,m2MemoryBudgetBytes);owner=externalUsefulOwner(task,{version:caps.version,profile:existing?.ready?.profile??caps.resourceProfile,budget:{limit},cpuKernel:'auto',image:{...actualSource,width:actualSource.surface.width,height:actualSource.surface.height,segmented:true},m2Configuration:configuration});if(owner&&!existing)owner={...owner,performanceIdentityComplete:false};}
     else owner=typeof engine.describeUsefulOperation==='function'?await engine.describeUsefulOperation({task:described,imageId:actualSource?.id},hooks()):null;
     usefulOwner=owner;
     if(task.operation.startsWith('m2.'))afterUseful=(next,m2Owner=m2)=>{if(!next||source!==actualSource)return next;next={...next,provenance:{...next.provenance,originalSha256:actualSource.sha256}};const seenLimit=next.metrics?.memory?.budgetBytes,actualProfile=m2Owner?.ready?.profile,actualOwner={...usefulOwner,...(seenLimit?{budgetBytes:seenLimit}:{}),...(actualProfile?{profile:actualProfile.id,threads:Math.min(32,actualProfile.maxWorkers)}:{})},evidence=externalUsefulEvidence(actualOwner,next);return evidence?{...next,metrics:{...next.metrics,usefulWork:evidence}}:next;};
     else if(['metadata.structure','metadata.location'].includes(task.operation))afterUseful=next=>{if(!next||!usefulOwner)return next;const evidence=nativeUsefulEvidence(usefulOwner,next);return evidence?{...next,metrics:{...next.metrics,usefulWork:evidence}}:next;};usefulOperationObservation=await operationAdaptive.prepareWithOwner(task,{sha256:actualSource?.sha256,width:actualSource?.surface?.width,height:actualSource?.surface?.height,identityVerified:!!sourceInput?.blob&&actualSource?.provenance?.decoder!=='caller'},{method:backendMethod(task.operation,task.params,extras),completionClass,owner,signal:controller?.signal,startedAt,isCurrent:()=>source===actualSource&&!disposed});task=usefulOperationObservation.task;}catch{/* Optional identity cannot reject actual work. */}checkAbort(controller?.signal);if(usefulOperationObservation?.decision.blocked)throw new EngineError('BACKEND_NOT_ADMITTED','The requested backend is not admitted by the actual numerical/resource owner.');}
   if(genericEligible&&operationAdaptive&&!lateReference)await prepareAdmittedOperation();
   const executeCore=async()=>{let next;if(finalDepthRestoration)return finalDepthRestoration.answer;
   await configure(task.operation,task.params);const params={...task.params};let prnuPreparedNow=false;
   if(task.operation==='comparison.image'){if(!extras.reference)throw Error('Choisissez une image de référence.');if(reference?.blob!==extras.reference){if(reference){const old=reference;await engine.unload(old.id);reference=null;}const id='reference-'+crypto.randomUUID();const descriptor=await engine.loadBlob({id,blob:extras.reference,layout:'segmented'},hooks());reference={id,blob:extras.reference,surface:descriptor.surface};}params.referenceImageId=reference.id;
    if(lateReference){
     try{checkAbort(controller?.signal);await prepareAdmittedOperation();}
     catch(error){
      const loaded=reference;
      try{await engine.unload(loaded.id);if(reference===loaded)reference=null;}
      catch(cleanup){if(error&&Object.isExtensible(error))error.cleanupError=cleanup;}
      throw error;
     }
    }
   }
   if(task.operation==='noise.prnu'){
    const querySha256=source.sha256,queryImageId=source.id;
    if(!prnu||prnu.file!==extras.database||prnu.training!==extras.training||prnu.camera!==extras.camera||!extras.database&&prnu.trainingQuerySha256!==querySha256){
     const preparationStarted=performance.now();
     // A refused human mode leaves the previous reference owned and untouched.
     // The optional resolver consumes a transversal decision; it runs no probe.
     let choice;if(!extras.database&&extras.training?.length){choice=await prnuTrainingBackendChoice(task.backend??'auto',resolvePrnuTrainingBackend,{querySha256,queryWidth:source.width??source.surface?.width,queryHeight:source.height??source.surface?.height,trainingFileCount:extras.training.length,signal:controller?.signal});checkAbort(controller?.signal);}
     if(prnu){const old=prnu;await engine.unload(old.id);prnu=null;}
     const id='prnu-'+crypto.randomUUID(),nextPrnu={id,file:extras.database,training:extras.training,camera:extras.camera,...(!extras.database?{trainingQuerySha256:querySha256}:{})};let preparation;
     if(extras.database){await engine.loadPrnuDatabase({id,blob:extras.database},hooks());prnu=nextPrnu;preparation={kind:'imported-database',trainingOperatorProvenance:'original HDF5 training_manifest when present; no local training'};}
     else if(extras.training?.length){const built=await engine.buildPrnuDatabase({id,queryImageId,singleCamera:extras.camera||'Camera',files:extras.training,outputLayout:'pages',...(choice.backend?{backend:choice.backend}:{})},hooks());prnu=nextPrnu;preparation=prnuTrainingPreparationMetadata(choice,built.metrics);}
     else throw Error('Choisissez une base PRNU ou des images d’apprentissage.');
     nextPrnu.preparation={...preparation,requestToPublicationMs:performance.now()-preparationStarted,snapshotPublicationAcknowledged:true};prnu=nextPrnu;prnuPreparedNow=true;
    }
    params.databaseId=prnu.id;
   }
   if(['tampering.copyMove.brisk','tampering.copyMove.akaze','tampering.copyMove.orb'].includes(task.operation)&&extras.mask){if(mask?.blob!==extras.mask){if(mask){const old=mask;await engine.unload(old.id);mask=null;}const id='mask-'+crypto.randomUUID();await engine.loadBlob({id,blob:extras.mask,layout:'segmented'},hooks());mask={id,blob:extras.mask};}params.maskImageId=mask.id;}
   if(task.operation==='various.median')params.modelId=median;
   if(task.operation==='jpeg.quality'){if(!quality){const manifest=await individualModels();if(manifest.quality){const response=await fetch(asset(manifest.quality.url),{signal:controller?.signal});if(!response.ok)throw Error('Modèle de qualité JPEG absent.');await engine.loadQualityModel({id:'quality-model',blob:await response.blob()},hooks());quality='quality-model';}}params.modelId=quality??null;}
   if(task.operation==='metadata.structure'||task.operation==='metadata.location'){const originalBlob=await engine.originalBlob(source.id);next={id:task.id,imageId:source.id,operation:task.operation,status:'ok',provenance:{engine:deployment.engineVersion,originalSha256:source.sha256,operation:task.operation,input:'original-encoded-bytes'},...await engine.inspectMetadata({blob:originalBlob,sourceSha256:source.sha256,mode:task.operation==='metadata.structure'?'headers':'location'},hooks())};}
   else {
    const key=task.operation==='ai.clones.d2prl'?d2AnalysisKey({...task,imageId:source.id}):null;
    const previous=key&&d2Analysis?.key===key?d2Analysis:null;
    // An interrupted projection does not invalidate its expensive raw bank.
    if(task.operation==='ai.clones.d2prl'&&!previous)d2Analysis=null;
    if(task.operation==='ai.clones.segmentation'){
     const model=await segmentationModel(params.variant),input={...task,imageId:source.id,params};
     // The workspace pool performs configuration and inference in one existing
     // engine queue admission. A standalone engine has no competing documents.
     if(typeof engine.runConfiguredSegmentation==='function')next=await engine.runConfiguredSegmentation(input,model,hooks());
     else{await configureSegmentationModel(engine,model,hooks());next=await engine.run(input,hooks());}
    }else if(previous){
     const refilter={...task,imageId:source.id,regions:undefined,params:{inputSide:d2prlInputSide(params.inputSide),minimum:params.minimum,exclusions:params.exclusions??[],...(params.scientificScope?{scientificScope:params.scientificScope}:{}),refilterOf:previous.analysisId}};
     try{next=await engine.run(refilter,hooks());}
     catch(error){if(error.code!=='CACHE_MISS')throw error;next=await engine.run({...task,imageId:source.id,params},hooks());}
    }else next=await engine.run({...task,imageId:source.id,params},hooks());
    const analysisId=next.data?.metadata?.analysisId;
    if(key&&analysisId)d2Analysis={key,analysisId};
   }if(task.operation==='noise.prnu'&&prnu?.preparation){next={...next,metrics:{...next.metrics,prnuReferencePreparation:{...prnu.preparation,...(prnu.trainingQuerySha256?{trainingQuerySha256:prnu.trainingQuerySha256}:{}),performedNow:prnuPreparedNow,referenceCache:prnuPreparedNow?'miss':'hit',referenceDatabaseId:prnu.id}},...(prnu.preparation.explicitGpuFallback?{warnings:[...(next.warnings??[]),{code:'PRNU_TRAINING_GPU_FALLBACK',message:'Some requested GPU training residuals used the explicit CPU fallback; actual operators are preserved in the HDF5 training manifest.'}]}:{})};}return next;
   };
   const retireIdleChild=async()=>{
    if(!m2?.externalAdmission||result?.m2Result||m2PresentationSource||
       task.operation==='m2.'+m2Method)return;
    await retireM2(m2);m2=null;m2Method=null;
   };
   if(transactionalOcr||task.operation==='m2.catnet')await retireIdleChild();
   // CAT-Net keeps Original encoded bytes and stages the new native result.
   // The old published result is retired only after the replacement is ready.
   if(task.operation==='m2.catnet'&&task.sourceRegionDomain&&sourceRegionDomainShape(task.sourceRegionDomain)!=='identity'){
    const request=await prepareCatnetScopedBlobRequest({blob:sourceInput?.blob,domain:task.sourceRegionDomain,sourceSha256:source.sha256,params:task.params},hooks());
    let candidate=m2Method==='catnet'?m2:null,staged,committed=false;const ownsCandidate=!candidate;
    try{
     if(!candidate){candidate=withM2NativeSourceTransport(await startSharedM2('catnet',task,m2Factory));}
     staged=await analyzeCatnetScopedBlob({client:candidate,request,acquirePresentation:domain=>acquireSourceRegionReaderNow({sourceRegionDomain:domain,purpose:'preparation-envelope'},{ownerQueue:true}),...hooks(),backend:task.backend});
     const native=catnetScopedToolResult(task,source,staged);
     if(candidate.externalAdmission)rememberPeak('catnet',task.backend,source?.surface,native.metrics);
     const output=afterUseful(candidate.externalAdmission?
       {...native,metrics:{...native.metrics,externalAdmission:candidate.externalAdmission}}:native,candidate);checkAbort(controller?.signal);
     await release();if(m2&&m2!==candidate)await retireM2(m2);m2=candidate;m2Method='catnet';m2PresentationSource=staged.presentation;result=output;committed=true;
     for(const key of['reference','mask','prnu']){const old=key==='reference'?reference:key==='mask'?mask:prnu;if(old){await engine.unload(old.id);if(key==='reference')reference=null;else if(key==='mask')mask=null;else prnu=null;}}
     return result;
    }catch(error){if(!committed){const failures=[];try{await staged?.retire();}catch(e){failures.push(e);}if(ownsCandidate){if(error&&typeof error==='object')retiredM2Failures.add(error);try{await retireM2(candidate);}catch(e){failures.push(e);}}if(failures.length&&Object.isExtensible(error))error.cleanupErrors=failures;}throw error;}
   }
   if(publicCore)await release();
   if(transactionalCore||publicCore){
    if(transactionalCore&&typeof context.isCurrent!=='function')throw new EngineError('INVALID_ARGUMENT','A synchronous core publication owner is required');
    if(coreResultRetirement)throw new EngineError('RETIREMENT_PENDING','The previous core result is still retiring');
    await retainedRetirement.drain();await retireIdleChild();const previous=result,currentSource=source,current=()=>!disposed&&!controller?.signal.aborted&&source===currentSource&&result===previous&&(task.operation!=='colors.pca'||!finalDepthOpt||finalDepthGeneration===finalDepthBank.generation)&&(!transactionalCore||context.isCurrent()===true);let next,accepted=false,failed=false,primary;
    try{
     if(!current()||finalDepthRestoration&&!finalDepthRestoration.current()){if(publicCore)throw new EngineError('CANCELLED','The ordinary result owner changed.');return null;}next=afterUseful(await executeCore());checkAbort(controller?.signal);const finalDepthCandidate=finalDepthOpt&&!finalDepthRestoration?finalDepthBank.createCandidate(finalDepthRequestedTask,next,{...context,signal:controller?.signal},finalDepthGeneration):null;
     if(publicCore&&!current())throw new EngineError('CANCELLED','The ordinary result owner changed.');
     if(transactionalCore&&(!current()||await context.onCoreResult(next,{previous,task,isCurrent:current})!==true||!current()))return null;
     // UI domain validation and adoption have both ACKed. No await separates
     // that admission from the scientific owner swap. Old handles retire later.
     if(finalDepthRestoration)finalDepthRestoration.accept();result=next;accepted=true;if(finalDepthOpt&&!finalDepthRestoration)finalDepthBank.adoptCandidate(finalDepthCandidate,next,{...context,signal:controller?.signal},finalDepthGeneration);
     if(previous&&previous!==next){retainedRetirement.track(previous);try{await retainedRetirement.retire(previous);}catch(cleanup){Object.assign(next.metrics??={}, {retainedCleanup:{pending:true,code:cleanup?.code??'RETIREMENT_FAILED',message:String(cleanup?.message??cleanup)}});}}
     return next;
    }catch(error){failed=true;primary=error;throw error;}
    finally{if(next&&!accepted)try{if(finalDepthRestoration)await finalDepthRestoration.abandon();else{retainedRetirement.track(next);await retainedRetirement.retire(next);}}catch(cleanup){if(!failed)throw cleanup;try{if(Object.isExtensible(primary))primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanup];}catch{}}}
   }
   if(!transactionalOcr)await release();
   // Auxiliary images/databases belong to their tool; the original and evictable
   // analysis caches survive tool changes without pinning unrelated workspaces.
   if(!transactionalOcr&&reference&&task.operation!=='comparison.image'){const old=reference;await engine.unload(old.id);reference=null;}
   if(!transactionalOcr&&mask&&(!extras.mask||!['tampering.copyMove.brisk','tampering.copyMove.akaze','tampering.copyMove.orb'].includes(task.operation))){const old=mask;await engine.unload(old.id);mask=null;}
   if(!transactionalOcr&&prnu&&task.operation!=='noise.prnu'){const old=prnu;await engine.unload(old.id);prnu=null;}
   if(task.operation.startsWith('m2.')){const method=task.operation.slice(3);
   const dino=method==='dinolizer'||method==='dinolizer-mini';
   if(dino&&task.sourceRegionDomain&&sourceRegionDomainShape(task.sourceRegionDomain)!=='identity')throw new EngineError('INVALID_INPUT','DinoLizer analyse uniquement l’image entière.');
   if(m2&&(m2Method!==method||m2Compatible&&!await m2Compatible(source?.surface)))await retireM2(m2);
   if(m2?.needsFullAdmission?.()&&!result&&!m2PresentationSource){
    // Re-fund a warm runtime first. Only the exact shortfall identified
    // before inference permits an empty child to re-plan with less memory.
    try{await m2.resumeResults(true);}
    catch(error){
     if(error?.code!=='MEMORY_LIMIT'||error.details?.stage!=='resume-grant')throw error;
     checkAbort(controller?.signal);
     const state=await m2.prepareReuse?.();
     if(!state?.reusable)throw error;
     await retireM2(m2);
     checkAbort(controller?.signal);
    }
   }
   if(!m2){m2=withM2NativeSourceTransport(await startSharedM2(method,task,(dino?(await import('./unified-engine/src/dinolizer/client.js')).createOwnedDinoClient:m2Factory)));m2Method=method;}let reader;const shape=task.sourceRegionDomain&&sourceRegionDomainShape(task.sourceRegionDomain),nativeRectangle=shape==='rectangle',nativeContexts=['cfa','trufor','trufor-mini','rita'].includes(method)&&['native-regions','membership'].includes(shape);if(nativeRectangle||nativeContexts)reader=await acquireSourceRegionReaderNow({sourceRegionDomain:task.sourceRegionDomain,purpose:nativeContexts?'analysis-native-contexts':'analysis-rectangle',...(nativeContexts?{scientificConsumer:'m2.'+method}:{})},{ownerQueue:true});const descriptor=reader?await m2[nativeContexts?'analyzeNativeContexts':'analyzeNativeRectangle'](method,reader,task.params,{...hooks(),backend:task.backend}):await m2.analyzeBlob(method,extras.file,task.params,{...hooks(),backend:task.backend,expectedSourceSha256:source.sha256,...(dino?{original:dinoOriginal(extras.file)}:{})});let metadata;try{metadata=await m2.metadata(descriptor);}catch(error){await m2.release(descriptor.id);throw error;}const resultDomain=reader?.sourceRegionDomain??task.sourceRegionDomain,resultSource=reader?.sourceRegionSourceSurface??(resultDomain?source.surface:undefined);const ritaModes=['overlay','probability','mask'],ritaInitial=ritaModes.includes(task.view?.mode)?task.view.mode:'overlay';const views=dino?['overlay','paper','mask','probability','intensity']:method==='splicebuster'?splicebusterViews(metadata):method==='forgeryscope'?[]:method==='rita'?[ritaInitial,...ritaModes.filter(mode=>mode!==ritaInitial)]:method==='trufor'?['map','confidence','noiseprint_pp',...(descriptor.fields?.neuron333?['neuron333']:[])]:method==='trufor-mini'?['map',...(descriptor.fields?.noiseprint_pp?['noiseprint_pp']:[])]:[0,1,2];result={id:task.id,imageId:source.id,operation:task.operation,status:'ok',data:metadata,provenance:{...metadata.provenance,...(resultDomain?{sourceRegionDomain:resultDomain,sourceRegionOrigin:[...resultDomain.origin],originalEncodedBytesPreserved:true}:{})},metrics:m2.externalAdmission?{...metadata.metrics,externalAdmission:m2.externalAdmission}:metadata.metrics,...(resultDomain?{sourceRegionDomain:resultDomain,sourceRegionOrigin:[...resultDomain.origin],sourceRegionSourceSurface:resultSource}:{}),m2Result:descriptor,views:views.map(view=>({id:'m2-'+descriptor.id+'-'+(resultDomain?resultDomain.fingerprint+'-':'')+view,revision:1,width:descriptor.width,height:descriptor.height,format:'rgb8',m2Result:descriptor.id,view,...(resultDomain?{sourceRegionDomain:resultDomain,sourceRegionOrigin:[...resultDomain.origin]}:{}),...(method==='rita'?{ritaPresentation:{mode:view,score:{id:'m2-score-'+descriptor.id,revision:1,m2Result:descriptor.id,field:'map'},threshold:ritaDisplayThreshold(task.view?.threshold),opacity:ritaDisplayOpacity(task.view?.opacity)}}:{})}))};if(['trufor','trufor-mini'].includes(method)&&descriptor.fields?.map)result.views.push({...result.views[0],id:'m2-'+descriptor.id+'-'+(resultDomain?resultDomain.fingerprint+'-':'')+'map-alternative',view:'map_alternative',truforPalette:!metadata.metadata?.fragmented,truforFields:descriptor.fields});if(m2.externalAdmission)rememberPeak(method,task.backend,source?.surface,result.metrics);result=afterUseful(result);return result;}
   if(m2&&!transactionalOcr){await retireM2(m2);m2=null;m2Method=null;}
   if(isExtensionTool(task.operation)){
    const input={...task,imageId:source.id},configuration=extensionConfiguration();
    if(typeof engine.runConfiguredExtension==='function')result=await engine.runConfiguredExtension(input,configuration,hooks());
    else{await configureExtensionModels(engine,configuration,hooks());result=await engine.run(input,hooks());}
    result=extensionSourcePresentation(result);return result;
   }
   if(task.operation==='various.ocr'){
    const ocrStartedAt=performance.now(),ocrSource=source,ocrCurrent=typeof context.isCurrent==='function'?context.isCurrent:()=>!disposed&&source===ocrSource;const configuration=await (await import('./ocr-models.js?v=0.38.0')).ocrConfiguration({algorithm:task.params?.algorithm});let input={...task,imageId:source.id,backend:task.backend??'auto'};
    if(usefulOcr&&operationAdaptive&&typeof engine.describeOcrUsefulWork==='function'){
     await engine.loadOcrModels(configuration,hooks());checkAbort(controller?.signal);const owner=await engine.describeOcrUsefulWork(input.params,hooks());
     try{usefulOperationObservation=await operationAdaptive.prepareWithOwner(input,{sha256:source?.sha256,width:source?.surface?.width,height:source?.surface?.height},{method:'tesseract',completionClass,owner,startedAt:ocrStartedAt,signal:controller?.signal,isCurrent:ocrCurrent});input=usefulOperationObservation.task;}catch{}
     checkAbort(controller?.signal);if(!ocrCurrent())return null;if(usefulOperationObservation?.decision.blocked)throw new EngineError('BACKEND_NOT_ADMITTED','The requested OCR backend is not admitted by its current resource or numerical contract.');
    }
    const previous=result,currentSource=source,current=()=>!disposed&&!controller?.signal.aborted&&source===currentSource&&(!transactionalOcr||result===previous&&context.isCurrent()===true);let next,accepted=false,failed=false,primary;
    try{
     if(!current())return null;
     if(typeof engine.runConfiguredOcr==='function')next=await engine.runConfiguredOcr(input,configuration,hooks());
     else{await engine.loadOcrModels(configuration,hooks());next=await engine.run(input,hooks());}
     checkAbort(controller?.signal);if(!current())return null;
     next.parameterViews=[ocrDisplay(next,next.sourceRegionSourceSurface??source.surface)];if(next.sourceRegionDomain)next.parameterViews=next.parameterViews.map(view=>({...view,sourceRegionDomain:next.sourceRegionDomain,sourceRegionOrigin:next.sourceRegionOrigin,sourceRegionSourceSurface:next.sourceRegionSourceSurface}));
     if(transactionalOcr&&(await context.onCoreResult(next,{previous,task:input,isCurrent:current})!==true||!current()))return null;
     result=next;accepted=true;
     if(transactionalOcr&&previous&&previous!==next){retainedRetirement.track(previous);try{await retainedRetirement.retire(previous);}catch(cleanup){Object.assign(next.metrics??={}, {retainedCleanup:{pending:true,code:cleanup?.code??'RETIREMENT_FAILED',message:String(cleanup?.message??cleanup)}});}}
     if(transactionalOcr&&!next.metrics?.retainedCleanup?.pending){
      try{await retireOcrAuxiliary();}
      catch(cleanup){Object.assign(next.metrics??={}, {retainedCleanup:{pending:true,code:cleanup?.code??'RETIREMENT_FAILED',message:String(cleanup?.message??cleanup)}});}
     }
     return next;
    }catch(error){failed=true;primary=error;throw error;}
    finally{if(next&&!accepted){retainedRetirement.track(next);try{await retainedRetirement.retire(next);}catch(cleanup){if(!failed)throw cleanup;try{if(Object.isExtensible(primary))primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanup];}catch{}}}}

   }
   result=afterUseful(await executeCore());return result;
  }));if(usefulNlm)void requested.then(()=>usefulObservation?.complete(requested),()=>usefulObservation?.complete(requested)).catch(()=>{});void requested.then(()=>usefulOperationObservation?.complete(requested),()=>usefulOperationObservation?.complete(requested)).catch(()=>{});return requested;},
  readTable:(table,offset=0,length=128,options={})=>enqueue(()=>engine.readTable({tableId:table.id,revision:table.revision,offset,length,...(options.displayColors===true?{displayColors:true}:{})},hooks())),
  // Batch decisions read scientific values, never colours from a rendered map.
  readScalar:(descriptor,rect,field,options={})=>enqueue(async()=>{
   if((['m2.trufor','m2.trufor-mini','m2.rita'].includes(result?.operation)&&result.data?.metadata?.fragmented)||(result?.operation==='jpeg.comprint'&&result.metrics?.sourceRegionPolicy==='native-comprint-contexts-global-statistics'))return readNativeContextScalar({result,source,rect,field,expected:descriptor,signal:options.signal,windowBytes:m2?.ready?.windowBytes,readArray:(...args)=>m2.readArray(...args),readPlane:async(d,rect)=>(await engine.readPlane({surfaceId:d.id,revision:d.revision,rect},hooks())).plane.data});
   if(result?.operation==='m2.catnet'&&result.data?.metadata?.fragmented)return readCatnetNativeScalar({client:m2,result,source,rect,field,expected:descriptor,signal:options.signal});
   if(result?.m2Result){
    if(result.operation===SPLICEBUSTER_OPERATION){
     if(descriptor?.m2Result!==undefined&&descriptor.m2Result!==result.m2Result.id)throw new EngineError('INVALID_INPUT','Splicebuster scalar descriptor belongs to another result.');
     return readSplicebusterScalar({width:result.m2Result.width,height:result.m2Result.height,metadata:result.data,rect,field:field??descriptor?.view??'map',signal:options.signal??controller?.signal,
      readArray:(name,offset,count)=>m2.readArray(result.m2Result.id,name,offset,count)});
    }
    const name=field??'map',out=new Float32Array(rect.width*rect.height);
    for(let y=0;y<rect.height;y++)out.set(await m2.readArray(result.m2Result.id,name,(rect.y+y)*result.m2Result.width+rect.x,rect.width),y*rect.width);
    return out;
   }
   const input={surfaceId:descriptor.id,revision:descriptor.revision,rect};
   const answer=await engine[descriptor.format==='mask8'?'readMask':'readPlane'](input,hooks());
   return (answer.mask??answer.labels??answer.plane??answer.pixels).data;
  }),
  derive:patches=>enqueue(()=>work(async()=>{
   const scope=exportSinkScopeFor(client);await scope.retryFailed();const owner=scope.begin();let memoryLease;
   try{
    const derived=await engine.deriveOriginal({imageId:source.id,patches,output:'archive',storage:'temporary'},hooks());
    owner.after(()=>engine.releaseExport(derived.archive.id));owner.after(async()=>{if(memoryLease){await engine.releaseExternalMemory(memoryLease.id);memoryLease=null;}});
    const sink=await owner.open(createExportSink,{memoryBudgetBytes:Math.max(1,derived.sizeBytes),signal:controller.signal,mime:'application/octet-stream'});
    if(sink.storage==='memory')memoryLease=await engine.reserveExternalMemory({bytes:derived.sizeBytes+2*1024**2});
    for(let offset=0;offset<derived.archive.byteLength;offset+=1024**2){const {bytes}=await engine.readExport({exportId:derived.archive.id,revision:derived.archive.revision,offset,length:Math.min(1024**2,derived.archive.byteLength-offset)},hooks());await sink.write(bytes);}
    const artifact=owner.finish(sink,await sink.finish());checkAbort(controller.signal);const{archive,...report}=derived;return{...report,...owner.borrow(artifact)};
   }catch(error){return owner.fail(error);}
  })),
  loadModel:(kind,file)=>enqueue(()=>work(async()=>{
   await closePreparationSources({pendingOnly:true});const id=kind+'-'+crypto.randomUUID();let staged=false,retirement,failed=false,primary;
   const owner={get retiring(){return staged;},invalidate(){staged=false;preparationSources.delete(owner);},close(){if(!staged)return Promise.resolve();if(retirement)return retirement;retirement=Promise.resolve().then(()=>engine.unload(id)).then(()=>{staged=false;preparationSources.delete(owner);}).finally(()=>{retirement=null;});return retirement;}};
   try{await engine[kind==='median'?'loadMedianModel':'loadQualityModel']({id,blob:file},hooks());staged=true;preparationSources.add(owner);const old=kind==='median'?median:quality;if(old)await engine.unload(old);if(kind==='median')median=id;else quality=id;staged=false;preparationSources.delete(owner);}
   catch(error){failed=true;primary=error;throw error;}
   finally{if(staged)try{await owner.close();}catch(cleanup){if(failed){if(primary!==null&&(typeof primary==='object'||typeof primary==='function')&&Object.isExtensible(primary))try{primary.cleanupError=cleanup;}catch{}}else throw cleanup;}}
  })),
  previewResponseDisplay:(display,{signal,isCurrent=()=>true,continuity,onComputeStart,onComputeEnd}={})=>enqueue(async()=>{
   const basis=result,nativeSource=source,current=()=>!disposed&&!signal?.aborted&&result===basis&&!!basis&&source===nativeSource&&!!nativeSource&&isCurrent()===true;
   const check=()=>{if(!current())throw new EngineError('CANCELLED','Response preview owner changed.');};check();
   if(!['ai.text.doctamper','jpeg.comprint','m2.rita'].includes(basis.operation)||!(display.ritaPresentation||display.dtdPresentation||display.comprintPresentation))return null;
   const plan=await displayPreviewPlan(display,{continuity});check();const count=Math.ceil(display.width/plan.previewStep)*Math.ceil(display.height/plan.previewStep);
   return serialRetainedPreviewWorkspace(count*40+65536,async()=>{check();const started=performance.now();try{onComputeStart?.();}catch{}try{const pixels=await(plan.ritaPresentation?ritaProxyPixels(plan,{x:0,y:0,w:display.width,h:display.height,step:plan.previewStep}):responseProxyPixels(plan,{x:0,y:0,w:display.width,h:display.height,step:plan.previewStep}));check();
    if(pixels?.format!=='rgb8'||!(pixels.data instanceof Uint8Array)||pixels.data.length!==count*3||pixels.width*pixels.height!==count)throw new EngineError('PREVIEW_UNAVAILABLE','Response RGB differs from its admitted grid.');
    const requested=plan.ritaPresentation??plan.comprintPresentation??plan.dtdPresentation,calculated={...requested,threshold:plan.ritaPresentation?ritaDisplayThreshold(requested.threshold):plan.comprintPresentation?Math.round(Math.max(0,requested.threshold??0)):displayThresholdForProxy(requested.threshold,DEFAULT_DTD_THRESHOLD)};
    return{...plan,pixels:{...pixels,data:pixels.data.slice(),logicalWidth:display.width,logicalHeight:display.height,preview:true},requestedPresentation:structuredClone(requested),calculatedPresentation:structuredClone(calculated),provisional:true,approximate:true,exportable:false,adaptivePreview:{token:plan.adaptivePreview.token,milliseconds:performance.now()-started,setupMilliseconds:0,cold:false,pixels:count}};}finally{try{onComputeEnd?.({milliseconds:performance.now()-started});}catch{}}
   });
  }),
  planDisplayPreview:display=>enqueue(()=>displayPreviewPlan(display)),
  prepareDisplayPreview:display=>enqueue(async()=>{const bounded=await displayPreviewPlan(display);await(bounded.ritaPresentation?prepareRitaProxy(bounded):prepareResponseProxy(bounded));}),
  readWindow:(display,rect)=>enqueue(()=>pixels(display,rect)),
  readNativePixels:(display,rect,{signal}={})=>enqueue(()=>work(async()=>{
   checkAbort(signal);if(display?.format!=='rgb16'||display.depth!==16||typeof display.id!=='string'||!Number.isSafeInteger(display.revision)||![display.width,display.height].every(v=>Number.isSafeInteger(v)&&v>0)||!rect||![rect.x,rect.y,rect.width,rect.height].every(Number.isSafeInteger)||rect.x<0||rect.y<0||rect.width<=0||rect.height<=0||rect.x>display.width-rect.width||rect.y>display.height-rect.height)throw new EngineError('INVALID_INPUT','An exact native16 source window is required.');
   const native=await nativeReadSurface(display);
   const answer=await engine.readNativePixels({surfaceId:native.id,revision:native.revision,rect},hooks());checkAbort(signal);const p=answer?.pixels;if(p?.format!=='rgb16'||p.depth!==16||p.width!==rect.width||p.height!==rect.height||!(p.data instanceof Uint16Array)||p.data.length!==rect.width*rect.height*3)throw new EngineError('INVALID_INPUT','Native16 pixels differ from the requested exact RGB grid.');return p;
  },{signal})),
  readNativeSampledPixels:(display,tile,{signal}={})=>enqueue(()=>work(async()=>{
   checkAbort(signal);if(display?.format!=='rgb16'||display.depth!==16||typeof display.id!=='string'||!Number.isSafeInteger(display.revision)||![display.width,display.height].every(v=>Number.isSafeInteger(v)&&v>0)||!tile||![tile.x,tile.y,tile.w,tile.h,tile.step].every(Number.isSafeInteger)||tile.x<0||tile.y<0||tile.w<=0||tile.h<=0||tile.step<=0||tile.x>display.width-tile.w||tile.y>display.height-tile.h)throw new EngineError('INVALID_INPUT','A bounded native16 sampled window is required.');
   const grid=displayGeometry(display,tile),native=await nativeReadSurface(display);
   const answer=await engine.readNativePixels({surfaceId:native.id,revision:native.revision,tile},hooks());checkAbort(signal);const p=answer?.pixels,width=grid.width,height=grid.height;if(p?.format!=='rgb16'||p.depth!==16||p.width!==width||p.height!==height||!(p.data instanceof Uint16Array)||p.data.length!==width*height*3||answer.origin?.[0]!==tile.x||answer.origin?.[1]!==tile.y||answer.samplingStep!==tile.step||answer.logicalRect?.x!==tile.x||answer.logicalRect?.y!==tile.y||answer.logicalRect?.width!==tile.w||answer.logicalRect?.height!==tile.h)throw new EngineError('INVALID_INPUT','Native16 pixels differ from the requested sampled RGB grid.');return{...p,origin:{x:tile.x,y:tile.y},samplingStep:tile.step,logicalRect:{...answer.logicalRect}};
  },{signal})),
  readTile:(display,tile,displayRead)=>enqueue(async()=>{
   const assertCurrent=()=>{if(displayRead?.isCurrent&&displayRead.isCurrent()!==true)throw new EngineError('CANCELLED','Obsolete display read.');};assertCurrent();const read=async()=>{
   if(display.retainedParameterView)return retainedPixels(display,tile);
   if(display.responsePreview){const started=performance.now(),pixels=await(display.ritaPresentation?ritaProxyPixels(display,tile):responseProxyPixels(display,tile));if(display.adaptivePreview?.token){Object.assign(display.adaptivePreview,{milliseconds:performance.now()-started,setupMilliseconds:0,cold:false,pixels:pixels.width*pixels.height});displayAdaptive.observe(display.adaptivePreview.token,display.adaptivePreview);}return pixels;}
   if(display.ritaPresentation)return ritaPixels(display,tile);
   if(display.dtdPresentation||display.comprintPresentation)return activationPixels(display,tile);
   if(display.truforPalette)return truforPalettePixels(display,tile);
   if(display.biomePresentation)return biomePixels(display,tile,true);
   if(display.cloneView)return clonePixels(display,tile,{assertCurrent});
   if(sourceAliases.has(display.id)){if(!source&&sourceInput){await restoreCanonicalSource();}if(source)display=source.surface;}
   if(display.m2Result)return (await m2.readDisplay(display.m2Result,display.view,tile)).pixels;
   if(display.pixels){const frame=await samplePixels({...display.pixels,format:'rgb8'},tile);try{return frame.pixels;}finally{frame.release();}}
   return (await engine.readDisplay({surfaceId:display.id,revision:display.revision,tile,render:display.format==='rgb8'?undefined:{range:display.range??[0,1]}},hooks())).pixels;
   };const answer=await read();assertCurrent();return answer;
  }),
  exportNpzTo:(sink,selected)=>client.export('npz',selected,{},sink),
  export:(format,selected,options={},destination)=>enqueue(()=>work(async()=>{
   if(selected?.responsePreview)throw new EngineError('INVALID_INPUT','A transient preview cannot be exported.');
   // Resolve only aliases retained for this Original source, as display reads
   // do after shared-worker invalidation. Result handles keep their own owner.
   if(sourceAliases.has(selected?.id)){if(!source&&sourceInput){await restoreCanonicalSource();}if(source)selected=source.surface;}
    const scope=exportSinkScopeFor(client);await scope.retryFailed();const exportOwner=scope.begin();
    watchParameterExportRetirement(exportOwner,source,result);
    try{
   if((selected?.retainedParameterView||selected?.m2Result||selected?.cloneView)&&['png','webp','avif','heic','tiff'].includes(format)){const surface={width:selected.width,height:selected.height,readPixels:rect=>pixels(selected,rect)},owner=selected?.m2Result?m2:engine;const artifact=await exportPresentationRaster(surface,{...options,format},{signal:controller.signal,onOwner:exportOwner.adopt,reserve:async bytes=>{const lease=await owner.reserveExternalMemory({bytes});return()=>owner.releaseExternalMemory(lease.id);}});exportOwner.complete();return exportOwner.borrow(artifact);}
   if(selected?.cloneView&&!selected.m2Result){if(['npz','csv'].includes(format))selected=cloneScientificField(selected);else if(format==='json')selected=undefined;}
   const nativeResult=result?.parameterViews?Object.fromEntries(Object.entries(result).filter(([key])=>key!=='parameterViews')):result;
   // The batch owns this destination. Retire only producer loans here, before
   // the caller verifies and publishes the file. Other downloads still borrow.
   const batch=format==='npz'?destination:undefined;
   const target=batch?{batchFile:batch.batchFile??null}:{};
   const groupMemory=['png','webp','avif','heic','tiff'].includes(format)&&destination?.groupMemory;
   const sink=batch??await exportOwner.open(createExportSink,{memoryBudgetBytes:groupMemory||32*1024**2,memoryOnly:!!groupMemory,signal:controller.signal,mime:format==='json'?'application/json':format==='csv'?'text/csv':['png','webp','avif','heic','tiff'].includes(format)?'image/'+format:'application/zip'});
    if(format==='npz'&&result?.m2Result){const descriptor=await m2.beginExport(result.m2Result.id,hooks()),owner=m2;exportOwner.after(async()=>{const ack=await owner.releaseExport(descriptor.id);if(batch&&(ack===false||ack===0))throw new EngineError('STORAGE_IO','M2 export release refused.');});sink.acceptArchive?.({byteLength:descriptor.bytes});for(let offset=0;offset<descriptor.bytes;offset+=owner.ready.windowBytes)await sink.write(await owner.readExport(descriptor.id,offset,Math.min(owner.ready.windowBytes,descriptor.bytes-offset)));}
    else if(format==='npz'&&result?.operation==='tampering.copyMove.dense')await stream(await engine.exportSurface({surfaceId:result.surface.id,revision:result.surface.revision,format:'npz',storage:'temporary',...target},hooks()),sink,exportOwner);
    else if(format==='npz'&&result?.operation==='noise.noisesniffer'){let offset=0;for(;;){const page=await engine.readNpz({surfaceId:result.surface.id,revision:result.surface.revision,offset,length:1024**2},hooks());await sink.write(page.bytes);if(page.done)break;offset=page.nextOffset;}}
    else if(format==='csv'&&(['float32','float64','int32'].includes(selected?.format)||selected?.cloneExportOrigin&&selected.format==='mask8')){await sink.write(new TextEncoder().encode('x,y,value\r\n'));const origin=selected.cloneExportOrigin??[0,0];for(let y=0;y<selected.height;y++){const answer=await engine[selected.format==='mask8'?'readMask':'readPlane']({surfaceId:selected.id,revision:selected.revision,rect:{x:0,y,width:selected.width,height:1}},hooks()),plane=answer.plane??answer.mask;let text='';for(let x=0;x<selected.width;x++)text+=(x+origin[0])+','+(y+origin[1])+','+plane.data[x]+'\r\n';await sink.write(new TextEncoder().encode(text));}}
    else if(format==='csv'&&selected?.columns){let offset=0;do{const page=await engine.readTableCsv({tableId:selected.id,revision:selected.revision,offset,length:1024},hooks());await sink.write(page.bytes);offset=page.nextOffset;if(page.done)break;}while(true);}
    else if(format==='prnu'){if(!prnu)throw Error('Aucune base PRNU.');await stream(await engine.createPrnuDatabaseExport(prnu.id,hooks()),sink,exportOwner);}
    else if(selected?.id&&!selected.columns)await stream(await engine.exportSurface({...options,...target,surfaceId:selected.id,revision:selected.revision,format,render:format==='npz'||selected.format==='rgb16'?undefined:{range:selected.range??[0,1]},storage:groupMemory?'auto':'temporary'},hooks()),sink,exportOwner);
    else if(format==='json')await stream(await engine.exportResultFile(jsonExportValue(result),{format:'json',storage:'temporary'},hooks()),sink,exportOwner);
    else {let maxBytes=32*1024**2;if(format==='npz'&&result.operation==='tampering.copyMove.sparse'){const needed=sparseNpzPreparationBytes(result);const {memory}=await engine.capabilities();maxBytes=Math.max(1,Math.floor(Math.min(Math.max(maxBytes,needed),memory.policyAvailableBytes-memory.knownHeapCapacityBytes)));}const output=await engine.exportResult(nativeResult,{format,maxBytes},hooks());await sink.write(output.bytes);}
    if(!batch)return exportOwner.borrow(exportOwner.finish(sink,await sink.finish()));
    checkAbort(controller.signal);
   }catch(error){return exportOwner.fail(error);}
   exportOwner.complete();await exportOwner.retire();
  })),
  cancel(){controller?.abort();retainedController?.abort();},
  dispose(){if(disposal)return disposal;if(m2Exports.size)return Promise.reject(new EngineError('BUSY','An M2 export is still in use.'));if(nativeSourceLoans.size)return Promise.reject(new EngineError('BUSY','Borrowed ELA sources must retire before their Original.'));const finalDepthRetirementCheckpoint=finalDepthBank.retirementCheckpoint();finalDepthBank.revoke();disposed=true;controller?.abort();retainedController?.abort();const previewDone=beforeQueuedParameterPreview(clearParameterPreview);const task=queue.then(async()=>{await closeOriginalColorReaders();await closeRetainedHistogramOwners();await previewDone;await finalDepthBank.drain(finalDepthRetirementCheckpoint);await Promise.allSettled([...retainedPreviews]);const failures=[];for(const action of[()=>retainedRetirement.drain(),()=>clearResponseProxy(),()=>clearRitaProxy(),()=>clearGhostSurfacePreview(),async()=>{await drainRetainedPreviewWorkspaces();if(retiringM2.size)await drainRetiringM2();await retireM2(m2);await closePreparationSources();await cloneWindowPresenter.dispose();if(nativeWorkspaceLoans.size)throw new EngineError('BUSY','Native ELA owners must retire before their Original budget.');if(nativeParameterFrames||nativeFrameOpening)await retireNativeParameterFrames();await engine.dispose();}])try{await action();}catch(error){failures.push(error);}if(failures.length){const primary=failures[0];if(failures.length>1&&Object.isExtensible(primary))try{primary.cleanupErrors=failures.slice(1);}catch{}throw primary;}});disposal=task;void task.catch(()=>{if(disposal===task)disposal=null;});return task;}
 };
 return client;
}

// The engine already owns the idle model pools and knows their replacement
// cost. Its external leases run inside the workspace queue, alongside loads.
const parentMargin=64*1024**2; // same reserve as createToolClient
function sharedSpace(memory){
  const {budgetBytes,retainedBytes=0,cacheBytes=0,knownHeapCapacityBytes,activeReservationBytes=0}=memory;
  const max=budgetBytes-(knownHeapCapacityBytes??0)-activeReservationBytes-parentMargin;
  return {max:Math.max(0,max),free:Math.max(0,max-retainedBytes-cacheBytes)};
}

function checkOpening(signal){
  if(signal?.aborted)throw Object.assign(Error('Worker creation cancelled'),{code:'CANCELLED'});
}
function refused(ack){
  return ack===false||ack===0||ack?.acknowledged===false;
}
const startupDebt=Symbol();
async function failedOpening(primary,credit,defer=credit[startupDebt]){
  try{await credit.release();}catch(cleanup){throw withRetirementOwner(primary,defer?defer(credit):credit,cleanup);}
  throw primary;
}
async function reserveWorkerCredit(parent,options,projection,initial){
  checkOpening(options.signal);
  const read=async()=> (await parent.capabilities()).memory;
  let before=initial??await read();
  const cap=options.m2MemoryBudgetBytes??Infinity;
  // Charge only the expected job, never the optional maximum. The parent
  // can reclaim its own caches, so first consider the room including them.
  const projected=Math.ceil(Math.min(cap,options.demandBytes??projection));
  const deficit=projected-sharedSpace(before).max;
  if(deficit>0&&await options.reclaimIdleGraphs?.(deficit)>0){
    checkOpening(options.signal);before=await read();
  }
  const {free,max}=sharedSpace(before);
  // A new child must never receive a fabricated minimum. If even the
  // parent's ceiling is too small, keep all current owners untouched.
  const desired=Math.floor(Math.min(max,cap,Math.max(free,projection)));
  // Under pressure include the presentation allowance in the request, or a
  // small deficit would silently consume it instead of reclaiming idle work.
  const request=desired>free?desired+parentMargin:desired;
  const unavailable=()=>Object.assign(Error('No memory available for external worker'),{code:'MEMORY_LIMIT',
    details:{budgetBytes:before.budgetBytes,availableBytes:free,requestedBytes:desired}});
  if(!(desired>0))throw unavailable();
  let lease;
  async function release(){
    if(!lease)return;
    const ack=await parent.releaseExternalMemory(lease.id);
    if(refused(ack))throw Error('external worker parent lease not released');
    lease=null;
  }
  async function claim(bytes){
    checkOpening(options.signal);
    // The RPC worker performs this step itself. Direct engine consumers
    // have the same asynchronous owners, without an RPC boundary.
    // The workspace Proxy synthesizes a callable for *any* property lookup.
    // The worker prepares its own headroom in the reserveExternalMemory RPC.
    if(bytes>free&&'prepareExternalCacheHeadroom' in parent&&
       typeof parent.prepareExternalCacheHeadroom==='function')
      await parent.prepareExternalCacheHeadroom({bytes},{signal:options.signal});
    checkOpening(options.signal);
    lease=await parent.reserveExternalMemory({bytes});
    if(!lease?.id||lease.bytes!==bytes)throw Error('Invalid external worker parent lease');
  }
  try{
    // One claim triggers the parent's real reclaimers. If some sources stay
    // pinned, size the worker once from the remaining credits before startup.
    try{await claim(request);}
    catch(error){if(lease||error?.code!=='MEMORY_LIMIT')throw error;}
    const after=await read();
    const available=sharedSpace({...after,activeReservationBytes:Math.max(0,
      (after.activeReservationBytes??0)-(lease?.bytes??0))}).free;
    // A cold runtime can release a whole slot, more than the requested
    // shortfall. Its actual return, not the estimate, sets the final grant.
    const granted=Math.floor(Math.min(cap,available));
    if(!lease||granted!==lease.bytes){
      await release();
      if(!(granted>0))throw unavailable();
      await claim(granted);
    }
    checkOpening(options.signal);
    let returning;
    return {id:lease.id,bytes:granted,[startupDebt]:options.deferOpening,
      reclaimIdleGraphs:options.reclaimIdleGraphs,projectionBytes:Math.min(projected,granted),
      async available(){return sharedSpace(await read()).free;},
      async resize(fromBytes,bytes){
        if(!lease||lease.bytes!==fromBytes||!Number.isSafeInteger(bytes)||bytes<1||bytes>granted)
          throw new EngineError('INVALID_INPUT','Inactive or stale worker loan.');
        const ack=await parent.resizeExternalMemory({id:lease.id,fromBytes,bytes});
        if(ack?.id!==lease.id||ack.bytes!==bytes)throw creditAckError('Missing loan acknowledgement.');
        lease=ack;return ack;
      },
      release(){return returning??=release().catch(error=>{returning=null;throw error;});},
      admission:{beforeBytes:free,requestedBytes:request,grantedBytes:granted,
        retainedBefore:before.retainedBytes,retainedAfter:after.retainedBytes}};
  }catch(error){return failedOpening(error,{release},options.deferOpening);}
}

async function bindWorkerCredit(credit,create,{signal,panel=false}={}){
  try{
    checkOpening(signal);
    const owner=await create(credit.bytes);
    const residency=createWorkerResidency(owner,credit);
    // A panel can own additional presentation resources around its raw worker.
    const retire=panel?owner.dispose:(owner.disposeGracefully??owner.dispose);
    let closing,closed=false;
    const close=(fn,args)=>{
      if(closing)return closing;
      closing=(async()=>{
        if(!closed){
          await residency.waitForResidency?.();
          const ack=await fn.apply(owner,args);
          if(refused(ack))throw Error('external worker still in use');
          closed=true;
        }
        await credit.release();
      })().catch(error=>{closing=null;throw error;});
      return closing;
    };
    // The native source transport copies enumerable methods of the client.
    const lifetime={...residency,externalAdmission:credit.admission,
      dispose:()=>close(retire,[]),
      disposeGracefully:(...args)=>close(retire,args)
    };
    // Keep the live result, checkpoint and source accessors of a panel.
    return panel?Object.defineProperties({},{
      ...Object.getOwnPropertyDescriptors(owner),...Object.getOwnPropertyDescriptors(lifetime)
    }):{...owner,...lifetime};
  }catch(error){return failedOpening(error,credit);}
}

async function openSharedWorker(parent,options,projection,create,initial){
  const credit=await reserveWorkerCredit(parent,options,projection,initial);
  return bindWorkerCredit(credit,create,options);
}
// All individual external model clients enter through this factory. History
// stays local to the current page and never contains a photo or file name.
const previousPeaks=new Map();
function workload(method,backend,surface){
  return [method,backend??'auto',surface?.width,surface?.height].join('/');
}
function rememberPeak(method,backend,surface,metrics){
  const bytes=metrics?.memory?.peakAccountedBytes;
  if(!Number.isSafeInteger(bytes)||bytes<=0)return;
  const key=workload(method,backend,surface);
  previousPeaks.set(key,Math.max(bytes,previousPeaks.get(key)??0));
  if(previousPeaks.size>64)previousPeaks.delete(previousPeaks.keys().next().value);
}
function coldDemand(configuration,backend,surface){
  let bytes=0;
  for(const assets of [configuration?.assets,configuration?.segments?.assets]){
    for(const asset of Object.values(assets??{})){
      if(Number.isSafeInteger(asset?.bytes)&&asset.bytes>bytes)bytes=asset.bytes;
    }
  }
  // Estimate the largest single graph, not the sum of serial stages. The
  // worker still admits its own real workspaces and can select smaller tiles.
  const MiB=1024**2,pixels=surface?.width*surface?.height;
  const image=Number.isSafeInteger(pixels)?4*pixels:0;
  const heap=Math.ceil((64*MiB+2*bytes)/(16*MiB))*(16*MiB);
  const known=bytes?heap+bytes*(backend==='cpu'||backend==='wasm'?2:3)+4*MiB:0;
  return image+known;
}
function sharedLimit(memory,maximum=Infinity){
  return Math.floor(Math.min(maximum,sharedSpace(memory).free));
}
async function makeToolWorker(parent,options,create){
  const {method,configuration,backend,surface,computeProfile,m2MemoryBudgetBytes,projection,signal,form}=options;
  const {memory,resources}=await parent.capabilities();
  const free=sharedLimit(memory,m2MemoryBudgetBytes);
  const mobile=form==='tablet'||form==='phone';
  const launch=bytes=>create({method,configuration,memoryBudgetBytes:bytes,computeProfile,surface});
  if(signal?.aborted)throw Object.assign(Error('Worker creation cancelled'),{code:'CANCELLED'});
  const historical=previousPeaks.get(workload(method,backend,surface))??0;
  const estimate=projection?.(surface);
  const demandBytes=Math.max(historical,estimate??coldDemand(configuration,backend,surface));
  // The parent can make room from its own caches. Count overlapping CPU
  // and GPU estimates once, and do not evict other tabs merely to match
  // the size of those optional caches.
  const idle=estimate==null?Math.max(0,...Object.values(resources?.domains??{}).map(r=>r.reclaimableBytes??0)):0;
  const expected=Math.max(demandBytes,idle);
  // Leave the desktop fast path alone whenever it has the requested room.
  if(!mobile&&free>0&&free>=expected){
    const owner=await launch(free);
    // Keep direct admission. Only graceful disposal preserves a live M2
    // channel on a rejected close, so its owner can retry before switching.
    return typeof owner.disposeGracefully==='function'?
      {...owner,dispose:()=>owner.disposeGracefully()}:owner;
  }
  return openSharedWorker(parent,{...options,demandBytes},expected,launch,memory);
}

const isWorkspace=c=>Number.isSafeInteger(c?.engineBytes)&&c.engineBytes>0&&
 Number.isSafeInteger(c.totalBytes)&&c.totalBytes>=c.engineBytes;
function minimumWorkspace(choices){
 let minimum=0;
 for(const c of choices??[])if(isWorkspace(c)&&(!minimum||c.totalBytes<minimum))minimum=c.totalBytes;
 return minimum;
}
function preferWorkspace(choices,memory,mobile){
 const available=memory.budgetBytes-(memory.activeReservationBytes??0)-(memory.knownHeapCapacityBytes??0);
 const free=available-(memory.retainedBytes??0)-(memory.cacheBytes??0);
 const valid=(choices??[]).filter(c=>isWorkspace(c)&&c.totalBytes<=available);
 const ready=valid.find(c=>c.totalBytes<=free);
 // An optional larger grant does not justify retiring a useful session. Only
 // the cheapest admissible complete plan may trigger recovery on mobile.
 if(ready||!mobile)return ready;
 return valid.reduce((a,b)=>a&&a.totalBytes<=b.totalBytes?a:b,undefined);
}

// Runs within the Original client's queue, just like native reservations.
// A failed acknowledgment must leave a reachable release handle.
async function reservePanelCredit(engine,loans,request,assertCurrent,deferOpening,reclaimIdleGraphs){
 const {maximumBytes,projectionBytes,signal}=request;
 if(!Number.isSafeInteger(maximumBytes)||maximumBytes<=0||
    !Number.isSafeInteger(projectionBytes)||projectionBytes<0)
   throw Object.assign(Error('Invalid external panel allowance'),{code:'MEMORY_LIMIT'});
 const before=(await engine.capabilities()).memory;
 const {free,max}=sharedSpace(before);
 // On a mobile panel that cannot even open, return idle owners before the
 // next worker starts. Busy jobs, displayed surfaces and UI margin stay pinned.
 const wanted=projectionBytes>free&&projectionBytes<=Math.min(maximumBytes,max)
   ?Math.min(maximumBytes,max):projectionBytes;
 const credit=await reserveWorkerCredit(engine,{m2MemoryBudgetBytes:maximumBytes,signal,deferOpening,reclaimIdleGraphs,demandBytes:projectionBytes},wanted,before);
 const grant={...credit,async release(){await credit.release();loans.delete(credit.id);}};
 loans.set(credit.id,grant);
 try{assertCurrent();return grant;}
 catch(error){return failedOpening(error,grant,deferOpening);}
}

async function openSharedPanel(create,options,{form,getSource,source,signal,current}){
 const mobile=form==='tablet'||form==='phone';
 const parent=mobile&&getSource?.();
 if(!parent)return create(options);
 const ensure=()=>{
  if(signal?.aborted||!current()||parent.isCurrent?.()===false||parent.imageId!==source.imageId||
     parent.hash!==source.hash||parent.source?.width!==source.width||parent.source?.height!==source.height)
   throw Object.assign(Error('Original changed during panel admission'),{code:'CANCELLED'});
 };
 ensure();
 const client=await parent.getClient();
 ensure();
 const credit=await client.reserveNativeWorkspace({...source,sourceSha256:source.hash,
    maximumBytes:options.memoryBudgetBytes,
    projectionBytes:Math.max(source.width*source.height*4,create.estimateOpeningBytes?.(source)??0),signal});
 return bindWorkerCredit(credit,bytes=>{
   ensure();return create({...options,memoryBudgetBytes:bytes});
 },{panel:true,signal});
}
export {openSharedPanel};
