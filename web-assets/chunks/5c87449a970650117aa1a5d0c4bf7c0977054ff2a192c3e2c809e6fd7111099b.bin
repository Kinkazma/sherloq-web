import "../../runtime-context.js?v=0.33.3";
import {discardExport,exportRetirement,pendingExports,retryExports} from './export-retirement.js';
import {createResizedSdrSurface,exportDimensions} from './adaptive-sdr-resize.js';
import {encodeMediaRaster} from './media-raster-export.js';
import {allocateWasmMemory,wasmAllocationFailure} from './allocation.js';
import {streamDenseNpz} from './dense-npz-stream.js';
import {streamExtensionsNpz} from './extensions-export.js';
import {streamM3ResearchNpz} from './m3-research-export.js';
import {streamNeuralNpz} from './neural-npz-stream.js';
import {streamEnergyNpz} from './energy-npz-stream.js';
import {streamZeroNpz} from './zero-npz-stream.js';
import {EngineError,requireValue,checkAbort,controlCheckpoint} from './errors.js';
import {createSegmentedBytes} from './segmented-bytes.js';import {createTemporarySession} from './temporary-storage.js';
const MiB=1024**2,OUTPUT_CHUNK=256*1024;
export function pngExportPlan({width,height,format}){
 requireValue([width,height].every(n=>Number.isInteger(n)&&n>0&&n<=65500),'PNG export dimensions must be within1–65500.');
 requireValue(['rgb8','mask8','rgb-flags8','rgb16'].includes(format),'PNG export requires an RGB, mask or RGB-flag surface.');const channels=format==='mask8'?1:3,bitDepth=format==='rgb16'?16:8,rowBytes=width*channels*(bitDepth/8),rows=bitDepth===16?Math.max(1,Math.min(32,height,Math.floor(4*MiB/rowBytes))):Math.min(32,height),filtered=(rowBytes+1)*height;
 // zlib compressBound with conservative PNG chunk/framing allowance. The writer
 // uses default window/memory settings and emits IDAT chunks of at most64KiB.
 const compressed=filtered+Math.ceil(filtered/4096)+Math.ceil(filtered/16384)+Math.ceil(filtered/33554432)+13,bound=compressed+12*Math.ceil(compressed/65536)+MiB;
 const heapMaximumBytes=Math.ceil((8*MiB+rowBytes*40+512*1024)/(16*MiB))*16*MiB;
 requireValue(Number.isSafeInteger(bound)&&heapMaximumBytes<=64*MiB,'PNG export workspace exceeds the bounded range.');
 return {channels,bitDepth,rows,rowBytes,bound,heapMaximumBytes,workingBytes:heapMaximumBytes+8*MiB+OUTPUT_CHUNK};
}
export function createRasterExports(budget,{onTemporarySession}={}){
 const records=new Map(),retiring=new Map(),retirement=new WeakMap();
 async function dispose(record){
  if(record.dispose)return record.dispose();
  let close=retirement.get(record);
  if(!close){close=exportRetirement(record.store,record.session);retirement.set(record,close);}
  return close();
 }
 function remove(id,record){
  if(retiring.has(id))return retiring.get(id);
  record.retirementStarted=true;
  const task=Promise.resolve().then(()=>dispose(record)).then(()=>{if(records.get(id)===record)records.delete(id);});
  retiring.set(id,task);void task.finally(()=>{if(retiring.get(id)===task)retiring.delete(id);}).catch(()=>{});return task;
 }
 return {
  async create(surface,request,{signal,onProgress,imageId,originalSha256,wasmBinary}={}){
   if(pendingExports(budget)){await retryExports(budget);checkAbort(signal);}
   if(['avif','webp','heic','tiff'].includes(request.format)){const record=await encodeMediaRaster(surface,request,{budget,signal,onProgress,onTemporarySession,imageId,originalSha256});records.set(record.descriptor.id,record);return structuredClone(record.descriptor);}
   requireValue((request.format??'png')==='png','Only lossless PNG raster export is qualified.');requireValue(request.storage===undefined||['auto','temporary'].includes(request.storage),'Invalid raster export storage.');const compression=request.compression??6;requireValue(Number.isInteger(compression)&&compression>=0&&compression<=9,'PNG compression must be an integer0–9.');
   const original=surface,dimensions=exportDimensions(surface.descriptor,request);if(surface.descriptor.format==='rgb16')requireValue(request.bitDepth!==8&&dimensions.width===surface.descriptor.width&&dimensions.height===surface.descriptor.height,'Native PNG16 export preserves the full scientific grid.');else requireValue(request.bitDepth===undefined||request.bitDepth===8,'PNG16 requires a retained RGB16 result.');
   if(dimensions.width!==surface.descriptor.width||dimensions.height!==surface.descriptor.height)surface=createResizedSdrSurface(surface,dimensions,budget,request.resize?.algorithm);
   const shape=surface.descriptor,plan=pngExportPlan(shape),maximum=request.maxBytes??plan.bound;requireValue(Number.isSafeInteger(maximum)&&maximum>0,'Positive raster output limit required.');const capacity=Math.min(plan.bound,maximum);await controlCheckpoint(signal);const release=budget.reserve(plan.workingBytes);let store,session,m,pointer=0;
   try{
    const selectedStorage=request.storage??(shape.storage==='temporary'?'temporary':'auto'),fits=selectedStorage!=='temporary'&&capacity+plan.rowBytes*(plan.rows+1)+4*MiB<=budget.limit-budget.retained-budget.active;
    if(!fits){session=await createTemporarySession({budget,signal,id:request.temporarySessionId});onTemporarySession?.({id:session.id,backend:session.backend});}
    store=await createSegmentedBytes(capacity,{budget,storage:fits?'memory':'temporary',temporarySession:session,signal});
    const {createSHA256}=await import('../vendor/hash-wasm/hashes.js'),hash=await createSHA256(),buffer=new Uint8Array(OUTPUT_CHUNK);let buffered=0,written=0,writeCalls=0;
    const flush=async()=>{if(!buffered)return;checkAbort(signal);await store.write(buffer.subarray(0,buffered),written);written+=buffered;buffered=0;writeCalls++;};
    async function writeEncoded(pointer,length){checkAbort(signal);if(written+buffered+length>capacity)throw new EngineError('EXPORT_LIMIT','PNG output exceeds its requested byte limit.');let at=0;while(at<length){const count=Math.min(length-at,buffer.length-buffered),part=m.HEAPU8.subarray(pointer+at,pointer+at+count);hash.update(part);buffer.set(part,buffered);buffered+=count;at+=count;if(buffered===buffer.length)await flush();}}
    const native16=shape.format==='rgb16',prefix=native16?'png16_export_':'png_export_',{default:create}=await(native16?import('../vendor/png16-export/png16-export.js'):import('../vendor/png-export/png-export.js'));m=await create({wasmMemory:allocateWasmMemory({initial:256,maximum:plan.heapMaximumBytes/65536}),writeEncoded,...(wasmBinary?{wasmBinary}:{})});
    const call=async(name,types=[],args=[])=>{const ok=await m.ccall(name,'number',types,args,{async:true});if(m.writeFailure)throw m.writeFailure;if(!ok)throw (m['_'+prefix+'error']()===2?wasmAllocationFailure(m,'Native PNG encoder failed.'):new EngineError('COMPUTE_FAILED','Native PNG encoder failed.'));checkAbort(signal);};
    pointer=m._malloc(plan.rowBytes*plan.rows);if(!pointer)throw wasmAllocationFailure(m,'PNG source-band allocation failed.',plan.rowBytes*plan.rows);await call(prefix+'open',['number','number','number','number'],[shape.width,shape.height,plan.channels,compression]);let peak=m.HEAPU8.buffer.byteLength;
    for(let y=0;y<shape.height;y+=plan.rows){await controlCheckpoint(signal);const count=Math.min(plan.rows,shape.height-y),part=await surface.readWindow({x:0,y,width:shape.width,height:count},{signal});try{const pixels=part.pixels.data;m.HEAPU8.set(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),pointer);}finally{part.release();}await call(prefix+'rows',['number','number'],[pointer,count]);peak=Math.max(peak,m.HEAPU8.buffer.byteLength);onProgress?.({phase:'encode-png',fraction:(y+count)/shape.height});}
    await call(prefix+'end');await flush();await store.flush();checkAbort(signal);const id=crypto.randomUUID(),descriptor={id,revision:1,mime:'image/png',format:'png',bitDepth:plan.bitDepth,width:shape.width,height:shape.height,byteLength:written,sha256:hash.digest('hex'),imageId,sourceSurfaceId:shape.id,sourceSurfaceRevision:shape.revision,sourceFormat:shape.format,provenance:{originalSha256,coordinates:surface===original?'full-resolution':'reduced-export-only',...(surface!==original?{reduction:surface.resampling+' in linear sRGB',sourceSize:[original.descriptor.width,original.descriptor.height]}:{}),lossless:true,pixels:plan.bitDepth===16?'exact retained unsigned RGB16 surface samples':'exact surface bytes',metadata:'No original EXIF, ICC, alpha or authenticity assertions are copied.',...(shape.range?{range:[...shape.range],semantics:shape.semantics}:{}),encoder:'libpng-1.6.43/emscripten-4.0.15/'+(plan.bitDepth===16?'rows16-v1':'rows-v1'),compression},metrics:{storage:store.storage,temporaryBackend:session?.backend??null,outputCapacityBytes:capacity,encodedWriteCalls:writeCalls,maxSourceWindowBytes:plan.rowBytes*plan.rows,codecHeapCapacityBytes:peak,codecHeapMaximumBytes:plan.heapMaximumBytes,memory:budget.snapshot()}};
    onProgress?.({phase:'complete',fraction:1});checkAbort(signal);const copy=structuredClone(descriptor);records.set(id,{descriptor,store,session});return copy;
   }catch(error){
    await discardExport(budget,store,session,error);
    throw error;
   }finally{try{if(m){m[shape.format==='rgb16'?'_png16_export_close':'_png_export_close']();if(pointer)m._free(pointer);}}finally{release();}}
  },
  adopt(archive,{imageId,analysisId,operation,originalSha256,width,height,mime=archive?.mime??'application/zip',format=archive?.format??'npz'}){
   requireValue(archive?.store&&typeof archive.dispose==='function','Owned scientific archive required.');
   const descriptor={id:crypto.randomUUID(),revision:1,mime,format,width,height,byteLength:archive.byteLength,sha256:archive.sha256,imageId,analysisId,provenance:{originalSha256,operation,coordinates:'full-resolution'},metrics:{...archive.metrics,memory:budget.snapshot()}};
   const result=structuredClone(descriptor);records.set(descriptor.id,{descriptor,store:archive.store,dispose:()=>archive.dispose()});return result;
  },
  async createScientific(record,request,{signal,onProgress,imageId,originalSha256}={}){
   requireValue(request.format==='npz'&&(record.zeroAnalysis||record.energyAnalysis||record.neuralAnalysis||record.m3Research||record.denseAnalysis||record.extensionsAnalysis),'Scientific NPZ export requires a live scientific result surface.');const energy=!!record.energyAnalysis,neural=!!record.neuralAnalysis,m3=!!record.m3Research,dense=!!record.denseAnalysis,extensions=!!record.extensionsAnalysis;let result,published=false;
   try{result=await (extensions?streamExtensionsNpz:dense?streamDenseNpz:m3?streamM3ResearchNpz:neural?streamNeuralNpz:energy?streamEnergyNpz:streamZeroNpz)(record.extensionsAnalysis??record.denseAnalysis??record.m3Research??record.neuralAnalysis??record.energyAnalysis??record.zeroAnalysis,record.provenance,request,{budget,signal,onProgress,onTemporarySession});const descriptor={id:crypto.randomUUID(),revision:1,mime:result.mime,format:'npz',width:record.surface.descriptor.width,height:record.surface.descriptor.height,byteLength:result.byteLength,sha256:result.sha256,imageId,sourceSurfaceId:record.surface.descriptor.id,sourceSurfaceRevision:record.surface.descriptor.revision,provenance:{originalSha256,operation:extensions||neural||m3||dense?record.provenance.operation:energy?'ela.energy':'jpeg.zero',coordinates:record.surface.descriptor.coordinates??'full-resolution',arrays:extensions?'Native extension float64/float32 planes and uint8 masks; no pickle':dense?'Native points, pairs, groups and complete dense fields; no pickle':m3?'Native research grids, features and labels; no pickle':neural?'Native float32 probability/role planes and uint8 masks; no pickle':energy?'Native float32 energy/scores and int32 scopes/labels; no pickle':'Native float64 luminance/NFA and int32 votes/masks; no pickle'},metrics:{...result.metrics,memory:budget.snapshot()}};onProgress?.({phase:'complete',fraction:1});checkAbort(signal);records.set(descriptor.id,{descriptor,store:result.store,session:result.session});published=true;return structuredClone(descriptor);}finally{if(result&&!published)await dispose(result);}
  },
  async read({exportId,revision,offset=0,length},{signal}={}){
   const record=records.get(exportId);if(!record)throw new EngineError('NOT_FOUND','Raster export no longer exists.');if(record.retirementStarted)throw new EngineError('DISPOSED','Raster export is closing; retry its release.');const totalBytes=record.descriptor.byteLength;requireValue(revision===record.descriptor.revision,'Stale raster export revision.');length??=Math.min(MiB,totalBytes-offset);requireValue(Number.isSafeInteger(offset)&&Number.isSafeInteger(length)&&offset>=0&&length>=0&&length<=4*MiB&&offset<=totalBytes-length,'Invalid raster export page; maximum4MiB.');await controlCheckpoint(signal);const release=budget.reserve(length);
   try{const bytes=new Uint8Array(length);await record.store.readInto(bytes,offset);checkAbort(signal);return {exportId,revision,offset,bytes,totalBytes,nextOffset:offset+length,done:offset+length===totalBytes,mime:record.descriptor.mime};}finally{release();}
  },
  async release(id){const record=records.get(id);if(!record)throw new EngineError('NOT_FOUND','Raster export no longer exists.');await remove(id,record);},
  async clear(){const results=await Promise.allSettled([...records].map(([id,record])=>remove(id,record)).concat(retryExports(budget)));const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;},
  get size(){return records.size;}
 };
}
