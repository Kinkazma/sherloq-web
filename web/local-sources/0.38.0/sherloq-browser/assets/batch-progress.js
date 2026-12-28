import {createProgressDisplay} from './analysis-progress.js?v=0.38.0';
import {timingOperation} from './progress-costs.js?v=0.38.0';
import {expectedTime,sherloqKey} from './progress-learning.js?v=0.38.0';
import {locateWork,fractionOf,isRecovery} from './progress-patterns.js?v=0.38.0';

// The batch runner scans images in tool-major order. Prefix sums keep this
// estimate linear in tools + images, rather than allocating a tool x image grid.
function prefixes(values){
 let total=0;
 return [0,...values.map(value=>total+=value)];
}
function weight(image){
 const width=image.width??image.sourceWidth, height=image.height??image.sourceHeight;
 return width>0&&height>0?Math.max(.15,(width*height/1e6)**.82):1;
}
function equalizer(recipe){
 const p=recipe?.params;
 if(recipe?.operation==='inspection.sherloq7c')return p;
 if(recipe?.operation==='noise.separation'&&p?.denoised)return;
 if(p?.equalization?.method==='sherloq7c')return p.equalization.sherloq7c;
}
function batchVariant(recipe){
 const key=sherloqKey(equalizer(recipe));
 return timingOperation(recipe.operation,recipe.id)+(key?'|7c/'+key:'');
}
export function batchWeights(recipes,images){
 const rows=prefixes(images.map(weight)),costs=recipes.map(recipe=>{
  const [prepare,run,render]=expectedTime({operation:timingOperation(recipe.operation,recipe.id),sherloq:equalizer(recipe),backend:recipe.backend,cold:false,width:1000,height:1000}).times;
  return prepare+run+render;
 });
 const passes=prefixes(costs);
 const count=images.length,slots=count*recipes.length;
 if(!slots)return {duration:100,at:()=>0};
 return {duration:rows.at(-1)*passes.at(-1),
  at(index){
   if(index>=slots)return 1;
   const pass=Math.floor(index/count);
   return (passes[pass]+costs[pass]*rows[index%count]/rows.at(-1))/passes.at(-1);
  }};
}

// Subdivisions are timing priors within one image or PDF page. Page rasters
// take the text-only path. Neither a hash nor a model's own 1/1 is the end
// of the item. Leave time for annotation geometry and scope serialization.
function prepareItem(flow,from,step,event,page){
 const {detail}=event;
 const part=(key,a,b,f)=>flow.range(from+step*a,from+step*b,f,key);
 if(event.phase==='source-hash'||event.humanScopePreserved){
  // Whole-image and restored manual scopes have no detector stages.
  return part('scope',0,.95,fractionOf(detail));
 }
 const start=page ? .18 : .04,digest=page ? .24 : .08;
 const decoded=page ? .38 : .20,text=page ? .40 : .56;
 if(!detail)return part('setup',0,start,null);
 const f=fractionOf(detail);
 switch(detail.phase){
  case 'original-sha256':return part('digest',start,digest,f);
  case 'decode-camera-raw':return part('raw',digest,(digest+decoded)/2,null);
  case 'store-camera-raw16':return part('raw-store',(digest+decoded)/2,decoded,f);
  // Paged JPEG reports coefficients and output rows on one shared scale.
  case 'decode-coefficients':case 'decode':case 'decode-native16':case 'decode-av1':
   return part('decode',digest,decoded,f);
  case 'orientation-cache':return part('orient',decoded,decoded+.02,f);
  case 'classifying-panels':
   if(!page)return part('panels',decoded+.02,text,f===0?null:f);
   break;
  case 'scientific-text':{
   const {current,total}=detail;
   // The detector announces each tile before starting it. Even on a very
   // slow first tile, prediction must not run ahead of the next one.
   if(Number.isSafeInteger(current)&&current>=0&&Number.isSafeInteger(total)&&current<total){
    const tile=(.95-text)/total;
    return part('text',text+tile*current,text+tile*(current+1),null);
   }
   if(current===total&&Number.isSafeInteger(total)&&total>0)return part('text',text,.95,1);
   if(f!==null)return part('text',text,.95,f);
   break;
  }
  // Nested loading or inference counters cannot close the parent stage.
 }
}

export function createBatchProgress(bar,recipeKey=r=>JSON.stringify([r.operation??r.id,r.params,r.backend,r.view])){
 const display=createProgressDisplay({bar});
 let flow,plan,position=0,total=1,work,scope,offset=0,inputCount=1,importing=false,documentShare=0;
 function begin(operation,units,options={}){
  flow=display.begin({operation,units,...options});
  flow.compute();
  flow.range(0,.04,0,'opening');
  return flow;
 }
 return {
  importing(count,prepareOnly=false){
   documentShare=0;offset=prepareOnly?0:.24;inputCount=Math.max(1,count);importing=!prepareOnly;
   const meter=begin('batch.import',count);
   meter.range(0,(offset||.08)/inputCount,0,'import');
   return meter;
  },
  input(e){
   if(!flow||!importing)return;
   // The number of images inside a PDF or a ZIP is not a file count.
   // Narrow the active interval to a member and then to a page if known.
   const i=Math.min(inputCount-1,Math.max(0,e.fileIndex??0));
   const span=offset/inputCount;
   let from=i*span,step=span;
   if(e.members>0){step/=e.members;from+=step*(e.member??0);}
   if(e.pages>0){step/=e.pages;from+=step*Math.max(0,(e.page??1)-1);}
   const part=e.phase==='file-end'?1:e.phase==='image'?(e.pages ? .3 : .85):0;
   flow.range(from,from+step,part,'input');
  },
  prepare(e){
   importing=false;
   if(!e.total||!flow)return;
   if(e.phase==='preparation-page'&&e.pages>0){
    documentShare=(1-offset)*.29;
    const step=documentShare/e.total/e.pages;
    const from=offset+documentShare*(e.index??0)/e.total+step*(e.page-1);
    prepareItem(flow,from,step,e,true);
    return;
   }
   const step=(1-offset-documentShare)/e.total;
   const from=offset+documentShare+step*(e.index??0);
   prepareItem(flow,from,step,e,false);
  },
  running(recipes,images){
   const unique=[...new Map(recipes.map(r=>[recipeKey(r),r])).values()];
   plan=batchWeights(unique,images);
   position=0;total=Math.max(1,unique.length*images.length);work=null;
   return begin('batch.run',total,{duration:plan.duration,variant:unique.map(batchVariant).join(',')});
  },
  event(event){
   if(!flow||!plan)return;
   const boundary=i=>.035+.86*plan.at(i);
   const {phase}=event;
   if(isRecovery(event)||phase==='kernel'&&isRecovery(event.detail))flow.exclude(true);
   if(phase==='comparison'){
    const f=fractionOf(event)??0;
    flow.range(.945,1,f,'compare');
   }else if(phase==='finalizing'){
    flow.range(.895,.945,(event.index??0)/Math.max(1,event.total),'finalize');
   }else if(phase==='pass-progress'){
    position=Math.min(total,event.completed);
    flow.range(boundary(position),boundary(position+1),0,'queue');
    work=null;
   }else if(phase==='tool'||phase==='image-start'){
    work=timingOperation(event.recipe?.operation,event.recipe?.id);
    scope={area:event.image?.width*event.image?.height/1e6};
    const sherloq=equalizer(event.recipe);
    if(sherloq)scope.postStart=expectedTime({operation:work,sherloq,cold:false,backend:event.recipe.backend,
     width:event.image?.width,height:event.image?.height}).postStart;
    flow.range(boundary(position),boundary(position+1),0,'unit');
   }else if(phase==='kernel'&&work){
    const part=locateWork(work,event.detail,scope);
    if(!part)return;
    const start=boundary(position),span=boundary(position+1)-start;
    const unit=part.unit&&part.unit!=='unknown'?work+'|'+part.unit:part.unit;
    flow.range(start+span*.95*part.a,start+span*.95*part.b,part.f,'unit-'+part.key,
     {unit,signal:event.detail,loading:part.loading,limit:part.limit,duration:part.duration,increment:part.increment,weighted:part.weighted});
   }
  },
  exporting(format,count){return begin('batch.export',count,{variant:format});},
  stop(){importing=false;flow?.stop();flow=plan=work=scope=null;}
 };
}
