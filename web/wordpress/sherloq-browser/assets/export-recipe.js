// A small allow-list of sections, populated from the result that owns the pixels.
// Never serialize the entire report, source EXIF, journal, OCR text, pixels or model data.
import {DENSE_PROFILES} from './unified-engine/src/dense-profiles.js';
import {equalizationMethods} from './unified-engine/src/equalization-settings.js';

const applied=new WeakMap(),rendered=new WeakMap();
const privateKey=/^(?:__proto__|constructor|prototype|id|uuid|imageId|referenceImageId|maskImageId|databaseId|sourceId|source[A-Z_].*Id|identity|fingerprint|revision|hash|.*sha(?:1|256|512)|.*digest|.*(?:paths?|url|uri|files?|filenames?|tokens?|secret|password)|name|labels?|title|comments?|description|message|errors?|text|words|ocrText|debug|diagnostic\w*|observedMaxim(?:um|a)|signedRanges|frames?Key|preserveViewport|.*contextId|stack|logs?|history|valuesByImage|original|exif|session|sessionId|time|timestamp|createdAt|data|bytes|buffer|pixels|rgba?|bitmap|maskData|blob|weights|trustAnchors|cacheKey|keyMaterial|referenceImage|scientificScope|thumbnail|results?|metrics|browser|capabilities)$/i;
const isRecord=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const keepString=s=>DENSE_PROFILES.includes(s)||/^\d:\d:\d$/.test(s)||!/[\\/@<>\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(s)&&
 !/(?:^[a-z0-9._%+-]+:|\.(?:jpe?g|png|tiff?|heic|avif|webp|pdf|raw|dng|txt|json|zip)$|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|[0-9a-f]{40,})/i.test(s);
function clean(value,seen=new Set()){
 if(value===null||typeof value==='boolean'||Number.isFinite(value))return value;
 if(typeof value==='string')return value.length<=256&&keepString(value)?value:undefined;
 if(!value||typeof value!=='object'||seen.has(value)||ArrayBuffer.isView(value))return;
 seen.add(value);
 try{
  if(Array.isArray(value))return value.map(item=>clean(item,seen)).filter(item=>item!==undefined);
  if(![null,Object.prototype].includes(Object.getPrototypeOf(value)))return;
  const result={};
  for(const key of Object.keys(value).sort()){
   // Profile ends in "file". Only the method selector is admissible, never a
   // source profile, a file reference or the comparison's measured metrics.
   const selector=key==='profile'&&typeof value[key]==='string'&&
    (DENSE_PROFILES.includes(value[key])||/^[a-z][a-z0-9_.+-]{0,62}$/i.test(value[key]))||
    key==='metrics'&&typeof value[key]==='boolean';
   if((!selector&&privateKey.test(key))||!/^[a-z0-9][\w.-]*$/i.test(key)||!keepString(key))continue;
   const field=clean(value[key],seen);
   if(field!==undefined)result[key]=field;
  }
  return result;
 }finally{seen.delete(value);}
}
function pick(source,keys){
 return Object.fromEntries(keys.split(' ').filter(k=>source?.[k]!==undefined).map(k=>[k,source[k]]));
}
function domain(value){
 if(!value)return;
 const s=value.snapshot??value;
 if(!s.enabled&&!s.zones?.length&&!value.ceiling&&!value.origin?.some(n=>n!==0))return;
 const zones=s.zones?.map(z=>pick(z,'kind type mode operation active enabled bounds rect x y x0 y0 x1 y1 width height polygon points shape excluded'));
 return {...pick(s,'enabled positiveMode width height'),zones,...pick(value,'rect origin width height ceiling')};
}
function activeEqualization(state){
 if(!state||!Array.isArray(state.values))return state;
 const i=equalizationMethods.findIndex(m=>m.id===state.method);
 if(i===-1)return {method:state.method};
 return {method:state.method,value:state.values[i],...(state.method==='sherloq7c'?{sherloq7c:state.sherloq7c}:{})};
}
function normalize(params){
 if(!isRecord(params))return {};
 return {...params,...(params.equalization?{equalization:activeEqualization(params.equalization)}:{})};
}
// Settings describe the requested operation. The solver that actually ran
// is attested separately. Never infer it from the CPU/GPU preference.
const sherloqMode=value=>['precision','fast','mini'].includes(value)?value:undefined;
const fallbackCodes=['cpu-requested','no-edges','compact-native-graph','GPU_UNAVAILABLE',
 'GPU_LIMIT','GPU_LOST','GPU_OUT_OF_MEMORY','MEMORY_LIMIT','MEMORY_ALLOCATION'];
function sherloqExecution(report,operation,params){
 const standalone=operation==='inspection.sherloq7c';
 if(!standalone&&params.equalization?.method!=='sherloq7c')return;
 const settings=standalone?params:params.equalization.sherloq7c;
 const origin=report.provenance,post=report.metrics?.equalization??origin?.presentationEqualization;
 const metrics=standalone?report.metrics:post?.sherloq7c??post;
 const trace=metrics?.execution7C??(standalone?origin?.execution7C:undefined);
 const effectiveMode=sherloqMode(metrics?.effectiveComputationMode??trace?.effectiveMode);
 if(!effectiveMode)return; // A legacy recipe can have settings but no evidence.
 const requestedMode=sherloqMode(settings?.computationMode??trace?.requestedMode??metrics?.computationMode);
 const maxSide=settings?.maxSide??metrics?.maxSide??trace?.maxSide;
 const reason=metrics?.fallbackReason??trace?.fallback;
 const backend=metrics?.actualBackend??(standalone?origin?.backend:post?.backend);
 const precision=metrics?.workingPrecision??trace?.workingPrecision;
 const approximate=metrics?.approximate??trace?.approximate;
 const strict=metrics?.strictPrecisionMet??trace?.strictPrecisionMet;
 return {requestedMode,effectiveMode,
  maxSide:[256,512,1024,2048,'native'].includes(maxSide)?maxSide:undefined,
  workingPrecision:['float32','float64'].includes(precision)?precision:undefined,
  approximate:typeof approximate==='boolean'?approximate:undefined,
  strictPrecisionMet:typeof strict==='boolean'?strict:undefined,
  backend:['cpu','hybrid','webgpu'].includes(backend)?backend:undefined,
  // GPU errors may carry arbitrary device messages. Only export known codes.
  fallbackReason:fallbackCodes.includes(reason)?reason:reason?'other':undefined};
}
function renderedView(view){
 if(!isRecord(view))return view;
 const {id,elaNativeContextId,elaNativeContexts,...rest}=view;
 if(Array.isArray(elaNativeContexts)&&elaNativeContexts.length){
  // Keep the effective region and block size, not the content-derived
  // context identifier or diagnostic results of other selectable regions.
  const selected=elaNativeContexts.find(c=>elaNativeContextId&&c?.id===elaNativeContextId)??(elaNativeContexts.length===1?elaNativeContexts[0]:null);
  if(selected)rest.elaContext=pick(selected,'index bounds originalBounds nativeDimensions jpegPhase effectiveBlock requestedBlock');
 }
 if(typeof id==='string'&&/^[a-z][a-z0-9._-]{0,62}$/i.test(id))rest.layer=id;
 const safe=clean(rest);
 return safe&&Object.keys(safe).length?safe:undefined;
}
// A view can be changed without a new inference. Associate that change with
// the actual output surface. Never look up mutable controls during encoding.
export function rememberDisplay(surface,display,view,layer){
 if(!surface||!display)return;
 const presentation=display.comprintPresentation??display.dtdPresentation??display.ritaPresentation??
   display.biomePresentation??display.ocrPresentation??display.cloneView;
 const applied=renderedView(view);
 const data={
  ...(isRecord(applied)?applied:{}),...(typeof applied==='string'?{mode:applied}:{}),
  ...pick(presentation,'mode opacity cutoff threshold palette'),
  ...(typeof display.view==='string'?{layer:display.view}:{}),
  ...(Number.isInteger(display.view)?{index:display.view}:{}),
  ...(typeof display.cloneView==='string'?{layer:display.cloneView}:{}),
  ...(display.ocrPresentation?.view?{layer:display.ocrPresentation.view}:{}),
 };
 if(!data.layer&&!data.mode&&data.index===undefined&&layer?.options?.length>1&&/^\d+$/.test(layer.value))
  data.index=Number(layer.value);
 const safe=clean(data);
 if(Object.keys(safe).length)rendered.set(surface,safe);
}
export function attachView(processing,surface){
 const view=rendered.get(surface);
 if(view){
  const previous=isRecord(processing.view)?processing.view:{};
  processing.view={...previous,...view};
  if(view.layer!==undefined&&view.index===undefined)delete processing.view.index;
  if(processing.operation==='various.ocr'){
   if(view.layer)processing.params.view=view.layer;
   if(Number.isFinite(view.threshold))processing.params.threshold=view.threshold;
  }
 }
 return processing;
}
const windowMode=v=>v==='independent'||v==='global'?v:undefined;
export function rememberProcessing(report,task){
 if(!report||!task)return report;
 // Detached at commit time, so later controls and provisional frames cannot relabel a result.
 const extra=pick(task,'view regions synthesis synthesisParams synthesisPresentation workingDepth');
 if(windowMode(task.cloneWindowMode))extra.requestedCloneWindowMode=task.cloneWindowMode;
 if(!report.provenance?.params&&!report.params&&!report.parameters)extra.params=normalize(task.params);
 if(extra.synthesisParams)extra.synthesisParams=normalize(extra.synthesisParams);
 if(!extra.regions?.length)delete extra.regions;
 if(extra.view)extra.view=renderedView(extra.view);
 applied.set(report,clean(extra));
 return report;
}
const operationId=value=>typeof value==='string'&&/^[a-z][a-z0-9._-]{0,95}$/i.test(value)&&keepString(value);
export function processingOf(report={},fallback='analysis'){
 report??={};
 const origin=report.provenance??{},ui=report.ui??{},stored=applied.get(report)??{};
 const operation=[origin.operation,report.operation,report.context?.operation,fallback].find(operationId)??'analysis';
 const params=normalize(origin.params??report.effectiveParams??report.parameters??report.params??stored.params??report.context?.parameters);
 const scope=domain(origin.sourceRegionDomain??report.sourceRegionDomain);
 const stages=Array.isArray(report.runs)?report.runs.map(run=>processingOf(run,run.toolId)):undefined;
 const view=renderedView(report.effectiveView??report.view??origin.view??stored.view??report.context?.view);
 const layers={
  ...stored,operation,params,view,stages,
  sherloq:sherloqExecution(report,operation,params),
  cloneWindowMode:windowMode(origin.cloneWindowMode??report.cloneWindowMode),
  requestedCloneWindowMode:windowMode(origin.requestedCloneWindowMode??report.requestedCloneWindowMode??stored.requestedCloneWindowMode),
  precision:origin.precision??report.precision,scope,
  mode:ui.elaMode??report.mode,postProcessing:ui.postProcessing??report.postProcessing,
  elaParameters:ui.elaParameters&&normalize(ui.elaParameters),
  presentation:ui.presentation??origin.presentation,
  filters:report.filters,selection:report.selection??report.pairSelection??ui.requestedRegions,
  ...((ui.elaAutomatic||report.automatic===true)?{automatic:true}:{}),
  ...(origin.synthesis||report.synthesis?{synthesis:true}:{}),
  ...pick(origin,'variant profile modelVersion modelId method algorithm'),
 };
 const result=clean(layers);
 // Mini does not consume the hidden 7C tolerance. Leave the source report,
 // requested working depth and the parent tool's own precision untouched.
 if(operation==='inspection.sherloq7c'&&result.params?.computationMode==='mini')delete result.params.precision;
 for(const section of [result.params,result.synthesisParams,result.elaParameters]){
  const settings=section?.equalization?.sherloq7c;
  if(settings?.computationMode==='mini')delete settings.precision;
 }
 return result;
}
export function outputOptions(options,descriptor){
 const {format,lossless}=options;
 const compression=['tiff','png'].includes(format);
 return clean({format,lossless:compression||lossless===true,
  ...(compression?{compression:options.compression}:{quality:options.quality,chroma:options.chroma}),
  resize:options.resize,bitDepth:descriptor?.bitDepth??options.bitDepth,
  width:descriptor?.width??options.resize?.width,height:descriptor?.height??options.resize?.height});
}
export function recipeFor(report,processing,output,summary){
 const provenance=report?.provenance??{};
 return {schema:'sherloq.processing/1',...processing,summary,output,
  ...clean({engine:provenance.engine,backend:provenance.backend??report?.backend,
   codec:provenance.codec&&pick(provenance.codec,'options')}),
  // Codec identifiers can contain slashes. Preserve version components,
  // never a filesystem location supplied by an input file.
  ...(/^lib(?:jpeg|webp|avif|heif|tiff|jxl)[a-z0-9_.+-]*(?:\/[a-z0-9][a-z0-9_.+-]*){0,3}$/i.test(provenance.codec?.id)?
   {codec:{...clean(pick(provenance.codec,'options')),id:provenance.codec.id}}:{})};
}
// Take histogram coordinates from the last drawn chart. The pointer can
// already be over a different region when an export is requested.
export function histogramReport(presentation,ui){
 const panel=presentation.canvas?.closest?.('.local-channel-histogram'),fields=panel?.dataset??{};
 const state=ui?.extras?.localHistogram;
 const params=pick(fields,'scope space');
 for(const k of ['channel','depth'])if(fields[k]!==undefined&&Number.isFinite(+fields[k]))params[k]=+fields[k];
 if(fields.rect)try{params.rect=pick(JSON.parse(fields.rect),'x y width height');}catch{}
 const curve=panel?.querySelector('#local-histogram-curves')?.value??state?.curves;
 if(curve)params.curve=curve;
 if(state)Object.assign(params,pick(state,'cumulative logarithmic normalized rawMode'));
 const selected=ui?.params?.();
 if(selected)Object.assign(params,pick(selected,'start end'));
 return {operation:'inspection.histogram',params};
}
