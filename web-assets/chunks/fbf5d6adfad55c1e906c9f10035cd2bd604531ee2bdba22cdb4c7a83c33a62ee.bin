import "../../runtime-context.js?v=0.33.3";
import{createCatnetAnalyzer}from'./catnet-analyzer.js';import{createCatnetStrictAnalyzer}from'./catnet-strict-analyzer.js';import{catnetStrictResultContext}from'./catnet-strict-fields.js';import{EngineError,checkAbort,requireValue}from'./errors.js';
import {NeuralGraphPool} from './neural-graph-pool.js';
import {resolveComputeProfile} from './profiles.js';
/** The host still decodes one unchanged Original Blob. Only a named signed
 * scope invokes the strict DCT owner; legacy Original behavior stays native. */
export function createCatnetSourceRegionRouter(configuration,{nativeFactory=createCatnetAnalyzer,strictFactory=createCatnetStrictAnalyzer}={}){
 let native,strict,previous,routerPool,busy=false,disposed=false;
 const shared=nativeFactory===createCatnetAnalyzer&&strictFactory===createCatnetStrictAnalyzer&&
  configuration?.budget&&configuration.segments&&!configuration.pool&&!configuration.manifest;
 if(shared)configuration={...configuration,segments:structuredClone(configuration.segments),runtimes:structuredClone(configuration.runtimes)};
 function open(factory){
  if(!shared)return factory(configuration);
  const {budget,computeProfile='aggressive',resourceHints,segments,runtimes}=configuration;
  routerPool??=new NeuralGraphPool(budget,resolveComputeProfile(computeProfile,resourceHints),{assets:segments.assets,runtimes,resourceOwner:'catnet'});
  return factory(configuration,routerPool);
 }
 function dispatch(next,image,params,options){
  // Keep the synchronous contract of injected legacy analyzers and the
  // signed-scope checks. Production analyses are serialized across routes.
  const start=()=>{previous=next;return next.analyze(image,params,options);};
  busy=true;
  try{
   if(previous&&previous!==next){
    checkAbort(options.signal);
    return (async()=>{try{
     await previous.releaseResultCache?.();
     checkAbort(options.signal);
     if(disposed)throw new EngineError('DISPOSED','CAT-Net router closed.');
     return await start();
    }finally{busy=false;}})();
   }
   const result=start();
   if(result?.then)return Promise.resolve(result).finally(()=>{busy=false;});
   busy=false;return result;
  }catch(error){busy=false;throw error;}
 }
 return{
  get sampleWindow(){return native?.sampleWindow?.bind(native);},
  analyze(image,params={},options={}){
  if(disposed)throw new EngineError('DISPOSED','CAT-Net router closed.');
  if(busy)throw new EngineError('BUSY','CAT-Net analysis is active.');
  const scoped=Object.hasOwn(params??{},'catnetSourceScope');if(!scoped){native??=open(nativeFactory);return dispatch(native,image,params,options);}const{catnetSourceScope,...scientific}=params;requireValue(((catnetSourceScope?.purpose==='analysis-native-jpeg-contexts'&&catnetSourceScope.analysisContext==='native-catnet-stored-DCT-contexts-only'&&(image.provenance?.format??'jpeg')==='jpeg')||(catnetSourceScope?.purpose==='analysis-native-companion-contexts'&&catnetSourceScope.analysisContext==='native-catnet-global-q100-444-contexts-only'&&(image.provenance?.format??'jpeg')!=='jpeg'))&&catnetSourceScope.preparationContext===undefined&&catnetSourceScope.expectedSourceSha256===image.sha256,'CAT-Net signed context differs from its Original Blob or native consumer.');strict??=open(strictFactory);return dispatch(strict,image,scientific,{...options,sourceRegionDomain:catnetSourceScope.sourceRegionDomain});},renderWindow(image,result,...args){const api=catnetStrictResultContext(result)?strict:native;requireValue(api,'CAT-Net result owner is unavailable.');return api.renderWindow(image,result,...args);},render(image,result,...args){const api=catnetStrictResultContext(result)?strict:native;requireValue(api,'CAT-Net result owner is unavailable.');return api.render(image,result,...args);},async retireResultsForReuse(){
  for(const api of [strict,native])if(api)await api.retireResultsForReuse();
 },async clearCache(){let failure;for(const api of[strict,native])try{await api?.clearCache();}catch(error){failure??=error;}if(failure)throw failure;routerPool?.clear();},async dispose(){if(disposed)return;disposed=true;let failure;for(const api of[strict,native])try{await api?.dispose();}catch(error){failure??=error;}routerPool?.dispose();if(failure)throw failure;}};}
