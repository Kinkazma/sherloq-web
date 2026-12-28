import {wasmRange} from './memory-range.js';
import "../../runtime-context.js?v=0.33.3";
import {copyTypedArray,wasmAllocationFailure} from './allocation.js';
import createJpegModule from '../vendor/libjpeg/jpeg.js';
import {jpegHeader,orientRgb} from './image-headers.js';
import {EngineError,requireValue,checkAbort,checkpoint,createCooperator} from './errors.js';
export const JPEG_OPTIONS=Object.freeze({qualityDefault:75,dct:'ISLOW',subsampling:'4:2:0',baseline:true,progressive:false,optimize:false,smoothing:0});
export const JPEG_ID='libjpeg-turbo-3.0.3/emscripten-4.0.15/islow-v1';
let modulePromise,moduleReady;
// Resolve relative to src/ both in the library bundle and in the unbundled SDK.
const jpegSimdProbe=Uint8Array.of(0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,22,1,20,0,253,12,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,11);
const jpegSimdBytes=537577,jpegSimdSHA='233bd3d4e3fa57a44e271a1c7e6d089d17c1c6434566fab2da7a2488440b93dd';
function jpegRefused(error){
 return [error,error?.cause,error?.details?.transport].some(e=>/(?:_INTEGRITY|_SIZE|_CONTENT|_NOT_PUBLIC|_LOCAL_REQUIRED)$/.test(e?.code));
}
async function verifiedJpegSimd(url){
 // Optional dependency. Avoid blocking on retry of an absent variant.
 const response=await fetch(url,{credentials:'same-origin',cache:'no-cache',sherloqResourceProbe:true});
 if(!response.ok){
  await response.body?.cancel().catch(()=>{});
  const refusal=response.headers.get('X-Sherloq-Dependency-Error');
  if(refusal)throw new EngineError(refusal==='local-required/1'?'MODEL_LOCAL_REQUIRED':'DEPENDENCY_INTEGRITY','The JPEG SIMD dependency was refused.');
  return null;
 }
 const reader=response.body?.getReader();
 if(!reader)throw new EngineError('DEPENDENCY_CONTENT','Missing JPEG SIMD module body.');
 const bytes=new Uint8Array(jpegSimdBytes);
 let count=0,done=false;
 try{
  for(;;){
   const part=await reader.read();
   if(part.done){done=true;break;}
   if(part.value.length>bytes.length-count)throw new EngineError('DEPENDENCY_SIZE','JPEG SIMD module exceeds its pinned length.');
   bytes.set(part.value,count);count+=part.value.length;
  }
 }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
 if(count!==bytes.length)throw new EngineError('DEPENDENCY_SIZE','JPEG SIMD module is truncated.');
 const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(sha!==jpegSimdSHA)throw new EngineError('DEPENDENCY_INTEGRITY','JPEG SIMD module identity differs.');
 return WebAssembly.compile(bytes);
}
async function defaultJpegModule(){
 try{
  const url=new URL('../vendor/libjpeg/jpeg-simd.wasm',import.meta.url);
  if(url.protocol!=='file:'&&globalThis.crypto?.subtle?.digest&&WebAssembly.validate(jpegSimdProbe)){
   const compiled=await verifiedJpegSimd(url.href);
   if(compiled)return await createJpegModule({instantiateWasm(imports,receive){
    receive(new WebAssembly.Instance(compiled,imports),compiled);
   }});
  }
 }catch(error){if(jpegRefused(error))throw error;}
 return createJpegModule({});
}
export async function initJpegWasm({wasmBinary}={}) {
 modulePromise=wasmBinary?createJpegModule({wasmBinary}):defaultJpegModule();
 moduleReady=await modulePromise;
 return moduleReady;
}
async function moduleInstance(){
 try{if(!modulePromise)return await initJpegWasm();return await modulePromise;}
 catch(error){
  if(jpegRefused(error))throw error;
  modulePromise=null;throw new EngineError('CODEC_UNAVAILABLE','Local JPEG WebAssembly codec could not load.');
 }
}
export const inspectJpeg=jpegHeader;
export async function inspectJpegBlob(source,{signal,allowCmyk=false,groupJpegHeaders=false,budget}={}){
 const cooperate=createCooperator(signal,'decode');
 // Only full opens can prefetch. Public sparse inspection still reads just
 // the markers and the exact prefix. Never keep a span across a longer read.
 const size=Math.min(16*1024,source.byteLength);
 let prefix;
 const release=()=>{prefix?.release();prefix=null;};
 const read=async(offset,length)=>{
  checkAbort(signal);
  if(prefix&&offset+length<=size)return prefix.bytes.subarray(offset,offset+length);
  release();
  const part=await source.read(offset,length,{signal,cooperate});
  try{return Array.from(part.bytes);}finally{part.release();}
 };
 try{
  if(groupJpegHeaders===true&&!budget?.recovering&&typeof budget?.total==='function'&&
   budget.limit-budget.total()>=size+2*1024**2&&size){
   try{prefix=await source.read(0,size,{signal,cooperate});}
   catch(error){
    checkAbort(signal);
    if(!['MEMORY_LIMIT','MEMORY_ALLOCATION'].includes(error?.code))throw error;
   }
  }
  const signature=await read(0,2);
  if(signature[0]!==255||signature[1]!==216)throw new EngineError('UNSUPPORTED_FORMAT','JPEG signature required.');
  let offset=2,end=0;
  while(offset<source.byteLength){
   await cooperate();
   let marker=await read(offset,2);
   requireValue(marker[0]===255,'Malformed JPEG marker.');offset+=2;
   while(marker[1]===255){
    if(!(offset%1024))await cooperate();
    marker=[255,(await read(offset,1))[0]];offset++;
   }
   if(marker[1]===0xda||marker[1]===0xd9){end=offset;break;}
   if(marker[1]===1||marker[1]>=0xd0&&marker[1]<=0xd7)continue;
   const pair=await read(offset,2),length=pair[0]*256+pair[1];
   requireValue(length>=2&&offset<=source.byteLength-length,'Invalid JPEG segment length.');
   offset+=length;
  }
  requireValue(end>0,'Missing JPEG scan marker.');
  prefix??=await source.read(0,end,{signal,cooperate});
  checkAbort(signal);return jpegHeader(prefix.bytes.subarray(0,end),{allowCmyk});
 }finally{release();}
}
export async function decodeJpegRows(source,header,store,{directRaster=false,budget,signal,chunkBytes=4*1024**2,onProgress}={}){
 const width=header.sourceWidth,height=header.sourceHeight,rowBytes=width*3;
 requireValue(store.byteLength===width*height*3&&Number.isSafeInteger(chunkBytes)&&chunkBytes>=rowBytes,'Invalid JPEG scanline destination or staging size.');
 // Progressive coefficient storage is global inside libjpeg. Baseline decode
 // needs scanline working buffers, not a destination the size of the full image.
 const coefficients=header.progressive?Math.ceil(width/8)*Math.ceil(height/8)*64*6:0,
  fixed=Math.max(source.byteLength+coefficients+32*1024**2,moduleReady?.HEAPU8.buffer.byteLength??0),
  // Byte source reads may evict even a freshly certified block. Leave room
  // for the copied range, its original block and the verifier in that case.
  range=Math.min(source.chunkBytes,source.byteLength),
  readBytes=source.readWorkingBytes?.(range)??range,
  available=budget.limit-budget.retained-budget.active-fixed-readBytes,
  rows=Math.min(height,Math.floor(chunkBytes/rowBytes),Math.floor(available/(rowBytes*2)));
 if(rows<1||fixed+rows*rowBytes>512*1024**2)throw new EngineError('MEMORY_LIMIT','JPEG encoded input/coefficient/scanline buffers exceed available RAM or the current codec WASM limit.');
 const release=budget.reserve(fixed+rows*rowBytes*2);let input=0,output=0,decoder=0,m,extraHeap=0;const heapReleases=[];
 const admitHeap=()=>{const extra=Math.max(0,m.HEAPU8.buffer.byteLength-fixed-rows*rowBytes-extraHeap);if(extra){heapReleases.push(budget.reserve(extra));extraHeap+=extra;}};
 try{
  m=await moduleInstance();input=m._malloc(source.byteLength);output=m._malloc(rows*rowBytes);if(!input||!output)throw new EngineError('MEMORY_ALLOCATION','JPEG scanline allocation failed.');
  const cooperate=createCooperator(signal,'decode');
  await source.visit((bytes,offset)=>m.HEAPU8.set(bytes,input+offset),{signal,cooperate});checkAbort(signal);
  decoder=m._jpeg_rows_open(input,source.byteLength,width,height);if(!decoder)throw new EngineError(m._jpeg_rows_error()===2?'MEMORY_ALLOCATION':'INVALID_INPUT','JPEG scanline decoder could not open the source.');
  admitHeap();let y=0;while(y<height){await cooperate();const count=m._jpeg_rows_read(decoder,output,rows);if(count<=0||count>rows||y+count>height)throw new EngineError(m._jpeg_rows_error()===2?'MEMORY_ALLOCATION':'INVALID_INPUT','JPEG scanline decode failed.');admitHeap();const bytes=directRaster?wasmRange(m,output,count*rowBytes):copyTypedArray(m.HEAPU8.subarray(output,output+count*rowBytes),{label:'jpeg-output'});await store.write(bytes,y*rowBytes);checkAbort(signal);y+=count;onProgress?.(y/height);}
  if(!m._jpeg_rows_finish(decoder))throw new EngineError(m._jpeg_rows_error()===2?'MEMORY_ALLOCATION':'INVALID_INPUT','JPEG scanline decoder could not finish.');await store.flush();checkAbort(signal);
  return {rowsPerChunk:rows,encodedWorkingBytes:source.byteLength,coefficientAllowanceBytes:coefficients,workingReservationBytes:fixed+rows*rowBytes*2+extraHeap,codecHeapCapacityBytes:m.HEAPU8.buffer.byteLength};
 }finally{if(decoder)m._jpeg_rows_close(decoder);if(input)m._free(input);if(output)m._free(output);for(const done of heapReleases)done();release();}
}
export async function jpegDctHistograms(bytes,{signal}={}){
 const header=inspectJpeg(bytes),width=header.sourceWidth,height=header.sourceHeight;
 if(bytes.length>512*1024**2||width*height>100000000)throw new EngineError('MEMORY_LIMIT','JPEG exceeds the native double-quantization analysis limit.');
 if(bytes.length*2+width*height*10+32*1024**2>512*1024**2)throw new EngineError('MEMORY_LIMIT','Stored JPEG coefficients exceed the verified WASM codec working-set limit.');
 const data=await invoke(bytes,(4+9*258)*4,(m,a,b)=>m._jpeg_dct_histograms(a,bytes.length,b,width,height),signal);
 return new Uint32Array(data.buffer,data.byteOffset,data.byteLength/4);
}
export async function jpegHistogramWorkspace(){
 const m=await moduleInstance(),input=m._malloc(256*4),weights=m._malloc(33*8),output=m._malloc(256*8);
 if(!input||!weights||!output){if(input)m._free(input);if(weights)m._free(weights);if(output)m._free(output);throw wasmAllocationFailure(m,'Histogram allocation failed.',undefined);}
 return {smooth(values,kernel){
  requireValue(values.length===256&&kernel.length<=33,'Invalid histogram convolution shape.');new Uint32Array(m.HEAPU8.buffer,input,256).set(values);new Float64Array(m.HEAPU8.buffer,weights,kernel.length).set(kernel);
  m._jpeg_gaussian_histogram(input,weights,kernel.length-1,output);return new Float64Array(m.HEAPU8.buffer,output,256).slice();
 },dispose(){m._free(input);m._free(weights);m._free(output);}};
}
async function invoke(input,n,call,signal) {
 if(input.length*2+n*3+32*1024**2>512*1024**2)throw new EngineError('MEMORY_LIMIT','JPEG exceeds the verified codec working-set limit; no resizing performed.');
 await checkpoint(signal);const m=await moduleInstance();checkAbort(signal);
 const a=m._malloc(input.length),b=m._malloc(n);
 if(!a||!b){if(a)m._free(a);if(b)m._free(b);throw wasmAllocationFailure(m,'Codec allocation failed.',undefined);}
 try {m.HEAPU8.set(input,a);if(!call(m,a,b))throw new EngineError('INVALID_INPUT','JPEG codec rejected the image.');checkAbort(signal);return copyTypedArray(m.HEAPU8.subarray(b,b+n),{label:'jpeg-output'});}finally{m._free(a);m._free(b);}
}
export const jpegCodec={
 memoryBytes:()=>moduleReady?.HEAPU8.buffer.byteLength??0,
 id:JPEG_ID,parity:'bit-exact on declared native synthetic fixtures; EXIF orientation explicit, ICC ignored like native',inspect:inspectJpeg,
 async decode(bytes,{signal}={}) {
  const header=inspectJpeg(bytes),width=header.sourceWidth,height=header.sourceHeight;
  const data=await invoke(bytes,width*height*3,(m,a,b)=>m._jpeg_decode(a,bytes.length,b,width,height),signal);
  return orientRgb({width,height,format:'rgb8',data},header.orientation,{signal});
 },
 provenance(bytes){const h=inspectJpeg(bytes);return {decoder:JPEG_ID,chroma:h.chroma,orientation:h.orientation,orientationApplied:true,sourceSize:[h.sourceWidth,h.sourceHeight],icc:h.icc?'present, not applied (native policy)':'absent',depth:8,alpha:'absent',interpolation:'none'};},
 async recompressGray(pixels,quality,{signal}={}) {
  const {width,height}=pixels;requireValue(pixels.data.length===width*height,'Expected grayscale pixels.');
  requireValue(Number.isInteger(quality)&&quality>=0&&quality<=100,'Grayscale JPEG quality must be 0–100.');
  // libjpeg jpeg_quality_scaling clamps Q0 to Q1 before table construction.
  // The existing WASM wrapper accepts 1–100; preserve that exact Q0 behavior.
  quality=Math.max(1,quality);
  const data=await invoke(pixels.data,width*height,(m,a,b)=>m._jpeg_recompress_gray(a,b,width,height,quality),signal);
  return {width,height,format:'gray8',data};
 },
 async recompress444(pixels,quality,{signal}={}) {
  const {width,height}=pixels;
  const data=await invoke(pixels.data,width*height*3,(m,a,b)=>m._jpeg_recompress_444(a,b,width,height,quality),signal);
  return {width,height,format:'rgb8',data};
 },
 async recompress(pixels,quality,{signal}={}) {
  const {width,height}=pixels;
  const data=await invoke(pixels.data,width*height*3,(m,a,b)=>m._jpeg_recompress(a,b,width,height,quality),signal);
  return {width,height,format:'rgb8',data};
 }
};
