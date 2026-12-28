import "../../runtime-context.js?v=0.33.3";
import {discardExport,pendingExports,retryExports} from './export-retirement.js';
import {scientificZipPlan,scientificZipLocal,scientificZipCentral,scientificZipEnd} from './scientific-zip.js';
import {EngineError,requireValue,checkAbort,controlCheckpoint} from './errors.js';
import {createSegmentedBytes} from './segmented-bytes.js';
import {createTemporarySession} from './temporary-storage.js';
import {npyHeader} from './npz.js';
import {scientificJson,scientificJsonBound} from './scientific-json.js';
const encoder=new TextEncoder(),BLOCK=65536,crcTable=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
const updateCrc=(crc,bytes)=>{for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8);return crc;};
// Borrow one newly created private file from the batch. The batch owns removal
// throughout, including worker loss. Keep the same 1 GiB single-file limit as
// the segmented OPFS backend. Larger archives keep the sharded producer.
function batchOutput(file,capacity){
 const trace={storage:'opfs',route:'direct',requestedBytes:capacity,writtenBytes:0,patchBytes:0,phase:'open'};
 let io;
 function accepted(answer){
  if(answer===0||answer===false)throw new EngineError('STORAGE_IO','Scientific file operation refused.');
 }
 function transfer(bytes,offset,write){
  requireValue(io&&Number.isSafeInteger(offset)&&offset>=0&&offset<=capacity-bytes.byteLength,'Invalid scientific file range.');
  trace.phase=write?'write':'hash-read';
  for(let n=0;n<bytes.byteLength;){
   const part=n?bytes.subarray(n):bytes,at=offset+n;
   const count=write?io.write(part,{at}):io.read(part,{at});
   if(!Number.isSafeInteger(count)||count<=0||count>part.byteLength)throw new EngineError('STORAGE_IO','Incomplete scientific file transfer.');
   if(write){
    if(at===trace.writtenBytes)trace.writtenBytes+=count;
    else if(at+count<=trace.writtenBytes)trace.patchBytes+=count;
    else throw new EngineError('STORAGE_IO','Non-contiguous scientific file write.');
   }
   n+=count;
  }
 }
 return {
  storage:'batch-opfs',trace,
  async open(){
   io=await file.createSyncAccessHandle();
   if(io.getSize()!==0)throw new EngineError('STORAGE_IO','Scientific destination is not empty.');
  },
  write:(bytes,offset)=>transfer(bytes,offset,true),
  readInto:(bytes,offset)=>transfer(bytes,offset,false),
  flush(){
   trace.phase='flush';accepted(io.flush());
   if(trace.writtenBytes!==capacity||io.getSize()!==capacity)throw new EngineError('STORAGE_IO','Incomplete scientific archive.');
  },
  dispose(){if(io){accepted(io.close());io=null;}}
 };
}
export async function streamScientificNpz(arrays,metadata,provenance,request,{budget,signal,onProgress,onTemporarySession}={}){
 let session,store,release;
 try{
  if(request.batchFile&&pendingExports(budget)){await retryExports(budget);checkAbort(signal);}
  requireValue(Array.isArray(arrays),'Scientific array list required.');
  release=budget.reserve(2*1024**2+8*(scientificJsonBound(metadata)+scientificJsonBound(provenance))+arrays.reduce((n,e)=>n+512+12*String(e.key).length+16*(e.shape?.length??0),0));checkAbort(signal);const entries=[],names=new Set(['metadata_json','browser_provenance_json']);
  for(const e of arrays){requireValue(typeof e.key==='string'&&e.key.length>0&&!/[\x00/\\]/.test(e.key)&&!names.has(e.key),'Invalid or duplicate scientific array name.');names.add(e.key);requireValue(Number.isSafeInteger(e.count)&&e.count>=0&&[1,2,4,8].includes(e.elementBytes)&&typeof e.read==='function'&&Array.isArray(e.shape)&&e.shape.length<=32&&e.shape.every(v=>Number.isSafeInteger(v)&&v>=0)&&e.shape.reduce((a,b)=>a*b,1)===e.count&&/^(?:[<|][iu][1248]|<f[48]|\|b1)$/.test(e.descr)&&Number(e.descr.slice(2))===e.elementBytes&&Number.isSafeInteger(e.count*e.elementBytes),'Invalid scientific array stream.');entries.push({...e,bytes:e.count*e.elementBytes,header:npyHeader(e.descr,e.shape)});}
  requireValue(request.metadataSerialization===undefined||request.metadataSerialization==='python','Invalid scientific metadata serialization.');
  for(const [key,value]of [['metadata_json',metadata],['browser_provenance_json',provenance]]){const points=Array.from(request.metadataSerialization==='python'?scientificJson(value):JSON.stringify(value),x=>x.codePointAt(0));entries.push({key,points,elementBytes:4,bytes:points.length*4,header:npyHeader('<U'+points.length,[])});}
  for(const e of entries){e.name=encoder.encode(e.key+'.npy');e.size=e.header.length+e.bytes;}
  const zip=scientificZipPlan(entries,{zip64:request.zip64??false}),{capacity,central}=zip;
  requireValue(request.maxBytes===undefined||Number.isSafeInteger(request.maxBytes)&&request.maxBytes>0,'Positive NPZ output limit required.');if(capacity>(request.maxBytes??Number.MAX_SAFE_INTEGER))throw new EngineError('EXPORT_LIMIT','Scientific NPZ exceeds the requested output limit.');
  requireValue(request.storage===undefined||['auto','memory','temporary'].includes(request.storage),'Invalid scientific export storage.');
  if(request.storage==='temporary'&&capacity<=1024**3&&typeof request.batchFile?.createSyncAccessHandle==='function'){
   store=batchOutput(request.batchFile,capacity);
   await store.open();checkAbort(signal);
  }else{
   const fits=request.storage==='memory'||request.storage!=='temporary'&&capacity+4*1024**2<=budget.limit-budget.retained-budget.active;if(!fits){session=await createTemporarySession({budget,signal,id:request.temporarySessionId});onTemporarySession?.({id:session.id,backend:session.backend});}
   store=await createSegmentedBytes(capacity,{budget,storage:fits?'memory':'temporary',temporarySession:session,signal});
  }
  const output=new Uint8Array(BLOCK*8),view=new DataView(output.buffer);
  const assemblyStarted=performance.now();let at=0,stamp=performance.now();const cooperate=async()=>{checkAbort(signal);if(performance.now()-stamp>=8){await controlCheckpoint(signal);stamp=performance.now();}};
  for(const e of entries){await controlCheckpoint(signal);const local=scientificZipLocal(e);await store.write(local,at);at+=local.length;await store.write(e.header,at);at+=e.header.length;let crc=updateCrc(0xffffffff,e.header);
   const count=e.points?.length??e.count,step=BLOCK;
   for(let first=0;first<count;first+=step){await cooperate();const length=Math.min(step,count-first),size=length*e.elementBytes,bytes=output.subarray(0,size);
    if(e.points)for(let i=0;i<length;i++)view.setUint32(i*4,e.points[first+i],true);
    else {if(store.trace)store.trace.phase='source-read';await e.read(bytes,first,length);}
    crc=updateCrc(crc,bytes);await store.write(bytes,at);at+=size;onProgress?.({phase:request.progressPhase??'scientific-npz',fraction:at/capacity,array:e.key});
   }
   e.crc=(crc^0xffffffff)>>>0;const patch=new Uint8Array(4);new DataView(patch.buffer).setUint32(0,e.crc,true);await store.write(patch,e.offset+14);
  }
  requireValue(at===central,'NPZ central offset mismatch.');for(const e of entries){const bytes=scientificZipCentral(e);await store.write(bytes,at);at+=bytes.length;}
  requireValue(at===zip.endOffset,'NPZ end offset mismatch.');await store.write(scientificZipEnd(zip),at);await store.flush();const assemblyMs=performance.now()-assemblyStarted,hashStarted=performance.now(),{createSHA256}=await import('../vendor/hash-wasm/hashes.js'),hash=await createSHA256();let progressStamp=performance.now();for(let offset=0;offset<capacity;offset+=BLOCK){await cooperate();const bytes=output.subarray(0,Math.min(BLOCK,capacity-offset));await store.readInto(bytes,offset);hash.update(bytes);if(performance.now()-progressStamp>=16||offset+bytes.length===capacity){onProgress?.({phase:(request.progressPhase??'scientific-npz')+'-hash',fraction:(offset+bytes.length)/capacity});progressStamp=performance.now();}}checkAbort(signal);const hashMs=performance.now()-hashStarted;
  if(store.trace){
   store.trace.phase='close';store.dispose();
   store.trace.phase='verify';store.trace.closedBytes=(await request.batchFile.getFile()).size;
   if(store.trace.closedBytes!==capacity)throw new EngineError('STORAGE_IO','Scientific archive length differs after close.');
   checkAbort(signal);store.trace.phase='closed';
  }
  return {store,session,byteLength:capacity,sha256:hash.digest('hex'),metrics:{storage:store.storage,...(store.trace?{scientificExport:store.trace}:{}),temporaryBackend:session?.backend??null,arrays:entries.length,zip64:zip.zip64,assemblyMs,hashMs,maximumScalarChunk:BLOCK,outputCapacityBytes:capacity},mime:'application/zip',format:'npz'};
 }catch(error){
  if(store?.trace){
   const code=error?.name==='QuotaExceededError'?'STORAGE_QUOTA':typeof error?.code==='string'?error.code:store.trace.phase==='source-read'?'BATCH_EXPORT_ERROR':'STORAGE_IO';
   error=new EngineError(code,error?.message??String(error),{cause:error,details:{...error?.details,scientificExport:{...store.trace}}});
   await discardExport(budget,store,session,error);
  }else{
   try{await store?.dispose();}finally{await session?.dispose();}
  }
  throw error;
 }finally{release?.();}
}
