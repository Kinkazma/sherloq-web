import "../../runtime-context.js?v=0.33.3";
import {allocateWasmMemory,copyTypedArray} from './allocation.js';
import {wasmRange,closeMemoryRanges} from './memory-range.js';
import createModule from '../vendor/jpeg-dct-paged/jpeg-dct-paged.js';
import {EngineError,requireValue,checkAbort,controlCheckpoint,createCooperator} from './errors.js';

export const pagedJpegDctHistograms=(source,options)=>runPagedJpeg(source,options);
// The existing 64 MiB decoder heap can often hold all virtual arrays.
// Derive the rounded frame size in complete MCUs, including edge blocks.
const MiB=1024**2;
function fitsCoefficientCache(header,{budget,cacheBytes}){
 if(cacheBytes!==undefined||!header.progressive||budget?.recovering||budget?.isBackingUnderPressure?.('wasm'))return false;
 const a=header.sampling;
 if(!Array.isArray(a)||a.length!==header.channels||![1,3].includes(a.length)||
    !a.every(c=>[c.h,c.v].every(n=>Number.isInteger(n)&&n>=1&&n<=4)))return false;
 const cols=Math.ceil(header.sourceWidth/(8*Math.max(...a.map(c=>c.h)))),
  rows=Math.ceil(header.sourceHeight/(8*Math.max(...a.map(c=>c.v)))),
  bytes=cols*rows*a.reduce((sum,c)=>sum+c.h*c.v,0)*64*2;
 // Keep 1 MiB for libjpeg allocations counted against max_memory_to_use.
 return bytes>7*MiB&&bytes<=31*MiB;
}
export async function decodePagedJpegRows(source,header,store,options){
 requireValue(store.byteLength===header.sourceWidth*header.sourceHeight*3,'Original JPEG RGB destination size required.');
 return (await runPagedJpeg(source,{...options,decoded:{header,store}},fitsCoefficientCache(header,options??{}))).metrics;
}
async function runPagedJpeg(source,{budget,getTemporarySession,signal,onProgress,wasmBinary,cacheBytes=8*1024**2,decoded}={},expanded=false){
 requireValue(source&&budget&&typeof getTemporarySession==='function'&&Number.isSafeInteger(cacheBytes)&&cacheBytes>=65536&&cacheBytes<=8*1024**2,'Invalid paged JPEG coefficient context.');
 if(expanded)cacheBytes=32*MiB;
 let retriedBytes=0;
 const release=budget.reserve(66*1024**2),stores=new Map();let m,pointer=0,encodedOffset=0,serial=0,peak=0,live=0,readBytes=0,writeBytes=0,created=0,decodedBytes=0,maxDecodedChunkBytes=0;
 // Keep cancellation checks per call. Only decoded RGB imports may combine
 // adjacent control turns. DCT histogram jobs retain their original pacing.
 const cooperate=decoded?createCooperator(signal,'decode'):()=>controlCheckpoint(signal);
 const close=async id=>{const store=stores.get(id);if(store){await store.dispose();stores.delete(id);live-=store.byteLength;}};
 try{
  checkAbort(signal);
  m=await createModule({...(wasmBinary?{wasmBinary}:{}),wasmMemory:allocateWasmMemory({initial:256,maximum:1024}),
   readEncoded:async(ptr,length)=>{
    await cooperate();const count=Math.min(length,source.byteLength-encodedOffset);if(!count)return 0;
    const part=await source.read(encodedOffset,count,decoded?{signal,cooperate}:{signal});try{m.HEAPU8.set(part.bytes,ptr);encodedOffset+=count;if(encodedOffset>retriedBytes)onProgress?.({phase:decoded?'decode-coefficients':'dct-coefficients',fraction:(decoded ? .5 : .8)*encodedOffset/source.byteLength,encodedBytes:encodedOffset,totalEncodedBytes:source.byteLength});return count;}finally{part.release();}
   },
   openBacking:async size=>{checkAbort(signal);const store=await(await getTemporarySession()).create(size,{signal}),id=++serial;stores.set(id,store);created++;live+=size;peak=Math.max(peak,live);return id;},
   backingIO:async(id,ptr,offset,size,writing)=>{
    await cooperate();const store=stores.get(id);requireValue(store,'Missing JPEG coefficient backing store.');
    const view=wasmRange(m,ptr,size);if(writing){await store.write(view,offset);writeBytes+=size;}else{await store.readInto(view,offset);readBytes+=size;}
   },closeBacking:close,
   writeDecoded:async(ptr,offset,length)=>{await cooperate();requireValue(decoded&&offset===decodedBytes,'Sequential decoded JPEG rows required.');await decoded.store.write(wasmRange(m,ptr,length),offset);decodedBytes+=length;maxDecodedChunkBytes=Math.max(maxDecodedChunkBytes,length);onProgress?.({phase:'decode',fraction:.5+.5*decodedBytes/decoded.store.byteLength,decodedBytes,totalDecodedBytes:decoded.store.byteLength});},
   reportRows:async(completed,total)=>{await controlCheckpoint(signal);onProgress?.({phase:'dct-histograms',fraction:.8+.2*completed/total,completed,total});}
  });
  if(!decoded){pointer=m._malloc((4+9*258)*4);if(!pointer)throw new EngineError('MEMORY_ALLOCATION','JPEG histogram allocation failed.');}
  const decodeRows=()=>m.ccall('jpeg_decode_paged','number',['number','number','number'],[decoded.header.sourceWidth,decoded.header.sourceHeight,cacheBytes],{async:true});
  let ok=decoded?await decodeRows():await m.ccall('dct_paged_run','number',['number','number'],[pointer,cacheBytes],{async:true});
  // jpeg_decode_paged destroys the decompressor on native OOM. Retry in
  // this same heap once, with a new input cursor and no previous RGB output.
  if(!ok&&expanded&&!m.ioFailure&&!decodedBytes&&!stores.size&&m._dct_paged_error()===2){
   checkAbort(signal);retriedBytes=encodedOffset;encodedOffset=0;cacheBytes=8*MiB;
   ok=await decodeRows();
  }
  if(m.ioFailure)throw m.ioFailure;
  if(!ok)throw new EngineError(m._dct_paged_error()===2?'MEMORY_ALLOCATION':'INVALID_INPUT','Stored JPEG coefficient decoding failed.');
  checkAbort(signal);if(decoded){requireValue(decodedBytes===decoded.store.byteLength,'Complete original JPEG decode required.');await decoded.store.flush();}
  return {...(!decoded?{histograms:new Uint32Array(copyTypedArray(m.HEAPU8.subarray(pointer,pointer+(4+9*258)*4),{label:'jpeg-dct-paged-output'}).buffer)}:{}),metrics:{kernel:decoded?'libjpeg-rgb-global-coefficients-paged':'libjpeg-global-coefficients-paged',heapCapacityBytes:m.HEAPU8.buffer.byteLength,heapMaximumBytes:64*1024**2,coefficientCacheBytes:cacheBytes,encodedReadBytes:encodedOffset+retriedBytes,...(retriedBytes?{encodedRetryBytes:retriedBytes}:{}),maxEncodedReadBytes:65536,coefficientStores:created,temporaryPeakBytes:peak,coefficientReadBytes:readBytes,coefficientWriteBytes:writeBytes,...(decoded?{decodedBytes,maxDecodedChunkBytes}:{})}};
 }finally{
  try{if(m){await m.ccall('dct_paged_close',null,[],[],{async:true});if(pointer)m._free(pointer);}const results=await Promise.allSettled([...stores.keys()].map(close));const failed=results.find(result=>result.status==='rejected');if(failed)throw failed.reason;}
  finally{if(m)closeMemoryRanges(m);release();}
 }
}
