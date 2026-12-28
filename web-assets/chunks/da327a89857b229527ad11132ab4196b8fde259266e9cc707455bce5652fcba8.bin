import "../../runtime-context.js?v=0.33.3";
import {createPngColorDisplay8} from './png-color-display8.js';
import {needsPngColorDisplay8} from './png-colorimetry.js';
import {withRetirementOwner} from './owner-retirement-error.js';
import {samplePixels} from './display-sampling.js';
import {isCameraRaw} from './media-format.js';
import {loadExtendedImage} from './media-image-source.js';
import {inspectTiffSource} from './tiff-header-source.js';
import {retireCompositeOwners} from './composite-owner-release.js';
import {decodePagedJpegRows} from './jpeg-dct-paged.js';
import {prepareOrientedSourceCache} from './oriented-source-cache.js';
import {inspectPngSource} from './png-header-source.js';
import {decodeTiffBlocks,tiffStreamPlan} from './tiff-stream.js';
import {selectTiffOriginalBacking,createTiffImportRetirement} from './tiff-original-memory.js';
import {decodePngRows,pngStreamPlan} from './png-stream.js';
import {EngineError,checkAbort} from './errors.js';
import {createBlobSource} from './blob-source.js';import {createTemporarySession} from './temporary-storage.js';import {allowIdleStorage,createSegmentedBytes} from './segmented-bytes.js';import {createRgbSurface} from './rgb-surface.js';import {inspectJpegBlob,decodeJpegRows,JPEG_ID,jpegCodec} from './jpeg.js';
export function contiguousSurface(pixels,budget){const store={byteLength:pixels.data.byteLength,storage:'memory',readInto(target,offset){target.set(pixels.data.subarray(offset,offset+target.length));return target;}};const surface=createRgbSurface(store,{width:pixels.width,height:pixels.height,budget,ownsStore:false});let closed=false;const dispose=surface.dispose;surface.dispose=()=>{closed=true;return dispose();};const alive=()=>{if(closed)throw new EngineError('DISPOSED','Pixel surface disposed.');};surface.readSampledWindow=(tile,options={})=>{alive();return samplePixels(pixels,tile,{budget,...options,alive});};return surface;}
// A RAM Original may later need segmented working/output storage. Its lazy
// session belongs to that Original, never to a disposable result or crop view.
export function attachImageTemporarySession(record,{budget,temporarySessionId,onTemporarySession,createSession=createTemporarySession,strictAcknowledgements=false}={}){
 if(record.ensureTemporarySession||record.session||record.originalSource||record.temporarySessionOwner)return record;
 let session,pending,closing=false,closed=false,disposal;
 const owner={get hasResources(){return!!(session||pending);},
  async ensure({signal}={}){
   checkAbort(signal);if(closing||closed)throw new EngineError('DISPOSED','Original temporary storage is retiring.');if(session)return session;
   if(!pending){const task=(async()=>{const value=await createSession({budget,signal,id:temporarySessionId});session=value;onTemporarySession?.({id:value.id,backend:value.backend});checkAbort(signal);if(closing||closed)throw new EngineError('DISPOSED','Original temporary storage is retiring.');return value;})();pending=task;void task.finally(()=>{if(pending===task)pending=null;}).catch(()=>{});}
   return pending;
  },
  dispose(){if(closed)return Promise.resolve();if(disposal)return disposal;closing=true;
   const task=(async()=>{await pending?.catch(()=>{});if(session){const result=await session.dispose();if(strictAcknowledgements&&(result===false||result===0))throw result;session=null;}closed=true;})();disposal=task;void task.finally(()=>{if(disposal===task)disposal=null;}).catch(()=>{});return task;
  }
 };
 record.temporarySessionOwner=owner;record.ensureTemporarySession=options=>owner.ensure(options);Object.defineProperty(record,'session',{configurable:true,enumerable:true,get:()=>session});return record;
}
// Transaction: no handle is published until all pixels and provenance are ready.
export async function loadSegmentedJpeg(blob,{budget,signal,onProgress,temporarySessionId,onTemporarySession,getTemporarySession:providedSession}={}){
 const source=createBlobSource(blob,{budget});let session,sessionPending,store,surface;
 async function ensureTemporarySession({signal:taskSignal}={}){
  checkAbort(taskSignal);if(session)return session;
  if(!sessionPending)sessionPending=(async()=>{const value=providedSession?await providedSession({signal:taskSignal}):await createTemporarySession({budget,signal:taskSignal,id:temporarySessionId});session=value;if(!providedSession)onTemporarySession?.({id:value.id,backend:value.backend});return value;})().finally(()=>{sessionPending=null;});
  return sessionPending;
 }
 try{
  const sha256=await source.sha256({signal,cacheForDecode:true,onProgress:fraction=>onProgress?.({phase:'original-sha256',fraction})});checkAbort(signal);
  const header=await inspectJpegBlob(source,{signal,allowCmyk:true,groupJpegHeaders:true,budget});
  if(header.channels===4){source.dispose();return await loadExtendedImage(blob,{name:blob.name,layout:'segmented',budget,signal,onProgress,temporarySessionId,onTemporarySession});}
  const n=header.sourceWidth*header.sourceHeight,
   coefficientBytes=header.progressive?Math.ceil(header.sourceWidth/8)*Math.ceil(header.sourceHeight/8)*64*6:0,
   paged=header.progressive||blob.size+32*1024**2>512*1024**2,
   readBytes=paged?Math.min(65536,blob.size):0,
   // A paged read may need to verify its entire block after eviction.
   decodeAllowance=paged?Math.max(67*1024**2,66*1024**2+source.readWorkingBytes(readBytes)):Math.max(blob.size+coefficientBytes+32*1024**2,jpegCodec.memoryBytes())+9*1024**2,
   available=budget.limit-budget.retained-budget.active-n*3,
   fits=available>=decodeAllowance||(paged&&available>=67*1024**2&&
    available>=66*1024**2+readBytes+blob.size&&source.hasCachedRanges());
  if(!fits)await ensureTemporarySession({signal});
  store=await createSegmentedBytes(n*3,{budget,storage:fits?'memory':'temporary',temporarySession:session,signal});
  const started=performance.now(),decode=paged?await decodePagedJpegRows(source,header,store,{budget,signal,getTemporarySession:()=>ensureTemporarySession({signal}),onProgress}):await decodeJpegRows(source,header,store,{directRaster:true,budget,signal,onProgress:f=>onProgress?.({phase:'decode',fraction:f})}),decodeMs=performance.now()-started;
  checkAbort(signal);
  surface=createRgbSurface(store,{width:header.sourceWidth,height:header.sourceHeight,orientation:header.orientation,budget});
  const oriented=await prepareOrientedSourceCache(surface,{budget,temporarySession:session,signal,onProgress});surface=oriented.surface;
  const provenance={decoder:JPEG_ID,format:'jpeg',sourceFormat:'jpeg',chroma:header.chroma,...(paged?{coefficientStorage:'global-virtual-arrays',coefficientCacheBytes:decode.coefficientCacheBytes}:{}),layout:'segmented-scanlines',orientation:header.orientation,orientationApplied:true,sourceSize:[header.sourceWidth,header.sourceHeight],icc:header.icc?'present, not applied (native policy)':'absent',depth:8,alpha:'absent',interpolation:'none'};
  return {kind:'image',segmented:true,ownsTemporarySession:!providedSession,source,store,surface,get session(){return session;},ensureTemporarySession,sha256,provenance,retainedBytes:0,metrics:{decodeMs,...decode,...oriented.metrics,storage:store.storage,temporaryBackend:session?.backend??null,temporaryFallback:session?.fallback??null,temporaryBytes:session?store.byteLength+(oriented.metrics.orientationCacheBytes??0):0,originalBlobBytes:blob.size,originalBlobResidency:'browser-managed; not measured as zero RAM'}};
 }catch(error){try{try{await surface?.dispose();if(!surface)await store?.dispose();}finally{if(!providedSession)await session?.dispose();}}catch(cleanup){error.temporaryCleanupError={code:cleanup.code??'STORAGE_IO',message:cleanup.message};}finally{source.dispose();}throw error;}
}
const segmentedImageRetirements=new WeakMap();
export function disposeSegmentedImage(record){
 let state=segmentedImageRetirements.get(record);if(!state){state={dependencies:new Map(),surfaces:new Map(),sessions:new Map(),sources:new Map(),originalOwner:record.originalSamplesOwner,task:null};segmentedImageRetirements.set(record,state);}if(state.task)return state.task;
 const remember=(owners,owner,onDone)=>{
  if(typeof owner?.dispose!=='function'||owners.has(owner))return;
  let done=false,pending;owners.set(owner,()=>{if(done)return;if(pending)return pending;const task=Promise.resolve().then(()=>owner.dispose()).then(()=>{done=true;onDone?.();});pending=task;void task.finally(()=>{if(pending===task)pending=null;}).catch(()=>{});return task;});
 };
 for(const [key,owner]of record.pixelStoreCaches??[])remember(state.dependencies,owner,()=>{if(record.pixelStoreCaches?.get(key)===owner)record.pixelStoreCaches.delete(key);});
 for(const key of ['plotsCache','emCache','waveletCache','blockingCache','frequencyCache','prnuCache','resamplingCache','fourierPresentationGpu','fourierPreview','noisesnifferCache','noisesnifferColdPreview','stereoCache','thumbnailAnalysis','energyCache','synthesisEnergyCache','synthesisWholeEnergyCache','energyPreparationContexts','energyScoreGpu','ghostCache','biomesCache','ghostCellRetirements','ghostProxyCache','zeroPreview','zeroAnalysis','doubleJpegOwner','rgbRecompression','selectedRecompression','selectedGhostRecompression','recompressionCache','sourceRegionRecompressionCache']){
  const owner=record[key];remember(state.dependencies,owner,()=>{if(record[key]===owner)record[key]=null;});
 }
 if(!state.originalOwner){remember(state.surfaces,record.surface);remember(state.surfaces,record.nativeSurface);if(record.ownsTemporarySession!==false)remember(state.sessions,record.temporarySessionOwner??record.session);remember(state.sources,record.source);}
 // Cache owners may still owe source-window ACKs. Their Original surface,
 // temporary backing and encoded source stay alive until those debts retire.
 const task=(async()=>{await retireCompositeOwners([...state.dependencies.values()]);if(state.originalOwner){
  const preview=record.native16PreviewOwner;
  if(preview){const receipt=await preview.dispose();if(receipt===0||receipt===false)throw receipt;if(record.native16PreviewOwner===preview)record.native16PreviewOwner=null;}
  await state.originalOwner.dispose();return;
 }await retireCompositeOwners([...state.surfaces.values()]);await retireCompositeOwners([...state.sessions.values()]);await retireCompositeOwners([...state.sources.values()]);})();state.task=task;void task.finally(()=>{if(state.task===task)state.task=null;}).catch(()=>{});return task;
}
export async function loadSegmentedPng(blob,{header,animationDetected=false,budget,signal,onProgress,colorBackend='auto',temporarySessionId,onTemporarySession}={}){
 if(animationDetected)throw new EngineError('UNSUPPORTED_FORMAT','Animated PNG needs a separately qualified segmented frame policy.');
 const source=createBlobSource(blob,{budget});let session,sessionPending,store,surface,colorDisplay,colorProvenance;
 async function ensureTemporarySession({signal:taskSignal}={}){
  checkAbort(taskSignal);if(session)return session;if(!sessionPending)sessionPending=(async()=>{const value=await createTemporarySession({budget,signal:taskSignal,id:temporarySessionId});session=value;onTemporarySession?.({id:value.id,backend:value.backend});return value;})().finally(()=>{sessionPending=null;});return sessionPending;
 }
 try{
  const sha256=await source.sha256({signal,cacheForDecode:true,onProgress:fraction=>onProgress?.({phase:'original-sha256',fraction})});checkAbort(signal);
  const inspected=await inspectPngSource(source,{signal,account:n=>budget.reserve(n)});header=inspected.header;if(inspected.metrics.animationDetected)throw new EngineError('UNSUPPORTED_FORMAT','Animated PNG needs a separately qualified segmented frame policy.');
  if(needsPngColorDisplay8(header))colorDisplay=await createPngColorDisplay8(header,{budget,signal,backend:colorBackend});
  const n=header.sourceWidth*header.sourceHeight,plan=pngStreamPlan(header.sourceWidth,header.sourceHeight),fits=n*3+plan.workingBytes+2*1024**2<=budget.limit-budget.retained-budget.active;
  if(!fits)await ensureTemporarySession({signal});store=await createSegmentedBytes(n*3,{budget,storage:fits?'memory':'temporary',temporarySession:session,signal});
  const started=performance.now(),decode=await decodePngRows(source,header,store,{directRaster:!colorDisplay&&header.interlace===0,budget,signal,...(colorDisplay?{transformBand:bytes=>colorDisplay.convertInPlace(bytes)}:{}),onProgress:f=>onProgress?.({phase:'decode',fraction:f})}),decodeMs=performance.now()-started;
  if(colorDisplay){colorProvenance=colorDisplay.provenance();await colorDisplay.dispose();colorDisplay=null;}
  checkAbort(signal);
  // decodePngRows has flushed RGB and retired its last encoded read in finally.
  // Keep the decode cache during import, then retire large encoded copies; the
  // original Blob and SHA prefix states remain available for certified reads.
  const encodedCacheReleasedBytes=source.byteLength>32*1024**2?source.evictCachedRanges():0;
  surface=createRgbSurface(store,{width:header.sourceWidth,height:header.sourceHeight,orientation:header.orientation,budget});
  const oriented=await prepareOrientedSourceCache(surface,{budget,temporarySession:session,signal,onProgress});surface=oriented.surface;
  const provenance={decoder:'libpng-1.6.43/emscripten-4.0.15/scanlines-v1',format:'png',sourceFormat:'png',layout:'segmented-scanlines',orientation:header.orientation,orientationApplied:true,sourceSize:[header.sourceWidth,header.sourceHeight],sourceDepth:header.depth,analysisDepth:8,interlace:header.interlace,icc:header.icc?'present, not applied (native policy)':'absent',alpha:header.alpha?'present, native IMREAD_COLOR conversion; not retained':'absent',interpolation:'none',frames:'static PNG',...(colorProvenance?{icc:colorProvenance.converted?'absent; nominal PNG colorimetry to sRGB display':'absent; nominal PNG colorimetry not projected',colorManagement:colorProvenance}:{})};
  return {kind:'image',segmented:true,source,store,surface,get session(){return session;},ensureTemporarySession,sha256,provenance,retainedBytes:0,metrics:{decodeMs,...decode,...oriented.metrics,encodedCacheReleasedBytes,storage:store.storage,temporaryBackend:session?.backend??null,temporaryFallback:session?.fallback??null,temporaryBytes:session?store.byteLength+(oriented.metrics.orientationCacheBytes??0):0,originalBlobBytes:blob.size,originalBlobResidency:'browser-managed; not measured as zero RAM'}};
 }catch(error){let primary=error;try{await colorDisplay?.dispose();}catch(cleanup){primary=withRetirementOwner(error,colorDisplay,cleanup);}try{try{await surface?.dispose();if(!surface)await store?.dispose();}finally{await session?.dispose();}}catch(cleanup){error.temporaryCleanupError={code:cleanup.code??'STORAGE_IO',message:cleanup.message};}finally{source.dispose();}throw primary;}
}
export async function loadSegmentedTiff(blob,{header,budget,signal,onProgress,temporarySessionId,onTemporarySession}={}){
 const source=createBlobSource(blob,{budget});let session,sessionPending,store,surface;
 async function ensureTemporarySession({signal:taskSignal}={}){
  checkAbort(taskSignal);if(session)return session;if(!sessionPending)sessionPending=(async()=>{const value=await createTemporarySession({budget,signal:taskSignal,id:temporarySessionId});session=value;onTemporarySession?.({id:value.id,backend:value.backend});return value;})().finally(()=>{sessionPending=null;});return sessionPending;
 }
 try{
  const sha256=await source.sha256({signal,cacheForDecode:true,onProgress:fraction=>onProgress?.({phase:'original-sha256',fraction})});checkAbort(signal);
  ({header}=await inspectTiffSource(source,{signal,account:n=>budget.reserve(n)}));
  const n=header.sourceWidth*header.sourceHeight,plan=tiffStreamPlan(header),admission=selectTiffOriginalBacking(plan,{budget,outputBytes:n*3}),fits=admission.storage==='memory';
  if(!fits)await ensureTemporarySession({signal});store=await createSegmentedBytes(n*3,{budget,storage:fits?'memory':'temporary',temporarySession:session,getTemporarySession:ensureTemporarySession,signal});
  const started=performance.now(),decode=await decodeTiffBlocks(source,header,store,{budget,signal,onProgress:f=>onProgress?.({phase:'decode',fraction:f})}),decodeMs=performance.now()-started;
  checkAbort(signal);
  surface=createRgbSurface(store,{width:header.sourceWidth,height:header.sourceHeight,orientation:1,budget});
  const provenance={decoder:decode.decoder??'libtiff-4.6.0/emscripten-4.0.15/blocks-v1',format:'tiff',sourceFormat:'tiff',...(header.bigTiff?{container:'BigTIFF'}:{}),layout:'segmented-strips-tiles',orientation:header.orientation,orientationApplied:true,tiffOrientation:decode.tiffOrientation??'native strip/tile transforms and placement',sourceSize:[header.sourceWidth,header.sourceHeight],sourceDepth:header.depth,analysisDepth:8,icc:header.icc?'present, not applied (native policy)':'absent',alpha:header.alpha?'present, native IMREAD_COLOR conversion; not retained':'absent',interpolation:'none',frames:'first image only'};
  return {kind:'image',segmented:true,source,store,surface,get session(){return session;},ensureTemporarySession,sha256,provenance,retainedBytes:0,metrics:{decodeMs,...decode,storage:store.storage,temporaryBackend:session?.backend??null,temporaryFallback:session?.fallback??null,temporaryBytes:session?store.byteLength:0,originalBlobBytes:blob.size,originalBlobResidency:'browser-managed; not measured as zero RAM'}};
 }catch(error){
  if(error?.cleanupOwner){
   const owner=createTiffImportRetirement([error.cleanupOwner,surface??store,session,source]);
   let primary=error;if(!Object.isExtensible(primary)){primary=new AggregateError([error],'TIFF import failed before all resource retirements acknowledged.');primary.code=error.code??'CLEANUP_FAILED';}
   primary.cleanupOwner=owner;try{await owner.dispose();}catch(cleanup){primary.cleanupErrors=[...(primary.cleanupErrors??[]),cleanup];}throw primary;
  }
  try{try{await surface?.dispose();if(!surface)await store?.dispose();}finally{await session?.dispose();}}catch(cleanup){error.temporaryCleanupError={code:cleanup.code??'STORAGE_IO',message:cleanup.message};}finally{source.dispose();}throw error;}
}
export function requireSegmentedOperation(operation){if(operation!=='inspection.histogram')throw new EngineError('UNSUPPORTED_LAYOUT','This operation has no qualified segmented-image adapter yet. Full resolution and analysis parameters were preserved.');}

/** Reuse the common native PNG/JPEG source paths, selected by original bytes. */
export async function loadM2SegmentedOriginal(blob,options){
 const image=await loadPrivateOriginal(blob,options);
 // This RGB copy belongs to a single analysis host. The workspace's
 // Original and any external reader stay independent and keep their layout.
 if(image.ownsTemporarySession!==false)allowIdleStorage(image.store,image.ensureTemporarySession);
 return image;
}
async function loadPrivateOriginal(blob,options){
 const signature=new Uint8Array(await blob.slice(0,8).arrayBuffer());
 if(signature[0]===255&&signature[1]===216)return loadSegmentedJpeg(blob,options);
 const isTiff=signature[0]===73&&signature[1]===73||signature[0]===77&&signature[1]===77;
 if(isCameraRaw(options.name??blob.name)||!isTiff&&signature[0]!==137)return loadExtendedImage(blob,options);
 if(isTiff){const source=createBlobSource(blob,{budget:options.budget});try{const {header}=await inspectTiffSource(source,{signal:options.signal,account:n=>options.budget.reserve(n)});return await loadSegmentedTiff(blob,{...options,header});}finally{source.dispose();}}
 const source=createBlobSource(blob,{budget:options.budget});const release=options.budget.reserve(4*1024**2);
 try{const {header,metrics}=await inspectPngSource(source,{signal:options.signal,account:n=>options.budget.reserve(n),groupPngHeaders:true,budget:options.budget});return await loadSegmentedPng(blob,{...options,header,animationDetected:metrics.animationDetected});}finally{release();source.dispose();}
}
