import "../../runtime-context.js?v=0.33.3";
// Keep decoder staging, GPU work and transport on separate grids. Each loan
// ends before another call into the native codec. Each sent piece is owned.
import {checkAbort,requireValue} from './errors.js';

const MiB=1024**2;
// One acknowledged native/display pair. The receiving bank already admits
// this amount in addition to the decode workspace.
export const PAIR_BYTES=4*MiB;
// The header already budgets 2 MiB on the sender and 4 MiB on the
// receiver. Fund the rest of the ready pair out of the color workspace.
export const READY_RESERVE=PAIR_BYTES-2*MiB;
export const MAX_GROUP_PIXELS=Math.floor(2*PAIR_BYTES/9);
const rowsPerPair=width=>Math.floor(PAIR_BYTES/(9*width));

export function chooseColorRows(width,height,available){
 // Leave the original 4096-pixel prefix and tiny strip policy unchanged.
 // Reserve the CPU stages owner as a possible fallback, including assembly
 // of the first band. The GPU and CPU owners never coexist.
 if(!Number.isSafeInteger(width)||width<1||!Number.isSafeInteger(height)||height<1)return 0;
 if(!Number.isSafeInteger(available)||available<=36*MiB)return 0;
 const step=Math.max(1,Math.min(32,Math.floor(MiB/(width*6))));
 const cap=Math.min(MAX_GROUP_PIXELS,Math.floor((available-36*MiB-READY_RESERVE)/6));
 if(width*step<=4096||width*height<=Math.floor(MiB/6)||cap<width*step)return 0;
 const limit=Math.min(Math.floor(cap/width),2*rowsPerPair(width));
 if(limit<=step)return 0;
 // Balance the final group, otherwise a short tail can cost a full round-trip.
 const rows=Math.ceil(height/Math.ceil(height/limit));
 // Prefer full groups if balancing would make *all* uploads small. This
 // changes neither which pixels are converted nor the number of groups.
 const selected=width*rows*6<4*MiB&&width*limit*6>=4*MiB?Math.min(limit,height):rows;
 return selected>step?selected:0;
}

// The raster codec already admits a native + display pair. Do not join
// planar tiles, Adam7 passes, gray, CMYK, or narrow first CPU prefixes.
export function rasterPairRows(header,plan,transform,signal){
 const {width,height}=header,tiff=header.format==='tiff';
 if(!Number.isSafeInteger(width)||width<=0||height<=0||header.interlace||
    (header.passes??1)!==1||header.tileWidth!==undefined||header.tileHeight!==undefined||
    plan.bw!==width||transform.metadata?.inputFormat!=='rgb16')return 0;
 const normal=tiff?plan.bh:Math.min(height,32),limit=rowsPerPair(width);
 if(width*normal<4096||limit===0||!tiff&&height<=32)return 0;
 // Only size the wider owner for the float color path. Reading metadata
 // here never exports the large curve tables or opens a device.
 try{
  return transform.describeDisplayPipeline?.({signal})?.evaluationMode==='float-stages'?
         Math.min(height,tiff?limit:Math.min(256,limit)):0;
 }catch(error){if(error?.code==='CANCELLED')throw error;return 0;}
}

export async function publishGroup(b,shown,send,signal,drain){
 const rowBytes=b.width*6;
 const limit=rowsPerPair(b.width);
 requireValue(b.rows>0&&b.rows<=2*limit&&b.bytes.length===rowBytes*b.rows&&shown.length*2===b.bytes.length,
              'Color output does not match the borrowed RAW strip.');
 for(let y=0;y<b.rows;y+=limit){
  if(y===0)await drain();
  checkAbort(signal);
  const rows=Math.min(limit,b.rows-y),begin=y*rowBytes,end=begin+rows*rowBytes;
  const display=rows===b.rows?shown:shown.slice(begin/2,end/2);
  await send({bytes:b.bytes.slice(begin,end),y:b.y+y,rows,width:b.width},display,y!==0);
 }
}
