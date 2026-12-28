import "../../runtime-context.js?v=0.33.3";
import {requireValue,checkAbort,createCooperator} from './errors.js';
import {neuralQuantiles} from './neural-quantiles.js';import {TRUFOR_PALETTE} from './trufor-palette.js';
// Single-channel tensors, including the derived 333 field, support contiguous reads. Unpainted RGB
// bytes serve as a bounded staging area. The float starts at or after
// the next RGB byte and advances by four bytes per three-byte write.
// Keep the two activation rows warm per block. Narrow crops and the last row use the funded row.
export async function paintTruforRows(data,tensor,view,{x,y,width,height,sourceWidth,low,den,cooperate,signal,mini}){
 const contiguous=width===sourceWidth&&tensor.channels===1;
 const f=Math.fround,clip=v=>Math.max(0,Math.min(1,v));
 let row;
 for(let yy=0;yy<height;){
  await cooperate();checkAbort(signal);
  const at=yy*width*3,offset=4*Math.ceil(at/4);
  const capacity=contiguous?Math.floor(Math.min(1024**2,data.byteLength-offset)/(width*4)):0;
  const rows=Math.max(1,capacity),values=rows>1?new Float32Array(data.buffer,offset,width*rows):(row??=new Float32Array(width));
  await tensor.readInto(values,(y+yy)*sourceWidth+x,{signal});
  for(let dy=0;dy<rows;dy++){
   if(dy&&dy%32===0)await cooperate();
   for(let xx=0;xx<width;xx++){
    const p=dy*width+xx,value=values[p],out=at+p*3;
    requireValue(Number.isFinite(value),mini?'Nonfinite TruFor Mini display value.':'Nonfinite TruFor display value.');
    if(view==='map'||view==='neuron333'){
     const i=Math.min(255,Math.trunc(f(clip(value)*256)))*3;
     data[out]=TRUFOR_PALETTE[i];data[out+1]=TRUFOR_PALETTE[i+1];data[out+2]=TRUFOR_PALETTE[i+2];
    }else{
     const gray=Math.trunc(f((view==='confidence'?clip(value):clip(f(f(value-low)/den)))*255));
     data[out]=data[out+1]=data[out+2]=gray;
    }
   }
  }
  yy+=rows;
 }
}

export async function renderTruforSegmented(result,view,rect,{budget,signal,onProgress}={}){
 const cooperate=createCooperator(signal);
 const d=result.data,tensor=d[view];requireValue(['map','confidence','noiseprint_pp','neuron333'].includes(view)&&tensor?.readInto,'Unknown segmented TruFor view.');
 const {x=0,y=0,width=d.width,height=d.height}=rect??{};requireValue([x,y,width,height].every(Number.isSafeInteger)&&x>=0&&y>=0&&width>0&&height>0&&x<=d.width-width&&y<=d.height-height,'Invalid TruFor view window.');
 const release=budget.reserve(width*height*3+width*4);let low=0,den=1;
 try{
  if(view==='noiseprint_pp'){const q=result.displayQuantiles??await neuralQuantiles(tensor,[.01,.99],{budget,signal,onProgress});result.displayQuantiles=q;low=Math.fround(q[0]);den=Math.fround(Math.max(q[1]-q[0],1e-8));}
  const data=new Uint8Array(width*height*3);
  await paintTruforRows(data,tensor,view,{x,y,width,height,sourceWidth:d.width,low,den,cooperate,signal,mini:false});
  checkAbort(signal);return {width,height,origin:[x,y],format:'rgb8',data,release};
 }catch(e){release();throw e;}
}
