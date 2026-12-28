import "../../runtime-context.js?v=0.33.3";
import {createTruforMiniAnalyzer} from './trufor-mini-analyzer.js';
import {createTruforMiniStrictAnalyzer} from './trufor-mini-strict-analyzer.js';
import {truforStrictResultContext} from './trufor-strict-result.js';
import {EngineError,checkAbort} from './errors.js';

/** One Mini model owns native and independently admitted-context execution. */
export function createTruforMiniSourceRegionRouter(configuration={}){
 const {nativeFactory=createTruforMiniAnalyzer,...options}=configuration,native=nativeFactory(options),strict=createTruforMiniStrictAnalyzer({...options,analyzer:native});let busy=false,previous,disposed=false;
 return {
  async analyze(image,params,options){if(busy)throw new EngineError('BUSY','TruFor Mini analysis is active.');busy=true;try{
   const next=image.strictTruforMiniContexts?strict:native;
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
  retireResultsForReuse(){return strict.clearCache({reuse:true});},
  clearCache(){return strict.clearCache();},dispose(){disposed=true;return strict.dispose();},memory(){return native.memory();}
 };
}
