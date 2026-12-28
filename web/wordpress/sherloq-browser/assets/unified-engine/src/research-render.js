import "../../runtime-context.js?v=0.33.3";
import {allocateOwnedTypedArray} from './allocation.js';
import {sampleSurface,displayGeometry} from './display-sampling.js';
import {INFERNO} from './research-palette.js';
import {requireValue,createCooperator,checkAbort} from './errors.js';
const colors=[[210,90,220],[255,190,70],[50,190,255],[110,220,90]],even=x=>{const lo=Math.floor(x),d=x-lo;return d===.5?lo+(lo%2):Math.round(x);};
// Ordinary RGB surfaces fund an independent display frame. Remote
// windows are borrowed: copy just their sampled pixels before painting.
// Tall transposed strips keep the scanline path when scratch would grow.
async function sampleSource(image,tile,options){
 const surface=image.surface;
 const native=image.kind==='image'&&image.segmented&&image.store&&
  ['segmented-scanlines','segmented-strips-tiles'].includes(image.provenance?.layout)&&
  !(surface.descriptor.orientation>=5&&tile.h>tile.w);
 const source=native?surface:{descriptor:surface.descriptor,readWindow:(...args)=>surface.readWindow(...args)};
 return sampleSurface(source,tile,options);
}

export async function sampleCfaWindow(image,result,mode,tile,{budget,signal}={}){
 const frame=await sampleSource(image,tile,{budget,signal});
 try{
  await paintCfaFrame(frame.pixels,result.data,mode,{origin:[tile.x,tile.y],step:tile.step,nativeWidth:tile.w,signal});
  return frame;
 }catch(error){frame.release();throw error;}
}

function paintResearchPixel(out,src,at,value,mode){
 requireValue(Number.isFinite(value),'Nonfinite research map.');
 const offset=even(Math.fround(Math.max(0,Math.min(1,value))*255))*3;
 for(let c=0;c<3;c++){const color=INFERNO[offset+c];out[at+c]=mode===0?even((src[at+c]+color)*.5):color;}
}

// Borrow only the unpainted portion of the funded RGB frame. A stripe
// needs three bytes per output pixel followed by four aligned map bytes.
// The final one or two rows use the ordinary scanline buffer.
async function paintCatnetBands(image,d,g,mode,{budget,signal}){
 const size=g.w*g.h*3,owned=allocateOwnedTypedArray(Uint8Array,size,{budget,label:'display-frame'});
 const out=owned.data,end=size-size%4,cooperate=createCooperator(signal);
 let last;
 try{
  const maximum=Math.floor(1024**2/(4*g.w));
  for(let y=0;y<g.h;){
   await cooperate();checkAbort(signal);
   const at=3*g.w*y;
   const rows=Math.max(1,Math.min(maximum,Math.floor((end-at)/(7*g.w))));
   const count=rows*g.w;
   const scores=rows===1
    ?(last??=allocateOwnedTypedArray(Float32Array,g.w,{budget,label:'display-row'})).data
    :new Float32Array(out.buffer,out.byteOffset+end-count*4,count);
   if(mode===0)await image.surface.readWindowInto({x:0,y:g.y+y,width:g.w,height:rows},
    out.subarray(at,at+count*3),{signal});
   await d.map.readInto(scores,(g.y+y)*g.w,{signal});
   for(let p=0;p<count;p++)paintResearchPixel(out,out,at+3*p,scores[p],mode);
   y+=rows;
  }
  checkAbort(signal);
  return {pixels:{width:g.width,height:g.height,format:'rgb8',data:out},
   release:owned.release,metrics:{sourceBytes:mode===0?size:0}};
 }catch(error){owned.release();throw error;}finally{last?.release();}
}

export async function sampleCatnetWindow(image,result,mode=0,tile,{budget,signal}={}){
 const d=result.data,g=displayGeometry(d,tile);
 requireValue([0,1,2].includes(mode),'Unknown research display.');
 requireValue(d.segmented&&!d.metadata?.fragmented&&d.map?.readInto&&d.map.length===d.width*d.height,'Invalid research map geometry.');
 const surface=image.surface,src=surface?.descriptor;
 // Only stripe when two rows of scores fit in one bounded read.
 if(g.step===1&&g.h>=16&&g.w===d.width&&2*g.w*Float32Array.BYTES_PER_ELEMENT<=1024**2&&d.map.storage==='temporary'&&
    image.kind==='image'&&image.segmented&&image.store&&surface.readWindowInto&&src?.format==='rgb8'&&
    src.orientation===1&&src.width===d.width&&src.height===d.height&&
    ['segmented-scanlines','segmented-strips-tiles'].includes(image.provenance?.layout))
  return paintCatnetBands(image,d,g,mode,{budget,signal});
 const frame=await sampleSource(image,tile,{budget,signal}),out=frame.pixels.data;
 let release;
 try{
  release=budget.reserve(g.w*4);
  const row=new Float32Array(g.w),cooperate=createCooperator(signal);
  for(let y=0;y<g.height;y++){
   await cooperate();checkAbort(signal);
   await d.map.readInto(row,(g.y+y*g.step)*d.width+g.x,{signal});
   if(g.step>1)for(let x=0;x<row.length;x++)requireValue(Number.isFinite(row[x]),'Nonfinite research map.');
   for(let x=0;x<g.width;x++)paintResearchPixel(out,out,(y*g.width+x)*3,row[x*g.step],mode);
  }
  checkAbort(signal);return frame;
 }catch(error){frame.release();throw error;}finally{release?.();}
}

// CFA cells occupy exact whole blocks in native coordinates. This RGB8
// frame is an owned output, never a loan from the source or a cached map.
async function paintCfaFrame({width,height,data:out},data,mode=0,{origin:[x0,y0]=[0,0],step=1,nativeWidth=width,signal,onProgress}={}){
 requireValue([0,1,2].includes(mode),'Unknown research display.');
 const {block,origin:[oy,ox],valid_shape:[h,w]}=data.metadata,map=data.suspicion,mw=w/block,mh=h/block;
 requireValue(Number.isSafeInteger(step)&&step>0&&Number.isSafeInteger(block)&&block>0&&
  Number.isSafeInteger(mw)&&Number.isSafeInteger(mh)&&map instanceof Float32Array&&map.length===mw*mh,'Invalid research map geometry.');
 let validatedRow=-1;
 const cooperate=createCooperator(signal),left=Math.max(0,Math.ceil((ox-x0)/step)),right=Math.min(width,Math.ceil((ox+w-x0)/step));
 for(let y=0;y<height;y++){
  if(y%32===0){await cooperate();onProgress?.({phase:'render',fraction:y/height});}
  const gy=y0+y*step;if(gy<oy||gy>=oy+h)continue;
  const row=Math.floor((gy-oy)/block)*mw;
  if(step>1&&row!==validatedRow){
   // The old display validated the complete span on each sampled scanline.
   const last=Math.min(mw,Math.ceil((x0+nativeWidth-ox)/block));
   for(let i=Math.max(0,Math.floor((x0-ox)/block));i<last;i++){
    requireValue(Number.isFinite(map[row+i]),'Nonfinite research map.');
    if(mode===2)requireValue(colors[data.local_grid[row+i]],'Invalid CFA grid index.');
   }
   validatedRow=row;
  }
  for(let x=left;x<right;){
   const cell=Math.floor((x0+x*step-ox)/block),index=row+cell,value=map[index];
   requireValue(Number.isFinite(value),'Nonfinite research map.');
   const color=mode===2?colors[data.local_grid[index]]:INFERNO,offset=mode===2?0:3*even(Math.fround(Math.max(0,Math.min(1,value))*255));
   requireValue(color?.length>=offset+3,'Invalid CFA grid index.');
   const r=color[offset],g=color[offset+1],b=color[offset+2];
   const end=Math.min(right,Math.ceil((ox+(cell+1)*block-x0)/step)),last=(y*width+end)*3;
   for(let at=(y*width+x)*3;at<last;at+=3){
    out[at]=mode===0?even((out[at]+r)*.5):r;
    out[at+1]=mode===0?even((out[at+1]+g)*.5):g;
    out[at+2]=mode===0?even((out[at+2]+b)*.5):b;
   }
   x=end;
  }
 }
 checkAbort(signal);
}
/** Original research-panel displays. Rendering never reruns a neural graph. */
export async function renderResearch(image,data,mode=0,{budget,signal,onProgress,origin=[0,0]}={}){
 requireValue([0,1,2].includes(mode),'Unknown research display.');
 const cooperate=createCooperator(signal);
 const {width,height}=image,isCfa=data.metadata.method==='adaptive_cfa',release=budget?.reserve(image.data.byteLength);
 try{
  if(isCfa){
   const pixels={width,height,format:'rgb8',data:image.data.slice()};
   await paintCfaFrame(pixels,data,mode,{signal,onProgress,origin});
   return {...pixels,release:release??(()=>{})};
  }
  const out=new Uint8Array(image.data.length),{map,width:mw,height:mh}=data;
  requireValue(map instanceof Float32Array&&map.length===mw*mh,'Invalid research map geometry.');
  for(let y=0;y<height;y++){
   if(y%32===0){await cooperate();onProgress?.({phase:'render',fraction:y/height});}
   for(let x=0;x<width;x++){
    const sx=Math.floor(x*mw/width),sy=Math.floor(y*mh/height);
    paintResearchPixel(out,image.data,(y*width+x)*3,map[sy*mw+sx],mode);
   }
  }
  checkAbort(signal);
  return {width,height,format:'rgb8',data:out,release:release??(()=>{})};
 }catch(e){release?.();throw e;}
}
