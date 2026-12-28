import {independentPhoneWorker} from './unified-engine/src/phone-page.js';
import {createWorkerEngine} from './unified-engine/src/worker-client.js';
import {resolveComputeProfile,workerAllowance} from './unified-engine/src/profiles.js';
import {createBatchDiagnostics, batchFailureLimit} from './batch-errors.js?v=0.38.0';
import {readBootstrapBytes} from './bootstrap-metadata.js?v=0.38.0';

// A newer worker can still serve the old inventory to this specific window.
// The worker URL alone identifies the default, not the mounted client's edition.
function batchClientManifest(worker){
 return new Promise(resolve=>{
  const {port1,port2}=new MessageChannel();
  const finish=value=>{clearTimeout(timer);port1.close();resolve(value);};
  const timer=setTimeout(()=>finish(null),5000);
  port1.onmessage=event=>finish(event.data?.manifest);
  port1.onmessageerror=()=>finish(null);
  try{worker.postMessage({type:'dependency-identity'},[port2]);}
  catch{port2.close();finish(null);}
 });
}

// Never adopt a different edition in an already mounted module. A missing
// receipt still allows fresh work, but cannot certify any archived results.
let mountedBatchManifest,verifiedBatchEdition,checkingBatchEdition;
function batchController(){
 try{return globalThis.navigator?.serviceWorker?.controller??null;}
 catch{return undefined;}
}
function currentBatchManifest(receipt){
 return receipt&&receipt.controller===batchController()?receipt.manifest:null;
}
function sameBatchEdition(engine){
 const current=currentBatchManifest(verifiedBatchEdition);
 return !!current&&engine?.dependencyManifest===current;
}
async function batchEditionAt(controller){
 try{
  if(controller===undefined)return null;
  const url=new URL('./dependency-config.json?v=0.38.0',import.meta.url);
  const bytes=await readBootstrapBytes(url,{maxBytes:65536,timeoutMs:5000});
  const config=JSON.parse(new TextDecoder().decode(bytes)),manifest=config?.manifest;
  if(config?.schema!=='sherloq.dependency-config/1'||typeof manifest!=='string'||
     !/^[a-f0-9]{64}$/.test(manifest)||mountedBatchManifest&&mountedBatchManifest!==manifest)return null;
  let pinned=false;
  if(controller){
   const script=new URL(controller.scriptURL);
   if(script.origin!==url.origin)return null;
   if(script.pathname===new URL('./dependency-sw.js?v=0.38.0',url).pathname){
    if(await batchClientManifest(controller)!==manifest)return null;
    pinned=true;
   }else if(!config.offline||!script.pathname.endsWith('/offline-browser-sw.js'))return null;
  }
  if(batchController()!==controller)return null;
  mountedBatchManifest??=manifest;
  return {controller,manifest,pinned};
 }catch{return null;}
}

// Warm up only when creating a runner. Share an in-flight lookup and keep
// a successful worker binding for its lifetime. A bare host has no worker
// pinning resources to a client, so recheck its metadata on the next run.
function readBatchEdition(){
 const controller=batchController();
 if(verifiedBatchEdition?.pinned&&verifiedBatchEdition.controller===controller)return verifiedBatchEdition;
 if(checkingBatchEdition)return checkingBatchEdition;
 checkingBatchEdition=batchEditionAt(controller).then(receipt=>{
  verifiedBatchEdition=receipt;
  return receipt;
 }).finally(()=>{checkingBatchEdition=null;});
 return checkingBatchEdition;
}

const batchEngine=options=>createWorkerEngine({...options,batchModelReuse:true});
// Only SPAI has two consecutive graph pools that displace each other in
// the default budget. Charge the second pool against the selected profile.
const passBudget=4*1024**3,spaiAggregatorBytes=1815029294;
export function batchCompositeOptions(computeProfile,evidence,hints){
 const plan=resolveComputeProfile(computeProfile,hints);
 const used=evidence?.total?.()??0;
 const memoryBudgetBytes=Math.min(passBudget,workerAllowance(plan))-used;
 if(!Number.isSafeInteger(used)||used<0||memoryBudgetBytes<=0)
  throw Object.assign(Error('Crédit du lot indisponible pour Composite.'),{code:'MEMORY_LIMIT'});
 return {computeProfile,memoryBudgetBytes,resourceHints:plan.hints};
}
// A batch pass grants one envelope. The M2 client deducts live reservations,
// retained buffers, heap capacity and presentation headroom on every opening.
// A fallback estimate is a starting point, not a second fixed worker ceiling.
export function batchModelCredits(operation,profile,hints){
 const plan=resolveComputeProfile(profile,hints);
 const limit=hints?.workerLimitBytes;
 if(limit!=null&&(!Number.isSafeInteger(limit)||limit<=0))throw RangeError('Invalid worker allowance');
 const memoryBudgetBytes=Math.min(passAllowance(operation,plan),limit??Infinity);
 const grant=plan.memoryBudgetSource==='unknown-memory-fallback'
  ?memoryBudgetBytes:Math.min(memoryBudgetBytes,plan.memoryBudgetBytes);
 return {memoryBudgetBytes,m2MemoryBudgetBytes:workerAllowance(plan,grant)};
}
export function batchModelBudget(operation,profile,hints){
 return passAllowance(operation,resolveComputeProfile(profile,hints));
}
function passAllowance(operation,plan){
 if(plan.workingSet?.form==='phone')return workerAllowance(plan,passBudget);
 if(operation!=='ai.generation.spai')return passBudget;
 return Math.min(passBudget+spaiAggregatorBytes,Math.max(passBudget,plan.memoryBudgetBytes));
}
import {defaultBackend} from './backend-mode-preferences.js?v=0.38.0';
import {isBatchSherloq,normalizeBatchSherloqRecipe} from './batch-sherloq-settings.js?v=0.38.0';
import {legacyBatchPixelDomain,LEGACY_BATCH_PIXEL_DOMAIN_VERSION} from './legacy-batch-pixel-domain.js?v=0.38.0';
import {originalBatchTaskDomain} from './original-source-regions-batch.js?v=0.38.0';
import {compileBatchPreparedInputDomain,admitBatchPreparedInputDomain,captureBatchPreparedInput,batchPreparedViewSupport} from './batch-prepared-input-domain.js?v=0.38.0';
import {localFeaturePolicy} from './feature-policy.js?v=0.38.0';
import {createToolClient} from './tool-client.js?v=0.38.0';
import {isTruForWebGPU,createTruForWorkspaceClient} from './trufor-webgpu.js?v=0.38.0';
import {createAutomaticClient} from './automatic-client.js?v=0.38.0';
import {createCompositeClient} from './composite-client.js?v=0.38.0';
import {batchTask,batchRecipeView,recipeKey,imageScore,studyScores,catalogRecipe,batchCatalog,batchPairSelection,restoredBatchPair,assertBatchScientificScope,batchScopeSupport,isBatchWholeOriginal,isBatchDino} from './batch-catalog.js?v=0.38.0';
import {serializeEngineError,createCooperator} from './unified-engine/src/errors.js';
import {evidenceContext,cloneEvidence,mapEvidence,regionEvidence,compactEvidence} from './batch-evidence.js?v=0.38.0';
import {IMPORT_LIMITS,isCameraRaw,nextFrame,safeName} from './batch-import.js?v=0.38.0';
import {detectedRectangles} from './sparse-controls.js?v=0.38.0';
import {neuralDisplays} from './neural-clone-ui.js?v=0.38.0';
import {rectangleComplement,offsetPolygons,rectanglePolygon} from './batch-scope-geometry.js?v=0.38.0';
import {renderBatchCorroboration} from './batch-corroboration-export.js?v=0.38.0';
import {archiveBatchAttempt} from './batch-restoration.js?v=0.38.0';
import {currentBatchImages,BATCH_RESUME_SCHEMA,BATCH_RESUME_PLAN_SCHEMA,batchResumeKey,batchResumeImageCompatible,batchPlannedIdentity,batchResumePlan,batchResumePlanCompatible,batchScientificSignature,resumableBatchRun,batchBlobSha256,saveBatchRunEvidence,restoreBatchRunEvidence} from './batch-run-resume.js?v=0.38.0';

const check=signal=>signal?.throwIfAborted();
// Every retained evidence owner must acknowledge retirement before its context closes.
async function retireEvidence(owners,failure,hasFailure=failure!==undefined){
 const errors=[];for(const owner of owners)try{await owner?.release?.();}catch(error){errors.push(error);}
 if(!errors.length)return;const primary=hasFailure?failure:errors.shift();
 if(errors.length&&primary!==null&&(typeof primary==='object'||typeof primary==='function')&&Object.isExtensible(primary))try{primary.details={...primary.details,cleanupErrors:[...(primary.details?.cleanupErrors??[]),...errors.map(error=>serializeEngineError(error,'BATCH_CLEANUP_ERROR'))]};}catch{/* Preserve a primitive/frozen scientific primary. */}
 if(!hasFailure)throw primary;
}
export const BATCH_DISPLAY_POLICY=Object.freeze({schema:'sherloq.batch-final-display/1',version:1,singleCloneMethod:'biomes',multipleCloneMethods:'corroboration',minimumMethods:2,biomesOnly:true});
const polygon=r=>[[r.x0,r.y0],[r.x1-1,r.y0],[r.x1-1,r.y1-1],[r.x0,r.y1-1]];
const singleBatchNpz=recipe=>['clones','map','ela','regions'].includes(recipe.kind)&&recipe.operation!=='tampering.copyMove.brisk'&&recipe.operation!=='tampering.copyMove.akaze'&&recipe.operation!=='tampering.copyMove.orb';
const incompleteOutput=output=>output.status==='partial'||!!output.partial;
const dataBlob=value=>new Blob([JSON.stringify(value,null,2)],{type:'application/json'});
const wholeOriginalOnly=recipes=>recipes.length>0&&recipes.every(isBatchWholeOriginal);
// The ignored selection may change while this inspection runs. The encoded
// Original itself must remain the exact source captured before the first await.
function captureBatchWholeOriginal(image,{signal}={}){
 check(signal);const blob=image.blob,identity=()=>JSON.stringify([image.id,image.sourceSha256,image.hash,image.width,image.height]),captured=identity();
 return()=>{check(signal);if(image.blob!==blob||identity()!==captured)throw Object.assign(Error('La source originale du lot a changé pendant l’analyse.'),{code:'BATCH_SOURCE_REGIONS_CHANGED'});};
}
const wholeOriginalEvidenceImage=image=>({...image,preparation:undefined,originalSourceRegions:undefined,sourceRegionCeiling:undefined});

export async function batchComparisonScope(left,right,{width,height,offset=left.height+32,sourceSha256}={}){
 const a=assertBatchScientificScope(left),b=assertBatchScientificScope(right),shift=region=>({...region,y0:region.y0+offset,y1:region.y1+offset,...(region.polygon?{polygon:offsetPolygons([region.polygon],0,offset)[0]}:{})});
 const regions=[...a.regions.map(region=>structuredClone(region)),...b.regions.map(shift)],excluded=[...a.excluded,...offsetPolygons(b.excluded,0,offset),...rectangleComplement(regions,width,height)],polygons=[...new Map(excluded.map(poly=>[JSON.stringify(poly),poly])).values()];
 const textPolygons=[...(a.text.polygons??[]),...offsetPolygons(b.text.polygons??[],0,offset)],scope={schema:'sherloq.scientific-scope/1',version:'batch-scientific-comparison/1',coordinates:'original-pixels',width,height,sourceSha256,status:'ready',regions,excluded:polygons,searchRegions:[{x0:0,y0:0,x1:left.width,y1:left.height,polygon:rectanglePolygon({x0:0,y0:0,x1:left.width,y1:left.height}),envelope:true},{x0:0,y0:offset,x1:right.width,y1:offset+right.height,polygon:rectanglePolygon({x0:0,y0:offset,x1:right.width,y1:offset+right.height}),envelope:true}],text:{status:'complete',polygons:textPolygons},models:{left:structuredClone(a.models),right:structuredClone(b.models)},sources:[{imageId:left.id,sourceSha256:a.sourceSha256,fingerprint:a.fingerprint,offset:[0,0]},{imageId:right.id,sourceSha256:b.sourceSha256,fingerprint:b.fingerprint,offset:[0,offset]}],remainder:'excluded-unclassified',scopeSupport:{mode:'input-exclusions',method:'SIFT + G2NN + RANSAC',regions:'two-image-search-envelopes',acquisitions:'separate-whitelist',text:'precomputed-original-coordinate-exclusions'}};
 const encoded=new TextEncoder().encode(JSON.stringify([scope.version,sourceSha256,width,height,offset,scope.sources,regions,polygons]));scope.fingerprint=[...new Uint8Array(await crypto.subtle.digest('SHA-256',encoded))].map(x=>x.toString(16).padStart(2,'0')).join('');
 assertBatchScientificScope({name:left.name+' / '+right.name,width,height,preparation:scope});return scope;
}
async function paintSurface(client,descriptor,ctx,offset,signal){
 const {width,height}=descriptor,cooperate=createCooperator();
 const band=ctx.createImageData(width,Math.min(height,32)),out=band.data;
 for(let y=0;y<height;y+=32){
  check(signal);
  const rows=Math.min(32,height-y);
  const pixels=await client.readWindow(descriptor,{x:0,y,width,height:rows});
  check(signal);
  if(pixels.width!==width||pixels.height!==rows||pixels.data.length<3*width*rows)
   throw Error('Incomplete batch display band.');
  for(let i=0,j=0;i<width*rows*3;i+=3,j+=4){
   out[j]=pixels.data[i];out[j+1]=pixels.data[i+1];out[j+2]=pixels.data[i+2];out[j+3]=255;
  }
  ctx.putImageData(band,0,offset+y,0,0,width,rows);
  await cooperate();check(signal);
 }
}
export async function displayBlob(client,descriptor,signal){
 const canvas=new OffscreenCanvas(descriptor.width,descriptor.height);
 try{
  await paintSurface(client,descriptor,canvas.getContext('2d'),0,signal);
  const output=await canvas.convertToBlob({type:'image/png'});
  check(signal);return output;
 }finally{canvas.width=canvas.height=1;}
}
export function createBatchRunner({computeProfile='maximum',onProgress=()=>{},toolFactory=createToolClient,truforFactory=createTruForWorkspaceClient,automaticFactory=createAutomaticClient,scientificFiltering=true,corroborationRenderer=renderBatchCorroboration,evidenceFactory=evidenceContext,evidenceSaver=saveBatchRunEvidence,evidenceRestorer=restoreBatchRunEvidence}={}){
 void readBatchEdition();
 let tool,toolOperation,automatic,composite,controller,pairController,context,automaticSourceBlob,runCompletion,pairCompletion,preparedInput,toolSourceBlob,toolMedianBlob,ownerRetirement;
 async function put(artifacts,path,output,committed){try{await artifacts.set(path,output.blob??output);committed?.();return path;}finally{await output.cleanup?.();}}
 function event(value){onProgress(value);}
 const profile=()=>typeof computeProfile==='function'?computeProfile():computeProfile;
 async function retireTool(owner){
  const ack=await owner.dispose();
  if(ack===0||ack===false)throw Object.assign(Error('Le propriétaire du lot refuse son retrait.'),{code:'BATCH_RETIREMENT_NACK',details:{owner:'tool'}});
  if(tool===owner){tool=null;toolOperation=undefined;toolSourceBlob=toolMedianBlob=null;}
 }
 async function getTool(operation){
  const candidate=isTruForWebGPU(operation)?operation:undefined;
  if(tool&&toolOperation!==candidate)await retireTool(tool);
  if(!tool){
   const computeProfile=profile();
   const options={engineFactory:batchEngine,batchModelReuse:true,computeProfile,...batchModelCredits(operation,computeProfile),onProgress:e=>event({phase:'kernel',detail:e}),onInvalidated:()=>{toolSourceBlob=toolMedianBlob=null;}};
   tool=await (candidate?truforFactory(candidate,options):toolFactory(options));
   toolOperation=candidate;
  }
  return tool;
 }
 async function getAutomatic(){return automatic??=await automaticFactory({engineFactory:batchEngine,computeProfile:profile(),memoryBudgetBytes:batchModelBudget(null,profile()),retainMasks:true,onProgress:e=>event({phase:'kernel',detail:e})});}
 // Keep the existing owners strongly reachable until their disposal ACK.
 // A rejected retirement can be retried by clear() or before a subsequent run.
 async function retireOwners(keepContext=false){
  if(ownerRetirement)return ownerRetirement;
  const owners=[['context',keepContext?null:context],['tool',tool],['automatic',automatic],['composite',composite]];
  const task=(async()=>{const results=await Promise.all(owners.map(([kind,owner])=>Promise.resolve().then(async()=>{if(!owner)return {failed:false};try{if(kind==='tool'){await retireTool(owner);return {failed:false};}const ack=await owner.dispose();if(ack===0||ack===false)throw Object.assign(Error('Le propriétaire du lot refuse son retrait.'),{code:'BATCH_RETIREMENT_NACK',details:{owner:kind}});if(kind==='context'&&context===owner)context=null;else if(kind==='automatic'&&automatic===owner){automatic=null;automaticSourceBlob=null;}else if(kind==='composite'&&composite===owner)composite=null;return {failed:false};}catch(error){return {failed:true,error};}})));const failure=results.find(result=>result.failed);if(failure)throw failure.error;})();
  ownerRetirement=task.finally(()=>{ownerRetirement=null;});return ownerRetirement;
 }
 function retainCleanupPrimary(primary,cleanup){if(primary!==null&&(typeof primary==='object'||typeof primary==='function')&&Object.isExtensible(primary))try{primary.cleanupError=serializeEngineError(cleanup,'BATCH_CLEANUP_ERROR');}catch{}}
 async function ensureToolSource(owner,image,signal){if(owner.source?.id!==image.id||owner.source?.sha256!==image.sourceSha256||toolSourceBlob!==image.blob){await owner.load({id:image.id,blob:image.blob});toolSourceBlob=image.blob;}check(signal);}
 async function admittedLegacyDomain(descriptor,task,{capabilities,signal}={}){try{return await admitBatchPreparedInputDomain(descriptor,task.operation,{capabilities,params:task.params,task,signal});}catch(error){if(error?.code!=='SOURCE_SCOPE_UNSUPPORTED')throw error;return undefined;}}
 async function legacyPreparedDomain(image,scope,signal){const identity=JSON.stringify([image.id,image.sourceSha256,image.width,image.height,scope.regions,scope.excluded,scope.sourceRegionCeiling??null,image.sourceRegionCeiling??null]);if(preparedInput?.identity===identity&&preparedInput.blob===image.blob)return preparedInput.descriptor;const descriptor=await compileBatchPreparedInputDomain(image,{signal});check(signal);preparedInput={identity,blob:image.blob,descriptor};return descriptor;}
 async function detectedPair(image,owner,signal){
  if(scientificFiltering){
   const scope=assertBatchScientificScope(image),candidates=scope.regions.map((r,i)=>({id:'scientific-panel-'+i,x0:Math.ceil(r.x0),y0:Math.ceil(r.y0),x1:Math.floor(r.x1),y1:Math.floor(r.y1)})).filter(r=>r.x1-r.x0>=8&&r.y1-r.y0>=8);
   image.panels={source:'scientific-preparation',fingerprint:scope.fingerprint,regions:candidates.map(r=>({id:r.id,bounds:[r.x0,r.y0,r.x1,r.y1]}))};
   let selection=restoredBatchPair(image);if(!selection&&candidates.length===2){selection=image.pairSelection=batchPairSelection(image,candidates,'detected');image.pairCleared=false;}check(signal);return {candidates,selection};
  }
  await ensureToolSource(owner,image,signal);
  image.panels??=await owner.detectSubimages();check(signal);
  const candidates=detectedRectangles(image.panels).filter(r=>!r.envelope);
  let selection=restoredBatchPair(image);
  if(!selection&&candidates.length===2){selection=image.pairSelection=batchPairSelection(image,candidates,'detected');image.pairCleared=false;}
  return {candidates,selection};
 }
 // Explicit user selections and imported source ceilings must survive a whole-image request.
 // Resolve once per image, before any completed run can be reused.
 async function checkDinoScope(image,recipe,signal){
  const scope=image.preparation;
  if(scope?.sourceRegionDomain||image.originalSourceRegions||scope?.originalSourceRegions){
   await originalBatchTaskDomain(image,recipe.operation);
  }else if(scope?.manual||scope?.text?.review?.actor==='human'||scope?.sourceRegionCeiling||image.sourceRegionCeiling){
   const descriptor=await compileBatchPreparedInputDomain(image,{signal});
   await admitBatchPreparedInputDomain(descriptor,recipe.operation,{signal});
  }
 }
 async function execute(image,recipe,artifacts,options,signal,dinoScopeError){
  check(signal);const wholeImage=isBatchWholeOriginal(recipe),path='resultats/'+image.id+'/'+safeName(recipe.id),run={toolId:recipe.id,title:recipe.fr,operation:recipe.operation,kind:recipe.kind,methodKey:recipeKey(recipe),backend:recipe.backend??defaultBackend(recipe.operation,recipe.params),params:structuredClone(recipe.params),signal:structuredClone(recipe.signal),...(recipe.view!==undefined?{view:structuredClone(recipe.view)}:{}),status:'running',files:[]};image.runs.push(run);event({phase:'tool',image,recipe,run});let owner,entries;
  let pendingJson=false;
  // Raster ordinals survive archive renaming, imports and an optional JSON
  // report being withdrawn. No surface or source path is retained.
  const recordImage=(file,view)=>{
   run.files.push(file);
   (run.rasterViews??=[]).push(typeof view==='string'?{layer:view}:Number.isInteger(view)?{index:view}:null);
  };
  async function saveNpz(file,produce,type='application/zip'){
   check(signal);
   // Test stores and older hosts can still implement the Blob-only contract.
   if(!artifacts.writeScientific){
    const chunks=[];await produce({async write(bytes){check(signal);chunks.push(new Blob([bytes]));}});
    return put(artifacts,file,new Blob(chunks,{type}));
   }
   const receipts=run.scientificExports??=[];
   try{receipts.push(await artifacts.writeScientific(file,produce,{signal,type}));}
   catch(error){if(error?.details?.scientificExport)receipts.push(error.details.scientificExport);throw error;}
   return file;
  }
  async function saveToolNpz(file,display){
   if(!owner.exportNpzTo||!artifacts.writeScientific)return put(artifacts,file,await owner.export('npz',display));
   return saveNpz(file,sink=>owner.exportNpzTo(sink,display));
  }
  async function restoreJson(){
   // A committed export remains valid even when releasing its loan fails.
   const file=path+'.json';
   try{
    if(!signal.aborted)await put(artifacts,file,await owner.export('json'),()=>{pendingJson=false;});
   }finally{
    if(pendingJson){
     pendingJson=false;
     run.files.splice(run.files.indexOf(file),1);
     try{await artifacts.delete(file);}
     catch(cleanup){run.jsonRemovalError=serializeEngineError(cleanup,'BATCH_CLEANUP_ERROR');}
    }
   }
  }
  try{
   localFeaturePolicy.assertTaskAvailable(recipe);
   if(dinoScopeError&&isBatchDino(recipe))throw dinoScopeError;
   const scope=scientificFiltering&&!wholeImage?assertBatchScientificScope(image):undefined,current=wholeImage?captureBatchWholeOriginal(image,{signal}):captureBatchPreparedInput(image,{signal}),signalImage=wholeImage?wholeOriginalEvidenceImage(image):scope?image:{...image,preparation:undefined};
   let domainCapabilities,sourceRegionDomain=null,legacyInput=false;
   if(wholeImage){
    run.inputScope='whole-image';run.sourceRegionInputOrigin='whole-original-image';run.requestedSelectionNotApplied=!!(image.preparation||image.originalSourceRegions||image.sourceRegionCeiling);
    run.scopeSupport={...batchScopeSupport(recipe),requestedSelectionNotApplied:run.requestedSelectionNotApplied};
   }else{
    if(['detail.wavelets','noise.blocking'].includes(recipe.operation)||image.preparation?.sourceRegionDomain&&recipe.operation!=='composite'){owner=recipe.kind==='automatic'?await getAutomatic():await getTool(recipe.operation);domainCapabilities=(await owner.capabilities()).sourceRegions;check(signal);}
    sourceRegionDomain=await originalBatchTaskDomain(image,recipe.operation,{capabilities:domainCapabilities,params:recipe.params});legacyInput=!!scope&&!sourceRegionDomain;
    if(legacyInput){sourceRegionDomain=await legacyPreparedDomain(image,scope,signal);if(recipe.operation!=='composite'){owner=recipe.kind==='automatic'?await getAutomatic():await getTool(recipe.operation);domainCapabilities=(await owner.capabilities()).sourceRegions;check(signal);}run.sourceRegionInputOrigin='prepared-batch-scope';}
    run.scopeSupport=batchScopeSupport(recipe,scope);if(sourceRegionDomain)run.sourceRegionDomain=structuredClone(sourceRegionDomain);
   }
   if(scope)run.preparation={schema:scope.schema,version:scope.version,fingerprint:scope.fingerprint,sourceSha256:scope.sourceSha256,coordinates:scope.coordinates,models:structuredClone(scope.models)};
   let output;
   if(recipe.kind==='automatic'&&!wholeImage){
    owner=await getAutomatic();if(owner.source?.id!==image.id||owner.source?.sha256!==image.sourceSha256||automaticSourceBlob!==image.blob){await owner.load({id:image.id,blob:image.blob});automaticSourceBlob=image.blob;}
    const params={...recipe.params};if(scope){params.scientificScope=structuredClone(scope);params.selection={regions:scope.regions.map(r=>structuredClone(r.polygon??rectanglePolygon(r))),envelope:null,disabled:[]};}else if(!options.panels||!['microscopy','gel'].includes(image.family))params.selection={regions:[[[0,0],[image.width-1,0],[image.width-1,image.height-1],[0,image.height-1]]],envelope:[[0,0],[image.width-1,0],[image.width-1,image.height-1],[0,image.height-1]],disabled:[]};run.effectiveParams=structuredClone(params);
    check(signal);const task={id:'batch-'+crypto.randomUUID(),imageId:image.id,operation:recipe.operation,params,backend:recipe.backend??defaultBackend(recipe.operation,recipe.params),...(sourceRegionDomain?{sourceRegionDomain}:{} )};if(legacyInput){sourceRegionDomain=await admittedLegacyDomain(sourceRegionDomain,task,{capabilities:domainCapabilities,signal});if(!sourceRegionDomain){delete task.sourceRegionDomain;delete run.sourceRegionDomain;run.sourceRegionInputOrigin='legacy-preparation';}}current();output=await owner.run(task);current();
    run.files.push(await saveNpz(path+'.npz',sink=>owner.exportTo(sink)));
    const display=await owner.display('corroboration',{overlay:true});recordImage(await put(artifacts,path+'.png',await displayBlob(owner,display,signal)),'corroboration');
    const states=Object.values(output.data?.state?.states??{}),unusable=s=>['failed','paused','cancelled','unavailable'].includes(s);
    if(states.some(unusable)){run.partial=true;run.noResult=states.every(unusable);}
   }else if(recipe.operation==='composite'){
    if(legacyInput){sourceRegionDomain=await admittedLegacyDomain(sourceRegionDomain,{operation:'composite',params:recipe.params},{signal});if(!sourceRegionDomain){delete run.sourceRegionDomain;run.sourceRegionInputOrigin='legacy-preparation';}}composite??=await independentPhoneWorker(createCompositeClient,{...batchCompositeOptions(profile(),context.budget),batchModelReuse:true},resolveComputeProfile);current();const value=await composite.analyze(image.blob,recipe.params,{signal,expectedSourceSha256:image.sourceSha256,onProgress:e=>event({phase:'kernel',detail:e}),backend:recipe.backend??defaultBackend(recipe.operation,recipe.params),...(sourceRegionDomain?{sourceRegionDomain}:{} )});output={data:value.metadata,provenance:value.metadata.provenance,metrics:value.metadata.metrics};let exportFailure,exportFailed=false;
    try{current();if(value.result.fields.map){const reader={async readWindow(display,rect){const frame=await composite.renderWindow(value.result.id,'map',rect);try{const data=new Uint8Array(frame.bytes);for(let at=0;at<data.length;at+=composite.ready.windowBytes)data.set(await composite.readExport(frame.id,at,Math.min(composite.ready.windowBytes,data.length-at)),at);return {width:frame.width,height:frame.height,data};}finally{await composite.releaseExport(frame.id);}}};recordImage(await put(artifacts,path+'.png',await displayBlob(reader,value.result,signal)),'map');}
    run.files.push(await saveNpz(path+'.npz',async sink=>{
     const receipt=await composite.exportTo(value.result.id,new WritableStream({write:bytes=>sink.write(bytes)}),{signal});
     return {expectedBytes:receipt.bytes};
    },''));}catch(error){exportFailed=true;exportFailure=error;throw error;}finally{await retireEvidence([{release:()=>composite.release(value.result.id)}],exportFailure,exportFailed);}
   }else{
    owner=await getTool(recipe.operation);check(signal);await ensureToolSource(owner,image,signal);let regions=[];
    if(recipe.params.algorithm==='EfficientLoFTR'){
     let selection=restoredBatchPair(image);
     if(!selection){const detected=await detectedPair(image,owner,signal);selection=detected.selection;if(!selection)throw Object.assign(Error('EfficientLoFTR : choisissez exactement deux panneaux, ou saisissez deux rectangles dans Images.'),{code:'BATCH_PAIR_REQUIRED',details:{imageId:image.id,pixelHash:image.hash,candidateCount:detected.candidates.length,requiredRegions:2}});}
     image.pairSelection=selection;regions=selection.regions;run.pairSelection=structuredClone(selection);options.pairSelections[image.hash]=structuredClone(selection);
    }else if(scope&&recipe.kind==='clones')regions=scope.regions;
    else if(options.panels&&['microscopy','gel'].includes(image.family)&&(recipe.kind==='clones')){
     image.panels??=await owner.detectSubimages();regions=detectedRectangles(image.panels);
    }
    if(!scope&&recipe.params.algorithm?.endsWith('Panels + Text')&&!regions.length)regions=[{x0:0,y0:0,x1:image.width,y1:image.height}];
    if(recipe.requires==='median'&&options.median&&toolMedianBlob!==options.median){await owner.loadModel('median',options.median);toolMedianBlob=options.median;}check(signal);
    const task=batchTask(recipe,{id:'batch-'+crypto.randomUUID(),imageId:image.id,regions,scientificScope:scope});if(scope&&!sourceRegionDomain&&['detail.wavelets','noise.blocking'].includes(recipe.operation)){sourceRegionDomain=await legacyBatchPixelDomain(image,recipe.operation,{signal,loadedSource:owner.source,task,capabilities:domainCapabilities,admit:true});check(signal);run.sourceRegionDomain=structuredClone(sourceRegionDomain);run.sourceRegionInputOrigin='legacy-batch-preparation';}const extras={file:image.blob,reference:options.reference,database:options.database,...(sourceRegionDomain?{sourceRegionDomain}:{} )};if(sourceRegionDomain)task.sourceRegionDomain=structuredClone(sourceRegionDomain);run.effectiveParams=structuredClone(task.params);if(task.view!==undefined)run.effectiveView=structuredClone(task.view);
    check(signal);if(legacyInput){sourceRegionDomain=await admittedLegacyDomain(sourceRegionDomain,task,{capabilities:domainCapabilities,signal});if(!sourceRegionDomain){delete task.sourceRegionDomain;delete extras.sourceRegionDomain;delete run.sourceRegionDomain;run.sourceRegionInputOrigin='legacy-preparation';}}current();output=await owner.run(task,extras);current();
    // Both the ZIP and the receipt follow insertion order. Reserve only the
    // slot, never a loan. Partial and multi-window exports need the full JSON.
    if(singleBatchNpz(recipe)&&!wholeImage&&!output.m2Result&&!output.parameterViews&&
       recipe.operation!=='ai.clones.segmentation'&&!incompleteOutput(output)&&
       typeof artifacts.delete==='function'){
     run.files.push(await put(artifacts,path+'.json',dataBlob({schema:'sherloq.batch-incomplete/1'})));
     pendingJson=true;check(signal);
    }else run.files.push(await put(artifacts,path+'.json',await owner.export('json')));
    const neural=neuralDisplays(output,'fr'),overlay=neural?.find(v=>v.display.cloneView==='overlay');
    if(overlay){recordImage(await put(artifacts,path+'.png',await displayBlob(owner,overlay.display,signal)),'overlay');const mask=output.maskSurfaces?.mask;if(mask)recordImage(await put(artifacts,path+'-mask.png',await owner.export('png',mask)),'mask');}
    else if(output.surface){recordImage(await put(artifacts,path+'.png',await owner.export('png',output.surface)),output.surface.view);}
    if(output.m2Result){
     // DinoLizer exposes a JSON result and its overlay, not an M2 NPZ stream.
     // Keep the full JSON written above. An absent overlay is an export failure.
     const dino=isBatchDino(recipe);
     if(!dino)run.files.push(await saveToolNpz(path+'.npz'));
     const display=dino?output.views?.find(v=>v.view==='overlay'):output.views?.[0];
     if(dino&&(!display||output.m2Result.method!==recipe.operation.slice(3)||
       display.m2Result!==output.m2Result.id))throw Error('Superposition DinoLizer indisponible.');
     if(display&&!overlay)recordImage(await put(artifacts,path+'.png',await displayBlob(owner,display,signal)),display.view);
    }
    else if(recipe.operation==='ai.clones.segmentation'&&Array.isArray(output.windowResults)){
     // The container has no surface. Export each original native field with
     // its verified placement, never a composite screen image as evidence.
     run.scientificWindows=[];
     for(const {display} of neural.filter(view=>view.display.cloneView==='map')){
      check(signal);
      const n=run.scientificWindows.length,file=path+(n?'-window-'+(n+1):'')+'.npz';
      try{
       run.files.push(await saveToolNpz(file,display));
       run.scientificWindows.push({file,...structuredClone(display.cloneWindowPlacement)});
      }catch(error){check(signal);run.exportWarning=error.message;run.exportError=serializeEngineError(error,'BATCH_EXPORT_ERROR');}
     }
    }
    else if(singleBatchNpz(recipe)){
     check(signal);
     try{run.files.push(await saveToolNpz(path+'.npz',output.operation==='tampering.copyMove.sparse'?undefined:output.surface));}catch(error){run.exportWarning=error.message;run.exportError=serializeEngineError(error,'BATCH_EXPORT_ERROR');}
    }
   }
   if(recipe.operation==='ai.clones.segmentation'&&output.status==='partial')run.partial=true;
   check(signal);if(scope&&recipe.operation==='ai.clones.segmentation')run.scopeSupport=await batchScopeSupport(recipe,scope,output,{budget:context.budget,signal});run.provenance=compactEvidence(output.provenance);run.metrics=compactEvidence(output.metrics);
   if(scope)run.scopeSupport=batchPreparedViewSupport(recipe,image,run.scopeSupport,output,sourceRegionDomain);
   if(wholeImage||scope&&['raw-only','native-input-diagnostic'].includes(run.scopeSupport.mode)){run.entries=[];run.cloneMaximum=0;run.positive=false;run.rawObservations=compactEvidence(output.data?.metadata??output.data?.state??null);}
   else if(recipe.kind==='clones'||recipe.kind==='automatic'){entries=await cloneEvidence(output,recipe,owner,signalImage,context,signal);run.entries=entries.entries;if(entries.evidencePreparation)run.evidencePreparation=compactEvidence(entries.evidencePreparation);run.cloneMaximum=await context.maximum(entries.entries,image.width,image.height,signal,scope);run.positive=run.cloneMaximum>0;if(recipe.operation==='analysis.complete'){const ela=(output.data?.entries??[]).filter(e=>e.source==='ELA biomes');if(ela.length){run.additionalMethods=['ela.biomes'];run.additionalEntries=compactEvidence(ela);run.positive=true;}}}
   else if(recipe.kind==='map')Object.assign(run,await mapEvidence(output,recipe,owner,signalImage,signal));
   else if(['regions','ela'].includes(recipe.kind))Object.assign(run,regionEvidence(output,recipe));
   else run.positive=false;
   if(!run.partial&&!run.exportError&&!incompleteOutput(output)&&
      run.files.some(p=>p.endsWith('.npz'))&&run.files.some(p=>p.endsWith('.json'))){
    check(signal);
    await put(artifacts,path+'.json',dataBlob({schema:'sherloq.batch-evidence/1',operation:recipe.operation,params:recipe.params,effectiveParams:run.effectiveParams,view:run.view,effectiveView:run.effectiveView,preparation:run.preparation,scopeSupport:run.scopeSupport,evidencePreparation:run.evidencePreparation,derivedEntries:compactEvidence(run.entries),positive:run.positive,provenance:compactEvidence(output.provenance),metadata:compactEvidence(output.data),scientificArrays:path+'.npz',...(run.scientificWindows?{scientificWindows:run.scientificWindows}:{})}));
    pendingJson=false;
   }else if(pendingJson)await restoreJson();
   if(wholeImage)run.files.push(await put(artifacts,path+'-input-scope.json',dataBlob({schema:'sherloq.batch-input-scope/1',operation:recipe.operation,imageId:image.id,sourceSha256:image.sourceSha256,width:image.width,height:image.height,inputScope:run.inputScope,requestedSelectionNotApplied:run.requestedSelectionNotApplied,scopeSupport:run.scopeSupport})));
   current();await evidenceSaver(wholeImage?signalImage:image,run,entries?.entries??run.entries??[],artifacts,path+'-reprise',{signal});
   current();run.status=run.partial?'partial':'done';if(run.partial)run.error={code:'PARTIAL_ANALYSIS',message:'Certains détecteurs n’ont pas terminé. Les signaux des autres sont conservés.',groups:compactEvidence(output.data?.state)};
  }catch(error){
   if(pendingJson)try{await restoreJson();}
   catch(fallback){run.jsonExportError=serializeEngineError(fallback,'BATCH_EXPORT_ERROR');}
   run.status=signal.aborted?'cancelled':'error';run.error=serializeEngineError(error,'BATCH_TOOL_ERROR');run.inputRequired=error?.code==='BATCH_PAIR_REQUIRED';if(!signal.aborted)try{run.files.push(await put(artifacts,path+'-error.json',dataBlob({schema:'sherloq.batch-error/1',imageId:image.id,toolId:recipe.id,error:run.error,params:run.params,view:run.view,effectiveView:run.effectiveView,pairSelection:run.pairSelection,...(wholeImage?{inputScope:run.inputScope,requestedSelectionNotApplied:run.requestedSelectionNotApplied,scopeSupport:run.scopeSupport}:{})})));}catch(exportError){run.errorReportError=serializeEngineError(exportError,'BATCH_EXPORT_ERROR');}if(signal.aborted){await retireEvidence([entries],error,true);if(run.entries)run.entries=compactEvidence(run.entries);}check(signal);}
  return {run,release:entries?.release??(()=>{})};
 }
 function recipesSnapshot(recipes){return [...new Map(recipes.filter(recipe=>localFeaturePolicy.isTaskAvailable(recipe)).map(normalizeBatchSherloqRecipe).map(r=>[recipeKey(r),r])).values()].map(recipe=>{const snapshot=structuredClone(recipe),view=batchRecipeView(snapshot);if(view!==undefined)snapshot.view=view;return snapshot;});}
 function configurationFor(selected,unique,options,externalInputs={},runtimePins={}){
  const wholeOnly=wholeOriginalOnly(unique),scoped=scientificFiltering&&!wholeOnly;
  const pairSelections={};if(unique.some(r=>r.params.algorithm==='EfficientLoFTR'))for(const image of selected){try{const selection=restoredBatchPair(image);if(selection)pairSelections[image.hash]=selection;}catch{}}
  return {...(localFeaturePolicy.local?{featurePolicy:localFeaturePolicy.snapshot()}:{}),options:{threshold:options.threshold??1,basis:options.basis??'clones',compare:!wholeOnly&&!!options.compare,thresholdMode:options.thresholdMode??'manual',panels:scoped?true:wholeOnly?false:!!options.panels,scientificFiltering:scoped},pairSelections,resumePolicy:{schema:BATCH_RESUME_SCHEMA,computeProfile:profile(),externalInputs,runtimePins,...(unique.some(isBatchSherloq)?{standaloneSherloqInput:'whole-original-raw-only/1'}:{}),...(unique.some(r=>isTruForWebGPU(r.operation))?{truforInput:'whole-original-raw-only/1'}:{}),...(scoped&&unique.some(r=>['detail.wavelets','noise.blocking'].includes(r.operation))?{legacyNativePixelDomains:Object.fromEntries(selected.filter(image=>!image.originalSourceRegions&&!image.preparation?.originalSourceRegions&&!image.preparation?.sourceRegionDomain&&!image.preparation?.sourceRegionCeiling).map(image=>[image.id,LEGACY_BATCH_PIXEL_DOMAIN_VERSION]))}:{}),...(localFeaturePolicy.local?{featurePolicy:localFeaturePolicy.snapshot()}:{})},...(scoped?{displayPolicy:{...BATCH_DISPLAY_POLICY},scientificPreparations:Object.fromEntries(selected.map(image=>{const p=image.preparation;return [image.id,{fingerprint:p?.fingerprint,sourceSha256:p?.sourceSha256,schema:p?.schema,version:p?.version,coordinates:p?.coordinates,models:structuredClone(p?.models),remainder:p?.remainder,unknown:p?.unknown,maxTextAcquisitionFraction:p?.maxTextAcquisitionFraction}];}))}:{}),recipes:unique.map(r=>({id:r.id,operation:r.operation,params:structuredClone(r.params),signal:structuredClone(r.signal),backend:r.backend??defaultBackend(r.operation,r.params),...(r.view!==undefined?{view:structuredClone(r.view)}:{})}))};
 }
 function canResume(model,recipes,options={}){
  if(controller||pairController||!sameBatchEdition(model.engine))return false;
  const selected=model.images.filter(i=>i.selected),unique=recipesSnapshot(recipes),configuration=configurationFor(selected,unique,options,model.configuration?.resumePolicy?.externalInputs??{},model.configuration?.resumePolicy?.runtimePins??{}),plan=batchResumePlan(model,selected);
  return selected.length>0&&batchResumePlanCompatible(plan,selected,configuration,model.engine)&&selected.every(image=>{const unit=plan.units.find(unit=>unit.imageId===image.id);return !unit.started||batchResumeImageCompatible(image,configuration,model.engine)&&(!image.resumeState.planId||image.resumeState.planId===plan.runId)&&unique.every(recipe=>{const prior=image.runs.find(r=>r.toolId===recipe.id&&r.status==='done');return !prior||resumableBatchRun(prior,recipe,model.artifacts);});});
 }
 async function comparisons(model,options,signal){
  const selected=studyScores(model.studies,model.images,options).filter(s=>s.retained),ids=new Set(selected.map(s=>s.id));
  const images=model.images.filter(i=>i.selected&&i.state==='done'&&i.occurrences.some(o=>ids.has(o.studyId)));
  const previous=options.resume?(model.comparisons??[]):[];model.comparisons=[];const pairs=[];
  for(const image of images){const distinct=[...new Set(image.occurrences.filter(o=>ids.has(o.studyId)).map(o=>o.studyId))];if(distinct.length>1)model.comparisons.push({kind:'identical-pixels',images:[image.id,image.id],studies:distinct,hash:image.hash});}
  for(let a=0;a<images.length;a++)for(let b=a+1;b<images.length;b++){const left=new Set(images[a].occurrences.filter(o=>ids.has(o.studyId)).map(o=>o.studyId)),right=new Set(images[b].occurrences.filter(o=>ids.has(o.studyId)).map(o=>o.studyId));if([...left].some(x=>[...right].some(y=>x!==y)))pairs.push([images[a],images[b]]);}
  for(const [index,[left,right]]of pairs.entries()){
   check(signal);try{await originalBatchTaskDomain(left,'tampering.copyMove.sparse');await originalBatchTaskDomain(right,'tampering.copyMove.sparse');}catch(error){model.comparisons.push({images:[left.id,right.id],status:'error',message:error.message,error:serializeEngineError(error,'SOURCE_SCOPE_UNSUPPORTED')});continue;}const resumeKey=batchResumeKey({sources:[left,right].map(image=>[image.hash,image.sourceSha256,image.width,image.height,image.preparation?.fingerprint??null]),engine:model.engine,policy:'scientific-comparison/1'}),retained=previous.find(pair=>pair.status==='done'&&pair.resumeKey===resumeKey&&(pair.files??[]).every(path=>model.artifacts.has(path)));if(retained){model.comparisons.push({...retained,reused:true});event({phase:'comparison',completed:index+1,total:pairs.length,reused:true});continue;}event({phase:'comparison',completed:index,total:pairs.length});const width=Math.max(left.width,right.width),height=left.height+right.height+32;let c;
   if(width*height>IMPORT_LIMITS.pixels){model.comparisons.push({images:[left.id,right.id],status:'error',message:`Paire supérieure à ${IMPORT_LIMITS.pixels/1e6} MP. Aucune réduction.`});continue;}
   try{
    c=new OffscreenCanvas(width,height);
    const ctx=c.getContext('2d'),client=await getTool();
    ctx.fillStyle='#ffffff';ctx.fillRect(0,0,width,height);
    // Release each decoded side before requesting the other one.
    async function draw(image,y){
     check(signal);let bitmap;
     try{
      if(!isCameraRaw(image.blob.name)){
       try{bitmap=await createImageBitmap(image.blob);}catch{check(signal);}
      }
      if(!bitmap){
       const source=await client.load({id:image.id,blob:image.blob});
       if(source.surface.width!==image.width||source.surface.height!==image.height)
        throw Error('Batch comparison pixel grid mismatch.');
       await paintSurface(client,source.surface,ctx,y,signal);return;
      }
      check(signal);
      if(bitmap.width!==image.width||bitmap.height!==image.height)throw Error('Batch comparison pixel grid mismatch.');
      ctx.drawImage(bitmap,0,y);
     }finally{bitmap?.close();}
    }
    await draw(left,0);await draw(right,left.height+32);check(signal);const blob=await c.convertToBlob({type:'image/png'});await client.load({id:'cross-'+crypto.randomUUID(),blob});
   const recipe=catalogRecipe(batchCatalog.find(r=>r.params.algorithm==='SIFT + G2NN + RANSAC').id);recipe.params.autoRadius=false;recipe.params.independent=false;recipe.params.compare=true;recipe.params.radius=Math.hypot(c.width,c.height);recipe.params.regions=[polygon({x0:0,y0:0,x1:left.width,y1:left.height}),polygon({x0:0,y0:left.height+32,x1:right.width,y1:left.height+32+right.height})];
    let preparation;if(scientificFiltering){preparation=await batchComparisonScope(left,right,{width:c.width,height:c.height,offset:left.height+32,sourceSha256:client.source.sha256});recipe.params.excluded=preparation.excluded;}
    const view=batchRecipeView(recipe);check(signal);const output=await client.run({id:'cross-run-'+crypto.randomUUID(),imageId:client.source.id,operation:'tampering.copyMove.sparse',params:recipe.params,view,backend:recipe.backend??defaultBackend(recipe.operation,recipe.params)},{file:blob});
    const found=await cloneEvidence(output,{...recipe,kind:'clones'},client,{width:c.width,height:c.height,preparation},context,signal);let evidenceFailure,evidenceFailed=false;
    try{if(found.entries.length){const path='comparaisons/'+index;await put(model.artifacts,path+'.json',await client.export('json'));await put(model.artifacts,path+'.png',await client.export('png',output.surface));model.comparisons.push({kind:'geometric-matches',images:[left.id,right.id],offset:[0,left.height+32],entries:compactEvidence(found.entries),files:[path+'.json',path+'.png'],params:recipe.params,view:structuredClone(view),preparation:preparation?compactEvidence(preparation):undefined,status:'done',resumeKey});}else model.comparisons.push({kind:'geometric-matches',images:[left.id,right.id],entries:[],files:[],params:recipe.params,view:structuredClone(view),preparation:preparation?compactEvidence(preparation):undefined,status:'done',resumeKey});}catch(error){evidenceFailed=true;evidenceFailure=error;throw error;}finally{await retireEvidence([found],evidenceFailure,evidenceFailed);}
   }catch(error){check(signal);model.comparisons.push({images:[left.id,right.id],status:'error',message:error.message});}finally{if(c)c.width=c.height=1;}
  }
 }
 return {canResume,get running(){return !!controller||!!pairController;},cancel(){controller?.abort(Object.assign(Error('Traitement arrêté'),{code:'CANCELLED'}));pairController?.abort(Object.assign(Error('Préparation arrêtée'),{code:'CANCELLED'}));tool?.cancel();void automatic?.pause();},
  async preparePair(image){
   if(controller||pairController)throw Object.assign(Error('Lot déjà en cours.'),{code:'BUSY'});pairController=new AbortController();let finishPair;pairCompletion=new Promise(resolve=>finishPair=resolve);
   let failure,failed=false;try{await retireOwners();return await detectedPair(image,scientificFiltering?null:await getTool(),pairController.signal);}catch(error){failed=true;failure=error;throw error;}finally{try{await retireOwners();}catch(error){if(failed)retainCleanupPrimary(failure,error);else throw error;}finally{pairController=null;pairCompletion=null;finishPair();}}
  },
  async run(model,recipes,options={}){
   if(controller||pairController)throw Error('Lot déjà en cours.');controller=new AbortController();const signal=controller.signal;let failure,failed=false,finishRun;
   const diagnostics=createBatchDiagnostics(),active=new Map();
   model.batchErrorReport=null;
   runCompletion=new Promise(resolve=>finishRun=resolve);
   try{
   await retireOwners();check(signal);context=evidenceFactory();const excluded=recipes.filter(recipe=>!localFeaturePolicy.isTaskAvailable(recipe)),selected=model.images.filter(i=>i.selected),unique=recipesSnapshot(recipes),wholeOnly=wholeOriginalOnly(unique),scoped=scientificFiltering&&!wholeOnly;
   if(!unique.length&&excluded.length)throw Object.assign(Error('Toutes les fonctions du lot ont été désinstallées.'),{code:'FEATURE_UNINSTALLED',details:{scientificResult:false}});
   const excludedFeatures=excluded.map(recipe=>({id:recipe.id,title:recipe.fr,operation:recipe.operation,state:'feature-uninstalled',scientificResult:false}));
   if(unique.some(recipe=>recipe.kind==='automatic'))for(const id of localFeaturePolicy.automaticExcludedFeatures())excludedFeatures.push({id,title:localFeaturePolicy.catalog.features.find(feature=>feature.id===id)?.fr??id,operation:id,state:'feature-uninstalled',context:'automatic',scientificResult:false});
   if(scoped)for(const image of selected)assertBatchScientificScope(image);
   const [deployment,batchReceipt]=await Promise.all([fetch(new URL('./integrated-config.json?v=0.38.0',import.meta.url)).then(response=>{if(!response.ok)throw Error('Configuration du moteur indisponible.');return response.json();}),readBatchEdition()]);check(signal);
   const batchManifest=currentBatchManifest(batchReceipt);
   const engine={...(batchManifest?{dependencyManifest:batchManifest}:{}),version:deployment.engineVersion,commit:deployment.engineCommit,increment:deployment.runtimeSourceIncrementSha256,...(deployment.scientificRegionsRuntimeIncrementSha256?{scientificRegionsIncrement:deployment.scientificRegionsRuntimeIncrementSha256}:{}),batch:scientificFiltering?'0.3.0-preparation.1':'0.2.0',...batchModelCredits(null,profile()),...(unique.some(r=>r.operation==='ai.generation.spai')?{spaiMemoryBudgetBytes:batchModelBudget('ai.generation.spai',profile())}:{})},externalInputs={};
   if(deployment.scientificRegionsRuntimeIncrementSha256!==undefined&&!/^[a-f0-9]{64}$/.test(deployment.scientificRegionsRuntimeIncrementSha256))throw Object.assign(Error('Empreinte de l’incrément scientifique invalide.'),{code:'BATCH_ENGINE_IDENTITY_INVALID'});
   for(const key of ['median','reference','database'])if(options[key])externalInputs[key]=options[key] instanceof Blob?{sha256:await batchBlobSha256(options[key],{signal})}:compactEvidence(options[key]);
   const runtimePins=Object.fromEntries(Object.entries(deployment).filter(([key,value])=>/Sha256$/.test(key)&&typeof value==='string'&&/^[a-f0-9]{64}$/.test(value))),configuration=configurationFor(selected,unique,options,externalInputs,runtimePins);
   let plan;
   if(options.resume){
    plan=batchResumePlan(model,selected);
    if(!batchManifest||!sameBatchEdition(model.engine)||!batchResumePlanCompatible(plan,selected,configuration,engine))throw Object.assign(Error('Les sources, réglages, modèles ou exclusions du plan ont changé. Démarrez un nouveau traitement.'),{code:'BATCH_RESUME_MISMATCH'});
    for(const image of selected){
     const unit=plan.units.find(unit=>unit.imageId===image.id);
     if(await batchBlobSha256(image.blob,{signal})!==unit.sourceSha256)throw Object.assign(Error('Les octets de la source ont changé depuis le lancement.'),{code:'BATCH_RESUME_SOURCE_CHANGED',details:{imageId:image.id}});
     if(unit.verifyScopeFingerprint){const {scopeFingerprint}=await import('./batch-scientific-preparation.js?v=0.38.0');if(await scopeFingerprint(image.preparation)!==model.configuration.scientificPreparations[image.id].fingerprint)throw Object.assign(Error('La géométrie du périmètre prévu a changé depuis le lancement.'),{code:'BATCH_RESUME_MISMATCH',details:{imageId:image.id}});}
     if(unit.started){
      if(!batchResumeImageCompatible(image,configuration,engine)||image.resumeState.planId&&image.resumeState.planId!==plan.runId)throw Object.assign(Error('Les calculs conservés appartiennent à une autre tentative.'),{code:'BATCH_RESUME_MISMATCH',details:{imageId:image.id}});
      for(const recipe of unique){const done=image.runs.find(r=>r.toolId===recipe.id&&r.status==='done');if(done&&!resumableBatchRun(done,recipe,model.artifacts))throw Object.assign(Error('Une méthode terminée ne possède pas les preuves exactes nécessaires à la reprise. Ses fichiers restent conservés.'),{code:'BATCH_RESUME_EVIDENCE_REQUIRED',details:{imageId:image.id,toolId:recipe.id}});}
     }
    }
   }else{
    for(const image of selected)image.sourceSha256??=(!wholeOnly?image.preparation?.sourceSha256:undefined)??await batchBlobSha256(image.blob,{signal});
    plan={schema:BATCH_RESUME_PLAN_SCHEMA,version:1,runId:crypto.randomUUID(),engine:structuredClone(engine),units:selected.map(image=>({...batchPlannedIdentity(image,configuration),started:false}))};
   }
   model.engine=engine;model.excludedFeatures=excludedFeatures;
   if(!options.resume){for(const path of [...model.artifacts.keys()])if(path.startsWith('comparaisons/'))await model.artifacts.delete(path);model.comparisons=[];}
   options={...options,compare:configuration.options.compare,panels:configuration.options.panels,pairSelections:configuration.pairSelections};model.configuration=configuration;model.resumePlan=plan;
   for(const unit of plan.units)if(unit.started){const image=selected.find(image=>image.id===unit.imageId);image.resumeState.planId=plan.runId;}
   if(options.resume){(model.resumeEvents??=[]).push({at:new Date().toISOString(),previousFinishedAt:model.finishedAt,interruptedNativeMethod:'restarts-from-method-beginning-without-a-durable-native-checkpoint'});}else model.startedAt=new Date().toISOString();model.cancelled=false;
    const units=new Map(plan.units.map(unit=>[unit.imageId,unit]));
    const dinoRecipe=unique.find(isBatchDino),dinoScopeErrors=new WeakMap();
    const inputs=new Map(selected.map(image=>[image,wholeOnly&&!dinoRecipe?captureBatchWholeOriginal(image,{signal}):captureBatchPreparedInput(image,{signal})]));
    const rank=new Map(unique.map((recipe,i)=>[recipe.id,i]));
    const deferred=scoped&&unique.length>1&&unique.some(recipe=>['automatic','clones'].includes(recipe.kind));
    const slots=selected.length*(unique.length+Number(deferred));let progress=0;
    diagnostics.start(unique,selected.length,engine);
    function tick(){event({phase:'pass-progress',completed:++progress,total:slots});}
    async function withEvidence(image,action){
     const owned=[];let failure,failed=false;
     try{
      async function restore(run){
       const recipe=unique[rank.get(run.toolId)];
       const retained=await evidenceRestorer(isBatchWholeOriginal(recipe)?wholeOriginalEvidenceImage(image):image,run,model.artifacts,{budget:context.budget,signal});
       owned.push({run,release:()=>retained.release()});run.entries=retained.entries;
      }
      return await action(owned,restore);
     }catch(error){failure=error;failed=true;throw error;}
     finally{
      try{for(const held of owned)if(held.run?.entries)held.run.entries=compactEvidence(held.run.entries);}
      finally{await retireEvidence(owned,failure,failed);}
     }
    }
    const reusable=new Set(batchManifest&&options.reuse?selected.filter(image=>{
     const signature=c=>{const pair=c?.pairSelections?.[image.hash];return JSON.stringify([(c?.recipes??[]).map(r=>[r.operation,r.params,r.signal,r.backend??defaultBackend(r.operation,r.params),r.view??null]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),c?.options?.panels,pair?[pair.pixelHash,pair.width,pair.height,pair.regions]:null,c?.options?.scientificFiltering??false,c?.scientificPreparations?.[image.id]??null,c?.displayPolicy??null,c?.featurePolicy??null,c?.resumePolicy?.legacyNativePixelDomains?.[image.id]??null,c?.resumePolicy?.standaloneSherloqInput??null,...(c?.resumePolicy?.truforInput?[c.resumePolicy.truforInput]:[])]);};
     const planned=units.get(image.id),resuming=!!options.resume&&planned.started;
     return (!options.resume||resuming)&&options.reuse&&image.state==='done'&&!image.score?.incomplete&&image.restored&&JSON.stringify(image.restored.engine)===JSON.stringify(model.engine)&&signature(image.restored.configuration)===signature(model.configuration);
    }):[]);
    async function begin(image,index){
     const planned=units.get(image.id),resuming=!!options.resume&&planned.started;
     if(dinoRecipe)try{await checkDinoScope(image,dinoRecipe,signal);}
     catch(error){check(signal);reusable.delete(image);dinoScopeErrors.set(image,error);}
     const keep=run=>run.status==='done'&&!(dinoScopeErrors.has(image)&&isBatchDino(run));
     if(reusable.has(image)){planned.started=true;image.resumeState={schema:BATCH_RESUME_SCHEMA,planId:plan.runId,...batchPlannedIdentity(image,configuration)};image.restored={configuration:structuredClone(configuration),engine:{...engine}};image.reused=true;event({phase:'image-done',image,index:index+1,total:selected.length,reused:true});return false;}
     const completed=resuming?(image.runs??[]).filter(keep):[];
     if(resuming&&image.state==='done'&&!image.score?.incomplete&&completed.length===unique.length&&!image.finalDisplay?.error){image.reused=true;event({phase:'image-done',image,index:index+1,total:selected.length,reused:true});return false;}
     const priorRuns=resuming?(image.runs??[]).filter(run=>!keep(run)):(image.runs??[]);
     if(priorRuns.length||image.finalDisplay){const previous={at:new Date().toISOString(),engine:image.restored?.engine,configuration:structuredClone(image.restored?.configuration??null),...(image.importedContextId?{importedContextId:image.importedContextId}:{}),runs:compactEvidence(priorRuns),score:structuredClone(image.score??null),...(resuming?{completedMethodsRetained:completed.map(r=>({toolId:r.toolId,methodKey:r.methodKey}))}:{}),...(image.finalDisplay?{finalDisplay:structuredClone(image.finalDisplay)}:{}),...(image.resultDisplay?{resultDisplay:structuredClone(image.resultDisplay)}:{}),...(image.displayPreferences?{displayPreferences:structuredClone(image.displayPreferences)}:{})},prefix='historique/'+crypto.randomUUID()+'/';(image.history??=[]).push(await archiveBatchAttempt(previous,model.artifacts,prefix,{signal}));}
     const retainedFiles=new Set(completed.flatMap(run=>run.files??[]));for(const path of [...model.artifacts.keys()])if(path.startsWith('resultats/'+image.id+'/')&&!retainedFiles.has(path))await model.artifacts.delete(path);
     image.sourceSha256??=image.preparation?.sourceSha256??await batchBlobSha256(image.blob,{signal});
     planned.started=true;image.resumeState={schema:BATCH_RESUME_SCHEMA,planId:plan.runId,pixelHash:image.hash,width:image.width,height:image.height,sourceSha256:image.sourceSha256,scientificSignature:batchScientificSignature(image,configuration)};image.restored={configuration:structuredClone(configuration),engine:{...engine}};
     image.reused=false;image.runs=completed.map(run=>({...run,reused:true}));
     image.finalDisplay=null;image.resultDisplay=null;image.score=undefined;image.state='running';
     active.set(image,index);
     if(completed.length)await withEvidence(image,async(_,restore)=>{
      for(const run of image.runs)await restore(run);
     });
     return true;
    }
    async function finish(image,index,restore,live){
     inputs.get(image)();
     image.runs.sort((a,b)=>rank.get(a.toolId)-rank.get(b.toolId));
     for(const run of image.runs)if(run!==live&&['done','partial'].includes(run.status)&&run.resumeEvidence?.files?.scientific)await restore(run);
      const entries=image.runs.flatMap(r=>['done','partial'].includes(r.status)?r.entries??[]:[]),scope=scoped?image.preparation:undefined,algorithmsConfigured=[...new Set(unique.filter(r=>!isBatchSherloq(r)&&(r.kind==='clones'||r.kind==='automatic')).map(r=>r.params.algorithm??r.params.variant??(r.operation==='m2.forgeryscope'?'Forgeryscope Auto':r.operation)))],activeMethods=[...new Set(entries.map(e=>e.methodKey??e.source))];let maximum;
      if(scope)context.validateScope(scope,{width:image.width,height:image.height,sourceSha256:image.sourceSha256});
      const multi=scoped&&(algorithmsConfigured.length>=BATCH_DISPLAY_POLICY.minimumMethods||activeMethods.length>=BATCH_DISPLAY_POLICY.minimumMethods);
      if(wholeOnly){maximum=0;image.finalDisplay=null;}
      else if(multi){
       try{const client=await getTool();await ensureToolSource(client,image,signal);context.validateScope(scope,{width:image.width,height:image.height,sourceSha256:client.source.sha256});event({phase:'corroboration',image});
       const methods=[...new Set([...activeMethods,...algorithmsConfigured])];
       const rendered=await corroborationRenderer({image,entries,context,client,artifacts:model.artifacts,path:'resultats/'+image.id+'/corroboration',signal,methods});maximum=rendered.maximum;image.finalDisplay={...rendered,kind:'corroboration',policy:{...BATCH_DISPLAY_POLICY},algorithmsConfigured,pendingRendering:false};}
       catch(error){check(signal);maximum=await context.maximum(entries,image.width,image.height,signal,scope);image.finalDisplay={kind:'corroboration',policy:{...BATCH_DISPLAY_POLICY},algorithmsConfigured,scopeFingerprint:scope.fingerprint,files:[],pendingRendering:false,status:'error',error:serializeEngineError(error,'BATCH_CORROBORATION_EXPORT')};}
      }else{
       maximum=await context.maximum(entries,image.width,image.height,signal,scope);
       if(scoped)image.finalDisplay={kind:'biomes',policy:{...BATCH_DISPLAY_POLICY},algorithmsConfigured,scopeFingerprint:scope.fingerprint,files:image.runs.find(r=>r.kind==='clones'&&r.files?.some(p=>p.endsWith('.png')))?.files?.filter(p=>p.endsWith('.png'))??[],pendingRendering:false};
      }
      image.score=imageScore(image.runs);image.score.clones=maximum;image.score.total=maximum+image.score.additional;
      if(image.finalDisplay?.error)image.score.incomplete=true;
      image.state='done';image.restored={configuration:structuredClone(model.configuration),engine:{...model.engine}};
     active.delete(image);
     if(image.finalDisplay?.error)diagnostics.issue('display',image.finalDisplay.error,index);
     event({phase:'image-done',image,index:index+1,total:selected.length});
    }
    for(const [toolIndex,recipe] of unique.entries()){
     check(signal);
     const pass=diagnostics.passes[toolIndex];
     // A valid success anywhere in this same resumed plan overrides the cutoff.
     let usable=reusable.size>0||options.resume&&selected.some(image=>units.get(image.id).started&&image.runs?.some(run=>run.toolId===recipe.id&&run.status==='done'));
     for(const [index,image] of selected.entries()){
      check(signal);inputs.get(image)();
      const last=toolIndex===unique.length-1;
      if(toolIndex===0||active.has(image))event({phase:'image-start',image,index,total:selected.length,recipe,toolIndex,toolTotal:unique.length});
      if(toolIndex===0)await begin(image,index);
      if(!active.has(image)){pass.reused++;usable=true;tick();continue;}
      await withEvidence(image,async(owned,restore)=>{
       check(signal);
       let run=image.runs.find(r=>r.toolId===recipe.id&&r.status==='done'),live;
       if(run){
        pass.reused++;usable=true;event({phase:'tool-reused',image,recipe,run});
       }else if(!usable&&pass.failed>=batchFailureLimit){
        run={toolId:recipe.id,title:recipe.fr,operation:recipe.operation,kind:recipe.kind,methodKey:recipeKey(recipe),
         params:structuredClone(recipe.params),signal:structuredClone(recipe.signal),backend:recipe.backend??defaultBackend(recipe.operation,recipe.params),
         ...(recipe.view!==undefined?{view:structuredClone(recipe.view)}:{}),status:'skipped',files:[],
         error:{code:'BATCH_TOOL_SKIPPED',message:'Outil arrêté après 12 échecs sans aucun résultat.'}};
        image.runs.push(run);pass.skipped++;event({phase:'tool-skipped',image,recipe,run});
       }else{
        const result=await execute(image,recipe,model.artifacts,options,signal,dinoScopeErrors.get(image));owned.push(result);
        live=run=result.run;
        diagnostics.record(pass,run,index,image);
        if(run.status==='done'||(run.status==='partial'&&!run.noResult))usable=true;
        await nextFrame();
       }
       if(last&&!deferred)await finish(image,index,restore,live);
      });
      tick();
     }
     const next=unique[toolIndex+1];
     if(recipe.kind!=='automatic'||next?.kind!=='automatic')await retireOwners(true);
     preparedInput=null;
    }
    if(deferred){
     for(const [index,image] of selected.entries()){
      check(signal);
      if(active.has(image)){
       event({phase:'finalizing',index,total:selected.length,image});
       await withEvidence(image,(_,restore)=>finish(image,index,restore));
      }
      tick();
     }
    }
    if(options.compare){
     await comparisons(model,options,signal);
     for(const pair of model.comparisons)if(pair.status==='error')diagnostics.issue('comparison',pair.error);
    }
   }catch(error){failed=true;failure=error;if(signal.aborted)model.cancelled=true;
    else{diagnostics.issue('run',error);throw error;}}
   finally{try{
    for(const image of active.keys()){image.state='incomplete';image.score={...imageScore(image.runs),incomplete:true};}
    model.finishedAt=new Date().toISOString();
    try{await retireOwners();}catch(cleanup){diagnostics.issue('cleanup',cleanup);if(failed)retainCleanupPrimary(failure,cleanup);else throw cleanup;}finally{preparedInput=null;controller=null;}
   }finally{runCompletion=null;finishRun();model.batchErrorReport=diagnostics.report(signal.aborted);}}
   if(signal.aborted)model.cancelled=true;model.results=studyScores(model.studies,currentBatchImages(model),options);event({phase:'finished',model});return model;
  },
  async clear(){this.cancel();await Promise.all([runCompletion,pairCompletion]);await retireOwners();}
 };
}
