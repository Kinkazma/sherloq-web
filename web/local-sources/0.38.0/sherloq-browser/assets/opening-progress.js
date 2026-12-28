// The interactive proxy can arrive before the full source. Only the canonical
// surface and its matching workspace acknowledge the end of the opening.
import {createProgressDisplay} from './analysis-progress.js?v=0.38.0';
import {fractionOf} from './progress-patterns.js?v=0.38.0';

import {expectedTime} from './progress-learning.js?v=0.38.0';

function fileCost(file){
 // Keep a coarse cost class only. The decoded extent is not known at selection.
 const units=Math.max(.5,Math.min(18,Math.sqrt((file?.size||1)/1048576)));
 const variant=/^image\/(jpeg|png|tiff|avif|webp|heic|heif|jxl)$/.test(file?.type)?file.type:'other';
 return {variant,units};
}

// A tool selected before its source is a single user action. Keep the two
// panel timelines independent and join only the visible workspace scale.
export function openingShare(file,cold,tool){
 const duration=spec=>expectedTime(spec).times.reduce((a,b)=>a+b,0);
 const loading=duration({operation:'file.load',cold,...fileCost(file)});
 const analysis=duration({operation:tool,cold:true});
 return Math.min(.78,Math.max(.035,loading/(loading+analysis)));
}
export function displayedProgress(record,value){
 if(record?.openingPart)return value*record.openingPart;
 if(!record?.initialPart||value===1)return value;
 if(record.manualOpening&&record.sourcePainted)return 1;
 return Math.min(.995,record.initialPart+(1-record.initialPart)*value);
}

export function createOpeningProgress(file,{cold=true,visible,valid,publish,release,clock}){
 const bar={value:0};
 let panel,settled=false,loaded=false,painted=false;
 const display=createProgressDisplay({...clock,bar,visible,publish:value=>{
  if(panel)panel.value=value;
  publish?.(value);
 }});
 const {variant,units}=fileCost(file);
 const meter=display.begin({operation:'file.load',cold,units,variant},valid);
 function retire(success){
  if(settled)return;
  settled=true;
  if(success)meter.finish();else meter.stop();
  panel=null;
  release?.();
 }
 function complete(){
  if(loaded&&painted)retire(true);
 }
 return {
  get value(){return bar.value;},
  bind(node){if(!settled){panel=node;node.value=0;if(bar.value>0)node.value=bar.value;display.refresh();}},
  decode(){
   if(settled)return;
   meter.compute();
   meter.range(0,.15,0,'input');
  },
  event(detail){
   if(settled)return;
   const f=fractionOf(detail);
   // Hashing and decoding can overlap. A late hash cannot advance decoding.
   if(detail.phase==='original-sha256')meter.range(0,.1,f,'digest');
   else if(detail.phase==='decode')meter.range(.1,1,f,'decode');
   else meter.event(detail);
   return bar.value;
  },
  render(){if(!settled)meter.render();},
  loaded(){loaded=true;complete();},
  painted(){painted=true;complete();},
  stop(){retire(false);}
 };
}
