import "../../runtime-context.js?v=0.33.3";
import {pngColorChunk} from './png-colorimetry.js';
import {imageHeader,readTiff} from './image-headers.js';
import {requireValue,checkAbort,controlCheckpoint,createCooperator} from './errors.js';
// Offsets in standalone eXIf data are TIFF-relative; the public header contract
// identifies entries and thumbnail ranges in the original encoded PNG.
function originalOffsets(tiff,base){
 for(const directory of tiff.directories){directory.offset+=base;for(const entry of directory.entries)if(entry.offset!==undefined)entry.offset+=base;}
 if(tiff.thumbnail)tiff.thumbnail.offset+=base;return tiff;
}
const headerSpanBytes=256*1024;
function chunkHeader(bytes){
 return {length:new DataView(bytes.buffer,bytes.byteOffset,8).getUint32(0),kind:String.fromCharCode(...bytes.subarray(4,8))};
}
export async function inspectPngSource(source,{signal,account,cooperate=createCooperator(signal),groupPngHeaders=false,budget}={}){
 requireValue(cooperate===undefined||typeof cooperate==='function','Invalid PNG header cooperation.');requireValue(typeof account==='function','PNG metadata memory admission required.');await controlCheckpoint(signal);let readBytes=0,readCalls=0,maxReadBytes=0,metadataRelease,animationDetected=false;
 async function read(offset,length,consume){const part=await source.read(offset,length,{signal,cooperate});try{checkAbort(signal);readBytes+=length;readCalls++;maxReadBytes=Math.max(maxReadBytes,length);return consume(part.bytes);}finally{part.release();}}
 // Only the first private opening may group consecutive short IDATs.
 // Sparse inspection and certified reads keep their original byte ranges.
 let grouping=groupPngHeaders===true&&typeof budget?.total==='function'&&typeof source.integrity==='function';
 let span,spanAt=0,dataRun=0,lastStep=0;
 function retireSpan(){const old=span;span=null;old?.release();}
 async function readHeader(offset){
  if(grouping&&source.integrity()!=null){grouping=false;retireSpan();}
  if(span){
   const at=offset-spanAt;
   if(at>=0&&at<=span.bytes.length-8)return chunkHeader(span.bytes.subarray(at,at+8));
   retireSpan();
  }
  if(grouping&&dataRun>=2){
   // A Blob source reserves the complete range synchronously before it
   // reads. Never evict another cache entry for this optional read.
   const size=Math.min(headerSpanBytes,source.byteLength-offset,budget.limit-budget.total());
   if(Number.isSafeInteger(size)&&size>=lastStep+8){
    try{span=await source.read(offset,size,{signal,cooperate});}
    catch(error){
     if(error?.cleanupOwner||!['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code))throw error;
     checkAbort(signal);grouping=false;
    }
    if(span){
     checkAbort(signal);spanAt=offset;
     requireValue(span.bytes?.length===size,'Incomplete PNG header range.');
     readBytes+=size;readCalls++;maxReadBytes=Math.max(maxReadBytes,size);
     return chunkHeader(span.bytes);
    }
   }
  }
  return read(offset,8,chunkHeader);
 }
 try{
  requireValue(source.byteLength>=33,'Truncated PNG header.');const header=await read(0,33,imageHeader);requireValue(header.format==='png','PNG signature required.');let offset=33,exif;const nominalRanges={};
  while(offset+12<=source.byteLength){
   checkAbort(signal);await (cooperate??controlCheckpoint)(signal);checkAbort(signal);const {length,kind}=grouping&&dataRun>=2?await readHeader(offset):await read(offset,8,chunkHeader);
   if(kind==='IDAT'){dataRun++;lastStep=length+12;}
   else{dataRun=0;retireSpan();}
   requireValue(length<=source.byteLength-offset-12,'PNG chunk exceeds original source.');
   if(kind==='sRGB'&&length===1)header.colorimetry={...header.colorimetry,srgb:true};
   else if(kind==='cICP'&&length===4)await read(offset+8,length,bytes=>{header.colorimetry=pngColorChunk(kind,bytes,header.colorimetry);});
   else if(kind==='gAMA'&&length===4||kind==='cHRM'&&length===32)nominalRanges[kind]={offset:offset+8,length};
   if(kind==='acTL'||kind==='fcTL')animationDetected=true;if(kind==='iCCP')header.icc=true;if(kind==='tRNS')header.alpha=true;
   if(kind==='eXIf'){
    requireValue(!exif,'Multiple PNG EXIF chunks are ambiguous.');
    // TIFF entries/values and JS object overhead are admitted before the payload
    // read. A conservative length-based bound avoids unaccounted parser trees.
    metadataRelease=account(length*32);
    exif=await read(offset+8,length,bytes=>originalOffsets(readTiff(bytes),offset+8));header.exif=exif;header.orientation=exif.orientation;
   }
   offset+=length+12;if(kind==='IEND')break;
  }
  retireSpan();
  // Higher-priority ICC/sRGB metadata makes these nominal hints irrelevant.
  // Keep their payload reads out of the existing sRGB/ICC fast path.
  if(!header.icc&&!header.colorimetry?.srgb)for(const [kind,range]of Object.entries(nominalRanges))await read(range.offset,range.length,bytes=>{header.colorimetry=pngColorChunk(kind,bytes,header.colorimetry);});
  checkAbort(signal);if(header.orientation>=5){header.width=header.sourceHeight;header.height=header.sourceWidth;}
  return {header,metrics:{encodedReadMode:'png-chunk-ranges',animationDetected,encodedReadBytes:readBytes,encodedReadCalls:readCalls,maxEncodedReadBytes:maxReadBytes}};
 }finally{try{retireSpan();}finally{metadataRelease?.();}}
}
