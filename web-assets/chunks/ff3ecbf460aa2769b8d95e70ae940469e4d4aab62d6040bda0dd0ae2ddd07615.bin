import "../../runtime-context.js?v=0.33.3";
import{createTruforAnalyzer}from'./trufor-analyzer.js';
import{createTruforStrictAnalyzer}from'./trufor-strict-analyzer.js';
import{truforStrictResultContext}from'./trufor-strict-result.js';
import{EngineError,checkAbort}from'./errors.js';
/** Installing the router never opens the M2 admission. Exactly one unchanged
 * native analyzer owns both paths, serialized by this owner. */
export function createTruforSourceRegionRouter(configuration={}){
 const{nativeFactory=createTruforAnalyzer,...options}=configuration,native=nativeFactory(options),strict=createTruforStrictAnalyzer({...options,analyzer:native});let busy=false,previous,disposed=false;
 return{
  async analyze(image,params,options){if(busy)throw new EngineError('BUSY','TruFor analysis is active.');busy=true;try{
   const next=image.strictTruforContexts?strict:native;
   if(previous&&previous!==next){
    checkAbort(options?.signal);
    await previous.releaseResultCache?.();
    checkAbort(options?.signal);
    if(disposed)throw new EngineError('DISPOSED','Source region router closed.');
   }
   previous=next;
   return await next.analyze(image,params,options);
  }finally{busy=false;}},
  render(result,view,options){return result.data?.metadata?.fragmented?strict.render(truforStrictResultContext(result).image,result,view,options):native.render(result,view,options);},
  ownsDisplayWindow:native.ownsDisplayWindow,
  renderWindow(image,result,view,rect,options){return(result.data?.metadata?.fragmented?strict:native).renderWindow(image,result,view,rect,options);},
  exportNpz(result){return native.exportNpz(result);},
  retireResultsForReuse(){return strict.clearCache({reuse:true});},
  clearCache(){return strict.clearCache();},dispose(){disposed=true;return strict.dispose();},memory(){return native.memory();}
 };
}
