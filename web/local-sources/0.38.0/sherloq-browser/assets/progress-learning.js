// Coarse timing priors in milliseconds. These are not measurements of the
// user's hardware. They are replaced by observations of comparable work.
import {additionalCosts} from './progress-costs.js?v=0.38.0';
const baseTimes={
 'file.load':[375,75,35],'file.report':[15,85,12],'view.change':[15,140,38],
 'colors.pca':[22,198], 'ela.classic':[450,74], 'noise.planes':[12,11], 'detail.echo':[17,91],
 'colors.space':[20,466], 'noise.minmax':[16,51], 'detail.frequency':[20,420], 'colors.stats':[13,10],
 'noise.blocking':[19,431], 'pixels.defects':[18,198], 'noise.separation':[17,61], 'detail.wavelets':[20,266],
 'various.illuminant':[16,39], 'tampering.contrast':[22,725], 'detail.gradient':[28,115],
 'inspection.histogram':[95,45], ...additionalCosts,
 'ela.auto':[165,88], 'file.export':[20,170],'tabs.export':[20,720],'batch.import':[40,550],'batch.run':[40,4200],'batch.export':[35,1900]
};
function encodingCost(variant,base){
 switch(variant){
  case 'energy-json':return 2200;
  case 'energy-npz':return 1300;
  case 'avif':case 'heic':return 660;
  case 'webp':return 330;
  default:return base;
 }
}
const history=new Map();
const between=(n,a,b)=>Math.max(a,Math.min(b,n));
const blend=(old,value,ratio)=>old==null?value:old+ratio*(value-old);
const mixDuration=(old,value,alpha)=>blend(old,between(value,old*.25,old*4),alpha);

// No source identities, scientific values or data from the image are kept.
// One page, a bounded number of aggregates, and no local storage writes.
export function sherloqKey(settings){
 if(!settings)return '';
 return [settings.computationMode,settings.maxSide,settings.backend,Number(settings.micro)>0?1:0].join('/');
}
export function expectedTime({operation,variant='',cold=true,width,height,backend='',units=1,duration,sherloq}){
 const area=width*height,mp=Number.isFinite(area)&&area>0?area/1e6:1;
 const scale=Math.max(.16,mp)**.89;
 const [setup,engine,delivery]=(Object.hasOwn(baseTimes,operation)?baseTimes[operation]:null)??(/^(m2\.|ai\.|analysis\.|composite|tampering.copyMove)/.test(operation)?[350,1350]:[120,180]);
 const multiple=Number.isFinite(units)&&units>0?units:1;
 // A fixed-size model graph and its import do not shrink like the pixel
 // surface. A first pass always has to pay their cost, even for a small crop.
 const fixed=/^(?:m2\.(?:catnet|rita|trufor-|dinolizer)|ai\.|analysis\.|jpeg\.comprint|composite|various\.(?:median|ocr))/.test(operation);
 const factor=fixed?.8+.2*scale:Math.max(.32,scale);
 const warmStart=cold?setup:Math.min(18,setup/6);
 const effort=operation==='file.export'?encodingCost(variant,engine):engine;
 let compute=duration>0&&Number.isFinite(duration)?duration:Math.max(14,effort*factor)*multiple;
 let postStart=0;
 if(sherloq){
  // Rough first-pass priors from full-size runs. A capped solve scales with
  // the selected raster, while the upstream analysis still uses the original.
  const longest=Math.max(width,height)||1000;
  const shrink=Math.min(1,(Number(sherloq.maxSide)||longest)/longest);
  const pixels=mp*shrink*shrink;
  const cpu=sherloq.backend==='cpu'||String(backend).split('|')[0]==='cpu';
  const unit=sherloq.computationMode==='mini'?(cpu?1150:320):
   sherloq.computationMode==='fast'&&!cpu?16400:38600;
  const effect=Math.max(15,unit*pixels);
  if(operation==='inspection.sherloq7c')compute=effect;
  else{compute+=effect;postStart=between(1-effect/compute,.02,.94);}
  variant+='|7c/'+sherloqKey(sherloq);
 }
 const prior=[warmStart,compute,delivery??Math.min(85,14+4*scale)];
 const key=[operation,variant,backend,cold?'cold':'warm',Math.round(Math.log2(mp)*2),Math.round(Math.log2(multiple)*2)].join('|');
 const known=history.get(key);
 // Local observations may guide this run immediately. Only publish them to
 // another run on successful presentation. Never mutate a previous run.
 const blocks=new Map(),strides=new Map();
 const times=known?known.times.slice():prior;
 const sum=times[0]+times[1]+times[2];
 const start=between(times[0]/sum,.012,.82);
 const end=1-between(times[2]/sum,.012,.48);
 return {start,postStart,blocks,strides,initial:known?.initial,previous:known?.blocks,previousStrides:known?.strides,cycles:known?.cycles,end:Math.max(start+.075,end),times,segments:known?.segments,
  learn(measurements,phases,cycles,initial){
   if(!measurements.every(t=>Number.isFinite(t)&&t>=0)||measurements[1]<=0)return;
   const prev=history.get(key),segments=new Map(prev?.segments);
   const times=measurements.map((t,i)=>prev?mixDuration(prev.times[i],Math.max(t,1),.42):Math.max(1,t));
   // Learn a phase boundary only when the phase was unambiguous. Repeated
   // and interleaved counters are handled by their explicit work coordinates.
   for(const [key,interval] of phases){
    if(interval.repeat||interval.finish==null)continue;
    const prev=segments.get(key);
    const ms=interval.finish-interval.start;
    segments.set(key,{duration:ms>=12?(prev?.duration?mixDuration(prev.duration,ms,.42):ms):undefined,
     a:blend(prev?.a,interval.start/measurements[1],.43),
     b:blend(prev?.b,interval.finish/measurements[1],.43)});
   }
   while(segments.size>128)segments.delete(segments.keys().next().value);
   history.delete(key);
   const recent=(prior,measured)=>{
    const entries=new Map(prior);
    for(const [name,value] of measured){entries.delete(name);entries.set(name,value);}
    while(entries.size>64)entries.delete(entries.keys().next().value);
    return entries;
   };
   const startup=initial>=12?(prev?.initial?mixDuration(prev.initial,initial,.42):initial):prev?.initial;
   history.set(key,{times,segments,initial:startup,blocks:recent(prev?.blocks,blocks),
    strides:recent(prev?.strides,strides),cycles:cycles>0?blend(prev?.cycles,cycles,.45):prev?.cycles});
   if(history.size>120)history.delete(history.keys().next().value);
  }
 };
}
export function repeatedCost(timings,unit,total,observed){
 if(!unit||unit==='unknown'||!Number.isFinite(total)||total<=0)return;
 // Do not mix, for example, the small clipped block on one edge and a full block.
 const k=unit+'@'+total;
 let cost=timings?.get(k);
 if(observed>0&&Number.isFinite(observed)){
  cost=cost==null?observed:mixDuration(cost,observed,.45);
  if(timings.size<64||timings.has(k))timings.set(k,cost);
 }
 return cost;
}
